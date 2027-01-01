import './invitation.css'
import { clips, relayMusicSource, type RelayClip } from './relay-timeline.mjs'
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
}
const watch = document.querySelector<HTMLAnchorElement>('.watch-card')!
watch.addEventListener('click', event => {
  event.preventDefault()
  document.querySelector<HTMLDialogElement>('#skip-dialog')!.showModal()
})

const skipDialog = document.querySelector<HTMLDialogElement>('#skip-dialog')!
document.querySelector<HTMLButtonElement>('#stay-and-help')!.addEventListener('click', () => skipDialog.close())
document.querySelector<HTMLButtonElement>('#confirm-skip')!.addEventListener('click', () => {
  skipDialog.close()
  const watch = document.querySelector<HTMLAnchorElement>('.watch-card')!
  if (pilotToken) recordStagingEvent(pilotToken, 'skipped')
  window.location.assign(watch.href)
})
skipDialog.addEventListener('click', event => {
  if (event.target === skipDialog) skipDialog.close()
})

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

function animateWelcomeHeadline() {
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
  fitWelcomeHeadline()
  return startDelay + (index - 1) * stagger + revealDuration
}

function fitWelcomeHeadline() {
  const headline = document.querySelector<HTMLElement>('#invite-title')!
  headline.style.removeProperty('font-size')
  if (!headline.clientWidth) return
  const available = headline.clientWidth * .96
  const textRange = document.createRange()
  textRange.selectNodeContents(headline)
  const renderedWidth = textRange.getBoundingClientRect().width
  if (renderedWidth > available) {
    const base = Number.parseFloat(getComputedStyle(headline).fontSize)
    headline.style.fontSize = `${base * available / renderedWidth}px`
  }
}
window.addEventListener('resize', fitWelcomeHeadline, { passive: true })
void document.fonts.ready.then(fitWelcomeHeadline)

