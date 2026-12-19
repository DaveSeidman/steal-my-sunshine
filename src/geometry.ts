export interface Point { x: number; y: number }
export const ASPECT = 16 / 9
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, (a.y - b.y) / ASPECT)

export function project(p: Point, videoAspect: number, mirror: boolean): Point {
  const xScale = Math.max(1, videoAspect / ASPECT)
  const yScale = Math.max(1, ASPECT / videoAspect)
  return { x: .5 + (p.x - .5) * xScale * (mirror ? -1 : 1), y: .5 + (p.y - .5) * yScale }
}
