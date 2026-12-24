import { revisionLandmarks } from './extraction.js'
import { MathUtils, Vector3 } from 'three'
import { revisionAnnotation, staticTime } from './gestureAnnotation.js'
import { normalizeHand } from './normalization.js'
import { buildJointVector, sampleTargetWindow } from './recordingFeatures.js'

export const demoFeatureName = 'demo-features.json'
export const demoVersion = 'static-demo-v1'
const names = ['index', 'middle', 'ring', 'pinky']
const bases = [5, 9, 13, 17]
const tips = [4, 8, 12, 16, 20]

// Use the same palm coordinates as the experimental V2 generator. Distances
// are in palm widths. Mirror the depth convention for the other hand.
function measureHand(values, samples) {
  const side = samples[0].handedness
  const point = i => new Vector3(-values[i * 3], values[i * 3 + 1],
    values[i * 3 + 2] * (side === 'Right' ? -1 : 1))
  const segments = base => [0, 1, 2].map(j => point(base + j + 1).sub(point(base + j)))
  const fingers = bases.map((base, i) => {
    const [a, b, c] = segments(base)
    const length = a.length() + b.length() + c.length()
    const displacement = point(base + 3).sub(point(base))
    const straightness = displacement.length() / length
    const state = straightness > .92 && displacement.y > .78 * length ? 'extended'
      : straightness < .79 && displacement.y < 0 ? 'folded' : 'curved'
    const [u, v, w] = [a, b, c].map(s => s.normalize())
    return { name: names[i], state, straightness,
      bendDeg: [Math.max(0, MathUtils.radToDeg(Math.atan2(u.z, u.y))),
        MathUtils.radToDeg(u.angleTo(v)), MathUtils.radToDeg(v.angleTo(w))],
      fanDeg: -MathUtils.radToDeg(Math.atan2(u.x, u.y)) }
  })

  // Proximity suggests a possible contact. It cannot prove which side of
  // a finger a hidden thumb occupies, so keep the evidence for later review.
  const gaps = bases.map(i => point(i + 3).distanceTo(point(4)))
  const closest = gaps.indexOf(Math.min(...gaps))
  const votes = samples.filter(({ points }) => {
    const p = i => new Vector3().copy(points[i])
    const distances = bases.map(i => p(i + 3).distanceTo(p(4)))
    return distances[closest] === Math.min(...distances)
  }).length
  const normals = samples.map(s => new Vector3().copy(s.palmOrientation.zAxis))
  const mean = normals.reduce((sum, v) => sum.add(v), new Vector3()).normalize()
  const yaw = normals.map(v => Math.atan2(-v.x, v.z))
  // Unwrap around the first measurement when angles cross the +/- pi boundary.
  const yawRad = yaw.reduce((sum, a) => sum + (Math.abs(a - yaw[0]) > Math.PI
    ? a - Math.sign(a) * 2 * Math.PI : a), 0) / yaw.length
  return { side, normalizedJoints: values, fingers,
    thumb: { directions: segments(1).map(v => v.normalize().toArray()), gaps,
      nearest: names[closest], nearestVotes: votes },
    palm: { yawRad, maxDeviationDeg: Math.max(...normals.map(v => MathUtils.radToDeg(v.angleTo(mean)))) } }
}

// Retain approach measurements separately from playback timing. A null
// crossing means the clip did not show enough motion to estimate the order.
function approach(frames, targetMs, goal, side) {
  const path = []
  for (const frame of frames) {
    if (frame.timestampMs > targetMs || frame.hands.length !== 1) continue
    const hand = frame.hands[0]
    const sample = normalizeHand(hand)
    if (!sample.valid || hand.handedness?.[0]?.categoryName !== side) continue
    const distances = tips.map(i => {
      const { x, y, z } = sample.normalizedLandmarks[i]
      return Math.round(100 * Math.hypot(x - goal[3 * i], y - goal[3 * i + 1], z - goal[3 * i + 2]))
    })
    path.push({ relativeMs: Math.round(frame.timestampMs - targetMs), distances })
  }
  const halfwayMs = tips.map((_, i) => {
    const start = Math.max(0, ...path.slice(0, 4).map(row => row.distances[i]))
    if (start < 10 || path.length < 4) return null
    return path.find((row, j) => row.distances[i] < start / 2 &&
      path[j + 1]?.distances[i] < start / 2)?.relativeMs ?? null
  })
  return { path, halfwayMs }
}

// Call with validated draft inputs. No dependency on any saved recognition
// export. Reuse its target-window sampling so new and old takes agree.
export async function extractDemoFeatures({ metadata, annotation, landmarks }) {
  const { letter } = annotation
  const targetPoseMs = staticTime(annotation)
  if (targetPoseMs === null || ['J', 'Z'].includes(letter)) return { reason: 'Requires a static target pose.' }
  const frames = landmarks.frames
  let target
  try {
    target = sampleTargetWindow({ letter, pose: targetPoseMs / 1000, frames })
  } catch (error) {
    // Incomplete tracking is a valid draft but cannot supply a demonstration.
    return { reason: error.message }
  }
  const { samples } = target
  const { values } = buildJointVector(samples)
  for (const base of [1, ...bases]) {
    for (let i = base; i < base + 3; i++) {
      if (new Vector3().fromArray(values, i * 3).distanceTo(new Vector3().fromArray(values, i * 3 + 3)) < 1e-6) {
        return { reason: 'Collapsed finger segment at the target pose.' }
      }
    }
  }
  const hand = measureHand(values, samples)
  // Keep the full measured orientation as well as the smoothed presentation yaw.
  hand.palm.axes = samples.find(s => s.timestampMs === target.representativeTimestampMs).palmOrientation
  const bytes = new TextEncoder().encode(JSON.stringify([metadata, revisionAnnotation(annotation), revisionLandmarks(landmarks)]))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const sourceRevision = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  return { features: { schemaVersion: 1, version: demoVersion, samplingVersion: target.version,
    recordingId: metadata.recordingId, inputSha256: metadata.inputSha256, letter, sourceRevision,
    keyPoses: [{ timestampMs: targetPoseMs, sampleCount: samples.length, excludedCount: target.excluded.length,
      hands: [{ ...hand, approach: approach(frames, targetPoseMs, values, hand.side) }] }] } }
}
