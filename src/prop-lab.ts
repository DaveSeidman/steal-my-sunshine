import './style.css'
import './prop-lab.css'
import { clamp } from './geometry.ts'
import { PropTrack, yellowBlobs } from './prop-tracking.ts'
import { sunRenderer } from './sun.ts'

function element<T extends HTMLElement>(id: string) { return document.getElementById(id) as T }
const source = element<HTMLVideoElement>('source')
const edited = element<HTMLVideoElement>('edited')
const sun = element<HTMLCanvasElement>('prop-sun')
const marker = element('marker')
const light = element('prop-light')
const play = element<HTMLButtonElement>('play-clips')
const reset = element<HTMLButtonElement>('reset-clips')
const seek = element<HTMLInputElement>('seek-clips')
const live = element<HTMLButtonElement>('live')
const status = element('lab-status')
const stats = element('tracking-status')
const showTracking = element<HTMLInputElement>('tracking')
const showComposite = element<HTMLInputElement>('composite')
const drawSun = sunRenderer(sun)
const track = new PropTrack()
const image = document.createElement('canvas')
const context = image.getContext('2d', { willReadFrequently: true })!
const urls = new Map<HTMLVideoElement, string>()

let camera: MediaStream | undefined
let cameraRequest = 0
let frameId = 0
let lastFrame = -1
let sampled = 0
let detected = 0
let sampleCost = 0
let lastStats = 0
let result: ReturnType<PropTrack['update']>

function resetTracking() {
  track.reset()
  lastFrame = -1
  sampled = detected = sampleCost = lastStats = 0
  result = { detection: undefined, display: undefined }
  marker.hidden = sun.hidden = light.hidden = true
  stats.textContent = 'Waiting for a video frame…'
}
resetTracking()

function releaseCamera() {
  cameraRequest++
  camera?.getTracks().forEach(track => track.stop())
  if (camera) source.srcObject = null
  camera = undefined
  live.textContent = 'Use camera'
}

function loadLocal(video: HTMLVideoElement, file?: File) {
  if (!file) return
  if (video === source) {
    releaseCamera()
    resetTracking()
  }
  const old = urls.get(video)
  if (old) URL.revokeObjectURL(old)
  const url = URL.createObjectURL(file)
  urls.set(video, url)
  video.src = url
  status.textContent = ''
  syncControls()
}

element<HTMLInputElement>('source-file').onchange = event => loadLocal(source, (event.target as HTMLInputElement).files?.[0])
element<HTMLInputElement>('edit-file').onchange = event => loadLocal(edited, (event.target as HTMLInputElement).files?.[0])

live.onclick = async () => {
  if (camera || live.textContent === 'Cancel camera') {
    releaseCamera()
    syncControls()
    return
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = 'Camera access needs localhost or trusted HTTPS.'
    return
  }
  const token = ++cameraRequest
  live.textContent = 'Cancel camera'
  status.textContent = ''
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
    })
    if (token !== cameraRequest) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    camera = stream
    edited.pause()
    resetTracking()
    source.srcObject = stream
    await source.play()
    if (token === cameraRequest) live.textContent = 'Stop camera'
  } catch (error) {
    if (token !== cameraRequest) return
    releaseCamera()
    status.textContent = error instanceof Error ? error.message : 'Camera unavailable.'
  } finally {
    syncControls()
  }
}

function syncControls() {
  const duration = source.duration
  const playable = !camera && Number.isFinite(duration) && duration > 0
  play.disabled = reset.disabled = seek.disabled = !playable
  play.textContent = playable && !source.paused ? 'Pause clips' : 'Play clips'
  seek.max = playable ? String(duration) : '0'
}

function jump(time: number) {
  source.currentTime = time
  if (Number.isFinite(edited.duration)) edited.currentTime = Math.min(edited.duration, time)
}

function syncEditedPlayback() {
  if (camera || source.paused || !Number.isFinite(edited.duration) || source.currentTime >= edited.duration) return
  if (Math.abs(edited.currentTime - source.currentTime) > .18) edited.currentTime = source.currentTime
  if (edited.paused) void edited.play().catch(() => { status.textContent = 'Use Play clips to start playback.' })
}

