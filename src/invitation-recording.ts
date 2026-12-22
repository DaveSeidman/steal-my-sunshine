import { readInvitationEmail } from './invitation-link'

const countdownSeconds = 3
const catchSeconds = 2
const handoffSeconds = 10
const minimumRecordingSeconds = 6
const recordingSeconds = handoffSeconds + 2
const catchCue = '← catch the sun from here'
const passCue = 'hot potato that sun!'
const tossCue = 'toss it that way! →'

function mirrorForRecording(preview: HTMLVideoElement, source: MediaStream) {
  const canvas = document.createElement('canvas')
  const viewAspect = preview.clientWidth / preview.clientHeight
  canvas.width = 2 * Math.floor(Math.min(preview.videoWidth, preview.videoHeight * viewAspect) / 2)
  canvas.height = 2 * Math.floor(Math.min(preview.videoHeight, preview.videoWidth / viewAspect) / 2)
  if (!canvas.width || !canvas.height) throw new Error('Camera frame unavailable.')
  const context = canvas.getContext('2d')!
  context.setTransform(-1, 0, 0, 1, canvas.width, 0)
  function draw() {
    const aspect = canvas.width / canvas.height
    const width = Math.min(preview.videoWidth, preview.videoHeight * aspect)
    const height = Math.min(preview.videoHeight, preview.videoWidth / aspect)
    if (width && height) {
      context.drawImage(preview, (preview.videoWidth - width) / 2, (preview.videoHeight - height) / 2,
        width, height, 0, 0, canvas.width, canvas.height)
    }
  }
  draw()
  const [track] = canvas.captureStream(30).getVideoTracks()
  const hasFrameCallback = typeof preview.requestVideoFrameCallback === 'function'
  let next: number
  function update() {
    draw()
    next = hasFrameCallback ? preview.requestVideoFrameCallback(update) : requestAnimationFrame(update)
  }
  update()
  return {
    stream: new MediaStream([track, ...source.getAudioTracks()]),
    stop() {
      if (hasFrameCallback) preview.cancelVideoFrameCallback(next)
      else cancelAnimationFrame(next)
      track.stop()
    },
  }
}

