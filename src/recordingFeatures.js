import { NORMALIZATION_SETTINGS, normalizeHand } from './normalization.js'
import { summarizeMeasurements } from './poseMeasurements.js'
import { buildPoseVector } from './poseVector.js'

export const FEATURE_VERSION = 'static-pose-v2.1'
const windowMs = 150
const minimumSamples = 3
const minimumConfidence = NORMALIZATION_SETTINGS.handednessWarningThreshold

export const JOINT_VECTOR_VERSION = 'mean-normalized-joints-v001'

// Use an identical feature recipe for saved reference frames and live samples.
export function buildJointVector(samples) {
  const values = samples[0].points.flatMap((_, index) => ['x', 'y', 'z'].map(axis =>
    samples.reduce((sum, sample) => sum + sample.points[index][axis], 0) / samples.length))
  return { version: JOINT_VECTOR_VERSION, values }
}

export function buildRecordingVectors(samples) {
  const measurements = summarizeMeasurements(samples)
  return { jointVector: buildJointVector(samples), poseVector: buildPoseVector(measurements), measurements }
}

// Use the same usable frames for both representations. The marked pose anchors
// a short window without requiring the signer to hold the letter for a fixed time.
export function sampleTargetWindow({ letter, pose, frames }) {
  if (letter === 'J' || letter === 'Z') throw new Error('This recipe summarizes static poses. J and Z need a motion recipe.')
  if (!Number.isFinite(pose)) throw new Error('Mark Target pose, then track the interval again.')
  const targetMs = pose * 1000
  const nearby = frames.filter(frame => Math.abs(frame.timestampMs - targetMs) <= windowMs)
  const excluded = []
  const samples = []
  for (const frame of nearby) {
    const hand = frame.hands[0]
    const side = hand?.handedness?.[0]
    if (frame.hands.length !== 1 || !['Left', 'Right'].includes(side?.categoryName) ||
        !Number.isFinite(side.score) || side.score < minimumConfidence) {
      excluded.push({ timestampMs: frame.timestampMs, reason: 'Expected one confidently identified hand.' })
      continue
    }
    const normalized = normalizeHand(hand)
    if (!normalized.valid) {
      excluded.push({ timestampMs: frame.timestampMs, reason: normalized.reason })
      continue
    }
    samples.push({ timestampMs: frame.timestampMs, handedness: side.categoryName, points: normalized.normalizedLandmarks,
      palmOrientation: normalized.palmOrientation, scaleMeters: normalized.scaleMeters, imageWrist: normalized.imageWrist })
  }
  if (samples.length < minimumSamples) {
    throw new Error(`Only ${samples.length} usable samples near Target pose. Choose a clearer frame inside the hold and retrack.`)
  }
  if (new Set(samples.map(sample => sample.handedness)).size !== 1) {
    throw new Error('Handedness changes near Target pose. Inspect the tracking before generating features.')
  }
  const representative = samples.reduce((closest, sample) =>
    Math.abs(sample.timestampMs - targetMs) < Math.abs(closest.timestampMs - targetMs) ? sample : closest)
  if (Math.abs(representative.timestampMs - targetMs) > 75) {
    throw new Error('Tracking is missing at the marked target pose. Choose a nearby tracked moment and retrack.')
  }
  return {
    schemaVersion: 1, version: FEATURE_VERSION, letter, targetMs,
    settings: { windowMs, minimumSamples, minimumConfidence, normalization: NORMALIZATION_SETTINGS },
    representativeTimestampMs: representative.timestampMs, samples, excluded,
  }
}

// Recognition still uses the original vectors. Demo extraction shares only
// the target samples and mean joint coordinates, not the scoring descriptors.
export function generateRecordingFeatures(result) {
  const target = sampleTargetWindow(result)
  return { ...target, ...buildRecordingVectors(target.samples) }
}

// Keep the feature file identifiable independently of the preview that generated it.
export function recordingFeatureFile(draft, features) {
  return { ...features, recordingId: draft.metadata.recordingId, inputSha256: draft.metadata.inputSha256,
    interval: { startMs: draft.annotation.startMs, endMs: draft.annotation.endMs } }
}
