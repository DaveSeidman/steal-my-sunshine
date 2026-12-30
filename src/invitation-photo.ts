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
  const story = element<HTMLTextAreaElement>('holiday-story')
  const crop = element<HTMLDetailsElement>('photo-crop')
  const [zoom, cropX, cropY] = ['crop-zoom', 'crop-x', 'crop-y'].map(element<HTMLInputElement>)
  const clayReview = element('clay-review')
  const uploadInstructions = element('upload-instructions')
  const clayStory = element('clay-story')
  const back = element<HTMLButtonElement>('back-to-clay')
  const still = element<HTMLImageElement>('clay-still')
  const approve = element<HTMLButtonElement>('approve-still')
  const retry = element<HTMLButtonElement>('retry-still')
  const submit = element<HTMLButtonElement>('submit-photo')
  const status = element('photo-status')
  const consent = element<HTMLLabelElement>('pilot-consent')
  const local = !import.meta.env.PROD
  const demo = local || new URLSearchParams(location.search).get('preview') === '1'
  const endpoint = import.meta.env.VITE_PILOT_API_ORIGIN?.trim()
  consent.hidden = demo
  consent.querySelector('input')!.required = !demo
  let draft: { blob: Blob; url: string; id: string; image: HTMLImageElement } | undefined
  let stillAttempt = 1
  let polling = 0
  let demoAttempt = 1
  let replacing = false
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
    const image = new Image()
    draft = { blob, url: URL.createObjectURL(blob), id: crypto.randomUUID(), image }
    image.src = draft.url
    zoom.value = '1'
    cropX.value = cropY.value = '.5'
    crop.open = false
    preview.src = draft.url
    preview.hidden = review.hidden = false
    review.disabled = false
    submit.disabled = !demo && !token
    take.disabled = choose.disabled = false
    take.textContent = 'Retake Photo'
    status.textContent = demo || token ? '' : 'Open the personalized link from your invitation to send your photo.'
  }

  function croppedPhoto() {
    const image = draft?.image
    if (!image?.naturalWidth || zoom.valueAsNumber === 1) return null
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.naturalWidth / zoom.valueAsNumber)
    canvas.height = Math.round(image.naturalHeight / zoom.valueAsNumber)
    canvas.getContext('2d')!.drawImage(image,
      (image.naturalWidth - canvas.width) * cropX.valueAsNumber,
      (image.naturalHeight - canvas.height) * cropY.valueAsNumber, canvas.width, canvas.height,
      0, 0, canvas.width, canvas.height)
    return canvas
  }

  for (const control of [zoom, cropX, cropY]) control.addEventListener('input', () => {
    if (draft) preview.src = croppedPhoto()?.toDataURL('image/jpeg', .92) ?? draft.url
  })

  type StillStatus = { state: string; attempt?: number; image?: string }

  async function stillRequest(action?: 'approve'): Promise<StillStatus> {
    if (demo) {
      if (action === 'approve') return { state: 'accepted' }
      return { state: 'review', attempt: demoAttempt, image: import.meta.env.BASE_URL + 'test-videos/relay-posters/clay-dinner.jpg' }
    }
    const response = await fetch(new URL('/api/pilot/still', endpoint), {
      method: action ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(action && {
        'Content-Type': 'application/x-www-form-urlencoded',
      }) },
      body: action ? new URLSearchParams({ action, attempt: String(stillAttempt), story: story.value.trim() }) : undefined,
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error('Couldn’t reach your preview.')
    return response.json()
  }

  function finish() {
    if (draft) URL.revokeObjectURL(draft.url)
    draft = undefined
    form.reset()
    status.textContent = ''
    onSubmitted()
  }

  async function showClay(result?: StillStatus) {
    const check = ++polling
    stopCamera()
    form.hidden = uploadInstructions.hidden = true
    clayReview.hidden = false
    approve.hidden = retry.hidden = still.hidden = clayStory.hidden = true
    status.textContent = 'Making your clay preview…'
    try {
      for (let poll = 0; poll < 24; poll++) {
        const current = result ?? await stillRequest()
        if (check !== polling) return
        if (current.state === 'accepted') { finish(); return }
        if (current.state === 'review' && current.image) {
          stillAttempt = current.attempt ?? 1
          still.src = current.image
          still.alt = demo ? 'Sample claymation preview' : 'Your claymation preview'
          still.hidden = approve.hidden = clayStory.hidden = false
          retry.hidden = stillAttempt >= 2
          retry.textContent = 'Try a different photo'
          retry.onclick = chooseReplacement
          status.textContent = demo ? 'This is a sample clay preview.' : ''
          return
        }
        if (current.state === 'failed') throw new Error('We couldn’t make your preview. Get in touch and we’ll help.')
        result = undefined
        await new Promise(resolve => window.setTimeout(resolve, 3000))
        if (check !== polling) return
      }
      throw new Error('Your preview is taking a little longer.')
    } catch (error) {
      if (check !== polling) return
      status.textContent = error instanceof Error ? error.message : 'Your preview is taking a little longer.'
      retry.textContent = 'Check again'
      retry.hidden = false
      retry.onclick = () => void showClay()
    }
  }

  function chooseReplacement() {
    replacing = true
    name.required = false
    if (draft) URL.revokeObjectURL(draft.url)
    draft = undefined
    preview.hidden = review.hidden = true
    review.disabled = true
    form.hidden = uploadInstructions.hidden = back.hidden = false
    clayReview.hidden = true
    take.textContent = 'We’re all here, take a photo!'
    status.textContent = ''
    choose.focus()
  }

  back.onclick = () => {
    revision++
    replacing = false
    name.required = true
    void showClay()
  }

  async function decide() {
    approve.disabled = retry.disabled = true
    try { await showClay(await stillRequest('approve')) }
    catch { status.textContent = 'Couldn’t save your choice. Try again.' }
    finally { approve.disabled = retry.disabled = false }
  }

  approve.onclick = () => void decide()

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
    polling++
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
    if (!displayName && !replacing) {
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
        const canvas = croppedPhoto()
        const photo = canvas ? await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Couldn’t prepare the crop.')), 'image/jpeg', .92)) : draft.blob
        const response = await fetch(new URL('/api/pilot', endpoint), {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'image/jpeg',
            'X-Submission-ID': draft.id,
            'X-Submission-Name': encodeURIComponent(displayName),
            'X-Submission-City': encodeURIComponent(city.value.trim()),
            'X-Clay-Review': '1',
            ...(replacing && { 'X-Replace-Still': '1' }),
          },
          body: photo,
          signal: AbortSignal.timeout(120_000),
        })
        const receipt = await response.json().catch(() => null)
        if (!response.ok || receipt?.status !== 'received' || receipt.id !== draft.id) {
          throw new Error(receipt?.error ?? 'Couldn’t send your photo. Try again.')
        }
      }
      if (demo && replacing) demoAttempt++
      replacing = false
      name.required = true
      back.hidden = true
      void showClay()
    } catch (error) {
      status.textContent = error instanceof Error && !(error instanceof TypeError)
        ? error.message
        : 'Couldn’t reach the upload service. Try again.'
    } finally {
      sending = choose.disabled = take.disabled = false
      review.disabled = !draft
    }
  })

  return { async resume() {
    if (demo || !token || !endpoint || form.hidden) return
    try {
      const result = await stillRequest()
      if (result.state !== 'none' && !draft && !sending) void showClay(result)
    } catch { /* Keep the upload available. */ }
  } }
}
