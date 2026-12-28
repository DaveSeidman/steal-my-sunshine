import { clips as sampleClips, endingLoopSource, mobileRelaySource, relayMusicSource } from './relay-timeline.mjs'
import { sampleRevealHash, sampleRevealClipIndex } from './reveal-sample.ts'
import { recordStagingEvent, stagingRequest, stagingToken } from './staging-link.ts'
import { readInvitationEmail } from './invitation-link.ts'

const asset = path => path.startsWith('/') || path.startsWith('https://') ? path : import.meta.env.BASE_URL + path
const isReveal = /\/final\/?$/.test(location.pathname)
const params = new URLSearchParams(location.search)
const hash = params.get('hash')
const watchOnly = !hash && params.get('watch') === '1'

function showMissingReveal() {
  document.getElementById('stage').hidden = true
  document.getElementById('opening').hidden = true
  document.querySelector('.opening-teaser').pause()
  document.getElementById('reveal-message').hidden = false
}

async function openRelay() {
  const delivery = stagingToken('delivery')
  const skip = stagingToken('skip')
  const token = delivery || skip
  if (isReveal && token) {
    try {
      const response = await stagingRequest(`reveal?mode=${delivery ? 'delivery' : 'guest'}`, token)
      if (response.ok) {
        const manifest = await response.json()
        const clips = [...sampleClips.slice(0,-1), ...manifest.clips, sampleClips.at(-1)]
        initializeRelay(clips.findIndex(clip => clip.id === manifest.highlightId), clips, !manifest.clips.length,
          () => recordStagingEvent(token, 'watched', !delivery), delivery ? null : skip)
        return
      }
    } catch {
      // Use the existing unavailable-link screen while staging is unreachable.
    }
    showMissingReveal()
    return
  }
  if (!isReveal || watchOnly || hash === sampleRevealHash) {
    initializeRelay(isReveal && hash === sampleRevealHash ? sampleRevealClipIndex : undefined, sampleClips, true)
    return
  }
  if (import.meta.env.BASE_URL === '/' && /^sun-[0-9a-f]{48}$/.test(hash ?? '')) {
    try {
      const response = await fetch('/api/local-relay?' + new URLSearchParams({ hash }))
      if (response.ok) {
        const manifest = await response.json()
        const clips = [sampleClips[0], ...manifest.clips, sampleClips.at(-1)]
        initializeRelay(clips.findIndex(clip => clip.id === manifest.highlightId), clips, false)
        return
      }
    } catch {
      // The test relay may be unavailable after a dev server restart.
    }
  }
  showMissingReveal()
}

void openRelay()

