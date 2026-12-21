import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { clips, endingLoopSource, mobileRelaySource, relayMusicSource } from '../src/relay-timeline.mjs'

const target = process.argv[2] ?? 'public/test-videos/mobile-relay'
await mkdir(target, { recursive: true })

function encode(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
}

const opener = clips[0]
encode([
  '-ss', String(opener.inPoint), '-i', join('public', opener.originalSource),
  '-t', String(opener.duration), '-vf', 'scale=720:1280',
  '-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p',
  '-an', '-movflags', '+faststart', join('public', opener.src),
])
encode([
  '-i', join('public', opener.src), '-vf', 'scale=360:640',
  '-frames:v', '1', '-q:v', '3', join('public', opener.poster),
])

const inputs = [...clips.map(clip => clip.src), endingLoopSource]
const endingIndex = clips.length
const endingLoopDuration = 6
const totalDuration = clips.reduce((duration, clip) => duration + clip.duration, endingLoopDuration)
const musicFadeDuration = 1.5
const videoFilters = inputs.map((_, index) => {
  const trim = index < clips.length ? `trim=duration=${clips[index].duration},` : ''
  return `[${index}:v]fps=24,${trim}scale=540:960,setsar=1,setpts=PTS-STARTPTS[v${index}]`
})
const audioFilters = clips.map((clip, index) => index === 0
  ? `anullsrc=r=48000:cl=stereo:d=${clip.duration}[a0]`
  : `[${index}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${clip.audioGain ?? 1},apad,atrim=duration=${clip.duration},asetpts=PTS-STARTPTS[a${index}]`
)
const introSegments = clips.map((_, index) => `[v${index}][a${index}]`).join('')
const filter = [
  ...videoFilters,
  ...audioFilters,
  // The closing ping-pong plays under the greeting without repeating source audio.
  `anullsrc=r=48000:cl=stereo:d=${endingLoopDuration}[a${endingIndex}]`,
  `${introSegments}[v${endingIndex}][a${endingIndex}]concat=n=${inputs.length}:v=1:a=1[video][families]`,
  `[${inputs.length}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration=${totalDuration},asetpts=PTS-STARTPTS,afade=t=out:st=${totalDuration - musicFadeDuration}:d=${musicFadeDuration}[music]`,
  `[families][music]amix=inputs=2:duration=first:weights='0.72 2.1':normalize=0,alimiter=limit=0.95:level=false:latency=true[audio]`,
].join(';')

encode([
  ...inputs.flatMap((source, index) => index === 0
    ? ['-ss', String(opener.inPoint), '-i', join('public', opener.originalSource)]
    : ['-i', join('public', source)]),
  '-i', join('public', relayMusicSource),
  '-filter_complex_threads', '2', '-filter_complex', filter,
  '-map', '[video]', '-map', '[audio]',
  '-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p',
  '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', join(target, basename(mobileRelaySource)),
])

for (const [index, clip] of clips.entries()) {
  encode([
    '-ss', String(clip.duration - .1), '-i', join('public', clip.src),
    '-vf', 'scale=360:640', '-frames:v', '1', '-q:v', '3', join(target, `last-${index}.jpg`),
  ])
}
