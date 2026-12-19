import * as tf from '@tensorflow/tfjs-core'
import '@tensorflow/tfjs-backend-webgl'
// Use the MoveNet entry point to leave the other detector runtimes out of the camera bundle.
import { load } from '@tensorflow-models/pose-detection/dist/movenet/detector.js'
import { MULTIPOSE_LIGHTNING } from '@tensorflow-models/pose-detection/dist/movenet/constants.js'
import { TrackerType } from '@tensorflow-models/pose-detection/dist/calculators/types.js'
import type { Pose } from '@tensorflow-models/pose-detection'
import { clamp, mix, project, type Point } from './geometry.ts'
import type { Target } from './flight.ts'

interface Joint extends Point { vx: number; vy: number; seen: number }
interface Person { id: number; seen: number; joints: Map<string, Joint> }
export interface TrackedTarget extends Target { joints: Record<string, Point> }
const JOINT_HOLD = 300
const PERSON_HOLD = 650

export async function createPoseTracker() {
  if (!await tf.setBackend('webgl')) throw new Error('Camera tracking needs WebGL.')
  await tf.ready()
  const requested = Number(new URLSearchParams(location.search).get('poseSize'))
  const resolution = [160, 192, 224, 256].includes(requested) ? requested : 256
  const detector = await load({
    modelType: MULTIPOSE_LIGHTNING,
    multiPoseMaxDimension: resolution,
    enableSmoothing: false,
    enableTracking: true,
    trackerType: TrackerType.Keypoint,
    minPoseScore: .25,
  })
  const people = new Map<number, Person>()
  const input = document.createElement('canvas')
  const context = input.getContext('2d')!
  let latency = 0
  let interval = 60
  let frames = 0

  function observe(poses: Pose[], stamp: number) {
    for (const pose of poses) {
      if (pose.id === undefined) continue
      const id = pose.id
      const person = people.get(id) ?? { id, seen: stamp, joints: new Map<string, Joint>() }
      people.set(id, person)
      person.seen = stamp
      for (const joint of pose.keypoints) {
        if (!joint.name || (joint.score ?? 0) < .28) continue
        const x = joint.x / input.width
        const y = joint.y / input.height
        const old = person.joints.get(joint.name)
        const dt = old ? (stamp - old.seen) / 1000 : 0
        if (!old || dt <= 0 || dt > .35) {
          person.joints.set(joint.name, { x, y, vx: 0, vy: 0, seen: stamp })
          continue
        }
        const alpha = 1 - Math.exp(-dt / .075)
        const sx = mix(old.x, x, alpha)
        const sy = mix(old.y, y, alpha)
        person.joints.set(joint.name, {
          x: sx, y: sy, vx: mix(old.vx, clamp((sx - old.x) / dt, -2, 2), alpha),
          vy: mix(old.vy, clamp((sy - old.y) / dt, -2, 2), alpha), seen: stamp,
        })
      }
    }
    for (const [id, person] of people) if (stamp - person.seen > PERSON_HOLD) people.delete(id)
  }

  return {
    get stats() { return { latency, interval, resolution, frames } },
    dispose: () => detector.dispose(),
    async infer(video: HTMLVideoElement, stamp: number) {
      const ratio = resolution / Math.max(video.videoWidth, video.videoHeight)
      const width = Math.round(video.videoWidth * ratio)
      const height = Math.round(video.videoHeight * ratio)
      if (input.width !== width || input.height !== height) {
        input.width = width
        input.height = height
      }
      context.drawImage(video, 0, 0, width, height)
      const poses = await detector.estimatePoses(input, undefined, stamp)
      observe(poses, stamp)
      const cost = performance.now() - stamp
      latency = frames <= 1 ? cost : mix(latency, cost, .14)
      frames++
      if (frames % 12 === 0) {
        interval = clamp(latency * 1.4, 55, 190)
      }
    },
    targets(stamp: number, videoAspect: number, mirror: boolean): TrackedTarget[] {
      const targets: TrackedTarget[] = []
      for (const person of people.values()) {
        if (stamp - person.seen > PERSON_HOLD) continue
        const joints: Record<string, Point> = {}
        for (const [name, joint] of person.joints) {
          const age = stamp - joint.seen
          if (age > JOINT_HOLD) continue
          const dt = clamp(age / 1000, 0, .09)
          joints[name] = project({ x: joint.x + joint.vx * dt, y: joint.y + joint.vy * dt }, videoAspect, mirror)
        }
        const torso = [joints.left_shoulder, joints.right_shoulder, joints.left_hip, joints.right_hip].filter(Boolean)
        if (torso.length < 2) continue
        const bounds = torso.map(p => p.x)
        const heights = torso.map(p => p.y)
        const center = { x: (Math.min(...bounds) + Math.max(...bounds)) / 2, y: (Math.min(...heights) + Math.max(...heights)) / 2 }
        if (center.x < 0 || center.x > 1 || center.y < 0 || center.y > 1) continue
        const hands = ['left', 'right'].flatMap(side => {
          const wrist = joints[side + '_wrist']
          const elbow = joints[side + '_elbow']
          if (!wrist || wrist.x < 0 || wrist.x > 1 || wrist.y < 0 || wrist.y > 1) return []
          return [elbow ? { x: clamp(mix(elbow.x, wrist.x, 1.12), 0, 1), y: clamp(mix(elbow.y, wrist.y, 1.12), 0, 1) } : wrist]
        })
        const scale = Math.max(Math.max(...bounds) - Math.min(...bounds), (Math.max(...heights) - Math.min(...heights)) * .56)
        targets.push({ id: person.id, center, hands, scale, joints })
      }
      return targets
    },
  }
}
