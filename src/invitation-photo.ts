import type { FaceDetector } from '@mediapipe/tasks-vision'

const photoLimit = 32 * 1024 * 1024

async function photoJpeg(file: File) {
  if (file.size > photoLimit) throw new Error('Choose a photo smaller than 32 MB.')
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')!
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Couldn’t prepare this photo.')), 'image/jpeg', .9)
    })
  } finally {
    URL.revokeObjectURL(source)
  }
}

function drawCamera(camera: HTMLVideoElement, canvas: HTMLCanvasElement, maxEdge: number) {
  const ratio = camera.clientWidth / camera.clientHeight
  const width = Math.min(camera.videoWidth, camera.videoHeight * ratio)
  const height = Math.min(camera.videoHeight, camera.videoWidth / ratio)
  if (!(width > 0 && height > 0)) return false
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  const outputWidth = Math.max(1, Math.round(width * scale))
  const outputHeight = Math.max(1, Math.round(height * scale))
  if (canvas.width !== outputWidth) canvas.width = outputWidth
  if (canvas.height !== outputHeight) canvas.height = outputHeight
  const context = canvas.getContext('2d')!
  context.setTransform(-1, 0, 0, 1, canvas.width, 0)
  context.drawImage(camera, (camera.videoWidth - width) / 2, (camera.videoHeight - height) / 2, width, height,
    0, 0, canvas.width, canvas.height)
  return true
}

