import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { clips } from '../src/relay-timeline.mjs'

const relayAssets = [
  'favicon.png',
  'test-videos/start-video-teaser-pingpong.mp4',
  'test-videos/start-video-teaser-pingpong.gif',
  'test-videos/relay-posters/start-teaser.jpg',
  'test-videos/relay-posters/start.jpg',
  'test-videos/relay-posters/clip-1-revised.jpg',
  'test-videos/relay-posters/clip-2-revised.jpg',
  'test-videos/relay-posters/clip-3.jpg',
  'test-videos/relay-posters/coconut.jpg',
  'test-videos/relay-audio/clip-1-kling-clip3-style-with-audio.mp4',
  'test-videos/relay-audio/clip-2-kling-clip3-style-with-audio.mp4',
  'test-videos/relay-audio/clip-3-kling-full-with-audio.mp4',
  'test-videos/coconut-the-cat-final-portrait.mp4',
  'test-videos/coconut-ending-pingpong.mp4',
  'test-videos/mobile-relay/rail.mp4',
  ...clips.map((_, index) => `test-videos/mobile-relay/last-${index}.jpg`),
]

for (const asset of relayAssets) {
  const destination = join('dist', asset)
  await mkdir(dirname(destination), { recursive: true })
  await copyFile(join('public', asset), destination)
}

// Reduce the 1080p opener's download size for visitors on mobile data.
execFileSync('ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-y',
  '-i', 'public/test-videos/start-video.mp4',
  '-vf', 'scale=720:1280',
  '-c:v', 'libx264', '-preset', 'fast', '-crf', '22', '-pix_fmt', 'yuv420p',
  '-c:a', 'copy', '-movflags', '+faststart',
  'dist/test-videos/start-video.mp4',
], { stdio: 'inherit' })

await rename('dist/relay-preview.html', 'dist/index.html')
await writeFile('dist/.nojekyll', '')