function initializeRelay(highlightIndex, clips, hasMobileRail, onWatch, skipToken) {
  const rail = document.getElementById('rail')
  const stage = document.getElementById('stage')
  const tiles = clips.map((clip, index) => {
    const tile = document.createElement('div')
    tile.className = 'tile'
    tile.dataset.index = String(index)
    const image = document.createElement('img')
    image.src = asset(clip.poster)
    image.alt = ''
    image.loading = 'eager'
    image.decoding = 'async'
    const progress = document.createElement('div')
    progress.className = 'progress-track'
    progress.setAttribute('aria-hidden', 'true')
    const progressFill = document.createElement('span')
    progress.append(progressFill)
    tile.append(image, progress)
    if (clip.familyName) {
      const caption = document.createElement('p')
      caption.className = 'family-caption'
      caption.textContent = [clip.familyName, clip.city].filter(Boolean).join(' - ')
      tile.append(caption)
    }
    if (index === highlightIndex) {
      tile.classList.add('is-your-clip')
      const shine = document.createElement('p')
      shine.className = 'shine-label'
      shine.textContent = 'IT’S YOUR TURN TO SHINE!'
      tile.append(shine)
    }
    tile.progressFill = progressFill
    tile.video = null
    rail.append(tile)
    return tile
  })
  const transitionDuration = 1000
  const transitionLead = 1.25
  const playbackTimeout = 8000
  const opening = document.getElementById('opening')
  const backingTrack = document.getElementById('backing-track')
  const openingTeaser = document.querySelector('.opening-teaser')
  const teaserFallback = document.querySelector('.opening-teaser-fallback')
  const poemLines = [...opening.querySelectorAll('.poem-line')]
  const endingPoem = document.querySelector('.ending-poem')
  const endingInvite = document.getElementById('ending-invite')
  const endingStatus = document.getElementById('ending-status')
  const startButton = document.getElementById('start-chain')
  const playbackAction = document.getElementById('playback-action')
  const narrowViewport = window.matchMedia('(max-aspect-ratio: 3/4)')
  let sequenceIndex = 0
  let transitioning = false
  let mobileVideo = null
  let endingPromptShown = false

  function useGifFallback() {
    if (opening.hidden || opening.classList.contains('is-dismissed')) return
    opening.classList.add('has-gif')
    if (!teaserFallback.src) teaserFallback.src = teaserFallback.dataset.src
  }
  openingTeaser.addEventListener('playing', () => opening.classList.remove('has-gif'))
  openingTeaser.addEventListener('error', useGifFallback)
  openingTeaser.play().catch(useGifFallback)
  window.setTimeout(() => {
    if (openingTeaser.paused || openingTeaser.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) useGifFallback()
  }, 1800)

  poemLines.forEach((line, index) => {
    window.setTimeout(() => line.classList.add('is-visible'), 500 + index * 1500)
  })
  window.setTimeout(() => {
    startButton.disabled = false
    startButton.classList.add('is-visible')
  }, 500 + (poemLines.length - 1) * 1500 + 2200)

  function positionRail(animate = false) {
    for (const [index, tile] of tiles.entries()) {
      tile.classList.toggle('is-current', sequenceIndex === index)
    }
    const tileWidth = tiles[sequenceIndex].getBoundingClientRect().width
    rail.style.transition = animate ? `transform ${transitionDuration}ms cubic-bezier(.2,.72,.2,1)` : 'none'
    const offset = (stage.clientWidth - tileWidth) / 2 - sequenceIndex * tileWidth
    rail.style.transform = `translate3d(${offset}px,0,0)`
  }
  function loadClip(clipIndex) {
    const tile = tiles[clipIndex]
    if (tile.video) return tile.video
    const video = document.createElement('video')
    video.pause()
    video.muted = false
    video.defaultMuted = false
    video.volume = 0.25 * (clips[clipIndex].audioGain ?? 1)
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('aria-hidden', 'true')
    video.src = asset(clips[clipIndex].src)
    if (clipIndex === highlightIndex) {
      video.addEventListener('loadedmetadata', () => {
        if (video.videoWidth && video.videoHeight) {
          tile.style.setProperty('--highlight-media-ratio', String(video.videoWidth / video.videoHeight))
        }
      })
    }
    video.addEventListener('timeupdate', () => {
      const fraction = video.duration > 0 ? video.currentTime / video.duration : 0
      tile.progressFill.style.setProperty('--progress', String(Math.max(0, Math.min(1, fraction))))
    })
    video.addEventListener('playing', () => tile.classList.add('has-playback'))
    video.addEventListener('ended', () => {
      tile.progressFill.style.setProperty('--progress', '1')
      tile.classList.remove('has-playback')
    })
    video.addEventListener('pause', () => tile.classList.remove('has-playback'))
    tile.video = video
    tile.append(video)
    return video
  }
  function unloadClip(clipIndex) {
    const tile = tiles[clipIndex]
    if (!tile.video) return
    tile.video.pause()
    tile.classList.remove('has-playback')
    tile.video.removeAttribute('src')
    tile.video.load()
    tile.video.remove()
    tile.video = null
  }
  function freezeLastFrame(clipIndex) {
    const tile = tiles[clipIndex]
    const video = tile.video
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale))
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    tile.querySelector('img').src = canvas.toDataURL('image/jpeg', 0.88)
  }
  function playWithTimeout(video) {
    let timeout
    const deadline = new Promise((_, reject) => {
      timeout = window.setTimeout(() => {
        video.pause()
        reject(new Error('Playback did not start in time'))
      }, playbackTimeout)
    })
    return Promise.race([video.play(), deadline]).finally(() => window.clearTimeout(timeout))
  }

  async function playClip(video) {
    if (video.error) video.load()
    video.muted = false
    try {
      await playWithTimeout(video)
    } catch (error) {
      if (error.name !== 'NotAllowedError') throw error
      video.muted = true
      await playWithTimeout(video)
    }
  }

  function showPlaybackAction(label, onClick) {
    playbackAction.textContent = label
    playbackAction.onclick = () => {
      clearPlaybackAction()
      onClick()
    }
    playbackAction.hidden = false
  }

  function clearPlaybackAction() {
    playbackAction.hidden = true
    playbackAction.onclick = null
  }

  function offerSound(video) {
    if (!video.muted || video !== (mobileVideo ?? tiles[sequenceIndex].video)) return
    showPlaybackAction('Sound On!', () => {
      video.muted = false
      video.play().catch(() => {
        video.muted = true
        video.play().then(() => offerSound(video)).catch(() => offerPlaybackRetry(video))
      })
    })
  }

  function offerPlaybackRetry(video) {
    if (video !== (mobileVideo ?? tiles[sequenceIndex].video)) return
    showPlaybackAction('Tap to play', () => {
      playClip(video).then(() => offerSound(video)).catch(() => offerPlaybackRetry(video))
    })
  }

  function watchCurrentClip(video) {
    if (sequenceIndex === clips.length - 1) {
      watchEnding(video)
      return
    }
    const advance = () => {
      if (tiles[sequenceIndex].video === video) startTransition()
    }
    video.addEventListener('timeupdate', () => {
      if (video.duration - video.currentTime <= transitionLead) advance()
    })
    video.addEventListener('ended', advance, { once: true })
  }

  function showEndingPoem() {
    if (endingPoem.classList.contains('is-visible')) return
    endingPoem.classList.add('is-visible')
    endingPoem.querySelectorAll('.poem-line').forEach(line => line.classList.add('is-visible'))
  }

  async function showEndingInvite() {
    if (endingPromptShown) return
    endingPromptShown = true
    const inviteUrl = __PAGES_BUILD__
      ? new URL(asset('instructions/'), window.location.origin).href
      : 'https://daveseidman.github.io/steal-my-sunshine/instructions/'
    const subject = 'Can you help us pass the sunshine?'
    const body = [
      'We’d love to add you to our holiday card!',
      `See how to join: ${inviteUrl}`,
      'Take one photo with everyone’s face in view, then reply with the photo. We’ll turn you into clay characters in the card.',
    ].join('\n\n')
    endingInvite.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    endingInvite.hidden = false
    if (!skipToken) return
    try {
      const response = await stagingRequest('participation', skipToken, { cache: 'no-store' })
      if (!response.ok) return
      const { state } = await response.json()
      if (state === 'eligible') {
        const recordingUrl = new URL(inviteUrl)
        const email = readInvitationEmail(location.search)
        if (email) recordingUrl.searchParams.set('email', email)
        if (skipToken.length === 7) recordingUrl.searchParams.set('i', skipToken)
        else recordingUrl.hash = new URLSearchParams({ pilot: skipToken }).toString()
        endingInvite.href = recordingUrl.href
        endingInvite.textContent = 'Add your photo to the card'
      } else if (state === 'processing' || state === 'review') {
        endingInvite.hidden = true
        endingStatus.textContent = state === 'processing'
          ? 'We’re still turning your photo into a clip. Come back a little later!'
          : 'Your clip is waiting for review. Come back a little later!'
        endingStatus.hidden = false
      }
    } catch {
      // Keep the share action available if the status check fails.
    }
  }

  function watchEnding(video) {
    const endingLoop = document.createElement('video')
    endingLoop.muted = true
    endingLoop.defaultMuted = true
    endingLoop.playsInline = true
    endingLoop.loop = true
    endingLoop.preload = 'auto'
    endingLoop.src = asset(endingLoopSource)
    video.after(endingLoop)

    video.addEventListener('timeupdate', () => {
      if (video.duration - video.currentTime <= 4.5) showEndingPoem()
    })
    video.addEventListener('ended', () => {
      showEndingPoem()
      showEndingInvite()
      endingLoop.play().then(() => endingLoop.classList.add('is-playing')).catch(() => {
        // Keep the finished clip's last frame if muted playback is blocked.
      })
    }, { once: true })
  }

  function preloadNext() {
    const nextIndex = sequenceIndex + 1
    if (nextIndex >= clips.length) return
    loadClip(nextIndex)
    tiles[nextIndex].classList.add('is-upcoming')
  }

  function createMobileRelay() {
    const video = document.createElement('video')
    video.className = 'mobile-relay-video'
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('aria-hidden', 'true')
    video.src = asset(mobileRelaySource)
    rail.append(video)
    tiles[1]?.classList.add('is-upcoming')

    const clipEnds = []
    let closingStart = 0
    for (const clip of clips) {
      closingStart += clip.duration
      clipEnds.push(closingStart)
    }

    function syncMobileFrame(time) {
      const nextIndex = clipEnds.findIndex(end => time < end)
      const index = nextIndex === -1 ? clips.length - 1 : nextIndex

      if (index !== sequenceIndex) {
        const previous = tiles[sequenceIndex]
        previous.querySelector('img').src = asset(`test-videos/mobile-relay/last-${sequenceIndex}.jpg`)
        previous.classList.remove('has-playback')
        previous.classList.add('is-past')
        sequenceIndex = index
        video.style.setProperty('--clip-index', String(index))
        tiles[index].classList.remove('is-upcoming')
        tiles[index + 1]?.classList.add('is-upcoming')
        positionRail(true)
      }

      const tile = tiles[index]
      const clipStart = clipEnds[index - 1] ?? 0
      const fraction = Math.min(1, Math.max(0, (time - clipStart) / clips[index].duration))
      tile.progressFill.style.setProperty('--progress', String(fraction))
      tile.classList.toggle('has-playback', !video.paused && time < closingStart)

      if (time >= closingStart - 4.5) showEndingPoem()
      if (time >= closingStart) showEndingInvite()
      if (!video.seeking && time >= video.duration - .085) rewindClosing()
    }

    function rewindClosing() {
      video.muted = true
      video.currentTime = closingStart
    }

    if ('requestVideoFrameCallback' in video) {
      const watchFrame = (_, frame) => {
        syncMobileFrame(frame.mediaTime)
        video.requestVideoFrameCallback(watchFrame)
      }
      video.requestVideoFrameCallback(watchFrame)
    } else {
      video.addEventListener('timeupdate', () => syncMobileFrame(video.currentTime))
    }
    video.addEventListener('pause', () => tiles[sequenceIndex].classList.remove('has-playback'))
    video.addEventListener('ended', () => {
      showEndingInvite()
      rewindClosing()
      video.play().catch(() => {})
    })
    return video
  }

  async function startTransition() {
    if (transitioning) return
    const nextIndex = sequenceIndex + 1
    if (nextIndex >= clips.length) return
    transitioning = true
    const oldIndex = sequenceIndex
    const oldVideo = tiles[oldIndex].video
    const nextVideo = loadClip(nextIndex)
    // Safari may defer loading a preloaded clip until play() is called.
    try {
      await playClip(nextVideo)
    } catch {
      window.setTimeout(() => {
        transitioning = false
        startTransition()
      }, 1200)
      return
    }
    clearPlaybackAction()
    tiles[nextIndex].classList.remove('is-upcoming')
    nextVideo.classList.add('is-playing')
    sequenceIndex = nextIndex
    watchCurrentClip(nextVideo)
    tiles[oldIndex].classList.add('is-past')
    positionRail(true)
    offerSound(nextVideo)
    window.setTimeout(() => {
      if (oldVideo) {
        freezeLastFrame(oldIndex)
        oldVideo.classList.remove('is-playing')
        unloadClip(oldIndex)
      }
      transitioning = false
      preloadNext()
    }, Math.max(transitionDuration + 40, transitionLead * 1000 + 80))
  }

  if (hasMobileRail && (narrowViewport.matches || matchMedia('(hover: none) and (pointer: coarse)').matches)) {
    mobileVideo = createMobileRelay()
  }
  const firstVideo = mobileVideo ?? loadClip(sequenceIndex)
  if (!mobileVideo) preloadNext()
  positionRail(false)

  if (!mobileVideo) backingTrack.src = asset(relayMusicSource)

  function syncOpeningMusic() {
    const sync = new AbortController()
    const { signal } = sync
    const onVideo = (event, handler) => firstVideo.addEventListener(event, handler, { signal })

    function stopSync() {
      sync.abort()
      backingTrack.playbackRate = 1
    }

    function alignMusic() {
      if (firstVideo.currentTime >= clips[0].duration || firstVideo.ended) {
        stopSync()
        return
      }
      if (backingTrack.readyState < HTMLMediaElement.HAVE_METADATA || backingTrack.seeking) return
      const drift = backingTrack.currentTime - firstVideo.currentTime
      if (Math.abs(drift) > .08) {
        backingTrack.currentTime = firstVideo.currentTime
        backingTrack.playbackRate = 1
      } else {
        backingTrack.playbackRate = 1 - Math.max(-.05, Math.min(.05, drift * 2))
      }
    }

    onVideo('waiting', () => backingTrack.pause())
    onVideo('playing', () => {
      alignMusic()
      if (backingTrack.paused) backingTrack.play().catch(() => {})
    })
    onVideo('ended', stopSync)
    backingTrack.addEventListener('playing', alignMusic, { signal })
    if ('requestVideoFrameCallback' in firstVideo) {
      const followFrame = () => {
        if (signal.aborted) return
        alignMusic()
        if (!signal.aborted) firstVideo.requestVideoFrameCallback(followFrame)
      }
      firstVideo.requestVideoFrameCallback(followFrame)
    } else {
      onVideo('timeupdate', alignMusic)
    }

    backingTrack.play().catch(() => {})
    return () => {
      stopSync()
      backingTrack.pause()
      if (backingTrack.readyState >= HTMLMediaElement.HAVE_METADATA) backingTrack.currentTime = 0
    }
  }
  if (!mobileVideo) watchCurrentClip(firstVideo)
  const startLabel = startButton.textContent
  startButton.addEventListener('click', async () => {
    startButton.disabled = true
    startButton.textContent = 'STARTING…'
    openingTeaser.pause()
    const resetMusic = mobileVideo ? null : syncOpeningMusic()
    try {
      await playClip(firstVideo)
    } catch {
      resetMusic?.()
      startButton.textContent = startLabel
      startButton.disabled = false
      return
    }
    firstVideo.classList.add('is-playing')
    onWatch?.()
    opening.classList.add('is-dismissed')
    window.setTimeout(() => { opening.hidden = true }, 340)
    offerSound(firstVideo)
  })

  const resizeObserver = new ResizeObserver(() => positionRail(false))
  resizeObserver.observe(stage)
  resizeObserver.observe(tiles[0])
}