if (reducedMotion) {
  fitWelcomeHeadline()
} else {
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

const journeyTrack = document.querySelector<HTMLElement>('#journey-track')!
const journeyProgress = document.querySelector<HTMLElement>('#journey-progress')!
const asset = (path: string) => path.startsWith('/') || path.startsWith('https://') ? path : import.meta.env.BASE_URL + path
const soundtrack = document.querySelector<HTMLAudioElement>('#journey-soundtrack')!
soundtrack.src = asset(relayMusicSource)
let soundtrackContext: AudioContext | null = null
let soundtrackGain: GainNode | null = null
let soundtrackHasStarted = false
function startSoundtrack() {
  if (!soundtrack.paused) return
  try {
    if (!soundtrackContext) {
      soundtrackContext = new AudioContext()
      const source = soundtrackContext.createMediaElementSource(soundtrack)
      soundtrackGain = soundtrackContext.createGain()
      soundtrackGain.gain.value = 1
      source.connect(soundtrackGain).connect(soundtrackContext.destination)
    }
    if (!soundtrackHasStarted && soundtrackGain) {
      const now = soundtrackContext.currentTime
      soundtrackGain.gain.cancelScheduledValues(now)
      soundtrackGain.gain.setValueAtTime(1.5, now)
      soundtrackGain.gain.linearRampToValueAtTime(1, now + 3)
    }
    void soundtrackContext.resume().catch(() => {})
  } catch {
    // Native element playback remains available if Web Audio cannot initialize.
  }
  void soundtrack.play().then(() => { soundtrackHasStarted = true }).catch(() => {})
}
const starterClip = clips[0]
let journeyClips = clips.filter(clip => clip.familyName)
let journeyIndex = 0
let journeyTiles: HTMLElement[] = []
let firstClipCopy: HTMLElement | null = null
let participationTile: HTMLElement | null = null
let mysteryTile: HTMLElement | null = null
let journeyScrollTimer = 0
let journeyUnlocked = false
let journeyStarted = false

function updateJourneyDistance() {
  const center = journeyTrack.scrollLeft + journeyTrack.clientWidth / 2
  const slides = [...journeyTiles,
    ...(participationTile ? [participationTile] : []), ...(mysteryTile ? [mysteryTile] : [])]
  slides.forEach(tile => {
    const media = tile.querySelector<HTMLElement>('.journey-media')
    if (!media) return
    const tileCenter = tile.offsetLeft - journeyTrack.offsetLeft + tile.clientWidth / 2
    const distance = Math.abs(center - tileCenter) / Math.max(1, tile.clientWidth)
    const dimmer = media.querySelector<HTMLElement>('.journey-dimmer')
    if (dimmer) dimmer.style.opacity = `${Math.min(.72, distance * .62)}`
  })
}
window.addEventListener('resize', updateJourneyDistance, { passive: true })

async function loadJourneyClips() {
  if (!pilotToken && !import.meta.env.PROD) {
    try {
      const response = await fetch('/api/local-relay?watch=1', {
        mode: 'same-origin',
        // The LAN preview needs an origin even when the browser omits Fetch Metadata.
        referrerPolicy: 'strict-origin',
        signal: AbortSignal.timeout(8_000),
      })
      if (response.ok) {
        const manifest = await response.json() as { clips?: RelayClip[] }
        if (manifest.clips) journeyClips = [starterClip, ...manifest.clips]
      }
    } catch {
      // Keep the bundled samples if the local relay queue is unavailable.
    }
    return
  }
  if (!pilotToken) return
  try {
    const response = await fetch(new URL('/api/staging/reveal?mode=onboarding', import.meta.env.VITE_PILOT_API_ORIGIN), {
      headers: { Authorization: `Bearer ${pilotToken}` },
      signal: AbortSignal.timeout(12_000),
    })
    if (!response.ok) return
    const manifest = await response.json() as { clips?: RelayClip[] }
    if (manifest.clips) journeyClips = [starterClip, ...manifest.clips]
  } catch {
    // Keep the local sample sequence available when the staging API is offline.
  }
}

function loadJourneyTile(index: number) {
  const tile = journeyTiles[index]
  const clip = journeyClips[index]
  if (!tile || !clip || tile.querySelector('video')) return
  const video = document.createElement('video')
  video.playsInline = true
  video.muted = true
  video.preload = 'auto'
  video.src = asset(clip.src)
  video.setAttribute('aria-label', [clip.familyName, clip.city].filter(Boolean).join(', ') || 'Holiday card clip')
  video.addEventListener('loadeddata', () => video.classList.add('has-frame'), { once: true })
  video.addEventListener('ended', () => {
    if (journeyIndex !== index) return
    if (index === 0) {
      journeyUnlocked = true
      journeyTrack.classList.remove('is-locked')
    }
    if (index + 1 < journeyTiles.length) {
      journeyTiles[index + 1].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    } else {
      participationTile?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    }
  })
  const media = tile.querySelector<HTMLElement>('.journey-media')!
  let glowFrame = 0
  const glowStrength = reducedMotion ? .25 : .65
  const pulse = (crossing: number) => {
    const distance = Math.min(1, Math.abs(video.currentTime - crossing) / .5)
    return glowStrength * (1 + Math.cos(Math.PI * distance)) / 2
  }
  const updateGlow = () => {
    const entryAt = clip.entryAt ?? (index === 0 ? -1 : .25)
    const exitAt = clip.exitAt ?? video.duration - .25
    media.style.setProperty('--sun-in', String(pulse(entryAt)))
    media.style.setProperty('--sun-out', String(Number.isFinite(exitAt) ? pulse(exitAt) : 0))
    glowFrame = requestAnimationFrame(updateGlow)
  }
  video.addEventListener('playing', () => {
    video.classList.add('has-frame')
    cancelAnimationFrame(glowFrame)
    updateGlow()
  })
  const clearGlow = () => {
    cancelAnimationFrame(glowFrame)
    media.style.removeProperty('--sun-in')
    media.style.removeProperty('--sun-out')
  }
  video.addEventListener('pause', clearGlow)
  video.addEventListener('ended', clearGlow)
  media.append(video)
}

function playJourneyClip(index: number, center = false) {
  if (index >= journeyClips.length) return
  journeyIndex = index
  journeyTiles.forEach((tile, tileIndex) => tile.classList.toggle('is-current', tileIndex === index))
  participationTile?.classList.remove('is-current')
  mysteryTile?.classList.remove('is-current')
  if (index === 0 && journeyStarted) firstClipCopy?.classList.add('is-playing')
  journeyTiles.forEach(tile => tile.querySelector('video')?.pause())
  loadJourneyTile(index)
  loadJourneyTile(index + 1)
  const journeyVideo = journeyTiles[index].querySelector<HTMLVideoElement>('video')!
  if (journeyVideo.ended) journeyVideo.currentTime = 0
  if (center) journeyTiles[index].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  journeyProgress.textContent = `${index + 1} / ${journeyClips.length}`
  startSoundtrack()
  journeyProgress.classList.remove('can-start')
  void journeyVideo.play().catch(() => {
    if (journeyIndex !== index || !journeyTiles[index].classList.contains('is-current')) return
    journeyProgress.textContent = 'Tap to continue the sunshine'
    journeyProgress.classList.add('can-start')
  })
}

function showParticipation() {
  journeyTiles.forEach(tile => tile.querySelector('video')?.pause())
  journeyTiles.forEach(tile => tile.classList.remove('is-current'))
  participationTile?.classList.add('is-current')
  mysteryTile?.classList.remove('is-current')
  journeyProgress.textContent = 'Your turn to shine!'
  journeyProgress.classList.remove('can-start')
  startSoundtrack()
  void photo.resume()
}

journeyProgress.addEventListener('click', () => {
  if (journeyProgress.classList.contains('can-start')) {
    const current = journeyTiles[journeyIndex]?.querySelector<HTMLVideoElement>('video')
    void current?.play().then(() => {
      journeyProgress.classList.remove('can-start')
      journeyProgress.textContent = `${journeyIndex + 1} / ${journeyClips.length}`
    }).catch(() => {})
  }
})

function buildJourney() {
  journeyTrack.replaceChildren()
  const leadIn = document.createElement('article')
  leadIn.className = 'journey-tile journey-lead-in'
  leadIn.setAttribute('aria-hidden', 'true')
  journeyTrack.append(leadIn)
  if (!firstClipCopy) {
    const hero = document.querySelector<HTMLElement>('#intro')!
    firstClipCopy = hero.querySelector<HTMLElement>('.hero-copy')!
  }
  journeyTiles = journeyClips.map((clip, index) => {
    const tile = document.createElement('article')
    tile.className = 'journey-tile'
    tile.setAttribute('aria-label', `${index + 1} of ${journeyClips.length + 2}`)
    tile.addEventListener('click', event => {
      if (!journeyUnlocked || (event.target instanceof Element && event.target.closest('button, a, input, textarea, select'))) return
      tile.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    })
    const poster = document.createElement('img')
    poster.src = asset(clip.poster)
    poster.alt = ''
    poster.loading = index < 3 ? 'eager' : 'lazy'
    poster.decoding = 'async'
    const media = document.createElement('div')
    media.className = 'journey-media'
    media.append(poster)
    if (clip.poem) {
      const caption = document.createElement('p')
      caption.className = 'journey-poem'
      caption.textContent = clip.poem
      media.append(caption)
    }
    const dimmer = document.createElement('div')
    dimmer.className = 'journey-dimmer'
    dimmer.setAttribute('aria-hidden', 'true')
    media.append(dimmer)
    tile.append(media)
    if (clip.familyName) {
      const family = document.createElement('p')
      family.className = 'journey-family'
      family.textContent = [clip.familyName, clip.city].filter(Boolean).join(' · ')
      tile.append(family)
    }
    journeyTrack.append(tile)
    return tile
  })
  journeyTiles[0]?.append(firstClipCopy!)
  if (!participationTile) {
    const guide = document.querySelector<HTMLElement>('#how')!
    participationTile = document.createElement('article')
    participationTile.className = 'journey-tile participation-tile'
    participationTile.setAttribute('aria-label', 'We now need you to keep it going')
    for (const selector of ['.silhouette-stage', '#upload-instructions', '#photo-form', '#clay-review', '#photo-status', '.watch-card']) {
      const node = guide.querySelector<HTMLElement>(selector)
      if (node) participationTile.append(node)
    }
    guide.hidden = true
  }
  journeyTrack.append(participationTile)

  if (!mysteryTile) {
    mysteryTile = document.createElement('article')
    mysteryTile.className = 'journey-tile mystery-tile'
    mysteryTile.setAttribute('aria-label', 'The surprise ending')
    const endingMedia = document.createElement('div')
    endingMedia.className = 'journey-media'
    const endingVideo = document.createElement('video')
    endingVideo.playsInline = true
    endingVideo.muted = true
    endingVideo.preload = 'none'
    endingVideo.poster = asset('test-videos/relay-posters/coconut-clay-window.jpg')
    endingVideo.src = asset('test-videos/coconut-clay-window-sunrise.mp4')
    endingVideo.setAttribute('aria-label', 'Coconut’s surprise ending, still under wraps')
    endingMedia.append(endingVideo)
    mysteryTile.append(endingMedia)
    const questionCloud = document.createElement('div')
    questionCloud.className = 'question-cloud'
    questionCloud.setAttribute('aria-hidden', 'true')
    for (let index = 0; index < 22; index++) {
      const mark = document.createElement('span')
      mark.textContent = '?'
      mark.style.setProperty('--question-x', `${(index * 47) % 100}%`)
      mark.style.setProperty('--question-delay', `${-((index * 3) % 12)}s`)
      mark.style.setProperty('--question-speed', `${9 + ((index * 7) % 8)}s`)
      mark.style.setProperty('--question-size', `${3.6 + ((index * 7) % 6) * .9}dvh`)
      mark.style.setProperty('--question-angle', `${(index % 2 ? 1 : -1) * (12 + (index * 11) % 38)}deg`)
      questionCloud.append(mark)
    }
    mysteryTile.append(questionCloud)
  }
  journeyTrack.append(mysteryTile)

  journeyUnlocked = true
  journeyTrack.classList.remove('is-locked')
  journeyTrack.scrollLeft = leadIn.offsetWidth + Number.parseFloat(getComputedStyle(journeyTrack).columnGap || '0')
  updateJourneyDistance()
  journeyProgress.textContent = journeyStarted ? `${journeyIndex + 1} / ${journeyClips.length}` : ''
  journeyTiles.forEach((tile, index) => tile.classList.toggle('is-current', journeyStarted ? index === journeyIndex : index === 0))
  fitWelcomeHeadline()
}

journeyTrack.addEventListener('scroll', () => {
  updateJourneyDistance()
  if (!journeyUnlocked) return
  if (participationTile?.classList.contains('is-current')) {
    const promptCenter = participationTile.offsetLeft - journeyTrack.offsetLeft + participationTile.clientWidth / 2
    const maxPeek = promptCenter - journeyTrack.clientWidth / 2 + participationTile.clientWidth * .22
    if (journeyTrack.scrollLeft > maxPeek) journeyTrack.scrollLeft = maxPeek
  }
  const center = journeyTrack.scrollLeft + journeyTrack.clientWidth / 2
  let approachingIndex = -1
  let approachingDistance = Infinity
  journeyTiles.forEach((tile, index) => {
    const tileCenter = tile.offsetLeft - journeyTrack.offsetLeft + tile.clientWidth / 2
    const distance = Math.abs(center - tileCenter)
    if (distance < approachingDistance) {
      approachingIndex = index
      approachingDistance = distance
    }
  })
  if (approachingIndex >= 0 && approachingIndex !== journeyIndex
    && approachingDistance < journeyTiles[approachingIndex].clientWidth * .68) {
    playJourneyClip(approachingIndex)
  }
  window.clearTimeout(journeyScrollTimer)
  journeyScrollTimer = window.setTimeout(() => {
    const center = journeyTrack.scrollLeft + journeyTrack.clientWidth / 2
    const slides = [...journeyTiles,
      ...(participationTile ? [participationTile] : []), ...(mysteryTile ? [mysteryTile] : [])]
    let closest = 0
    let distance = Infinity
    slides.forEach((tile, index) => {
      const tileCenter = tile.offsetLeft - journeyTrack.offsetLeft + tile.clientWidth / 2
      const nextDistance = Math.abs(center - tileCenter)
      if (nextDistance < distance) { closest = index; distance = nextDistance }
    })
    if (closest < journeyTiles.length && !journeyTiles[closest].classList.contains('is-current')) {
      playJourneyClip(closest)
      return
    }
    if (closest === journeyTiles.length) {
      showParticipation()
      return
    }
    if (closest > journeyTiles.length && participationTile) {
      const promptCenter = participationTile.offsetLeft - journeyTrack.offsetLeft + participationTile.clientWidth / 2
      const maxPeek = promptCenter - journeyTrack.clientWidth / 2 + participationTile.clientWidth * .22
      journeyTrack.scrollLeft = maxPeek
      showParticipation()
    }
  }, 140)
}, { passive: true })

let journeyDataReady = false
const journeyReady = loadJourneyClips().then(() => {
  journeyDataReady = true
  buildJourney()
  if (journeyStarted) playJourneyClip(0, true)
})
buildJourney()

for (const control of document.querySelectorAll<HTMLButtonElement>('[data-step]')) {
  control.addEventListener('click', () => {
    const step = control.dataset.step!
    if (step === 'how') {
      if (journeyStarted) return
      journeyStarted = true
      startSoundtrack()
      if (pilotToken) recordStagingEvent(pilotToken, 'onboarded')
      journeyUnlocked = true
      journeyTrack.classList.remove('is-locked')
      journeyProgress.textContent = 'Loading the sunshine…'
      if (journeyDataReady) playJourneyClip(0, true)
      return
    }
    showStep(step)
  })
}
