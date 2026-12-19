import './style.css'
import { BeatClock } from './beat.ts'
import { demoTargets } from './demo.ts'
import { BAR, BEAT, BEATS_PER_BAR, BPM, Flight, SEAM } from './flight.ts'
import { clamp, type Point } from './geometry.ts'
import { overlay } from './overlay.ts'
import type { createPoseTracker, TrackedTarget } from './pose.ts'
import { sunRenderer } from './sun.ts'

function element<T extends HTMLElement>(id: string) { return document.getElementById(id) as T }
const video = element<HTMLVideoElement>('camera')
const stage = element('stage')
const sun = element<HTMLCanvasElement>('sun')
const light = element('light')
const canvas = element<HTMLCanvasElement>('guidance')
const drawSun = sunRenderer(sun)
const drawOverlay = overlay(canvas)
const clock = new BeatClock()
const start = element<HTMLButtonElement>('start')
const demo = element<HTMLButtonElement>('demo')
const play = element<HTMLButtonElement>('play')
const stop = element<HTMLButtonElement>('stop')
const count = element<HTMLSelectElement>('count')
const mirror = element<HTMLInputElement>('mirror')
const sound = element<HTMLInputElement>('sound')
const debug = element<HTMLInputElement>('debug')
const telemetry = element('telemetry')
const sunPathGuide = element<HTMLElement>('sun-path-guide')
const beats = [...document.querySelectorAll('#beats i')]
const landscape = matchMedia('(orientation: landscape)')
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'normal'
const cue = element('cue')
const detail = element('detail')

let mode: 'idle' | 'demo' | 'camera' = 'idle'
let stream: MediaStream | undefined
let tracker: Awaited<ReturnType<typeof createPoseTracker>> | undefined
let generation = 0
let targets: TrackedTarget[] = []
let flight: Flight | undefined
let countIn = false
let takeMirrored = true
let stableSince = 0
let stableIds = ''
let stableCenters = new Map<number, Point>()
let autoStart = false
let raf = 0
let lastStamp = 0
let lastTrail = 0
let trail: Point[] = []
let stageWidth = 1
let stageHeight = 1
let statsStamp = 0
let fps = 60
let slowFrames = 0
let longTasks = 0
let startup = 0
let samples = 0
let inferenceRate = 0
let overlayScale = 1

if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
  new PerformanceObserver(list => { longTasks += list.getEntries().length }).observe({ type: 'longtask' })
}

function resizeOverlay() {
  const density = overlayScale * Math.min(devicePixelRatio, 1.5, 1100 / Math.max(1, stageWidth))
  canvas.width = Math.max(1, Math.round(stageWidth * density))
  canvas.height = Math.max(1, Math.round(stageHeight * density))
  sun.style.width = sun.style.height = stageWidth * SEAM.radius * 5 + 'px'
}

new ResizeObserver(([entry]) => {
  stageWidth = entry.contentRect.width
  stageHeight = entry.contentRect.height
  resizeOverlay()
}).observe(stage)

function say(title: string, subtitle = '') {
  if (cue.textContent !== title) cue.textContent = title
  if (detail.textContent !== subtitle) detail.textContent = subtitle
}

function controls() {
  const camera = mode === 'camera'
  sunPathGuide.hidden = mode !== 'idle'
  start.hidden = camera
  demo.hidden = mode !== 'idle'
  stop.hidden = mode === 'idle'
  play.hidden = mode === 'idle'
  play.disabled = Boolean(flight) || (camera && (!landscape.matches || targets.length === 0))
  mirror.disabled = Boolean(flight)
  count.disabled = Boolean(flight)
  element('mirror-label').hidden = !camera
  element('count-label').hidden = camera
  video.classList.toggle('mirror', flight ? takeMirrored : mirror.checked)
}

function clearSession() {
  generation++
  cancelAnimationFrame(raf)
  clock.stop()
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  tracker = undefined
  video.srcObject = null
  video.hidden = true
  flight = undefined
  countIn = false
  autoStart = false
  targets = []
  startup = samples = inferenceRate = slowFrames = longTasks = statsStamp = 0
  fps = 60
  mode = 'idle'
  sun.hidden = light.hidden = true
  for (const beat of beats) beat.classList.remove('active')
  drawOverlay([], undefined, [], false, false, 0)
  telemetry.textContent = ''
  controls()
}

function begin() {
  if (flight || !targets.length || (mode === 'camera' && !landscape.matches)) return
  flight = new Flight(targets)
  takeMirrored = mirror.checked
  trail = []
  lastTrail = 0
  countIn = true
  autoStart = false
  clock.start(sound.checked)
  controls()
}

