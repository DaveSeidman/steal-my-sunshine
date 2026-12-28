import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { clips, endingLoopSource, relayMusicSource } from '../src/relay-timeline.mjs'

const relayAssets = [
  'favicon.png',
  'models/blaze-face-short-range.tflite',
  relayMusicSource,
  'test-videos/clay-start-teaser.mp4',
  'test-videos/clay-start-teaser.gif',
  'test-videos/clay-photo-email-teaser.gif',
  'test-videos/relay-posters/clay-start-teaser.jpg',
  endingLoopSource,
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
