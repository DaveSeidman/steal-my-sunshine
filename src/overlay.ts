import type { Flight } from './flight.ts'
import type { Point } from './geometry.ts'
import type { TrackedTarget } from './pose.ts'

const bones = [
  ['left_shoulder', 'right_shoulder'], ['left_hip', 'right_hip'],
  ...['left', 'right'].flatMap(side => [['shoulder', 'elbow'], ['elbow', 'wrist'],
    ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle']].map(pair => pair.map(joint => side + '_' + joint))),
]
const colors = ['#e58d72', '#b9b5eb', '#f5be73', '#7fc0ab', '#e39bb2', '#9eb9de']

export function overlay(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const line = (a: Point, b: Point) => {
    ctx.beginPath()
    ctx.moveTo(a.x * canvas.width, a.y * canvas.height)
    ctx.lineTo(b.x * canvas.width, b.y * canvas.height)
    ctx.stroke()
  }
  const circle = (p: Point, radius: number, outline = false) => {
    ctx.beginPath()
    ctx.arc(p.x * canvas.width, p.y * canvas.height, radius * canvas.width, 0, Math.PI * 2)
    if (outline) ctx.stroke()
    else ctx.fill()
  }

  return (targets: TrackedTarget[], flight: Flight | undefined, trail: Point[], demo: boolean, debug: boolean, time: number) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineCap = 'round'
    for (const target of targets) {
      const joint = target.joints
      const active = target.id === flight?.focus
      if (demo) {
        const tone = colors[(target.id - 1) % colors.length]
        ctx.strokeStyle = tone
        ctx.fillStyle = tone
        ctx.lineWidth = canvas.width * .017
        line(joint.left_hip, joint.left_ankle)
        line(joint.right_hip, joint.right_ankle)
        line(joint.left_shoulder, joint.left_elbow)
        line(joint.right_shoulder, joint.right_elbow)
        line(joint.right_elbow, joint.right_wrist)
        ctx.lineWidth = canvas.width * .061
        line({ x: target.center.x, y: target.center.y - .035 }, { x: target.center.x, y: target.center.y + .12 })
        circle(joint.nose, .028)
      }
      if (active && flight.anchor && flight.phase !== 'DEPART') {
        const x = target.center.x * canvas.width
        const y = Math.max(.17, (joint.nose?.y ?? target.center.y - .11) - .075) * canvas.height
        const size = canvas.width * .018
        ctx.beginPath()
        ctx.moveTo(x - size, y - size / 2)
        ctx.lineTo(x + size, y - size / 2)
        ctx.lineTo(x, y + size)
        ctx.closePath()
        ctx.fillStyle = '#fff0ae'
        ctx.fill()
        ctx.strokeStyle = '#351720'
        ctx.lineWidth = Math.max(1, size * .15)
        ctx.stroke()
      }
      if (debug) {
        ctx.lineWidth = 2
        ctx.strokeStyle = '#79f4da'
        ctx.fillStyle = '#e2fff7'
        for (const [a, b] of bones) if (joint[a] && joint[b]) line(joint[a], joint[b])
        for (const p of Object.values(joint)) circle(p, .004)
        ctx.font = 'bold 14px system-ui'
        ctx.fillText('#' + target.id, target.center.x * canvas.width, target.center.y * canvas.height)
      }
    }
    if (!flight) return
    trail.forEach((p, i) => {
      ctx.fillStyle = 'rgba(255,157,59,' + (.022 * (i + 1)) + ')'
      circle(p, .019 + .001 * i)
    })
    if (!flight.anchor || flight.phase === 'DEPART') return
    ctx.strokeStyle = '#fff1a7'
    ctx.lineWidth = Math.max(2, canvas.width * .003)
    circle(flight.anchor, .034 + .006 * Math.sin(time * 9), true)
    if (flight.phase === 'LAND/HOLD') return
    ctx.strokeStyle = '#ffe6a08c'
    ctx.setLineDash([3, 7])
    line(flight.position, flight.anchor)
    ctx.setLineDash([])
  }
}