export function setupRecording() {
  const panel = document.querySelector<HTMLElement>('#camera-setup')!
  const heading = document.querySelector<HTMLElement>('#camera-heading')!
  const actions = document.querySelector<HTMLElement>('#camera-actions')!
  const thanks = document.querySelector<HTMLElement>('#camera-thanks')!
  const thanksTitle = document.querySelector<HTMLElement>('#thanks-title')!
  const thanksPreview = document.querySelector<HTMLElement>('#thanks-preview')!
  const deliveryStatus = document.querySelector<HTMLElement>('#delivery-preview-status')!
  const deliveryPreview = thanksPreview.querySelector<HTMLAnchorElement>('a')!
  const view = document.querySelector<HTMLElement>('#camera-view')!
  const preview = document.querySelector<HTMLVideoElement>('#camera-preview')!
  const review = document.querySelector<HTMLVideoElement>('#recording-preview')!
  const check = document.querySelector<HTMLButtonElement>('#check-camera')!
  const ready = document.querySelector<HTMLButtonElement>('#start-recording')!
  const stop = document.querySelector<HTMLButtonElement>('#stop-recording')!
  const retake = document.querySelector<HTMLButtonElement>('#retake')!
  const reviewActions = document.querySelector<HTMLFormElement>('#review-actions')!
  const pilotConsent = document.querySelector<HTMLLabelElement>('#pilot-consent')!
  const consentInput = pilotConsent.querySelector('input')!
  const submit = document.querySelector<HTMLButtonElement>('#submit-recording')!
  const music = document.querySelector<HTMLAudioElement>('#recording-music')!
  const countdown = document.querySelector<HTMLElement>('#camera-countdown')!
  const timer = document.querySelector<HTMLElement>('#recording-timer')!
  const cue = document.querySelector<HTMLElement>('#handoff-cue')!
  const status = document.querySelector<HTMLElement>('#camera-status')!
  const apiOrigin = import.meta.env.VITE_UPLOAD_API_ORIGIN?.trim()
  const pilotOrigin = import.meta.env.VITE_PILOT_API_ORIGIN?.trim()
  const pilotToken = new URLSearchParams(location.hash.slice(1)).get('pilot')
  const pilotUpload = Boolean(pilotOrigin && pilotToken && /^[A-Za-z0-9_-]{43}$/.test(pilotToken))
  pilotConsent.hidden = !pilotUpload
  consentInput.required = pilotUpload
  const uploadsAvailable = !import.meta.env.PROD || location.hostname !== 'daveseidman.github.io' || Boolean(apiOrigin)
  const replyEmail = readInvitationEmail(location.search)
  const query = new URLSearchParams(location.search)
  const localBackend = import.meta.env.BASE_URL === '/'
  const opencvSubmission = localBackend && query.get('processing') === 'opencv' && query.get('preview') !== '1'
  const previewSubmission = !pilotUpload && !opencvSubmission && (
    !uploadsAvailable || query.get('preview') === '1' || (localBackend && !replyEmail)
  )

  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  let stopMirror: (() => void) | undefined
  let interval: number | undefined
  let startedAt = 0
  let stoppedAfter = 0
  let recordingUrl: string | undefined
  let take: { video: Blob; id: string } | undefined
  let upload: AbortController | undefined
  let request = 0

  function releaseCamera() {
    stream?.getTracks().forEach(track => track.stop())
    stream = undefined
    preview.srcObject = null
  }

  function clearRecordingTimer() {
    window.clearInterval(interval)
    countdown.hidden = timer.hidden = cue.hidden = true
  }

  function clearTake() {
    upload?.abort()
    upload = undefined
    take = undefined
    consentInput.checked = false
    submit.disabled = retake.disabled = false
    submit.textContent = 'Submit'
    if (recordingUrl) {
      review.pause()
      review.removeAttribute('src')
      review.load()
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
    stopMirror?.()
    stopMirror = undefined
    clearRecordingTimer()
    music.pause()
    if (music.readyState > HTMLMediaElement.HAVE_NOTHING) music.currentTime = 0
    releaseCamera()
    clearTake()
    panel.removeAttribute('data-phase')
    panel.setAttribute('aria-labelledby', 'camera-title')
    heading.hidden = actions.hidden = preview.hidden = false
    thanks.hidden = true
    view.hidden = ready.hidden = stop.hidden = true
    check.hidden = false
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
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
      showError('Recording needs camera access in a supported browser over a secure connection.')
      return
    }
    const current = ++request
    if (!music.hasAttribute('src')) {
      music.preload = 'auto'
      music.src = music.dataset.src!
    }
    check.hidden = true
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
      ready.hidden = false
      status.textContent = 'Hold your phone upright. Leave space for the sunshine on both sides.'
      ready.focus({ preventScroll: true })
    } catch {
      if (current === request) showError('Couldn’t open the camera or microphone. Check your browser permissions and try again.')
    }
  }

  function finishRecording() {
    if (recorder?.state !== 'recording') return
    stoppedAfter = performance.now() - startedAt
    clearRecordingTimer()
    stop.hidden = true
    status.textContent = 'Getting your video ready…'
    recorder.stop()
  }

  function startRecording() {
    if (!stream || !hasLiveCamera()) {
      showError('The camera disconnected. Open it again to record.')
      return
    }

    panel.dataset.phase = 'recording'
    countdown.hidden = true
    timer.textContent = '00:00'
    timer.hidden = stop.hidden = false
    stop.disabled = true
    status.textContent = ''
    cue.hidden = false
    cue.textContent = catchCue

    try {
      const mirrored = mirrorForRecording(preview, stream)
      stopMirror = mirrored.stop
      const activeRecorder = new MediaRecorder(mirrored.stream, { videoBitsPerSecond: 2_500_000 })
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
        stopMirror?.()
        stopMirror = undefined
        if (stoppedAfter < minimumRecordingSeconds * 1000) {
          showError('The recording ended before six seconds. Please try again.')
          return
        }
        if (!chunks.length) {
          showError('No video was captured. Please try again.')
          return
        }
        clearRecordingTimer()
        preview.pause()
        const recording = new Blob(chunks, { type: activeRecorder.mimeType || chunks[0].type })
        take = { video: recording, id: crypto.randomUUID() }
        recordingUrl = URL.createObjectURL(recording)
        review.src = recordingUrl
        panel.dataset.phase = 'review'
        stop.hidden = preview.hidden = true
        review.hidden = reviewActions.hidden = false
        submit.disabled = !pilotUpload && !previewSubmission && !opencvSubmission && !replyEmail
        status.textContent = submit.disabled ? 'Open the personalized link from your invitation email to submit.' : ''
        const nextControl = submit.disabled ? retake : submit
        nextControl.focus({ preventScroll: true })
      }
      stoppedAfter = 0
      activeRecorder.start()
    } catch {
      showError('Couldn’t start recording. Please try again.')
      return
    }

    startedAt = performance.now()
    interval = window.setInterval(() => {
      const elapsed = Math.floor((performance.now() - startedAt) / 1000)
      const seconds = Math.min(elapsed, recordingSeconds)
      stop.disabled = seconds < minimumRecordingSeconds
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

  async function followLocalRender(url: string) {
    deliveryStatus.textContent = 'OpenCV is tracking your handoff. This is a local test.'
    deliveryPreview.hidden = true
    for (let i = 0; i < 180 && !thanks.hidden; i++) {
      try {
        const response = await fetch(url, { cache: 'no-store' })
        const job = await response.json()
        if (thanks.hidden) return
        if (job.status === 'ready') {
          deliveryStatus.textContent = 'Your OpenCV test clip is in the relay.'
          deliveryPreview.href = job.deliveryEmailUrl
          deliveryPreview.hidden = false
          return
        }
        if (job.status === 'failed' || !response.ok) {
          deliveryStatus.textContent = job.error || 'The local render could not be finished.'
          return
        }
      } catch {
        // The dev server may restart while the job is queued.
      }
      await new Promise(resolve => window.setTimeout(resolve, 1500))
    }
    if (!thanks.hidden) deliveryStatus.textContent = 'The render is taking longer than expected. Check the local admin page.'
  }

  function showThanks(statusUrl?: string) {
    releaseCamera()
    clearTake()
    panel.dataset.phase = 'submitted'
    panel.setAttribute('aria-labelledby', 'thanks-title')
    heading.hidden = actions.hidden = view.hidden = true
    thanksPreview.hidden = !previewSubmission && !statusUrl
    thanks.hidden = false
    thanksTitle.focus({ preventScroll: true })
    if (statusUrl) void followLocalRender(statusUrl)
  }

  async function submitRecording() {
    if (!take || upload) return
    if (previewSubmission && !localBackend) {
      showThanks()
      return
    }
    if (pilotUpload ? !consentInput.checked : !previewSubmission && !opencvSubmission && !replyEmail) return
    const { id, video } = take
    const controller = new AbortController()
    upload = controller
    submit.disabled = retake.disabled = true
    submit.textContent = 'Submitting…'
    status.textContent = previewSubmission ? 'Preparing your delivery preview…' : 'Uploading your recording…'
    const timeout = window.setTimeout(() => controller.abort(), 120_000)
    try {
      const response = pilotUpload
        ? await fetch(new URL('/api/pilot', pilotOrigin), {
            method: 'PUT',
            headers: { Authorization: `Bearer ${pilotToken}`, 'X-Submission-ID': id },
            body: video,
            signal: controller.signal,
          })
        : previewSubmission
        ? await fetch('/api/preview-submissions', { method: 'POST', signal: controller.signal })
        : await fetch(new URL(`/api/submissions/${id}`, opencvSubmission ? location.origin : apiOrigin || location.origin), {
            method: 'PUT',
            headers: opencvSubmission ? { 'X-Submission-Mode': 'opencv' } : { 'X-Submission-Email': replyEmail! },
            body: video,
            signal: controller.signal,
          })
      const receipt = await response.json().catch(() => null)
      if (upload !== controller) return
      const confirmed = previewSubmission
        ? receipt?.status === 'preview' && typeof receipt.deliveryEmailUrl === 'string'
        : receipt?.status === 'received' && receipt.id === id
      if (!response.ok || !confirmed) {
        throw new Error(receipt?.error || 'Submission didn’t finish. Try Submit again.')
      }
      if (previewSubmission) {
        const url = new URL(receipt.deliveryEmailUrl, location.origin)
        if (url.origin !== location.origin) throw new Error('The delivery preview link is unavailable.')
        deliveryPreview.href = url.href
      }
      upload = undefined
      showThanks(opencvSubmission ? receipt.statusUrl : undefined)
    } catch (error) {
      if (upload !== controller) return
      status.textContent = controller.signal.aborted
        ? 'The submission timed out. Try Submit again.'
        : error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : 'Couldn’t reach the upload service. Try Submit again.'
    } finally {
      window.clearTimeout(timeout)
      if (upload === controller) {
        upload = undefined
        submit.disabled = retake.disabled = false
        submit.textContent = 'Submit'
      }
    }
  }

  check.addEventListener('click', openCamera)
  ready.addEventListener('click', startCountdown)
  stop.addEventListener('click', finishRecording)
  reviewActions.addEventListener('submit', event => {
    event.preventDefault()
    void submitRecording()
  })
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

  return { reset, openCamera }
}
