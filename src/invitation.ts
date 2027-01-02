import './invitation.css'
import { clips, relayMusicSource, type RelayClip } from './relay-timeline.mjs'
import { setupPhoto } from './invitation-photo'
import { recordStagingEvent, stagingToken } from './staging-link'

const pilotToken = stagingToken('pilot')
if (pilotToken) {
  recordStagingEvent(pilotToken, 'clicked')
}
const endingConfirm = document.querySelector<HTMLDialogElement>('#ending-confirm')!
function requestEndingReveal() {
  if (!endingRevealed && !endingConfirm.open) endingConfirm.showModal()
}
document.querySelector<HTMLButtonElement>('#confirm-ending')!.addEventListener('click', () => {
  endingConfirm.close()
  revealEnding()
})
document.querySelector<HTMLButtonElement>('#cancel-ending')!.addEventListener('click', () => endingConfirm.close())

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
let endingRevealed = false
let journeyScrollTimer = 0
let journeyUnlocked = false
let journeyStarted = false
let journeyBlurMax = 5
let journeyBlurRange = 1
let journeyGlowStrength = 0.24
let journeyGlowSpread = 1
const journeyTotalCount = () => journeyClips.length + 2

function updateJourneyDistance() {
  const center = journeyTrack.scrollLeft + journeyTrack.clientWidth / 2
  const slides = [...journeyTiles,
    ...(participationTile ? [participationTile] : []), ...(mysteryTile ? [mysteryTile] : [])]
  slides.forEach(tile => {
    const media = tile.querySelector<HTMLElement>('.journey-media')
    const tileCenter = tile.offsetLeft - journeyTrack.offsetLeft + tile.clientWidth / 2
    const distance = Math.abs(center - tileCenter) / Math.max(1, tile.clientWidth)
    const centered = distance < .12
    tile.classList.toggle('is-centered', centered)
    tile.querySelectorAll<HTMLElement>('button').forEach(button => { button.inert = !centered })
    if (tile.classList.contains('participation-tile')) {
      tile.style.opacity = `${Math.max(.14, 1 - distance * .86)}`
    }
    if (!media) return
    const dimmer = media.querySelector<HTMLElement>('.journey-dimmer')
    if (dimmer) dimmer.style.opacity = `${Math.min(.86, distance * .78)}`
    media.style.setProperty('--journey-blur', `${Math.min(journeyBlurMax, distance / journeyBlurRange * journeyBlurMax)}px`)
    media.style.setProperty('--edge-glow-distance-opacity', `${Math.max(.08, 1 - distance * .88)}`)
    tile.querySelectorAll<HTMLElement>('.journey-poem, .journey-family').forEach(text => {
      text.style.opacity = `${Math.max(.16, 1 - distance * .84)}`
    })
  })
}
window.addEventListener('resize', updateJourneyDistance, { passive: true })

if (new URLSearchParams(location.search).get('tune') === '1') {
  const tuner = document.createElement('details')
  tuner.className = 'edge-tuner'
  tuner.innerHTML = '<summary>Edge effect tuning</summary><label>Maximum blur <output>5 px</output><input name="blur-max" type="range" min="0" max="16" step="0.5" value="5"></label><label>Blur ramp distance <output>1.00 cards</output><input name="blur-range" type="range" min="0.25" max="2" step="0.05" value="1"></label><label>Glow strength <output>24%</output><input name="glow-strength" type="range" min="0" max="80" step="2" value="24"></label><label>Glow spread <output>100%</output><input name="glow-spread" type="range" min="50" max="200" step="5" value="100"></label>'
  const maxInput = tuner.querySelector<HTMLInputElement>('[name="blur-max"]')!
  const rangeInput = tuner.querySelector<HTMLInputElement>('[name="blur-range"]')!
  const glowInput = tuner.querySelector<HTMLInputElement>('[name="glow-strength"]')!
  const spreadInput = tuner.querySelector<HTMLInputElement>('[name="glow-spread"]')!
  const journey = document.querySelector<HTMLElement>('#journey')!
  maxInput.addEventListener('input', () => {
    journeyBlurMax = Number(maxInput.value)
    maxInput.previousElementSibling!.textContent = `${journeyBlurMax} px`
    updateJourneyDistance()
  })
  rangeInput.addEventListener('input', () => {
    journeyBlurRange = Number(rangeInput.value)
    rangeInput.previousElementSibling!.textContent = `${journeyBlurRange.toFixed(2)} cards`
    updateJourneyDistance()
  })
  glowInput.addEventListener('input', () => {
    journeyGlowStrength = Number(glowInput.value) / 100
    glowInput.previousElementSibling!.textContent = `${glowInput.value}%`
    journey.style.setProperty('--edge-glow-strength', `${journeyGlowStrength}`)
  })
  spreadInput.addEventListener('input', () => {
    journeyGlowSpread = Number(spreadInput.value) / 100
    spreadInput.previousElementSibling!.textContent = `${spreadInput.value}%`
    journey.style.setProperty('--edge-glow-spread', `${2.4 * journeyGlowSpread}dvh`)
  })
  document.querySelector<HTMLElement>('#journey')!.append(tuner)
}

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
  const media = tile.querySelector<HTMLElement>('.journey-media')!
  const leftCrossingGlow = document.createElement('span')
  leftCrossingGlow.className = 'sun-crossing-glow sun-crossing-glow--left'
  leftCrossingGlow.setAttribute('aria-hidden', 'true')
  const rightCrossingGlow = document.createElement('span')
  rightCrossingGlow.className = 'sun-crossing-glow sun-crossing-glow--right'
  rightCrossingGlow.setAttribute('aria-hidden', 'true')
  media.append(leftCrossingGlow, rightCrossingGlow)
  const updateCrossingGlows = () => {
    const glowAt = (crossingAt?: number) => {
      if (crossingAt === undefined || !Number.isFinite(crossingAt)) return 0
      const progress = Math.max(0, 1 - Math.abs(video.currentTime - (crossingAt - .16)) / .7)
      return progress * progress * (3 - 2 * progress)
    }
    leftCrossingGlow.style.setProperty('--sun-crossing-pulse', `${glowAt(clip.entryAt)}`)
    rightCrossingGlow.style.setProperty('--sun-crossing-pulse', `${glowAt(clip.exitAt)}`)
  }
  video.addEventListener('timeupdate', updateCrossingGlows)
  video.addEventListener('seeked', updateCrossingGlows)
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
  video.addEventListener('playing', () => video.classList.add('has-frame'))
  media.append(video)
}

