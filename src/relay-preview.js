import { clips as sampleClips, endingLoopSource, relayMusicSource } from './relay-timeline.mjs'
import { sampleRevealHash, sampleRevealClipIndex } from './reveal-sample.ts'
import { recordStagingEvent, stagingRequest, stagingToken } from './staging-link.ts'
import { readInvitationEmail } from './invitation-link.ts'

const asset = path => path.startsWith('/') || path.startsWith('https://') ? path : import.meta.env.BASE_URL + path
const householdSlug = /\/user\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(location.pathname)?.[1]
const localWatch = !__PAGES_BUILD__ && /^\/watch\/?$/.test(location.pathname)
const isReveal = localWatch || Boolean(householdSlug) || /\/final\/?$/.test(location.pathname)
const params = new URLSearchParams(location.search)
const hash = params.get('hash')
const watchOnly = !hash && (localWatch || params.get('watch') === '1')

function showMissingReveal() {
  document.getElementById('stage').hidden = true
  document.getElementById('opening').hidden = true
  document.querySelector('.opening-teaser').pause()
  document.getElementById('reveal-message').hidden = false
}

async function openRelay() {
  const delivery = stagingToken('delivery')
  const skip = stagingToken('skip')
  const preview = stagingToken('preview')
  const token = preview || delivery || skip
  if (householdSlug && !token && stagingToken('pilot')) {
    location.replace(asset('instructions/') + location.search + location.hash)
    return
  }
  if (isReveal && token) {
    try {
      const mode = preview ? 'preview' : delivery ? 'delivery' : 'guest'
      const request = new URLSearchParams({ mode })
      if (householdSlug && !preview) request.set('slug', householdSlug)
      const response = await stagingRequest(`reveal?${request}`, token)
      if (response.ok) {
        const manifest = await response.json()
        const clips = [...sampleClips.slice(0,-1), ...manifest.clips, sampleClips.at(-1)]
        initializeRelay(clips.findIndex(clip => clip.id === manifest.highlightId), clips,
          preview ? undefined : () => recordStagingEvent(token, 'watched', mode === 'guest'), mode === 'guest' ? skip : null)
        return
      }
    } catch {
      // Use the existing unavailable-link screen while staging is unreachable.
    }
    showMissingReveal()
    return
  }
  if (isReveal && watchOnly && !__PAGES_BUILD__) {
    try {
      const response = await fetch('/api/local-relay?watch=1')
      if (response.ok) {
        const manifest = await response.json()
        initializeRelay(undefined, [sampleClips[0], ...manifest.clips, sampleClips.at(-1)])
        return
      }
    } catch {
      // Fall back to the sample card if the local queue is unavailable.
    }
  }
  if (!isReveal || watchOnly || hash === sampleRevealHash) {
    initializeRelay(isReveal && hash === sampleRevealHash ? sampleRevealClipIndex : undefined, sampleClips)
    return
  }
  if (import.meta.env.BASE_URL === '/' && /^sun-[0-9a-f]{48}$/.test(hash ?? '')) {
    try {
      const response = await fetch('/api/local-relay?' + new URLSearchParams({ hash }))
      if (response.ok) {
        const manifest = await response.json()
        const clips = [sampleClips[0], ...manifest.clips, sampleClips.at(-1)]
        initializeRelay(clips.findIndex(clip => clip.id === manifest.highlightId), clips)
        return
      }
    } catch {
      // The test relay may be unavailable after a dev server restart.
    }
  }
  showMissingReveal()
}

void openRelay()