play.onclick = async () => {
  if (!source.paused) {
    source.pause()
    return
  }
  try {
    await source.play()
    syncEditedPlayback()
  } catch {
    status.textContent = 'This clip could not play.'
  }
}
reset.onclick = () => {
  resetTracking()
  jump(0)
}
seek.oninput = () => {
  resetTracking()
  jump(Number(seek.value))
}
source.onplay = () => {
  syncControls()
  syncEditedPlayback()
}
edited.addEventListener('loadeddata', syncEditedPlayback)
source.onpause = source.onended = () => {
  edited.pause()
  syncControls()
}
for (const video of [source, edited]) {
  video.addEventListener('loadedmetadata', () => {
    video.parentElement?.classList.toggle('portrait', video.videoHeight > video.videoWidth)
    if (video === source) syncControls()
  })
}
for (const video of [source, edited]) {
  video.onerror = () => { status.textContent = 'This clip could not be opened. Try an H.264 MP4.' }
}

function frame(stamp: number) {
  frameId = requestAnimationFrame(frame)
  if (source.readyState < 2) return
  if (!camera && !source.paused) {
    seek.value = String(source.currentTime)
    if (!edited.paused && source.currentTime < edited.duration && Math.abs(edited.currentTime - source.currentTime) > .18) {
      edited.currentTime = Math.min(source.currentTime, edited.duration)
    }
  }
  if (lastFrame < 0 || Math.abs(source.currentTime - lastFrame) >= .032) {
    lastFrame = source.currentTime
    const start = performance.now()
    const scale = 224 / Math.max(source.videoWidth, source.videoHeight)
    const width = Math.max(1, Math.round(source.videoWidth * scale))
    const height = Math.max(1, Math.round(source.videoHeight * scale))
    if (image.width !== width || image.height !== height) {
      image.width = width
      image.height = height
    }
    context.drawImage(source, 0, 0, width, height)
    result = track.update(yellowBlobs(context.getImageData(0, 0, width, height).data, width, height), lastFrame)
    sampled++
    if (result.detection) detected++
    sampleCost += performance.now() - start
  }
  const point = result.display
  marker.hidden = !showTracking.checked || !point
  sun.hidden = light.hidden = !showComposite.checked || !point
  if (point) {
    const width = Math.min(source.clientWidth, source.clientHeight * source.videoWidth / source.videoHeight)
    const height = width * source.videoHeight / source.videoWidth
    const x = source.clientWidth / 2 + (point.x - .5) * width
    const y = source.clientHeight / 2 + (point.y - .5) * height
    sun.style.left = light.style.left = marker.style.left = x + 'px'
    sun.style.top = light.style.top = marker.style.top = y + 'px'
    sun.style.width = sun.style.height = clamp(Math.sqrt(point.area) * width * 5, width * .12, width * .48) + 'px'
    if (showComposite.checked) drawSun.draw(lastFrame % 12, 1)
  }
  if (sampled && stamp - lastStats > 400) {
    const state = result.detection ? 'Detected' : point ? 'Predicting' : 'Lost'
    stats.textContent = state + ' · ' + Math.round(100 * detected / sampled) + '% of sampled frames detected · '
      + (sampleCost / sampled).toFixed(1) + ' ms/sample'
    lastStats = stamp
  }
}
frameId = requestAnimationFrame(frame)
const parameters = new URLSearchParams(location.search)
const sample = parameters.get('sample')
if (import.meta.env.DEV && (sample === '1' || sample === '2' || sample === '3')) {
  const stem = '/prop-results/steal-my-sunshine-' + sample
  source.src = stem + (sample === '1' ? '-source.mp4' : '-fal-source.mp4')
  const editVersion = sample === '1' && parameters.get('edit') === '2' ? '-v2' : ''
  const edit = stem + '-fal' + editVersion + '.mp4'
  void fetch(edit, { method: 'HEAD' }).then(response => {
    if (response.ok && response.headers.get('content-type')?.startsWith('video/')) edited.src = edit
    else status.textContent = 'The sample edit is still pending. Reload to check again.'
  }).catch(() => { status.textContent = 'The sample edit is unavailable.' })
}
window.addEventListener('pagehide', () => {
  cancelAnimationFrame(frameId)
  releaseCamera()
  for (const url of urls.values()) URL.revokeObjectURL(url)
})
