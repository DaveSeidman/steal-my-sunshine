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
  const wasm = await FilesetResolver.forVisionTasks(import.meta.env.BASE_URL + 'mediapipe/wasm/')
  return Detector.createFromOptions(wasm, {
    baseOptions: {
      modelAssetPath: import.meta.env.BASE_URL + 'models/blaze-face-short-range.tflite',
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    minDetectionConfidence: .46,
  })
}

function connectionMessage(error: unknown, fallback: string) {
  if (error instanceof TypeError || !navigator.onLine) {
    return 'Connection lost. Your photo is still here. Check your internet and tap Use This Photo to retry.'
  }
  return error instanceof Error ? error.message : fallback
}

export function setupPhoto(
  token: string | null,
  onSubmitted: (state?: 'submitted' | 'processing' | 'ready' | 'failed', message?: string) => void,
) {
  const element = <T extends HTMLElement>(id: string) => document.getElementById(id)! as T
  const form = element<HTMLFormElement>('photo-form')
  const file = element<HTMLInputElement>('photo-file')
  const camera = element<HTMLVideoElement>('photo-camera')
  const count = element('photo-face-count')
  const countdown = element('photo-countdown')
  const choose = element<HTMLButtonElement>('choose-photo')
  const take = element<HTMLButtonElement>('take-photo')
  const usePhoto = element<HTMLButtonElement>('use-photo')
  const uploadControls = form.querySelector<HTMLElement>('.step-controls')!
  const processing = element<HTMLElement>('photo-processing')
  const preview = element<HTMLImageElement>('photo-preview')
  const name = element<HTMLInputElement>('clip-name')
  const city = element<HTMLInputElement>('clip-city')
  const story = element<HTMLTextAreaElement>('holiday-story')
  const clayReview = element('clay-review')
  const uploadInstructions = element('upload-instructions')
  const clayStory = element('clay-story')
  const still = element<HTMLImageElement>('clay-still')
  const approve = element<HTMLButtonElement>('approve-still')
  const retry = element<HTMLButtonElement>('retry-still')
  const animationResult = element<HTMLVideoElement>('local-animation-result')
  const status = element('photo-status')
  const local = !import.meta.env.PROD
  const demo = new URLSearchParams(location.search).get('mock') === '1'
  const localFal = local && !demo
  const endpoint = import.meta.env.VITE_PILOT_API_ORIGIN?.trim()
  let draft: { blob: Blob; url: string; id: string } | undefined
  let draftSource: 'upload' | 'camera' | undefined
  let stillAttempt = 1
  let polling = 0
  let demoAttempt = 1
  let localJobId: string | undefined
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

  function showDraft(blob: Blob, source: 'upload' | 'camera' = 'upload') {
    document.querySelector('.participation-tile')?.classList.add('has-photo')
    stopCamera()
    uploadInstructions.hidden = true
    if (draft) URL.revokeObjectURL(draft.url)
    draft = { blob, url: URL.createObjectURL(blob), id: crypto.randomUUID() }
    draftSource = source
    preview.src = draft.url
    preview.hidden = false
    choose.hidden = true
    take.hidden = false
    choose.disabled = take.disabled = false
    take.textContent = source === 'camera' ? 'Retake' : 'Choose Another Photo'
    usePhoto.hidden = false
    usePhoto.disabled = false
  }

type StillStatus = { state: string; attempt?: number; image?: string; error?: string }

  async function stillRequest(action?: 'approve'): Promise<StillStatus> {
    if (demo) {
      if (action === 'approve') return { state: 'accepted' }
      return { state: 'review', attempt: demoAttempt, image: import.meta.env.BASE_URL + 'test-videos/relay-posters/clay-dinner.jpg' }
    }
    if (localFal) {
      if (action === 'approve') return { state: 'accepted' }
      if (!localJobId) return { state: 'none' }
      const response = await fetch(`/api/local-clay/${localJobId}/status`, { signal: AbortSignal.timeout(15000) })
      if (!response.ok) {
        const failure = await response.json().catch(() => null)
        throw new Error(failure?.error ?? `Couldn’t check the clay preview (server ${response.status}).`)
      }
      const current = await response.json() as StillStatus
      if (current.state === 'review') current.image = `/api/local-clay/${localJobId}/still`
      return current
    }
    const response = await fetch(new URL('/api/pilot/still', endpoint), {
      method: action ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(action && {
        'Content-Type': 'application/x-www-form-urlencoded',
      }) },
      body: action ? new URLSearchParams({
        action,
        attempt: String(stillAttempt),
        story: story.value.trim(),
        name: name.value.trim(),
        city: city.value.trim(),
      }) : undefined,
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) {
      const failure = await response.json().catch(() => null)
      throw new Error(failure?.error ?? `Couldn’t reach your preview (server ${response.status}).`)
    }
    return response.json()
  }

  function finish() {
    if (draft) URL.revokeObjectURL(draft.url)
    draft = undefined
    draftSource = undefined
    draftSource = undefined
    form.reset()
    name.value = city.value = story.value = ''
    status.textContent = ''
    onSubmitted()
  }

  async function startClayPreview() {
    if (!draft || sending) return
    const current = ++polling
    const selected = draft
    sending = true
    processing.hidden = false
    uploadControls.hidden = true
    choose.disabled = take.disabled = true
    status.textContent = ''
    try {
      if (demo) {
        await new Promise(resolve => window.setTimeout(resolve, 900))
      } else if (localFal) {
        const response = await fetch('/api/local-clay/still', {
          method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: selected.blob,
          signal: AbortSignal.timeout(120_000),
        })
        const receipt = await response.json().catch(() => null)
        if (!response.ok || typeof receipt?.id !== 'string') {
          throw new Error(receipt?.error ?? 'Couldn’t start the clay still render. Try again.')
        }
        localJobId = receipt.id
      } else {
        if (!token || !endpoint) throw new Error('Open the personalized link from your invitation to send your photo.')
        const response = await fetch(new URL('/api/pilot', endpoint), {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'image/jpeg',
            'X-Submission-ID': selected.id,
            'X-Submission-Name': '',
            'X-Submission-City': '',
            'X-Clay-Review': '1',
            ...(replacing && { 'X-Replace-Still': '1' }),
          },
          body: selected.blob,
          signal: AbortSignal.timeout(120_000),
        })
        const receipt = await response.json().catch(() => null)
        if (!response.ok || receipt?.status !== 'received' || receipt.id !== selected.id) {
          throw new Error(receipt?.error ?? 'Couldn’t send your photo. Try again.')
        }
      }
      if (current !== polling) return
      if (demo && replacing) demoAttempt++
      replacing = false
      sending = false
      void showClay()
    } catch (error) {
      if (current !== polling) return
      sending = false
      processing.hidden = true
      uploadControls.hidden = false
      choose.hidden = true
      choose.disabled = take.disabled = false
      usePhoto.hidden = false
      usePhoto.disabled = false
      status.textContent = connectionMessage(error, 'Couldn’t reach the upload service. Try again.')
    }
  }

  async function showClay(result?: StillStatus) {
    const check = ++polling
    stopCamera()
    try {
      const maxPolls = localFal ? 180 : 24
      for (let poll = 0; poll < maxPolls; poll++) {
        const current = result ?? await stillRequest()
        if (check !== polling) return
        if (current.state === 'accepted') { finish(); return }
        if (current.state === 'review' && current.image) {
          document.querySelector<HTMLElement>('.participation-tile')?.scrollIntoView({
            behavior: 'smooth', block: 'nearest', inline: 'center',
          })
          processing.hidden = true
          form.hidden = uploadInstructions.hidden = true
          clayReview.hidden = false
          document.querySelector('.participation-tile')?.classList.add('has-clay-review')
          stillAttempt = current.attempt ?? 1
          still.src = current.image
          still.alt = demo ? 'Sample claymation preview' : 'Your claymation preview'
          still.hidden = approve.hidden = clayStory.hidden = false
          retry.hidden = stillAttempt >= 3
          retry.textContent = 'Try again'
          retry.onclick = chooseReplacement
          status.textContent = demo ? 'This is a sample clay preview.' : ''
          return
        }
        if (current.state === 'failed') throw new Error('We couldn’t make your preview. Get in touch and we’ll help.')
        result = undefined
        await new Promise(resolve => window.setTimeout(resolve, localFal ? 5000 : 3000))
        if (check !== polling) return
      }
      throw new Error('Your preview is taking a little longer.')
    } catch (error) {
      if (check !== polling) return
      processing.hidden = true
      form.hidden = uploadInstructions.hidden = true
      clayReview.hidden = false
      approve.hidden = still.hidden = clayStory.hidden = true
      status.textContent = connectionMessage(error, 'Your preview is taking a little longer.')
      retry.textContent = 'Try again'
      retry.hidden = false
      retry.onclick = () => void showClay()
    }
  }

  function chooseReplacement() {
    replacing = true
    polling++
    if (draft) URL.revokeObjectURL(draft.url)
    draft = undefined
    draftSource = undefined
    preview.hidden = true
    processing.hidden = true
    uploadControls.hidden = false
    choose.hidden = false
    choose.textContent = 'Upload a Photo'
    choose.disabled = take.disabled = false
    usePhoto.hidden = true
    form.hidden = uploadInstructions.hidden = false
    clayReview.hidden = true
    document.querySelector('.participation-tile')?.classList.remove('has-clay-review')
    take.textContent = 'Take a Photo'
    status.textContent = ''
    choose.focus()
  }

  async function decide() {
    if (!name.value.trim()) {
      name.setCustomValidity('Enter a name for your clip.')
      name.reportValidity()
      return
    }
    if (localFal) {
      void createLocalAnimation()
      return
    }
    approve.disabled = retry.disabled = true
    try { await showClay(await stillRequest('approve')) }
    catch { status.textContent = 'Couldn’t save your choice. Try again.' }
    finally { approve.disabled = retry.disabled = false }
  }

  approve.onclick = () => void decide()

  async function createLocalAnimation() {
    if (!localJobId) return
    approve.disabled = retry.disabled = true
    status.textContent = 'Starting your clay animation…'
    let started = false
    try {
      const response = await fetch(`/api/local-clay/${localJobId}/animate`, {
        method: 'POST', signal: AbortSignal.timeout(120_000),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => null)
        throw new Error(result?.error ?? 'Couldn’t start the animation. Try again.')
      }
      started = true
      onSubmitted('processing')
      for (let attempt = 0; attempt < 240; attempt++) {
        await new Promise(resolve => window.setTimeout(resolve, 5000))
        const check = await fetch(`/api/local-clay/${localJobId}/status`, { signal: AbortSignal.timeout(15000) })
        const result = await check.json().catch(() => null) as StillStatus | null
        if (!check.ok) throw new Error(result?.error ?? 'Couldn’t check the animation.')
        if (result?.state === 'complete') {
          const added = await fetch(`/api/local-clay/${localJobId}/add-to-line`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ displayName: name.value.trim(), city: city.value.trim() }),
            signal: AbortSignal.timeout(30_000),
          })
          if (!added.ok) {
            const failure = await added.json().catch(() => null)
            throw new Error(failure?.error ?? 'The animation finished, but could not be added to the sunshine line.')
          }
          animationResult.src = `/api/local-clay/${localJobId}/animation`
          animationResult.hidden = false
          onSubmitted('ready')
          return
        }
        if (result?.state === 'failed') throw new Error(result.error ?? 'Fal could not finish the animation.')
        status.textContent = 'Your animation is rendering… This can take a few minutes.'
      }
      throw new Error('The animation is still rendering. You can leave this page open and try again shortly.')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Couldn’t start the animation.'
      if (started) onSubmitted('failed', message)
      else {
        status.textContent = message
        approve.disabled = retry.disabled = false
      }
    }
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
      choose.hidden = true
      usePhoto.hidden = true
      await camera.play()
      if (revision !== current) return
      document.querySelector('.participation-tile')?.classList.add('has-photo')
      take.textContent = 'Take a Photo'
      status.textContent = ''
      void trackFaces(current)
    } catch {
      if (revision !== current) return
      stopCamera()
      preview.hidden = !priorPreview
      choose.hidden = false
      usePhoto.hidden = !priorPreview
      take.textContent = priorPreview
        ? (draftSource === 'camera' ? 'Retake' : 'Choose Another Photo')
        : 'Take a Photo'
      status.textContent = 'Camera unavailable. You can still upload a photo.'
    } finally {
      if (revision === current) take.disabled = false
    }
  }

  function takePhoto() {
    if (draft && !stream && draftSource === 'upload') {
      file.click()
      return
    }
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
        if (blob) showDraft(blob, 'camera')
        else {
          status.textContent = 'Couldn’t prepare the photo. Please try again.'
          take.disabled = choose.disabled = false
        }
      }, 'image/jpeg', .9)
    }, 50)
  }

  choose.addEventListener('click', () => file.click())
  take.addEventListener('click', takePhoto)
  usePhoto.addEventListener('click', () => {
    if (!draft || sending) return
    usePhoto.hidden = true
    void startClayPreview()
  })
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
    usePhoto.disabled = true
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
        if (!draft) take.disabled = choose.disabled = false
        usePhoto.disabled = false
      }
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
