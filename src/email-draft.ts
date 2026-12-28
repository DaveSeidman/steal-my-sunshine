import './email-draft.css'
import { readInvitationEmail } from './invitation-link'
import { sampleRevealHash } from './reveal-sample.ts'

const origin = 'https://daveseidman.github.io/steal-my-sunshine/'
const isResponse = /\/preview-email-response\/?$/.test(location.pathname)
const routeBase = new URL(import.meta.env.BASE_URL, location.origin)
const recipientEmail = readInvitationEmail(location.search)
const params = new URLSearchParams(location.search)
const localHash = params.get('hash') ?? ''
const isLocalReveal = isResponse && import.meta.env.BASE_URL === '/' && /^sun-[0-9a-f]{48}$/.test(localHash)
const inviteParams = new URLSearchParams()
const inviteCode = params.get('i')
if (inviteCode && /^[A-Za-z0-9]{7}$/.test(inviteCode)) inviteParams.set('i', inviteCode)
if (recipientEmail) inviteParams.set('email', recipientEmail)
const destination = isResponse
  ? 'final/?hash=' + (isLocalReveal ? localHash : sampleRevealHash)
  : 'instructions/' + (inviteParams.size ? '?' + inviteParams : '')
const inviteUrl = new URL(destination, isLocalReveal ? routeBase : origin).href
const teaser = 'test-videos/clay-photo-email-teaser.gif'
const teaserAlt = 'Four claymation scenes from the sunshine relay.'
const buttonLine = /^\[([^[\]\r\n]+)\]$/
const invitationTimeLine = "Gather up whoever's with you and we'll tell you what to do, it should only take a few minutes"
const photoInvitation = "If you’re with friends or family, gather everyone up. All we need is one photo, and it only takes a minute."
const floridaInvitation = 'We’re in Florida and need a hand sending something back home for the holidays.'
const floridaThanks = 'Thanks for helping us bring a little Florida sunshine back home.'
const requestDraft = {
  subject: 'Are you guys around?',
  previewText: 'We have a special delivery that needs a hand.',
  body: [
    'Hi [first name],',
    floridaInvitation,
    photoInvitation,
    '[Help with the delivery]',
    'Thanks!\nThe Seidmans 🫶',
  ].join('\n\n'),
}
const responseCouplet = 'Your photo helped the sunshine go.\nNow it’s your turn to steal the show!'
const responseDraft: typeof requestDraft = {
  subject: 'It worked! The delivery arrived!',
  previewText: 'Your clip is in the sunshine line.',
  body: [
    'Hi [first name],',
    'It worked! The delivery made it through,\nAnd there’s a little sunshine waiting for you.',
    floridaThanks,
    responseCouplet,
    '[Watch the card]',
    'Happy holidays,\nThe Seidmans 🫶',
  ].join('\n\n'),
}
const defaults = isResponse ? responseDraft : requestDraft
type Draft = typeof requestDraft
const draftKey = isResponse ? 'sunshine-response-draft-v1' : 'sunshine-invitation-draft-v1'
const fields = Object.keys(defaults) as (keyof Draft)[]
const form = document.querySelector<HTMLFormElement>('#draft')!
const feedback = document.querySelector<HTMLOutputElement>('#feedback')!

function restoreDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey) ?? '{}') as Partial<Draft> & {
      message?: string
      signature?: string
      buttonText?: string
    }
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
    if (typeof saved?.buttonText === 'string' && !draft.body.split(/\r?\n/).some(line => buttonLine.test(line.trim()))) {
      const label = saved.buttonText.replace(/[\[\]\r\n]/g, ' ').trim()
      if (label) draft.body = [draft.body.trimEnd(), '[' + label + ']'].filter(Boolean).join('\n\n')
    }
    if (isResponse) {
      draft.body = draft.body.replace(/Your clip is in the sunshine line,\r?\nAnd now it’s your turn to shine!/, responseCouplet)
        .replace('And there’s a little sunshine waiting for you.\n\n' + responseCouplet, 'And there’s a little sunshine waiting for you.\n\n' + floridaThanks + '\n\n' + responseCouplet)
        .replace('You caught the sun and gave it a throw.', 'Your photo helped the sunshine go.')
        .replace('Come see your family steal the show!', 'Now it’s your turn to steal the show!')
        .replace('[Watch your family shine]', '[Watch the card]')
      if (draft.previewText === 'Your family’s in the sunshine line.') draft.previewText = responseDraft.previewText
    } else {
      draft.body = draft.body.replace(invitationTimeLine + ':', photoInvitation)
        .replace(invitationTimeLine + '.', photoInvitation)
        .replace('Could you help us with a special holiday delivery?', floridaInvitation)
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

function bodyParts(body: string) {
  const parts: { kind: 'text' | 'button'; value: string }[] = []
  let paragraph: string[] = []

  function finishParagraph() {
    if (paragraph.length) parts.push({ kind: 'text', value: paragraph.join('\n') })
    paragraph = []
  }

  for (const line of body.split(/\r?\n/)) {
    const label = line.trim().match(buttonLine)?.[1].trim()
    if (label) {
      finishParagraph()
      parts.push({ kind: 'button', value: label })
    } else if (!line.trim()) {
      finishParagraph()
    } else {
      paragraph.push(line)
    }
  }
  finishParagraph()
  return parts
}

function emailBody(draft: Draft, preview = false) {
  const gif = new URL(teaser, preview ? routeBase : origin).href
  const link = preview ? new URL(destination, routeBase).href : inviteUrl
  const text = bodyParts(draft.body).map(({ kind, value }) => {
    if (kind === 'button') {
      return '<p style="margin:18px 0"><a href="' + link + '" target="_blank" style="display:inline-block;' +
        'padding:12px 19px;border-radius:25px;background-color:#ffd17e;color:#2d1921;font-weight:bold;' +
        'text-decoration:none">' + escapeHtml(value) + '</a></p>'
    }
    return '<p style="margin:0 0 14px">' + escapeHtml(value).replace(/\n/g, '<br>') + '</p>'
  }).join('')
  const image = '<a href="' + link + '" target="_blank" style="display:block"><img src="' + gif +
    '" width="600" alt="' + teaserAlt +
    '" style="display:block;width:100%;height:auto;border:0;border-radius:10px"></a>'

  return [
    '<div style="display:none;opacity:0;max-height:0;overflow:hidden">' + escapeHtml(draft.previewText) + '</div>',
    '<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" ' +
      'style="max-width:600px;margin:0 auto;color:#272228;font-family:Arial,sans-serif;font-size:16px;line-height:1.5">',
    isResponse ? '' : '<tr><td style="padding:8px 0 0">' + image + '</td></tr>',
    '<tr><td style="padding:20px 4px 10px">' + text + '</td></tr></table>',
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

const heading = document.querySelector('#draft-title')!
heading.textContent = isResponse ? 'Delivery response email' : 'Invitation email'
document.title = 'Steal My Sunshine · ' + heading.textContent
document.querySelector(isResponse ? '#response-draft' : '#request-draft')!.setAttribute('aria-current', 'page')
const destinationLink = document.querySelector<HTMLAnchorElement>('#destination')!
destinationLink.href = new URL(destination, routeBase).href
destinationLink.textContent = isResponse ? 'Open the sample reveal' : 'Open the instructions'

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
  const plain = bodyParts(draft.body).map(({ kind, value }) =>
    kind === 'button' ? value + ': ' + inviteUrl : value
  ).join('\n\n')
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
