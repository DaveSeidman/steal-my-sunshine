import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { clips, mobileRelaySource } from '../src/relay-timeline.mjs'

const relayAssets = [
  'favicon.png',
  'music/recording-steal-my-sunshine-25s.mp3',
  'music/relay-steal-my-sunshine-24_5s.mp3',
  'test-videos/start-video-teaser-pingpong.mp4',
  'test-videos/start-video-teaser-pingpong.gif',
  'test-videos/relay-email-sequential-fades.gif',
  'test-videos/relay-posters/start-teaser.jpg',
  'test-videos/instructions/handoff-dots-portrait.mp4',
  'test-videos/instructions/handoff-dots-portrait.jpg',
  'test-videos/instructions/handoff-dots-portrait.gif',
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
await stageRoute('final', 'dist/relay-preview.html')
await rename('dist/relay-preview.html', 'dist/index.html')
await writeFile('dist/.nojekyll', '')