async function cameraLoop(token: number, started: number) {
  let local: Awaited<ReturnType<typeof createPoseTracker>> | undefined
  try {
    const pose = await import('./pose.ts')
    if (token !== generation) return
    local = await pose.createPoseTracker()
    if (token !== generation) return
    tracker = local
    let lastFrame = -1
    while (token === generation) {
      const stamp = performance.now()
      if (!document.hidden && video.readyState >= 2 && video.currentTime !== lastFrame) {
        lastFrame = video.currentTime
        await local.infer(video, stamp)
        if (token !== generation) return
        if (!startup) startup = performance.now() - started
      }
      await new Promise(resolve => setTimeout(resolve, Math.max(12, local!.stats.interval - (performance.now() - stamp))))
    }
  } catch (error) {
    if (token !== generation) return
    clearSession()
    say('Tracking unavailable', error instanceof Error ? error.message : 'Try the demo.')
  } finally {
    local?.dispose()
  }
}

start.onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    say('Camera needs HTTPS', 'Use localhost on this computer or trusted HTTPS on your phone.')
    return
  }
  clearSession()
  mode = 'camera'
  controls()
  say('Starting camera…')
  const token = generation
  const started = performance.now()
  void clock.unlock()
  try {
    const camera = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: { ideal: 'user' }, width: { ideal: 1280 },
        height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
    })
    if (token !== generation) {
      camera.getTracks().forEach(track => track.stop())
      return
    }
    stream = camera
    const track = camera.getVideoTracks()[0]
    track.addEventListener('ended', () => {
      if (token !== generation) return
      clearSession()
      say('Camera disconnected', 'Tap Start camera to reconnect.')
    })
    video.srcObject = camera
    await video.play()
    if (token !== generation) return
    video.hidden = false
    autoStart = true
    stableSince = performance.now()
    stableIds = ''
    stableCenters.clear()
    lastStamp = 0
    raf = requestAnimationFrame(frame)
    void cameraLoop(token, started)
  } catch (error) {
    if (token !== generation) return
    clearSession()
    say('Camera unavailable', error instanceof Error ? error.message : 'Try the demo.')
  }
}

demo.onclick = async () => {
  clearSession()
  mode = 'demo'
  const token = generation
  controls()
  await Promise.race([clock.unlock(), new Promise(resolve => setTimeout(resolve, 300))])
  if (token !== generation) return
  targets = demoTargets(Number(count.value), 0, scenario)
  begin()
  lastStamp = 0
  raf = requestAnimationFrame(frame)
}
play.onclick = async () => {
  const token = generation
  await Promise.race([clock.unlock(), new Promise(resolve => setTimeout(resolve, 300))])
  if (token === generation) begin()
}
stop.onclick = () => {
  clearSession()
  say('Catch a little sunshine', 'Prop your phone sideways and fit everyone in frame.')
}
sound.onchange = () => clock.mute(!sound.checked)
debug.onchange = () => { telemetry.hidden = !debug.checked }
mirror.onchange = controls
sun.addEventListener('webglcontextlost', event => {
  event.preventDefault()
  sun.classList.add('sun-fallback')
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || !flight) return
  flight = undefined
  countIn = false
  clock.stop()
})
window.addEventListener('pagehide', clearSession)
controls()

