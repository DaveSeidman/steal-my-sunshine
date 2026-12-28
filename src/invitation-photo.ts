const photoLimit = 32 * 1024 * 1024

async function photoJpeg(file: File) {
  if (file.size > photoLimit) throw new Error('Choose a photo smaller than 32 MB.')
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Couldn’t prepare this photo.')), 'image/jpeg', .9)
    })
  } finally {
    URL.revokeObjectURL(source)
  }
}

export function setupPhoto(token: string | null, onSubmitted: () => void) {
  const element = <T extends HTMLElement>(id: string) => document.getElementById(id)! as T
  const form = element<HTMLFormElement>('photo-form')
  const file = element<HTMLInputElement>('photo-file')
  const capture = element<HTMLInputElement>('photo-capture')
  const choose = element<HTMLButtonElement>('choose-photo')
  const take = element<HTMLButtonElement>('take-photo')
  const review = element<HTMLFieldSetElement>('photo-review')
  const preview = element<HTMLImageElement>('photo-preview')
  const name = element<HTMLInputElement>('clip-name')
  const city = element<HTMLInputElement>('clip-city')
  const submit = element<HTMLButtonElement>('submit-photo')
  const status = element('photo-status')
  const consent = element<HTMLLabelElement>('pilot-consent')
  const local = !import.meta.env.PROD
  const demo = local || new URLSearchParams(location.search).get('preview') === '1'
  const endpoint = import.meta.env.VITE_PILOT_API_ORIGIN?.trim()
  consent.hidden = demo
  consent.querySelector('input')!.required = !demo
  take.hidden = !matchMedia('(pointer: coarse)').matches
  let draft: { blob: Blob; url: string; id: string } | undefined
  let revision = 0
  let sending = false

  choose.addEventListener('click', () => file.click())
  take.addEventListener('click', () => capture.click())
  name.addEventListener('input', () => name.setCustomValidity(''))

  for (const input of [file, capture]) {
    input.addEventListener('change', async () => {
      const photo = input.files?.[0]
      input.value = ''
      if (!photo) return
      const selection = ++revision
      status.textContent = 'Preparing your photo…'
      review.disabled = true
      try {
        const blob = await photoJpeg(photo)
        if (selection !== revision) return
        if (draft) URL.revokeObjectURL(draft.url)
        draft = { blob, url: URL.createObjectURL(blob), id: crypto.randomUUID() }
        preview.src = draft.url
        preview.hidden = review.hidden = false
        status.textContent = demo || token ? '' : 'Open the personalized link from your invitation to send your photo.'
      } catch (error) {
        if (selection !== revision) return
        status.textContent = error instanceof Error && error.name === 'Error'
          ? error.message
          : 'Couldn’t open that photo. Try a JPEG or PNG.'
      } finally {
        if (selection === revision) {
          review.disabled = !draft
          submit.disabled = !demo && !token
        }
      }
    })
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!draft || sending) return
    const displayName = name.value.trim()
    if (!displayName) {
      name.setCustomValidity('Enter a name for your clip.')
      name.reportValidity()
      return
    }
    if (!demo && (!token || !endpoint)) return
    sending = choose.disabled = take.disabled = review.disabled = true
    status.textContent = 'Sending your photo…'
    try {
      if (demo) {
        if (local) {
          const response = await fetch('/api/preview-submissions', { method: 'POST' })
          if (!response.ok) throw new Error('Couldn’t finish the preview. Try again.')
        }
      } else {
        const response = await fetch(new URL('/api/pilot', endpoint), {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'image/jpeg',
            'X-Submission-ID': draft.id,
            'X-Submission-Name': encodeURIComponent(displayName),
            'X-Submission-City': encodeURIComponent(city.value.trim()),
          },
          body: draft.blob,
          signal: AbortSignal.timeout(120_000),
        })
        const receipt = await response.json().catch(() => null)
        if (!response.ok || receipt?.status !== 'received' || receipt.id !== draft.id) {
          throw new Error(receipt?.error ?? 'Couldn’t send your photo. Try again.')
        }
      }
      URL.revokeObjectURL(draft.url)
      draft = undefined
      preview.removeAttribute('src')
      preview.hidden = review.hidden = true
      form.reset()
      status.textContent = ''
      onSubmitted()
    } catch (error) {
      status.textContent = error instanceof Error && !(error instanceof TypeError)
        ? error.message
        : 'Couldn’t reach the upload service. Try again.'
    } finally {
      sending = choose.disabled = take.disabled = false
      review.disabled = !draft
    }
  })
}
