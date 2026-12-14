import { NORMALIZATION_SETTINGS, normalizeHand } from './normalization.js'
import { buildRecordingVectors, FEATURE_VERSION, JOINT_VECTOR_VERSION } from './recordingFeatures.js'
import { POSE_VECTOR_VERSION } from './poseVector.js'

export const FREE_WINDOW_MS = 300
export const FREE_MINIMUM_SAMPLES = 4
export const FREE_MINIMUM_SPAN_MS = 120
export const FREE_MAXIMUM_GAP_MS = 150
export const FREE_CONFIRMATIONS = 3
export const FREE_MATCH_LIMITS = { joints: .12, pose: .16, minimumRelativeGap: .15 }

// Validate compatible same-hand vectors before adding a reference to either matrix.
export function rightHandReference(features, annotation, metadata, letter, recordingId) {
  const compatible = (vector, version) => vector?.version === version && Array.isArray(vector.values) &&
    vector.values.length === 63 && vector.values.every(Number.isFinite)
  if (features?.version !== FEATURE_VERSION || features.letter !== letter || annotation?.letter !== letter ||
      metadata?.letter !== letter || ![features, annotation, metadata].every(file => file.recordingId === recordingId &&
        /^[0-9a-f]{64}$/.test(file.inputSha256) && file.inputSha256 === metadata.inputSha256) ||
      features.interval?.startMs !== annotation.startMs || features.interval?.endMs !== annotation.endMs ||
      features.targetMs !== annotation.targetPoseMs || !Array.isArray(features.samples) || !features.samples.length ||
      !features.samples.every(sample => sample.handedness === 'Right') ||
      !compatible(features.jointVector, JOINT_VECTOR_VERSION) || !compatible(features.poseVector, POSE_VECTOR_VERSION)) return null
  return { letter, recordingId, joints: features.jointVector.values, pose: features.poseVector.values }
}

export function buildReferenceMatrices(references) {
  const labels = references.map(({ letter, recordingId }) => ({ letter, recordingId }))
  return { labels, joints: references.map(reference => reference.joints), pose: references.map(reference => reference.pose) }
}

export function advanceFreeWindow(previous, hand, now) {
  if (!hand || hand.handedness !== 'Right' || !Number.isFinite(hand.score) ||
      hand.score < NORMALIZATION_SETTINGS.handednessWarningThreshold || !Number.isFinite(hand.timestamp) ||
      hand.timestamp > now || now - hand.timestamp >= FREE_MAXIMUM_GAP_MS) return []
  const last = previous.at(-1)
  const fresh = previous.filter(sample => now - sample.timestampMs <= FREE_WINDOW_MS)
  if (last?.timestampMs === hand.timestamp) return fresh
  const normalized = normalizeHand({ ...hand, handedness: [{ categoryName: hand.handedness, score: hand.score }] })
  if (!normalized.valid) return []
  const gap = hand.timestamp - (last?.timestampMs ?? hand.timestamp)
  return [...(gap < 0 || gap >= FREE_MAXIMUM_GAP_MS ? [] : fresh),
    { timestampMs: hand.timestamp, points: normalized.normalizedLandmarks }]
}

// Keep only the closest recording for each distinct letter in each ranking.
export function rankFreeMatches(samples, matrices) {
  const { jointVector, poseVector } = buildRecordingVectors(samples)
  function rank(key, values, divisor) {
    const byLetter = new Map()
    for (const [index, vector] of matrices[key].entries()) {
      const entry = matrices.labels[index]
      const distance = Math.hypot(...vector.map((value, i) => value - values[i])) / divisor
      if (!(byLetter.get(entry.letter)?.distance <= distance)) byLetter.set(entry.letter, { ...entry, distance })
    }
    const [best, runnerUp] = [...byLetter.values()].sort((a, b) => a.distance - b.distance)
    const distanceLimit = FREE_MATCH_LIMITS[key]
    const minimumRelativeGap = FREE_MATCH_LIMITS.minimumRelativeGap
    const closeRace = Boolean(runnerUp &&
      runnerUp.distance - best.distance <= runnerUp.distance * minimumRelativeGap)
    const relativeGap = runnerUp ? (runnerUp.distance ? (runnerUp.distance - best.distance) / runnerUp.distance : 0) : null
    return { best, runnerUp, closeRace, withinLimit: Boolean(best && best.distance <= distanceLimit),
      distanceLimit, minimumRelativeGap, relativeGap }
  }
  // Report root mean square per joint for positions and distance in the weighted pose vector.
  const joints = rank('joints', jointVector.values, Math.sqrt(21))
  const pose = rank('pose', poseVector.values, 1)
  const candidate = joints.withinLimit && pose.withinLimit && !joints.closeRace && !pose.closeRace &&
    joints.best.letter === pose.best.letter ? joints.best.letter : null
  return { joints, pose, candidate }
}