async function createFaceDetector() {
  const { FaceDetector: Detector, FilesetResolver } = await import('@mediapipe/tasks-vision')
  const wasm = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm')
  return Detector.createFromOptions(wasm, {
    baseOptions: {
      modelAssetPath: import.meta.env.BASE_URL + 'models/blaze-face-short-range.tflite',
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    minDetectionConfidence: .46,
  })
}

export function setupPhoto(token: string | null, onSubmitted: () => void) {
  const element = <T extends HTMLElement>(id: string) => document.getElementById(id)! as T
  const form = element<HTMLFormElement>('photo-form')
  const file = element<HTMLInputElement>('photo-file')
  const camera = element<HTMLVideoElement>('photo-camera')
  const count = element('photo-face-count')
  const countdown = element('photo-countdown')
  const choose = element<HTMLButtonElement>('choose-photo')
  const take = element<HTMLButtonElement>('take-photo')
  const review = element<HTMLFieldSetElement>('photo-review')
  const preview = element<HTMLImageElement>('photo-preview')
  const name = element<HTMLInputElement>('clip-name')
  const city = element<HTMLInputElement>('clip-city')
  const submit = element<HTMLButtonElement>('submit-photo')
  const status = element('photo-status')
  const consent = element<HTMLLabelElement>('pilot-consent')
  const local = !import.meta.env.PROD
  const demo = local || new URLSearchParams(location.search).get('preview') === '1'
  const endpoint = import.meta.env.VITE_PILOT_API_ORIGIN?.trim()
  consent.hidden = demo
  consent.querySelector('input')!.required = !demo
  let draft: { blob: Blob; url: string; id: string } | undefined
  let revision = 0
  let sending = false
  let stream: MediaStream | undefined
  let detectionLoop: number | undefined
  let countdownLoop: number | undefined
  let detector: Promise<FaceDetector> | undefined
  const detectorFrame = document.createElement('canvas')

  function stopCamera() {
    window.clearInterval(detectionLoop)
    window.clearInterval(countdownLoop)
    detectionLoop = countdownLoop = undefined
    stream?.getTracks().forEach(track => track.stop())
    stream = undefined
    camera.srcObject = null
    camera.hidden = countdown.hidden = count.hidden = true
  }

  function showDraft(blob: Blob) {
    stopCamera()
    if (draft) URL.revokeObjectURL(draft.url)
    draft = { blob, url: URL.createObjectURL(blob), id: crypto.randomUUID() }
    preview.src = draft.url
    preview.hidden = review.hidden = false
    review.disabled = false
    submit.disabled = !demo && !token
    take.disabled = choose.disabled = false
    take.textContent = 'Retake Photo'
    status.textContent = demo || token ? '' : 'Open the personalized link from your invitation to send your photo.'
  }

  async function trackFaces(current: number) {
    try {
      detector ??= createFaceDetector()
      const faces = await detector
      if (revision !== current || !stream) return
      let previousCount = -1
      detectionLoop = window.setInterval(() => {
        if (camera.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || document.hidden) return
        try {
          if (!drawCamera(camera, detectorFrame, 480)) return
          const { detections } = faces.detectForVideo(detectorFrame, performance.now())
          const visible = detections.filter(({ boundingBox: box }) => box && box.originX >= 2 && box.originY >= 2
            && box.originX + box.width <= detectorFrame.width - 2
            && box.originY + box.height <= detectorFrame.height - 2).length
          if (visible === previousCount) {
            count.hidden = false
            const message = visible === 0 ? 'Move into frame'
              : visible === 1 ? 'I see 1 happy face!' : `I see ${visible} happy faces!`
            if (count.textContent !== message) count.textContent = message
          }
          previousCount = visible
        } catch {
          window.clearInterval(detectionLoop)
          count.hidden = true
        }
      }, 300)
    } catch {
      if (revision === current) count.hidden = true
      detector = undefined
    }
  }

  async function openCamera() {
    const current = ++revision
    stopCamera()
    take.disabled = true
    const priorPreview = Boolean(draft)
    review.hidden = true
    review.disabled = true
    status.textContent = 'Opening your camera…'
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 1440 } },
        audio: false,
      })
      if (revision !== current) {
        next.getTracks().forEach(track => track.stop())
        return
      }
      stream = next
      camera.srcObject = stream
      preview.hidden = true
      camera.hidden = false
      await camera.play()
      if (revision !== current) return
      take.textContent = 'Take a Photo'
      status.textContent = ''
      void trackFaces(current)
    } catch {
      if (revision !== current) return
      stopCamera()
      preview.hidden = !priorPreview
      review.hidden = review.disabled = !priorPreview
      status.textContent = 'Camera unavailable. You can still upload a photo.'
    } finally {
      if (revision === current) take.disabled = false
    }
  }

  function takePhoto() {
    if (!stream || camera.hidden) {
      void openCamera()
      return
    }
    const current = revision
    const captureAt = performance.now() + 3000
    take.disabled = choose.disabled = true
    countdown.textContent = '3'
    countdown.hidden = false
    countdownLoop = window.setInterval(() => {
      const remaining = Math.ceil((captureAt - performance.now()) / 1000)
      if (remaining > 0) {
        if (countdown.textContent !== String(remaining)) countdown.textContent = String(remaining)
        return
      }
      window.clearInterval(countdownLoop)
      countdownLoop = undefined
      countdown.hidden = true
      const still = document.createElement('canvas')
      if (!drawCamera(camera, still, 1600)) {
        status.textContent = 'Couldn’t capture that frame. Please try again.'
        take.disabled = choose.disabled = false
        return
      }
      still.toBlob(blob => {
        if (revision !== current) return
        if (blob) showDraft(blob)
        else {
          status.textContent = 'Couldn’t prepare the photo. Please try again.'
          take.disabled = choose.disabled = false
        }
      }, 'image/jpeg', .9)
    }, 50)
  }

  choose.addEventListener('click', () => file.click())
  take.addEventListener('click', takePhoto)
  name.addEventListener('input', () => name.setCustomValidity(''))
  window.addEventListener('pagehide', () => {
    revision++
    stopCamera()
    if (detector) void detector.then(value => value.close()).catch(() => {})
    detector = undefined
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || countdownLoop === undefined) return
    window.clearInterval(countdownLoop)
    countdownLoop = undefined
    countdown.hidden = true
    take.disabled = choose.disabled = false
  })

  file.addEventListener('change', async () => {
    const photo = file.files?.[0]
    file.value = ''
    if (!photo) return
    const selection = ++revision
    stopCamera()
    take.disabled = choose.disabled = true
    status.textContent = 'Preparing your photo…'
    review.disabled = true
    try {
      const blob = await photoJpeg(photo)
      if (selection === revision) showDraft(blob)
    } catch (error) {
      if (selection !== revision) return
      status.textContent = error instanceof Error && error.name === 'Error'
        ? error.message
        : 'Couldn’t open that photo. Try a JPEG or PNG.'
    } finally {
      if (selection === revision) {
        take.disabled = choose.disabled = false
        review.disabled = !draft
      }
    }
  })

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!draft || sending) return
    const displayName = name.value.trim()
    if (!displayName) {
      name.setCustomValidity('Enter a name for your clip.')
      name.reportValidity()
      return
    }
    if (!demo && (!token || !endpoint)) return
    sending = choose.disabled = take.disabled = review.disabled = true
    status.textContent = 'Sending your photo…'
    try {
      if (demo) {
        if (local) {
          const response = await fetch('/api/preview-submissions', { method: 'POST' })
          if (!response.ok) throw new Error('Couldn’t finish the preview. Try again.')
        }
      } else {
        const response = await fetch(new URL('/api/pilot', endpoint), {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'image/jpeg',
            'X-Submission-ID': draft.id,
            'X-Submission-Name': encodeURIComponent(displayName),
            'X-Submission-City': encodeURIComponent(city.value.trim()),
          },
          body: draft.blob,
          signal: AbortSignal.timeout(120_000),
        })
        const receipt = await response.json().catch(() => null)
        if (!response.ok || receipt?.status !== 'received' || receipt.id !== draft.id) {
          throw new Error(receipt?.error ?? 'Couldn’t send your photo. Try again.')
        }
      }
      URL.revokeObjectURL(draft.url)
      draft = undefined
      preview.removeAttribute('src')
      preview.hidden = review.hidden = true
      form.reset()
      status.textContent = ''
      onSubmitted()
    } catch (error) {
      status.textContent = error instanceof Error && !(error instanceof TypeError)
        ? error.message
        : 'Couldn’t reach the upload service. Try again.'
    } finally {
      sending = choose.disabled = take.disabled = false
      review.disabled = !draft
    }
  })

  return { openCamera }
}
