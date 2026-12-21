import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { PropTrack, yellowBlobs } from '../src/prop-tracking.ts'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    trim: { type: 'string' },
    entry: { type: 'string' },
    exit: { type: 'string' },
    detections: { type: 'boolean' },
  },
})
const [source] = positionals
if (!source) throw new Error('Usage: node scripts/analyze-handoff.ts source.mp4 [--trim output.mp4] [--entry seconds --exit seconds]')
if (values.trim && source === values.trim) throw new Error('Use a separate file for the trim')

const width = 160
const height = 220
const fps = 24
const frameBytes = width * height * 4
const frames = execFileSync('ffmpeg', [
  '-v', 'error', '-i', source, '-map', '0:v:0',
  '-vf', `fps=${fps}:start_time=0,scale=${width}:${height}`,
  '-t', '31', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1',
], { maxBuffer: frameBytes * fps * 31 + frameBytes })
if (frames.length > frameBytes * fps * 30) throw new Error('Timing analysis expects a source of 30 seconds or less')
const track = new PropTrack()
const detections = []
const duration = frames.length / frameBytes / fps
for (let offset = 0; offset < frames.length; offset += frameBytes) {
  const time = offset / frameBytes / fps
  const pixels = new Uint8ClampedArray(frames.buffer, frames.byteOffset + offset, frameBytes)
  const { detection } = track.update(yellowBlobs(pixels, width, height), time)
  if (detection) detections.push({ time, x: detection.x, y: detection.y })
}

function findCrossing(side: 'left' | 'right') {
  const entering = side === 'left'
  const ordered = entering ? detections : [...detections].reverse()
  for (const point of ordered) {
    const edgeDistance = entering ? point.x : 1 - point.x
    if (edgeDistance > .14) continue
    if (entering ? point.time > duration * .35 : point.time < duration * .65) continue
    const evidence = detections.filter(other => {
      const elapsed = entering ? other.time - point.time : point.time - other.time
      const distance = entering ? other.x - point.x : point.x - other.x
      return elapsed > 0 && elapsed <= .45 && distance >= .05 && distance <= elapsed * 2.6
    })
    if (evidence.length < 3) continue
    return {
      time: point.time,
      x: point.x,
      y: point.y,
      confidence: edgeDistance <= .085 ? 'high' : 'review',
      supportFrames: evidence.length,
    }
  }
  return null
}

const entry = findCrossing('left')
const exit = findCrossing('right')
const entryTime = values.entry === undefined ? entry?.time : Number(values.entry)
const exitTime = values.exit === undefined ? exit?.time : Number(values.exit)
const approved = (values.entry !== undefined || entry?.confidence === 'high')
  && (values.exit !== undefined || exit?.confidence === 'high')
let trim = null
if (entryTime !== undefined && exitTime !== undefined) {
  if (!Number.isFinite(entryTime) || !Number.isFinite(exitTime)
      || entryTime < 0 || exitTime > duration || entryTime >= exitTime) {
    throw new Error('Entry and exit must be increasing timestamps inside the source')
  }
  const start = Math.max(0, Math.floor((entryTime - .5) * fps) / fps)
  const end = Math.min(duration, Math.ceil((exitTime + .5) * fps) / fps)
  trim = { start, end, entry: entryTime - start, exit: exitTime - start }
}
const renderReady = approved && trim !== null && trim.end - trim.start >= 3 && trim.end - trim.start <= 10.05
console.log(JSON.stringify({
  analysisVersion: 1, source, duration, entry, exit, trim, renderReady,
  ...(values.detections ? { detections } : {}),
}, null, 2))

if (values.trim) {
  if (!renderReady || !trim) throw new Error('Review edge timing or model duration before rendering')
  execFileSync('ffmpeg', [
    '-v', 'error', '-n', '-ss', String(trim.start), '-i', source,
    '-t', String(trim.end - trim.start), '-map', '0:v:0', '-an',
    '-vf', 'scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1',
    '-r', '24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', values.trim,
  ], { stdio: 'inherit' })
}