function releaseJourneyVideo(tile: HTMLElement) {
  const video = tile.querySelector<HTMLVideoElement>('video')
  if (!video) return
  video.pause()
  video.removeAttribute('src')
  video.load()
  video.remove()
  tile.querySelectorAll('.sun-crossing-glow').forEach(glow => glow.remove())
}

function playJourneyClip(index: number, center = false) {
  if (index >= journeyClips.length) return
  journeyIndex = index
  journeyTiles.forEach((tile, tileIndex) => tile.classList.toggle('is-current', tileIndex === index))
  participationTile?.classList.remove('is-current')
  mysteryTile?.classList.remove('is-current')
  if (index === 0 && journeyStarted) firstClipCopy?.classList.add('is-playing')
  journeyTiles.forEach((tile, tileIndex) => {
    const video = tile.querySelector<HTMLVideoElement>('video')
    if (!video) return
    if (Math.abs(tileIndex - index) > 1) releaseJourneyVideo(tile)
    else if (tileIndex !== index) video.pause()
  })
  loadJourneyTile(index)
  loadJourneyTile(index + 1)
  const journeyVideo = journeyTiles[index].querySelector<HTMLVideoElement>('video')!
  if (journeyVideo.ended) journeyVideo.currentTime = 0
  if (center) journeyTiles[index].scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  journeyProgress.textContent = `${index + 1} / ${journeyTotalCount()}`
  startSoundtrack()
  journeyProgress.classList.remove('can-start')
  void journeyVideo.play().catch(() => {
    if (journeyIndex !== index || !journeyTiles[index].classList.contains('is-current')) return
    journeyProgress.textContent = 'Tap to continue the sunshine'
    journeyProgress.classList.add('can-start')
  })
}

function showParticipation() {
  journeyTiles.forEach((tile, index) => {
    if (index === journeyTiles.length - 1) tile.querySelector('video')?.pause()
    else releaseJourneyVideo(tile)
  })
  journeyTiles.forEach(tile => tile.classList.remove('is-current'))
  participationTile?.classList.add('is-current')
  mysteryTile?.classList.remove('is-current')
  journeyProgress.textContent = `${journeyClips.length + 1} / ${journeyTotalCount()}`
  journeyProgress.classList.remove('can-start')
  startSoundtrack()
  void photo.resume()
}

function revealEnding() {
  if (!mysteryTile) return
  endingRevealed = true
  if (pilotToken) recordStagingEvent(pilotToken, 'skipped')
  mysteryTile.querySelector('.question-cloud')?.remove()
  journeyTiles.forEach(tile => {
    tile.classList.remove('is-current')
  })
  journeyTiles.forEach((tile, index) => {
    if (index === journeyTiles.length - 1) tile.querySelector('video')?.pause()
    else releaseJourneyVideo(tile)
  })
  participationTile?.classList.remove('is-current')
  mysteryTile.classList.add('is-current')
  const video = mysteryTile.querySelector<HTMLVideoElement>('video')
  if (!video) return
  video.classList.add('is-revealed')
  video.preload = 'auto'
  if (video.ended || video.currentTime > 0) video.currentTime = 0
  const left = mysteryTile.offsetLeft - journeyTrack.offsetLeft
    + mysteryTile.clientWidth / 2 - journeyTrack.clientWidth / 2
  journeyTrack.scrollTo({ left, behavior: 'smooth' })
  startSoundtrack()
  void video.play().catch(() => {})
}

