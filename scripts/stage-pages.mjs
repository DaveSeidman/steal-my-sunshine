import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { clips, mobileRelaySource, relayMusicSource } from '../src/relay-timeline.mjs'

const relayAssets = [
  'favicon.png',
  'music/recording-steal-my-sunshine-full-25s.mp3',
  relayMusicSource,
  'test-videos/start-video-teaser-pingpong.mp4',
  'test-videos/start-video-teaser-pingpong.gif',
  'test-videos/relay-email-sequential-fades.gif',
  'test-videos/relay-posters/start-teaser.jpg',
  'test-videos/instructions/hot-potato-silhouettes.mp4',
  'test-videos/instructions/hot-potato-silhouettes.jpg',
  'test-videos/instructions/hot-potato-silhouettes.gif',
  'test-videos/coconut-ending-pingpong.mp4',
  mobileRelaySource,
  ...clips.flatMap(clip => [clip.src, clip.poster]),
  ...clips.map((_, index) => `test-videos/mobile-relay/last-${index}.jpg`),
]

for (const asset of relayAssets) {
  const destination = join('dist', asset)
  await mkdir(dirname(destination), { recursive: true })
  await copyFile(join('public', asset), destination)
}

async function stageRoute(route, source) {
  const directory = join('dist', route)
  await mkdir(directory, { recursive: true })
  await copyFile(source, join(directory, 'index.html'))
}

await stageRoute('instructions', 'dist/invite/index.html')
await stageRoute('preview-email-request', 'dist/email-draft.html')
await stageRoute('preview-email-response', 'dist/email-draft.html')
await mkdir('dist/final', { recursive: true })
await rename('dist/relay-preview.html', 'dist/final/index.html')
await writeFile('dist/.nojekyll', '')