function initializeRelay(highlightIndex, clips, onWatch, skipToken) {
  console.info(`[Sunshine relay] ${clips.length} clips in the chain`)
  const rail = document.getElementById('rail')
  const scrollport = rail.parentElement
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
    if (clip.poem) {
      const verse = document.createElement('p')
      verse.className = 'family-poem'
      verse.textContent = clip.poem
      tile.append(verse)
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
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const playbackTimeout = 8000
  const opening = document.getElementById('opening')
  const backingTrack = document.getElementById('backing-track')
  const openingTeaser = document.querySelector('.opening-teaser')
  const teaserFallback = document.querySelector('.opening-teaser-fallback')
  const poemLines = [...opening.querySelectorAll('.poem-line')]
  const endingPoem = document.querySelector('.ending-poem')
  const endingInvite = document.getElementById('ending-invite')
  const endingStatus = document.getElementById('ending-status')
  const shareLabel = endingInvite.textContent
  const startButton = document.getElementById('start-chain')
  const playbackAction = document.getElementById('playback-action')
  const jump = document.getElementById('jump-me')
  let sequenceIndex = 0
  let lastLoggedClip = -1
  let started = false
  let scrolling = false
  let scrollTimer
  let scrollFrame
  let playbackWatch
  let stopOpeningMusicSync
  let tileWidth = 0
  let litTiles = new Set()
  const poemMeasure = document.createElement('canvas').getContext('2d')

  function fitFamilyPoems() {
    if (!poemMeasure) return
    for (const tile of tiles) {
      const verse = tile.querySelector('.family-poem')
      if (!verse || verse.clientWidth < 1) continue
      verse.style.removeProperty('font-size')
      const style = getComputedStyle(verse)
      const baseSize = Number.parseFloat(style.fontSize)
      poemMeasure.font = style.font
      const longestLine = Math.max(...verse.textContent.split('\n').map(line => poemMeasure.measureText(line).width))
      const scale = longestLine > 0 ? Math.min(1, verse.clientWidth / (longestLine * 1.025)) : 1
      if (scale < 1) verse.style.fontSize = `${baseSize * scale}px`
    }
  }
  void document.fonts.load('16px "Story Script"').then(fitFamilyPoems)

  function updateJump() {
    jump.hidden = !started || !tiles[highlightIndex] || sequenceIndex === highlightIndex
  }

  jump.addEventListener('click', () => {
    if (jump.hidden) return
    scrollport.scrollTo({ left: highlightIndex * tileWidth, behavior: reducedMotion ? 'instant' : 'smooth' })
  })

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

  function updateTileAppearance() {
    if (!tileWidth) return
    const position = scrollport.scrollLeft / tileWidth
    const neighbors = new Set([Math.floor(position), Math.ceil(position)])
    for (const index of litTiles) {
      if (neighbors.has(index)) continue
      tiles[index]?.style.removeProperty('--tile-shade')
      tiles[index]?.style.removeProperty('--tile-blur')
    }
    for (const index of neighbors) {
      const distance = Math.min(1, Math.abs(position - index))
      const effect = .5 * (1 - (1 - distance) ** 2)
      tiles[index]?.style.setProperty('--tile-shade', String(effect))
      tiles[index]?.style.setProperty('--tile-blur', `${effect}dvh`)
    }
    litTiles = neighbors
  }

  function measureRail() {
    fitFamilyPoems()
    const width = tiles[0].getBoundingClientRect().width
    if (Math.abs(width - tileWidth) < .01) return
    tileWidth = width
    scrollport.scrollTo({ left: sequenceIndex * tileWidth, behavior: 'instant' })
    updateTileAppearance()
  }

  function clipDuration(video, index) {
    return Number.isFinite(video.duration) && video.duration > 0 ? video.duration : clips[index].duration
  }

  function logCurrentClip(index) {
    if (!started || index !== sequenceIndex || index === lastLoggedClip) return
    lastLoggedClip = index
    const label = clips[index].familyName ?? (index === clips.length - 1 ? 'Coconut’s ending' : '')
    console.info(`[Sunshine relay] Playing clip ${index + 1} of ${clips.length}${label ? ` — ${label}` : ''}`)
  }

  function loadClip(clipIndex) {
    const tile = tiles[clipIndex]
    if (tile.video) return tile.video
    const video = document.createElement('video')
    video.defaultMuted = clips[clipIndex].audioGain === 0
    video.muted = video.defaultMuted
    video.volume = 0.25 * (clips[clipIndex].audioGain ?? 1)
    video.playsInline = true
    video.preload = 'auto'
    video.setAttribute('aria-hidden', 'true')
    if (clips[clipIndex].src.startsWith('https://steal-my-sunshine-uploads.onrender.com/')) video.crossOrigin = 'anonymous'
    video.src = asset(clips[clipIndex].src)
    if (clipIndex === highlightIndex) {
      video.addEventListener('loadedmetadata', () => {
        if (video.videoWidth && video.videoHeight) {
          tile.style.setProperty('--highlight-media-ratio', String(video.videoWidth / video.videoHeight))
        }
      })
    }
    video.addEventListener('timeupdate', () => {
      const length = clipDuration(video, clipIndex)
      const fraction = length > 0 ? video.currentTime / length : 0
      tile.progressFill.style.setProperty('--progress', String(Math.max(0, Math.min(1, fraction))))
    })
    video.addEventListener('playing', () => {
      tile.classList.add('has-playback')
      if (scrolling) video.pause()
      else logCurrentClip(clipIndex)
    })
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
    video.muted = video.defaultMuted
    try {
      await playWithTimeout(video)
    } catch (error) {
      if (error.name !== 'NotAllowedError') throw error
      video.muted = true
      await playWithTimeout(video)
    }
  }

  function revealFirstVideoFrame(video) {
    if (video.classList.contains('is-playing')) return Promise.resolve()
    return new Promise(resolve => {
      let revealed = false
      const show = () => {
        if (revealed) return
        revealed = true
        window.clearTimeout(fallback)
        video.classList.add('is-playing')
        resolve()
      }
      const fallback = window.setTimeout(show, 750)
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(show)
      else if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) requestAnimationFrame(() => requestAnimationFrame(show))
      else video.addEventListener('loadeddata', () => requestAnimationFrame(() => requestAnimationFrame(show)), { once: true })
    })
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
    if (!video.muted || video.defaultMuted || video !== tiles[sequenceIndex].video) return
    showPlaybackAction('Sound On!', () => {
      video.muted = false
      video.play().catch(() => {
        video.muted = true
        video.play().then(() => offerSound(video)).catch(() => offerPlaybackRetry(video))
      })
    })
  }

  function offerPlaybackRetry(video) {
    if (video !== tiles[sequenceIndex].video) return
    showPlaybackAction('Tap to play', () => {
      playClip(video).then(() => revealFirstVideoFrame(video)).then(() => offerSound(video)).catch(() => offerPlaybackRetry(video))
    })
  }

  function watchCurrentClip(video, index) {
    playbackWatch?.abort()
    playbackWatch = new AbortController()
    const { signal } = playbackWatch
    if (index === clips.length - 1) {
      watchEnding(video, signal)
      return
    }

    video.addEventListener('ended', () => {
      if (sequenceIndex === index && !scrolling) {
        if (index === 0) stage.classList.remove('is-intro-locked')
        scrollport.scrollTo({ left: (index + 1) * tileWidth, behavior: reducedMotion ? 'instant' : 'smooth' })
      }
    }, { once: true, signal })
  }

  function showEndingPoem() {
    if (endingPoem.classList.contains('is-visible')) return
    endingPoem.classList.add('is-visible')
    endingPoem.querySelectorAll('.poem-line').forEach(line => line.classList.add('is-visible'))
  }

  async function showEndingInvite(signal) {
    const inviteUrl = __PAGES_BUILD__
      ? new URL(asset('instructions/'), window.location.origin).href
      : 'https://daveseidman.github.io/steal-my-sunshine/instructions/'
    const subject = 'Can you help us pass the sunshine?'
    const text = [
      'We’re sending some sunshine home from Florida, and we’d love your help!',
      'Send us one photo with everyone’s face in view, and we’ll turn you into clay characters in the card.',
    ].join('\n\n')
    const body = `${text}\n\n${inviteUrl}`
    const mailLink = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
    endingInvite.href = mailLink
    endingInvite.textContent = shareLabel
    endingInvite.onclick = async event => {
      if (!navigator.share && !navigator.clipboard?.writeText) return
      event.preventDefault()
      if (navigator.share) {
        try {
          await navigator.share({ title: subject, text, url: inviteUrl })
          return
        } catch (error) {
          if (error.name === 'AbortError' || signal.aborted) return
        }
      }
      try {
        await navigator.clipboard.writeText(body)
        if (!signal.aborted && endingInvite.href === mailLink) {
          endingInvite.textContent = 'INVITE COPIED'
          window.setTimeout(() => {
            if (!signal.aborted && endingInvite.href === mailLink) endingInvite.textContent = shareLabel
          }, 2400)
        }
      } catch {
        if (!signal.aborted) window.location.href = mailLink
      }
    }
    endingInvite.hidden = false
    if (!skipToken) return
    try {
      const response = await stagingRequest('participation', skipToken, { cache: 'no-store' })
      if (!response.ok) return
      const { state } = await response.json()
      if (signal.aborted) return
      if (state === 'eligible') {
        const recordingUrl = new URL(inviteUrl)
        const email = readInvitationEmail(location.search)
        if (email) recordingUrl.searchParams.set('email', email)
        if (skipToken.length === 7) recordingUrl.searchParams.set('i', skipToken)
        else recordingUrl.hash = new URLSearchParams({ pilot: skipToken }).toString()
        endingInvite.href = recordingUrl.href
        endingInvite.onclick = null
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

  function watchEnding(video, signal) {
    const endingLoop = document.createElement('video')
    endingLoop.muted = true
    endingLoop.defaultMuted = true
    endingLoop.playsInline = true
    endingLoop.loop = true
    endingLoop.preload = 'auto'
    endingLoop.src = asset(endingLoopSource)
    video.after(endingLoop)

    video.addEventListener('timeupdate', () => {
      if (clipDuration(video, clips.length - 1) - video.currentTime <= 4.5) showEndingPoem()
    }, { signal })
    video.addEventListener('ended', () => {
      showEndingPoem()
      void showEndingInvite(signal)
      endingLoop.play().then(() => revealFirstVideoFrame(endingLoop)).catch(() => {
        // Keep the finished clip's last frame if muted playback is blocked.
      })
    }, { once: true, signal })
    signal.addEventListener('abort', () => {
      endingLoop.pause()
      endingLoop.removeAttribute('src')
      endingLoop.load()
      endingLoop.remove()
      endingPoem.classList.remove('is-visible')
      endingPoem.querySelectorAll('.poem-line').forEach(line => line.classList.remove('is-visible'))
      endingInvite.onclick = null
      endingInvite.hidden = endingStatus.hidden = true
    }, { once: true })
  }

  function preload(index) {
    for (const tile of tiles) {
      const i = Number(tile.dataset.index)
      if (tile.video && i !== index && i !== index + 1) unloadClip(i)
    }
    if (tiles[index + 1]) loadClip(index + 1)
  }

  function resumeClip(video) {
    void playClip(video).then(() => revealFirstVideoFrame(video)).then(() => {
      if (scrolling || video !== tiles[sequenceIndex].video) video.pause()
      else offerSound(video)
    }).catch(() => {
      if (!scrolling) offerPlaybackRetry(video)
    })
  }

  function settleScroll() {
    if (!started || !scrolling || !tileWidth) return
    const index = Math.max(0, Math.min(tiles.length - 1, Math.round(scrollport.scrollLeft / tileWidth)))
    if (Math.abs(scrollport.scrollLeft - index * tileWidth) > 3) return
    window.clearTimeout(scrollTimer)
    scrolling = false
    stage.classList.remove('is-scrolling')
    const from = sequenceIndex
    if (index !== from) {
      playbackWatch?.abort()
      tiles[from].classList.remove('is-current')
      unloadClip(from)
      sequenceIndex = index
      updateJump()
      lastLoggedClip = -1
      tiles[index].classList.add('is-current')
      const video = loadClip(index)
      watchCurrentClip(video, index)
      preload(index)
      resumeClip(video)
    } else {
      const video = tiles[index].video
      if (!video.ended) resumeClip(video)
      else if (index === clips.length - 1) void tiles[index].querySelector('video[loop]')?.play().catch(() => {})
      else scrollport.scrollTo({ left: (index + 1) * tileWidth, behavior: reducedMotion ? 'instant' : 'smooth' })
    }
    updateTileAppearance()
  }

  scrollport.addEventListener('scroll', () => {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(() => {
      scrollFrame = undefined
      updateTileAppearance()
    })
    if (!started) return
    if (!scrolling) {
      scrolling = true
      stage.classList.add('is-scrolling')
      stopOpeningMusicSync?.()
      clearPlaybackAction()
      for (const video of rail.querySelectorAll('video')) video.pause()
    }
    window.clearTimeout(scrollTimer)
    scrollTimer = window.setTimeout(settleScroll, 180)
  }, { passive: true })
  scrollport.addEventListener('scrollend', settleScroll)
  const firstVideo = loadClip(sequenceIndex)
  preload(sequenceIndex)
  tiles[0].classList.add('is-current')
  measureRail()
  backingTrack.src = asset(relayMusicSource)

  function syncOpeningMusic() {
    const sync = new AbortController()
    const { signal } = sync
    const onVideo = (event, handler) => firstVideo.addEventListener(event, handler, { signal })

    function stopSync() {
      sync.abort()
      backingTrack.playbackRate = 1
      stopOpeningMusicSync = undefined
    }

    function alignMusic() {
      if (firstVideo.currentTime >= clipDuration(firstVideo, 0) || firstVideo.ended) {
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

    stopOpeningMusicSync = stopSync
    backingTrack.play().catch(() => {})
    return () => {
      stopSync()
      backingTrack.pause()
      if (backingTrack.readyState >= HTMLMediaElement.HAVE_METADATA) backingTrack.currentTime = 0
    }
  }
  watchCurrentClip(firstVideo, 0)
  startButton.addEventListener('click', async () => {
    startButton.disabled = true
    openingTeaser.pause()
    const resetMusic = syncOpeningMusic()
    try {
      await playClip(firstVideo)
      await revealFirstVideoFrame(firstVideo)
    } catch {
      resetMusic()
      startButton.disabled = false
      return
    }
    firstVideo.classList.add('is-playing')
    started = true
    stage.classList.add('is-started', 'is-intro-locked')
    scrollport.inert = false
    updateJump()
    logCurrentClip(0)
    onWatch?.()
    opening.classList.add('is-dismissed')
    window.setTimeout(() => { opening.hidden = true }, 340)
    offerSound(firstVideo)
  })

  const resizeObserver = new ResizeObserver(measureRail)
  resizeObserver.observe(stage)
  resizeObserver.observe(tiles[0])
}