function frame(stamp: number) {
  raf = requestAnimationFrame(frame)
  const frameMs = lastStamp ? stamp - lastStamp : 16.7
  lastStamp = stamp
  fps += (1000 / Math.max(1, frameMs) - fps) * .055
  if (frameMs > 34) slowFrames++
  if (mode === 'demo') targets = demoTargets(Number(count.value), stamp / 1000, scenario)
  if (mode === 'camera') targets = tracker?.targets(stamp, video.videoWidth / video.videoHeight, flight ? takeMirrored : mirror.checked) ?? []

  if (!flight && mode === 'camera' && autoStart) {
    const ids = landscape.matches ? targets.filter(person => person.hands.length).map(person => person.id).sort().join(',') : ''
    const moved = targets.some(person => {
      const reference = stableCenters.get(person.id)
      return reference && Math.hypot(person.center.x - reference.x, person.center.y - reference.y) > .05
    })
    if (ids !== stableIds || moved || targets.length !== stableCenters.size) {
      stableIds = ids
      stableSince = stamp
      stableCenters = new Map(targets.map(person => [person.id, person.center]))
    }
    if (ids && stamp - stableSince > 2200 && ids.split(',').length === targets.length) begin()
  }

  if (flight) {
    const elapsed = clock.elapsed
    const step = Math.floor(Math.max(0, elapsed) / BEAT)
    beats.forEach((beat, i) => beat.classList.toggle('active', i === step % BEATS_PER_BAR))
    const time = elapsed - BAR
    if (time < 0) {
      say('' + (BEATS_PER_BAR - step), 'Get ready')
    } else {
      countIn = false
      flight.update(time, clamp(frameMs / 1000, 0, .05), targets)
      switch (flight.phase) {
        case 'ENTER': say('☀  →', 'Sun coming in'); break
        case 'SEEK':
        case 'APPROACH': say('Hands up'); break
        case 'LAND/HOLD': say('Catch!'); break
        case 'DEPART': say('Pass it →'); break
        case 'RECOVER': say('Reach out'); break
        case 'EXIT': say('Send it on →'); break
        case 'DONE':
          say('Sun passed!', flight.visited.size + ' of ' + flight.roster.length + ' caught the sun')
          flight = undefined
          clock.stop()
          for (const beat of beats) beat.classList.remove('active')
          break
      }
    }
  } else if (mode === 'camera' && !cue.textContent?.startsWith('Sun passed')) {
    if (!landscape.matches) say('Turn sideways', 'Use landscape to rehearse.')
    else if (!startup) say('Loading tracking…')
    else if (!targets.length) say('Step into frame', 'Keep everyone’s upper body and wrists visible.')
    else say(targets.length + ' in frame', autoStart ? 'Hold steady with wrists visible.' : 'Tap Rehearse to try again.')
  } else if (!flight && mode === 'demo' && !cue.textContent?.startsWith('Sun passed')) {
    say('Ready to rehearse')
  }

  sun.hidden = light.hidden = !flight || countIn
  if (flight && !countIn) {
    const { x, y } = flight.position
    const seam = flight.phase === 'ENTER' || flight.phase === 'EXIT'
    const size = clamp(Math.hypot(flight.velocity.x, flight.velocity.y) * .19, 0, .18)
    const elapsed = clock.elapsed - BAR
    const fade = flight.phase === 'ENTER' ? clamp((elapsed - .5) / .4, 0, 1)
      : flight.phase === 'EXIT' ? clamp((flight.duration - .5 - elapsed) / .4, 0, 1) : 1
    const seamTime = flight.phase === 'EXIT' ? elapsed - flight.duration : elapsed
    const shaderTime = seam ? seamTime * (1 - fade) + (elapsed % 12) * fade : elapsed % 12
    drawSun.draw(shaderTime, 1 + size * fade)
    const position = 'translate3d(' + x * stageWidth + 'px,' + y * stageHeight + 'px,0) translate(-50%,-50%)'
    sun.style.transform = light.style.transform = position
    if (stamp - lastTrail > 40) {
      trail.push({ x, y })
      if (trail.length > 6) trail.shift()
      lastTrail = stamp
    }
    light.style.opacity = String(.65 + .18 * fade * Math.sin(elapsed * 5))
  }
  drawOverlay(targets, flight && !countIn ? flight : undefined, trail, mode === 'demo', debug.checked, stamp / 1000)
  controls()
  if (stamp - statsStamp > 600) {
    const stats = tracker?.stats
    if (stats) inferenceRate = (stats.frames - samples) * 1000 / (stamp - (statsStamp || stamp - 600))
    samples = stats?.frames ?? 0
    statsStamp = stamp
    const scale = fps < 29 ? .7 : fps > 45 ? 1 : overlayScale
    if (scale !== overlayScale) {
      overlayScale = scale
      resizeOverlay()
    }
    if (debug.checked) telemetry.textContent = [
      Math.round(fps) + ' render FPS', slowFrames + ' slow frames',
      typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('longtask') ? longTasks + ' long tasks' : 'long tasks unavailable',
      stats ? Math.round(inferenceRate) + ' pose Hz · ' + Math.round(stats.latency) + ' ms · ' + stats.resolution + ' px input' : 'simulated targets',
      startup ? (startup / 1000).toFixed(1) + ' s to first inference' : '',
      targets.length + ' tracked', Math.round(overlayScale * 100) + '% overlay scale', flight?.phase, BPM + ' BPM', drawSun.webgl ? 'WebGL sun' : 'CSS sun',
    ].filter(Boolean).join('  /  ')
  }
}
