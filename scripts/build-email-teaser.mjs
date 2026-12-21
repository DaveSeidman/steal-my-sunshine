import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clips } from '../src/relay-timeline.mjs'

const speed = 1.5
const fps = 20
const frame = 'scale=168:298:force_original_aspect_ratio=increase:flags=lanczos,crop=168:298,setsar=1'
const output = process.argv[2] ?? 'public/test-videos/relay-email-sequential-20fps.gif'
const sourceClips = clips.slice(0, 4)
const work = await mkdtemp(join(tmpdir(), 'sunshine-email-'))

function encode(args) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' })
}

try {
  const stills = sourceClips.map((clip, index) => {
    const input = join('public', clip.src)
    const first = join(work, `first-${index}.png`)
    const last = join(work, `last-${index}.png`)
    const dim = `${frame},lutrgb=r=val*0.38:g=val*0.38:b=val*0.38`
    encode(['-i', input, '-vf', dim, '-frames:v', '1', first])
    encode(['-ss', String(clip.duration - .12), '-i', input, '-vf', dim, '-frames:v', '1', last])
    return { first, last }
  })

  const segments = sourceClips.map((activeClip, activeIndex) => {
    const segment = join(work, `segment-${activeIndex}.mkv`)
    const inputs = sourceClips.flatMap((clip, index) => index === activeIndex
      ? ['-i', join('public', clip.src)]
      : ['-loop', '1', '-framerate', String(fps), '-i', index < activeIndex ? stills[index].last : stills[index].first])
    const filters = sourceClips.map((_, index) => index === activeIndex
      ? `[${index}:v]trim=duration=${activeClip.duration},setpts=(PTS-STARTPTS)/${speed},fps=${fps},${frame}[p${index}]`
      : `[${index}:v]setsar=1[p${index}]`)
    const panels = sourceClips.map((_, index) => `[p${index}]`).join('')
    encode([
      ...inputs, '-filter_complex_threads', '1',
      '-filter_complex', `${filters.join(';')};${panels}hstack=inputs=4:shortest=1,format=rgb24[strip]`,
      '-map', '[strip]', '-c:v', 'ffv1', segment,
    ])
    return segment
  })

  const playlist = join(work, 'playlist.txt')
  await writeFile(playlist, segments.map((_, index) => `file 'segment-${index}.mkv'`).join('\n'))
  encode([
    '-f', 'concat', '-safe', '0', '-i', playlist,
    '-filter_complex_threads', '1',
    '-filter_complex', '[0:v]split[a][b];[a]palettegen=max_colors=80:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle',
    '-loop', '0', output,
  ])
} finally {
  await rm(work, { recursive: true, force: true })
}
