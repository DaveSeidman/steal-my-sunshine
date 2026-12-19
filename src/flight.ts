import { clamp, distance, mix, type Point } from './geometry.ts'

export interface Target {
  id: number
  center: Point
  hands: Point[]
  scale: number
}
export type Phase = 'ENTER' | 'SEEK' | 'APPROACH' | 'LAND/HOLD' | 'DEPART' | 'RECOVER' | 'EXIT' | 'DONE'

export const BPM = 104
export const BEATS_PER_BAR = 4
export const BEAT = 60 / BPM
export const BAR = BEATS_PER_BAR * BEAT
export const SEAM = { y: .48, radius: .037, velocity: .32, margin: .16 }
const canonical = (x: number) => ({ x, y: SEAM.y })

// Quintic with zero endpoint acceleration, explicit position and velocity.
function bridge(a: number, b: number, va: number, vb: number, elapsed: number, duration: number) {
  const t = clamp(elapsed / duration, 0, 1)
  const d = b - a - va * duration
  const v = (vb - va) * duration
  return a + va * duration * t + (10 * d - 4 * v) * t ** 3 + (7 * v - 15 * d) * t ** 4 + (6 * d - 3 * v) * t ** 5
}

export class Flight {
  readonly roster: number[]
  readonly duration: number
  readonly exitAt: number
  readonly visited = new Set<number>()
  phase: Phase = 'ENTER'
  position = canonical(-SEAM.margin)
  velocity: Point = { x: SEAM.velocity, y: 0 }
  focus?: number
  private active?: number
  anchor?: Point
  private exitOrigin?: { p: Point; v: Point }
  private slot = -1
  private contact?: { id: number; since: number }
  private held?: number
  private attempted = new Set<number>()

  constructor(targets: Target[]) {
    this.roster = [...targets].sort((a, b) => a.center.x - b.center.x).slice(0, 6).map(target => target.id)
    this.exitAt = (1 + this.roster.length) * BAR
    this.duration = (2 + this.roster.length) * BAR
  }

  update(time: number, dt: number, targets: Target[]) {
    this.anchor = undefined
    this.focus = undefined
    if (time < BAR) {
      const coast = .5
      this.position = canonical(time < coast ? -SEAM.margin + SEAM.velocity * time :
        bridge(0, .18, SEAM.velocity, 0, time - coast, BAR - coast))
      return
    }
    if (time >= this.exitAt) {
      this.active = undefined
      const origin = this.exitOrigin ??= { p: this.position, v: this.velocity }
      const elapsed = time - this.exitAt
      const blend = BAR - .5
      const end = 1 + SEAM.margin
      this.phase = time >= this.duration ? 'DONE' : 'EXIT'
      this.position = elapsed >= blend
        ? canonical(end - SEAM.velocity * clamp(BAR - elapsed, 0, .5))
        : {
            x: bridge(origin.p.x, 1, origin.v.x, SEAM.velocity, elapsed, blend),
            y: bridge(origin.p.y, SEAM.y, origin.v.y, 0, elapsed, blend),
          }
      return
    }

    const slot = Math.floor((time - BAR) / BAR + 1e-9)
    const slotTime = time - (slot + 1) * BAR
    if (slot !== this.slot) {
      if (this.active !== undefined && (this.held === undefined || this.held === this.active)) this.attempted.add(this.active)
      this.slot = slot
      this.contact = undefined
      this.held = undefined
      this.active = this.roster.find(id => !this.visited.has(id) && !this.attempted.has(id))
    }
    const candidates = targets.filter(target => this.roster.includes(target.id))
    const closest = (target: Target) => target.hands.reduce<Point | undefined>((best, hand) =>
      !best || distance(hand, this.position) < distance(best, this.position) ? hand : best, undefined)
    let target = candidates.find(person => person.id === (this.held ?? this.active))
    const onBeat = slotTime >= BEAT
    const departing = slotTime >= 3 * BEAT
    if (!departing && !this.held) {
      const intercept = candidates.find(person => person.id !== this.active && !this.visited.has(person.id)
        && person.hands.some(hand => distance(hand, this.position) < clamp(person.scale * .32, .025, .065)))
      if (intercept) target = intercept
    }
    this.focus = target?.id
    this.anchor = target && closest(target)
    const near = this.anchor !== undefined && target &&
      distance(this.anchor, this.position) < clamp(target.scale * .40, .033, .085)
    if (near && target && !departing) {
      if (this.contact?.id !== target.id) this.contact = { id: target.id, since: time }
      if (onBeat && time - this.contact.since >= .11) {
        this.held = target.id
        this.visited.add(target.id)
      }
    } else {
      this.contact = undefined
    }
    this.phase = departing ? 'DEPART' : this.held && this.anchor ? 'LAND/HOLD' : !this.anchor
      ? 'RECOVER' : distance(this.position, this.anchor) < .16 ? 'APPROACH' : 'SEEK'
    const destination = departing
      ? { x: clamp((this.anchor?.x ?? this.position.x) + .09, .1, .94), y: .34 }
      : this.anchor ?? { x: mix(.25, .8, (slot + 1) / (this.roster.length + 1)), y: .43 }
    const spring = this.phase === 'LAND/HOLD' ? 30 : 22
    const wander = this.phase === 'LAND/HOLD' ? .005 : .024
    const ax = spring * (destination.x - this.position.x + Math.sin(time * 5) * wander) - 8 * this.velocity.x
    const ay = spring * (destination.y - this.position.y + Math.cos(time * 4) * wander) - 8 * this.velocity.y
    const limiter = Math.min(1, 5 / (Math.hypot(ax, ay) || 1))
    this.velocity.x += ax * limiter * dt
    this.velocity.y += ay * limiter * dt
    this.position.x += this.velocity.x * dt
    this.position.y += this.velocity.y * dt
  }
}
