import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { clips, endingLoopSource, relayMusicSource } from '../src/relay-timeline.mjs'

const relayAssets = [
  'favicon.png',
  'fonts/OFL-story-script.txt',
  'fonts/story-script-latin.woff2',
  'fonts/story-script-latin-ext.woff2',
  'models/blaze-face-short-range.tflite',
  'mediapipe/wasm/vision_wasm_internal.js',
  'mediapipe/wasm/vision_wasm_internal.wasm',
  'mediapipe/wasm/vision_wasm_nosimd_internal.js',
  'mediapipe/wasm/vision_wasm_nosimd_internal.wasm',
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
if (process.env.SUNSHINE_SLUGS_FILE) {
  const slugs = JSON.parse(await readFile(process.env.SUNSHINE_SLUGS_FILE, 'utf8'))
  if (!Array.isArray(slugs) || new Set(slugs).size !== slugs.length
    || slugs.some(slug => typeof slug !== 'string' || slug.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) {
    throw new Error('Expected unique, lowercase household slugs.')
  }
  for (const slug of slugs) await stageRoute(`user/${slug}`, 'dist/final/index.html')
}
await writeFile('dist/.nojekyll', '')