function showMysteryTeaser() {
  journeyTiles.forEach(tile => tile.classList.remove('is-current'))
  participationTile?.classList.remove('is-current')
  mysteryTile?.classList.add('is-current')
  journeyProgress.textContent = `${journeyTotalCount()} / ${journeyTotalCount()}`
  journeyProgress.classList.remove('can-start')
  journeyTiles.forEach(tile => tile.querySelector('video')?.pause())
  startSoundtrack()
}

journeyProgress.addEventListener('click', () => {
  if (journeyProgress.classList.contains('can-start')) {
    const current = journeyTiles[journeyIndex]?.querySelector<HTMLVideoElement>('video')
    void current?.play().then(() => {
      journeyProgress.classList.remove('can-start')
      journeyProgress.textContent = `${journeyIndex + 1} / ${journeyTotalCount()}`
    }).catch(() => {})
  }
})

function buildJourney() {
  journeyTrack.replaceChildren()
  const enableTileClick = (tile: HTMLElement) => {
    tile.addEventListener('click', event => {
      if (!journeyUnlocked || (event.target instanceof Element && event.target.closest('button, a, input, textarea, select'))) return
      tile.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
    })
  }
  if (!firstClipCopy) {
    const hero = document.querySelector<HTMLElement>('#intro')!
    firstClipCopy = hero.querySelector<HTMLElement>('.hero-copy')!
  }
  journeyTiles = journeyClips.map((clip, index) => {
    const tile = document.createElement('article')
    tile.className = 'journey-tile'
    tile.setAttribute('aria-label', `${index + 1} of ${journeyClips.length + 2}`)
    enableTileClick(tile)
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
    enableTileClick(participationTile)
    for (const selector of ['.silhouette-stage', '#upload-instructions', '#photo-form', '#clay-review', '#photo-status']) {
      const node = guide.querySelector<HTMLElement>(selector)
      if (node) participationTile.append(node)
    }
    guide.hidden = true
  }
  journeyTrack.append(participationTile)
  if (!participationTile.querySelector(':scope > .journey-family')) {
    const participationCaption = document.createElement('p')
    participationCaption.className = 'journey-family'
    participationCaption.textContent = 'Your time to shine!'
    participationTile.append(participationCaption)
  }

  if (!mysteryTile) {
    mysteryTile = document.createElement('article')
    mysteryTile.className = 'journey-tile mystery-tile'
    mysteryTile.setAttribute('aria-label', 'The surprise ending')
    enableTileClick(mysteryTile)
    const endingMedia = document.createElement('div')
    endingMedia.className = 'journey-media'
    const endingVideo = document.createElement('video')
    endingVideo.playsInline = true
    endingVideo.muted = true
    endingVideo.preload = 'none'
    endingVideo.poster = asset('test-videos/relay-posters/coconut-clay-window.jpg')
    endingVideo.src = asset('test-videos/coconut-clay-window-sunrise.mp4')
    endingVideo.setAttribute('aria-label', 'Coconut’s surprise ending, still under wraps')
    endingVideo.addEventListener('loadeddata', () => endingVideo.classList.add('has-frame'), { once: true })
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
    const actions = document.createElement('div')
    actions.className = 'mystery-actions'
    const backButton = document.createElement('button')
    backButton.className = 'button button-secondary mystery-back'
    backButton.type = 'button'
    backButton.textContent = '← Go back'
    backButton.addEventListener('click', () => participationTile?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }))
    const revealButton = document.createElement('button')
    revealButton.className = 'button mystery-reveal'
    revealButton.type = 'button'
    revealButton.textContent = 'Reveal ending'
    revealButton.addEventListener('click', requestEndingReveal)
    actions.append(backButton, revealButton)
    mysteryTile.append(actions)
  }
  journeyTrack.append(mysteryTile)

  journeyUnlocked = true
  journeyTrack.classList.remove('is-locked')
  journeyTrack.scrollLeft = 0
  updateJourneyDistance()
  journeyProgress.textContent = journeyStarted ? `${journeyIndex + 1} / ${journeyTotalCount()}` : ''
  journeyTiles.forEach((tile, index) => tile.classList.toggle('is-current', journeyStarted ? index === journeyIndex : index === 0))
  fitWelcomeHeadline()
}

journeyTrack.addEventListener('scroll', () => {
  updateJourneyDistance()
  if (!journeyUnlocked) return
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
  if (!endingRevealed && approachingIndex >= 0 && approachingIndex !== journeyIndex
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
    if (closest > journeyTiles.length && !endingRevealed) {
      showMysteryTeaser()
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
