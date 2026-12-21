import './invitation.css'

const beach = document.querySelector<HTMLVideoElement>('#beach')!
const beachFallback = document.querySelector<HTMLImageElement>('#beach-fallback')!
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

function showBeachGif() {
  beachFallback.src ||= beachFallback.dataset.src!
  beachFallback.hidden = false
  beach.hidden = true
}

if (reducedMotion) {
  beach.autoplay = false
  beach.pause()
} else {
  beach.play().catch(showBeachGif)
  window.setTimeout(() => {
    if (beach.paused || beach.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) showBeachGif()
  }, 1500)
  document.querySelectorAll('.poem p').forEach((line, index) => {
    line.classList.add('is-waiting')
    window.setTimeout(() => line.classList.remove('is-waiting'), 350 + index * 650)
  })
  const guideLink = document.getElementById('show-guide')!
  guideLink.classList.add('is-waiting')
  window.setTimeout(() => guideLink.classList.remove('is-waiting'), 2600)
}

const button = document.querySelector<HTMLButtonElement>('#check-camera')!
const preview = document.querySelector<HTMLVideoElement>('#camera-preview')!
const status = document.querySelector<HTMLParagraphElement>('#camera-status')!
let stream: MediaStream | undefined
let request = 0

function stopCamera() {
  request++
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  preview.srcObject = null
  preview.hidden = true
  button.disabled = false
  button.textContent = 'Check my camera'
  status.textContent = 'Check your framing before you record.'
}

button.addEventListener('click', async () => {
  if (stream) {
    stopCamera()
    return
  }
  const current = ++request
  button.disabled = true
  status.textContent = 'Opening your camera…'
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      status.textContent = 'Camera preview needs a secure connection. You can check your framing in your camera app.'
      return
    }
    const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
    if (current !== request) {
      camera.getTracks().forEach(track => track.stop())
      return
    }
    stream = camera
    preview.srcObject = camera
    preview.hidden = false
    await preview.play()
    if (current !== request) return
    button.textContent = 'Turn off camera'
    status.textContent = 'Camera preview only. Make sure there’s room to catch on the left and pass on the right.'
  } catch {
    if (current !== request) return
    stopCamera()
    status.textContent = 'Couldn’t open the camera. Check permission or use your camera app to check your framing.'
  } finally {
    if (current === request) button.disabled = false
  }
})

window.addEventListener('pagehide', stopCamera)

const demo = document.querySelector<HTMLVideoElement>('#handoff-demo')!
const demoFallback = document.querySelector<HTMLImageElement>('#handoff-fallback')!
const playDemo = document.querySelector<HTMLButtonElement>('#play-demo')!
let demoAttempt = 0

function setDemoPlaying(playing: boolean) {
  playDemo.textContent = playing ? 'Pause demo' : 'Play demo'
  playDemo.setAttribute('aria-pressed', String(playing))
}

function pauseDemo() {
  demoAttempt++
  demo.pause()
  demo.hidden = false
  demoFallback.hidden = true
  setDemoPlaying(false)
}

async function startDemo() {
  const attempt = ++demoAttempt
  if (!demo.getAttribute('src')) demo.src = demo.dataset.src!
  setDemoPlaying(true)
  try {
    await demo.play()
  } catch {
    if (attempt !== demoAttempt) return
    demoFallback.src ||= demoFallback.dataset.src!
    demoFallback.hidden = false
    demo.hidden = true
  }
}

playDemo.addEventListener('click', () => {
  if (playDemo.getAttribute('aria-pressed') === 'true') pauseDemo()
  else void startDemo()
})

const steps = document.querySelectorAll<HTMLElement>('main > section')
for (const control of document.querySelectorAll<HTMLButtonElement>('[data-step]')) {
  control.addEventListener('click', () => {
    const target = document.getElementById(control.dataset.step!)!
    for (const step of steps) step.hidden = step !== target
    target.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true })

    if (target.id !== 'camera-setup') stopCamera()
    if (target.id === 'how' && !reducedMotion) void startDemo()
    else pauseDemo()

    if (target.id === 'intro' && !reducedMotion && beachFallback.hidden) {
      beach.play().catch(showBeachGif)
    } else {
      beach.pause()
    }
  })
}

pauseDemo()
