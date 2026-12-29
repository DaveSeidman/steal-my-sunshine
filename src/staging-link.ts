const origin = import.meta.env.VITE_PILOT_API_ORIGIN?.trim()
const fragment = new URLSearchParams(location.hash.slice(1))

export function stagingToken(name: 'pilot' | 'delivery' | 'skip' | 'preview') {
  if (!origin) return null
  const token = fragment.get(name) ?? (name === 'pilot' ? new URLSearchParams(location.search).get('i') : null)
  if (!token) return null
  const shortCode = name === 'pilot' || name === 'skip'
  return /^[A-Za-z0-9_-]{43}$/.test(token) || (shortCode && /^[A-Za-z0-9]{7}$/.test(token)) ? token : null
}

export function stagingRequest(path: string, token: string, options: RequestInit = {}) {
  return fetch(new URL('/api/staging/' + path, origin), {
    ...options,
    headers: { Authorization: `Bearer ${token}` },
  })
}

export function recordStagingEvent(token: string, event: 'clicked' | 'onboarded' | 'skipped' | 'watched', guest = false) {
  void stagingRequest(`event/${event}${guest ? '?mode=guest' : ''}`, token, {
    method: 'POST', keepalive: true,
  }).catch(() => {})
}
