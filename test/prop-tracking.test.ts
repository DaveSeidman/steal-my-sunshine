import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PropTrack, yellowBlobs } from '../src/prop-tracking.ts'

test('yellow components stay separate and reject pixel noise and muted background colors', () => {
  const width = 16
  const height = 8
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (const [x, y] of [[2, 2], [2, 3], [3, 2], [3, 3], [9, 2], [9, 3], [10, 2], [10, 3], [5, 5]]) {
    rgba.set([242, 210, 24, 255], (y * width + x) * 4)
  }
  for (const [x, y] of [[12, 5], [12, 6], [13, 5], [13, 6]]) {
    rgba.set([160, 150, 73, 255], (y * width + x) * 4)
  }
  const blobs = yellowBlobs(rgba, width, height)
  assert.deepEqual(blobs.map(blob => blob.x), [3 / 16, 10 / 16])
})

test('tracking prefers motion continuity, predicts briefly, and reacquires after loss', () => {
  const tracker = new PropTrack()
  const prop = { x: .2, y: .4, area: .008, chroma: 160 }
  const distraction = { x: .8, y: .4, area: .07, chroma: 160 }
  tracker.update([prop], 0)
  assert.equal(tracker.update([{ ...prop, x: .24 }, distraction], .06).detection?.x, .24)
  const missing = tracker.update([], .12)
  assert.equal(missing.detection, undefined)
  assert.ok(missing.display!.x > .24)
  assert.equal(tracker.update([], .4).display, undefined)
  assert.equal(tracker.update([distraction], .46).detection, distraction)
})
