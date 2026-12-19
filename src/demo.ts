import type { TrackedTarget } from './pose.ts'

export function demoTargets(count: number, time: number, scenario: string): TrackedTarget[] {
  return Array.from({ length: count }, (_, index) => {
    const x = .11 + .78 * (index + .5) / count + .009 * Math.sin(time * 2 + index)
      + (scenario === 'overlap' && index === 1 ? -.65 / count * Math.sin(time * 1.4) ** 2 : 0)
    const y = .60 + .037 * Math.sin(index * 2.6)
    const hand = { x: x + .045 * Math.cos(time * 1.45 + index), y: y - .12 + .042 * Math.sin(time * 1.7 + index) }
    return {
      id: index + 1,
      center: { x, y },
      scale: .13,
      hands: scenario === 'miss' && index === Math.floor(count / 2) ? [] : [hand],
      joints: {
        nose: { x, y: y - .15 },
        left_shoulder: { x: x - .032, y: y - .07 },
        right_shoulder: { x: x + .032, y: y - .07 },
        left_elbow: { x: x - .05, y: y + .035 },
        right_elbow: { x: x + .05, y: y + .02 },
        right_wrist: hand,
        left_hip: { x: x - .024, y: y + .15 },
        right_hip: { x: x + .024, y: y + .15 },
        left_ankle: { x: x - .036, y: y + .30 },
        right_ankle: { x: x + .037, y: y + .30 },
      },
    }
  })
}
