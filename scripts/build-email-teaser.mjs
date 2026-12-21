import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clips } from '../src/relay-timeline.mjs'

const speed = 1.5
const fps = 20
const fadeSeconds = .5
const frame = 'scale=168:298:force_original_aspect_ratio=increase:flags=lanczos,crop=168:298,setsar=1'
const dim = 'lutrgb=r=val*0.38:g=val*0.38:b=val*0.38'
const output = process.argv[2] ?? 'public/test-videos/relay-email-sequential-fades.gif'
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
    encode(['-i', input, '-vf', frame, '-frames:v', '1', first])
    encode(['-ss', String(clip.duration - .12), '-i', input, '-vf', frame, '-frames:v', '1', last])
    return { first, last }
  })

  const segments = sourceClips.map((activeClip, activeIndex) => {
    const segment = join(work, `segment-${activeIndex}.mkv`)
    const inputs = sourceClips.flatMap((clip, index) => index === activeIndex
      ? ['-i', join('public', clip.src)]
      : ['-loop', '1', '-framerate', String(fps), '-i', index < activeIndex ? stills[index].last : stills[index].first])
    const duration = activeClip.duration / speed
    const filters = sourceClips.map((_, index) => {
      const isActive = index === activeIndex
      const isLeaving = index === activeIndex - 1
      if (!isActive && !isLeaving) return `[${index}:v]setsar=1,format=gbrp,${dim}[p${index}]`
      const normalize = isActive
        ? `trim=duration=${activeClip.duration},setpts=(PTS-STARTPTS)/${speed},fps=${fps},${frame}`
        : 'setsar=1'
      const fade = isLeaving
        ? `max(0,1-T/${fadeSeconds})`
        : activeIndex === sourceClips.length - 1
          ? `min(1,min(T/${fadeSeconds},max(0,(${duration}-T)/${fadeSeconds})))`
          : `min(1,T/${fadeSeconds})`
      return [
        `[${index}:v]${normalize},format=gbrp,split[bright${index}][tint${index}]`,
        `[tint${index}]${dim}[dim${index}]`,
        `[bright${index}][dim${index}]blend=all_expr='B+(A-B)*${fade}'[p${index}]`,
      ].join(';')
    })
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
