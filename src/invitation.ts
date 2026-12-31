import './invitation.css'
import { setupPhoto } from './invitation-photo'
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
  const startDelay = 480
  const stagger = 58
  const revealDuration = 690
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

const steps = document.querySelectorAll<HTMLElement>('main > section')
let activeStep = document.querySelector<HTMLElement>('main > section:not([hidden])')!
let transitionTimer = 0
function showStep(id: string) {
  const target = document.getElementById(id)!
  if (target === activeStep) return
  window.clearTimeout(transitionTimer)
  const previous = activeStep
  target.hidden = false
  target.setAttribute('aria-hidden', 'false')
  target.inert = false
  target.classList.add('is-entering')
  previous.classList.add('is-leaving')
  previous.setAttribute('aria-hidden', 'true')
  previous.inert = true
  requestAnimationFrame(() => target.classList.remove('is-entering'))
  transitionTimer = window.setTimeout(() => {
    previous.hidden = true
    previous.classList.remove('is-leaving')
    activeStep = target
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 250)
  target.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })
}

const photo = setupPhoto(pilotToken, (state, message) => {
  document.getElementById('camera-thanks')!.hidden = false
  const thanksMessage = document.getElementById('thanks-message')!
  const thanksProgress = document.getElementById('thanks-progress')!
  if (state === 'processing') {
    thanksMessage.textContent = 'We’re making your clay animation now. Keep this page open and we’ll show it here when it’s ready.'
    thanksProgress.hidden = true
  } else if (state === 'ready') {
    thanksMessage.textContent = 'Your clay animation is ready!'
    thanksProgress.hidden = true
  } else if (state === 'failed') {
    thanksProgress.textContent = message ?? 'The animation ran into a snag. Please try again.'
    thanksProgress.hidden = false
  } else {
    thanksMessage.innerHTML = 'We’ll send an email when it’s done,<br>So you can watch your turn with the Sun!'
    thanksProgress.hidden = true
  }
  showStep('photo-finish')
})

for (const control of document.querySelectorAll<HTMLButtonElement>('[data-step]')) {
  control.addEventListener('click', () => {
    const step = control.dataset.step!
    if (step === 'how' && pilotToken) recordStagingEvent(pilotToken, 'onboarded')
    showStep(step)
    if (step === 'how') void photo.resume()
    if (step === 'intro' && !reducedMotion && beachFallback.hidden) {
      beach.play().catch(showBeachGif)
    } else {
      beach.pause()
    }
  })
}
