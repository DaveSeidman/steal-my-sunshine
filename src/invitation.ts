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

function animateWelcomeHeadline() {
  document.querySelector('.eyebrow')!.classList.add('is-revealing')
  const headline = document.querySelector<HTMLElement>('#invite-title')!
  const title = headline.textContent!.trim()
  headline.setAttribute('aria-label', title)
  const letters = document.createElement('span')
  letters.setAttribute('aria-hidden', 'true')
  const startDelay = 300
  const stagger = 27
  const revealDuration = 330
  let index = 0
  for (const word of title.split(' ')) {
    if (index) letters.append(' ')
    const group = document.createElement('span')
    group.className = 'title-word'
    for (const character of word) {
      const letter = document.createElement('span')
      letter.className = 'title-letter'
      if (index % 5 === 1) letter.classList.add('has-sparkle')
      letter.textContent = character
      letter.style.setProperty('--reveal-delay', `${startDelay + index * stagger}ms`)
      letter.style.setProperty('--reveal-duration', `${revealDuration}ms`)
      group.append(letter)
      index++
    }
    letters.append(group)
  }
  headline.replaceChildren(letters)
  return startDelay + (index - 1) * stagger + revealDuration
}

if (reducedMotion) {
  beach.autoplay = false
  beach.pause()
} else {
  beach.play().catch(showBeachGif)
  window.setTimeout(() => {
    if (beach.paused || beach.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) showBeachGif()
  }, 1500)
  const poemStart = animateWelcomeHeadline() + 120
  const poemLines = document.querySelectorAll('.poem p')
  const lineStagger = 550
  poemLines.forEach((line, index) => {
    line.classList.add('is-waiting')
    window.setTimeout(() => line.classList.remove('is-waiting'), poemStart + index * lineStagger)
  })
  const introActions = document.querySelector('.intro-actions')!
  introActions.classList.add('is-waiting')
  window.setTimeout(() => introActions.classList.remove('is-waiting'), poemStart + poemLines.length * lineStagger)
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
