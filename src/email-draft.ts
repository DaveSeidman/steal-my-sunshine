import './email-draft.css'

const origin = 'https://daveseidman.github.io/steal-my-sunshine/'
const teaser = 'test-videos/relay-email-teaser.gif'
const teaserAlt = 'Four scenes of families passing sunshine.'
const defaults = {
  subject: 'Hey, can you help us this weekend?',
  previewText: 'We have a little delivery that needs a hand.',
  body: [
    'Hi [first name],',
    'Could you help us with a little delivery this weekend? We brought something back from vacation and could use a hand getting it home.',
    'Round up whoever’s around and give us about 10 seconds on camera. We’ll show you what to do.',
    'Thanks! The Seidmans',
  ].join('\n\n'),
  buttonText: 'Help us with the delivery',
  link: origin + 'invite/',
}
type Draft = typeof defaults
const draftKey = 'sunshine-invitation-draft-v1'
const fields = Object.keys(defaults) as (keyof Draft)[]
const form = document.querySelector<HTMLFormElement>('#draft')!
const feedback = document.querySelector<HTMLOutputElement>('#feedback')!

function restoreDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) ?? '{}') as Partial<Draft> & { message?: string; signature?: string }
    const draft = Object.fromEntries(fields.map(field => [
      field, typeof saved?.[field] === 'string' ? saved[field] : defaults[field],
    ])) as Draft
    if (typeof saved?.body !== 'string' && typeof saved?.message === 'string') {
      const signOff = typeof saved.signature === 'string' ? saved.signature.trim() : ''
      draft.body = saved.message.trimEnd()
      if (signOff && !draft.body.endsWith(signOff)) {
        draft.body = [draft.body, signOff].filter(Boolean).join('\n\n')
      }
    }
    return draft
  } catch {
    return defaults
  }
}

function readDraft(): Draft {
  const values = new FormData(form)
  return Object.fromEntries(fields.map(field => [field, String(values.get(field) ?? '')])) as Draft
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

function safeUrl(value: string, fallback: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return escapeHtml(url.href)
  } catch { /* A URL can be incomplete while being edited. */ }
  return fallback
}

function emailBody(draft: Draft, preview = false) {
  const action = safeUrl(draft.link, defaults.link)
  const gif = new URL(teaser, preview ? location.origin + '/' : origin).href
  const text = draft.body.split(/\n\s*\n/).filter(part => part.trim()).map(part =>
    '<p style="margin:0 0 14px">' + escapeHtml(part).replace(/\n/g, '<br>') + '</p>'
  ).join('')
  const image = '<a href="' + action + '" target="_blank" style="display:block"><img src="' + gif +
    '" width="600" alt="' + teaserAlt +
    '" style="display:block;width:100%;height:auto;border:0;border-radius:10px"></a>'
  const button = '<a href="' + action + '" target="_blank" style="display:inline-block;padding:12px 19px;' +
    'border-radius:25px;background-color:#ffd17e;color:#2d1921;font-weight:bold;text-decoration:none">' +
    escapeHtml(draft.buttonText) + '</a>'

  return [
    '<div style="display:none;opacity:0;max-height:0;overflow:hidden">' + escapeHtml(draft.previewText) + '</div>',
    '<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" ' +
      'style="max-width:600px;margin:0 auto;color:#272228;font-family:Arial,sans-serif;font-size:16px;line-height:1.5">',
    '<tr><td style="padding:8px 0 0">' + image + '</td></tr>',
    '<tr><td style="padding:20px 4px 10px">' + text,
    '<p style="margin:18px 0">' + button + '</p></td></tr></table>',
  ].join('\n')
}

function emailDocument(draft: Draft, preview = false) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escapeHtml(draft.subject) + '</title></head><body style="margin:0;padding:8px 16px 20px;background-color:#fff">' +
    emailBody(draft, preview) + '</body></html>'
}

function render() {
  const draft = readDraft()
  document.querySelectorAll('.preview-subject').forEach(el => { el.textContent = draft.subject })
  document.querySelectorAll('.inbox-copy').forEach(el => { el.textContent = draft.previewText })
  const html = emailDocument(draft, true)
  document.querySelectorAll('iframe').forEach(frame => { frame.srcdoc = html })
}

const saved = restoreDraft()
for (const field of fields) {
  const input = form.elements.namedItem(field) as HTMLInputElement | HTMLTextAreaElement
  input.value = saved[field]
}
render()

let refresh: number
form.addEventListener('submit', event => event.preventDefault())
form.addEventListener('input', () => {
  window.clearTimeout(refresh)
  refresh = window.setTimeout(render, 180)
  try { localStorage.setItem(draftKey, JSON.stringify(readDraft())) } catch { /* Storage is optional. */ }
})

document.querySelector('#copy')!.addEventListener('click', async () => {
  const draft = readDraft()
  const plain = [draft.body, draft.buttonText + ': ' + draft.link].join('\n\n')
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([emailBody(draft)], { type: 'text/html' }),
      'text/plain': new Blob([plain], { type: 'text/plain' }),
    })])
    feedback.textContent = 'Formatted email copied. Add the subject separately when you paste it.'
  } catch {
    feedback.textContent = 'Formatted copy is unavailable here. Download the email HTML instead.'
  }
})

document.querySelector('#download')!.addEventListener('click', () => {
  const file = new Blob([emailDocument(readDraft())], { type: 'text/html' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = 'seidman-sunshine-invitation.html'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 500)
  feedback.textContent = 'Email HTML downloaded.'
})
