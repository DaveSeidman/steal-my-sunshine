import './invitation.css'
import { setupRecording } from './invitation-recording'
import { recordStagingEvent, stagingToken } from './staging-link'
import { readInvitationEmail } from './invitation-link'

const pilotToken = stagingToken('pilot')
if (pilotToken) {
  recordStagingEvent(pilotToken, 'clicked')
  const watch = document.querySelector<HTMLAnchorElement>('.watch-card')!
  const payoff = new URL(watch.href)
  payoff.search = ''
  const replyEmail = readInvitationEmail(location.search)
  if (replyEmail) payoff.searchParams.set('email', replyEmail)
  payoff.hash = new URLSearchParams({ skip: pilotToken }).toString()
  watch.href = payoff.href
  watch.addEventListener('click', () => recordStagingEvent(pilotToken, 'skipped'))
}

const beach = document.querySelector<HTMLVideoElement>('#beach')!
const beachFallback = document.querySelector<HTMLImageElement>('#beach-fallback')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

const userAgent = navigator.userAgent
const isTablet = /iPad|Tablet|Kindle|Silk/i.test(userAgent)
  || (/Android/i.test(userAgent) && !/Mobile/i.test(userAgent))
  || (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1)
const isPhone = /iPhone|iPod|Android|Mobile/i.test(userAgent)
document.getElementById('camera-device')!.textContent = isTablet ? 'tablet' : isPhone ? 'phone' : 'computer'

function showBeachGif() {
  beachFallback.src ||= beachFallback.dataset.src!
  beachFallback.hidden = false
  beach.hidden = true
}

if (reducedMotion) {
  beach.autoplay = false
  beach.pause()
} else {
  beach.play().catch(showBeachGif)
  window.setTimeout(() => {
    if (beach.paused || beach.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) showBeachGif()
  }, 1500)
  document.querySelectorAll('.poem p').forEach((line, index) => {
    line.classList.add('is-waiting')
    window.setTimeout(() => line.classList.remove('is-waiting'), 350 + index * 650)
  })
  const introActions = document.querySelector('.intro-actions')!
  introActions.classList.add('is-waiting')
  window.setTimeout(() => introActions.classList.remove('is-waiting'), 2600)
}

const { reset: stopCamera, openCamera } = setupRecording()

const demo = document.querySelector<HTMLVideoElement>('#handoff-demo')!
const demoFallback = document.querySelector<HTMLImageElement>('#handoff-fallback')!
let demoAttempt = 0

function pauseDemo() {
  demoAttempt++
  demo.pause()
  demo.hidden = false
  demoFallback.hidden = true
}

async function startDemo() {
  const attempt = ++demoAttempt
  if (!demo.getAttribute('src')) demo.src = demo.dataset.src!
  try {
    await demo.play()
  } catch {
    if (attempt !== demoAttempt) return
    demoFallback.src ||= demoFallback.dataset.src!
    demoFallback.hidden = false
    demo.hidden = true
  }
}

const steps = document.querySelectorAll<HTMLElement>('main > section')
for (const control of document.querySelectorAll<HTMLButtonElement>('[data-step]')) {
  control.addEventListener('click', () => {
    const target = document.getElementById(control.dataset.step!)!
    if (target.id === 'camera-setup' && pilotToken) recordStagingEvent(pilotToken, 'onboarded')
    for (const step of steps) step.hidden = step !== target
    target.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })

    if (target.id === 'camera-setup') void openCamera()
    else stopCamera()
    if (target.id === 'how' && !reducedMotion) void startDemo()
    else pauseDemo()

    if (target.id === 'intro' && !reducedMotion && beachFallback.hidden) {
      beach.play().catch(showBeachGif)
    } else {
      beach.pause()
    }
  })
}
