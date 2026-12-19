import { clamp, mix, type Point } from './geometry.ts'

interface Blobs {
  chroma: number
  x: number
  y: number
  area: number
}

// A small connected-components pass rejects isolated yellow pixels and keeps
// unrelated yellow objects from averaging into a single false center.
export function yellowBlobs(rgba: Uint8ClampedArray, width: number, height: number): Blobs[] {
  const count = width * height
  const mask = new Uint8Array(count)
  for (let i = 0; i < count; i++) {
    const p = i * 4
    const r = rgba[p]
    const g = rgba[p + 1]
    const b = rgba[p + 2]
    if (r > 155 && g > 110 && g > r * .67 && g < r * 1.10 && b < Math.min(r, g) * .55) mask[i] = 1
  }
  const queue = new Int32Array(count)
  const blobs: Blobs[] = []
  for (let i = 0; i < count; i++) {
    if (!mask[i]) continue
    let end = 1
    let xSum = 0
    let ySum = 0
    let chroma = 0
    queue[0] = i
    mask[i] = 0
    for (let head = 0; head < end; head++) {
      const pixel = queue[head]
      const x = pixel % width
      const color = pixel * 4
      chroma += Math.min(rgba[color], rgba[color + 1]) - rgba[color + 2]
      xSum += x
      ySum += Math.floor(pixel / width)
      if (x > 0) add(pixel - 1)
      if (x < width - 1) add(pixel + 1)
      if (pixel >= width) add(pixel - width)
      if (pixel + width < count) add(pixel + width)
    }
    if (end >= 4 && end <= count * .12 && chroma / end >= 96) {
      blobs.push({ x: (xSum / end + .5) / width, y: (ySum / end + .5) / height, area: end / count, chroma: chroma / end })
    }

    function add(pixel: number) {
      if (!mask[pixel]) return
      mask[pixel] = 0
      queue[end++] = pixel
    }
  }
  return blobs
}

export class PropTrack {
  private last?: Blobs
  private velocity: Point = { x: 0, y: 0 }
  private seen = 0

  reset() {
    this.last = undefined
    this.velocity = { x: 0, y: 0 }
    this.seen = 0
  }

  update(blobs: Blobs[], time: number) {
    if (time < this.seen || time - this.seen > .27) this.reset()
    const previous = this.last
    const dt = time - this.seen
    const expected = previous && this.predict(dt)
    let best: Blobs | undefined
    let bestScore = -Infinity
    for (const blob of blobs) {
      const gap = expected ? Math.hypot(blob.x - expected.x, blob.y - expected.y) : 0
      if (expected && gap > .12 + dt * .55) continue
      const sizeChange = previous ? Math.abs(Math.log(blob.area / previous.area)) : 0
      const colorScore = blob.chroma / 45
      const score = expected ? colorScore - gap * 8 - sizeChange * .21 : colorScore + Math.log(blob.area) * .18
      if (score > bestScore) {
        best = blob
        bestScore = score
      }
    }
    if (best && previous && dt > 0) {
      this.velocity = {
        x: mix(this.velocity.x, clamp((best.x - previous.x) / dt, -3, 3), .55),
        y: mix(this.velocity.y, clamp((best.y - previous.y) / dt, -3, 3), .55),
      }
    }
    if (best) {
      this.last = best
      this.seen = time
    }
    return { detection: best, display: this.last && (best ?? this.predict(Math.min(dt, .12))) }
  }

  private predict(seconds: number): Blobs {
    const last = this.last!
    return {
      x: clamp(last.x + this.velocity.x * seconds, 0, 1),
      y: clamp(last.y + this.velocity.y * seconds, 0, 1),
      area: last.area,
      chroma: last.chroma,
    }
  }
}
