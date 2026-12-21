const countdownSeconds = 3
const catchSeconds = 2
const handoffSeconds = 10
const recordingSeconds = handoffSeconds + 2
const catchCue = '← catch the sun from here'
const passCue = 'hot potato that sun!'
const tossCue = 'toss it that way! →'

export function setupRecording() {
  const panel = document.querySelector<HTMLElement>('#camera-setup')!
  const view = document.querySelector<HTMLElement>('#camera-view')!
  const preview = document.querySelector<HTMLVideoElement>('#camera-preview')!
  const review = document.querySelector<HTMLVideoElement>('#recording-preview')!
  const check = document.querySelector<HTMLButtonElement>('#check-camera')!
  const ready = document.querySelector<HTMLButtonElement>('#start-recording')!
  const stop = document.querySelector<HTMLButtonElement>('#stop-recording')!
  const retake = document.querySelector<HTMLButtonElement>('#retake')!
  const reviewActions = document.querySelector<HTMLElement>('#review-actions')!
  const save = document.querySelector<HTMLAnchorElement>('#save-recording')!
  const music = document.querySelector<HTMLAudioElement>('#recording-music')!
  const countdown = document.querySelector<HTMLElement>('#camera-countdown')!
  const timer = document.querySelector<HTMLElement>('#recording-timer')!
  const cue = document.querySelector<HTMLElement>('#handoff-cue')!
  const status = document.querySelector<HTMLElement>('#camera-status')!

  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  let interval: number | undefined
  let recordingUrl: string | undefined
  let request = 0

  function releaseCamera() {
    stream?.getTracks().forEach(track => track.stop())
    stream = undefined
    preview.srcObject = null
  }

  function stopMusicAndTimer() {
    window.clearInterval(interval)
    music.pause()
    if (music.readyState > HTMLMediaElement.HAVE_NOTHING) music.currentTime = 0
    countdown.hidden = timer.hidden = cue.hidden = true
  }

  function clearTake() {
    if (recordingUrl) {
      review.pause()
      review.removeAttribute('src')
      review.load()
      save.removeAttribute('href')
      URL.revokeObjectURL(recordingUrl)
      recordingUrl = undefined
    }
    review.hidden = reviewActions.hidden = true
  }

  function reset() {
    request++
    const activeRecorder = recorder
    recorder = undefined
    if (activeRecorder?.state === 'recording') activeRecorder.stop()
    stopMusicAndTimer()
    releaseCamera()
    clearTake()
    panel.removeAttribute('data-phase')
    preview.hidden = false
    view.hidden = ready.hidden = stop.hidden = true
    check.hidden = check.disabled = false
    status.textContent = 'Check your framing before you record.'
  }

  function showError(message: string) {
    reset()
    status.textContent = message
    check.focus({ preventScroll: true })
  }

  function hasLiveCamera() {
    return stream?.getVideoTracks().some(track => track.readyState === 'live')
      && stream.getAudioTracks().some(track => track.readyState === 'live')
  }

  async function openCamera() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showError('Recording needs camera access in a supported browser over a secure connection.')
      return
    }
    const current = ++request
    if (!music.hasAttribute('src')) {
      music.preload = 'auto'
      music.src = music.dataset.src!
    }
    check.disabled = true
    try {
      if (!hasLiveCamera()) {
        releaseCamera()
        status.textContent = 'Opening your camera and microphone…'
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 }, frameRate: { ideal: 30, max: 30 } },
          audio: true,
        })
        if (current !== request) {
          camera.getTracks().forEach(track => track.stop())
          return
        }
        stream = camera
        preview.srcObject = camera
      }
      view.hidden = preview.hidden = false
      await preview.play()
      if (current !== request) return
      check.hidden = true
      ready.hidden = false
      status.textContent = 'Hold your phone upright. Leave space for the sunshine on both sides.'
      ready.focus({ preventScroll: true })
    } catch {
      if (current === request) showError('Couldn’t open the camera or microphone. Check your browser permissions and try again.')
    }
  }

  function finishRecording() {
    if (recorder?.state !== 'recording') return
    stopMusicAndTimer()
    stop.hidden = true
    status.textContent = 'Getting your video ready…'
    recorder.stop()
  }

  function startRecording() {
    if (!stream || !hasLiveCamera()) {
      showError('The camera disconnected. Open it again to record.')
      return
    }

    try {
      const activeRecorder = new MediaRecorder(stream, { videoBitsPerSecond: 2_500_000 })
      const chunks: Blob[] = []
      recorder = activeRecorder
      activeRecorder.ondataavailable = event => {
        if (event.data.size) chunks.push(event.data)
      }
      activeRecorder.onerror = () => {
        if (recorder === activeRecorder) showError('Recording stopped unexpectedly. Please try again.')
      }
      activeRecorder.onstop = () => {
        if (recorder !== activeRecorder) return
        recorder = undefined
        if (!chunks.length) {
          showError('No video was captured. Please try again.')
          return
        }
        stopMusicAndTimer()
        preview.pause()
        const recording = new Blob(chunks, { type: activeRecorder.mimeType || chunks[0].type })
        recordingUrl = URL.createObjectURL(recording)
        review.src = recordingUrl
        save.href = recordingUrl
        save.download = recording.type.includes('mp4') ? 'sunshine-handoff.mp4' : 'sunshine-handoff.webm'
        panel.dataset.phase = 'review'
        stop.hidden = preview.hidden = true
        review.hidden = reviewActions.hidden = false
        status.textContent = 'Watch your take, then save it or try again.'
        save.focus({ preventScroll: true })
      }
      activeRecorder.start()
    } catch {
      showError('Couldn’t start recording. Please try again.')
      return
    }

    panel.dataset.phase = 'recording'
    countdown.hidden = true
    timer.textContent = '00:00'
    timer.hidden = stop.hidden = false
    status.textContent = ''
    cue.hidden = false
    cue.textContent = catchCue
    stop.focus({ preventScroll: true })
    const startedAt = performance.now()
    interval = window.setInterval(() => {
      const elapsed = Math.floor((performance.now() - startedAt) / 1000)
      const seconds = Math.min(elapsed, recordingSeconds)
      timer.textContent = `00:${String(seconds).padStart(2, '0')}`
      const prompt = seconds < catchSeconds ? catchCue : seconds < handoffSeconds ? passCue : tossCue
      if (cue.textContent !== prompt) cue.textContent = prompt
      if (seconds >= recordingSeconds) finishRecording()
    }, 100)
  }

  function startCountdown() {
    if (!stream || ready.hidden) return
    panel.dataset.phase = 'countdown'
    ready.hidden = true
    status.textContent = ''
    countdown.textContent = String(countdownSeconds)
    countdown.hidden = false
    void music.play().catch(() => {
      if (panel.dataset.phase === 'countdown') status.textContent = 'Music is unavailable. The countdown will continue.'
    })

    const recordAt = performance.now() + countdownSeconds * 1000
    interval = window.setInterval(() => {
      const seconds = Math.ceil((recordAt - performance.now()) / 1000)
      if (seconds > 0) {
        if (countdown.textContent !== String(seconds)) countdown.textContent = String(seconds)
        return
      }
      window.clearInterval(interval)
      startRecording()
    }, 50)
  }

  check.addEventListener('click', openCamera)
  ready.addEventListener('click', startCountdown)
  stop.addEventListener('click', finishRecording)
  retake.addEventListener('click', () => {
    clearTake()
    panel.removeAttribute('data-phase')
    void openCamera()
  })
  window.addEventListener('pagehide', reset)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && panel.dataset.phase === 'recording') finishRecording()
    if (document.hidden && panel.dataset.phase === 'countdown') reset()
  })

  return { reset }
}
