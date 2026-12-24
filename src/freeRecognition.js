import { NORMALIZATION_SETTINGS, normalizeHand } from './normalization.js'
import { buildJointVector, FEATURE_VERSION, JOINT_VECTOR_VERSION } from './recordingFeatures.js'
import { buildPoseVector, POSE_VECTOR_VERSION } from './poseVector.js'
import { summarizeMeasurements } from './poseMeasurements.js'
import { staticTime } from './gestureAnnotation.js'

export const FREE_WINDOW_MS = 400
export const FREE_MINIMUM_SAMPLES = 3
export const FREE_MINIMUM_SPAN_MS = 150
export const FREE_MAXIMUM_GAP_MS = 250
export const FREE_CONFIRMATION_MS = 200
export const FREE_MATCH_LIMITS = { joints: .15, pose: .16, minimumRelativeGap: .15 }

// Validate compatible same-hand vectors before adding a reference to either matrix.
export function rightHandReference(features, annotation, metadata, letter, recordingId) {
  const compatible = (vector, version) => vector?.version === version && Array.isArray(vector.values) &&
    vector.values.length === 63 && vector.values.every(Number.isFinite)
  if (features?.version !== FEATURE_VERSION || features.letter !== letter || annotation?.letter !== letter ||
      metadata?.letter !== letter || ![features, annotation, metadata].every(file => file.recordingId === recordingId &&
        /^[0-9a-f]{64}$/.test(file.inputSha256) && file.inputSha256 === metadata.inputSha256) ||
      features.interval?.startMs !== annotation.startMs || features.interval?.endMs !== annotation.endMs ||
      !Number.isFinite(features.targetMs) || features.targetMs !== staticTime(annotation) ||
      !Array.isArray(features.samples) || !features.samples.length ||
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

// Each session consumes fresh tracker results once. The caller supplies the
// matcher so timing diagnostics can measure it separately from collecting data.
export function createFreeSession(match) {
  let samples = []
  let candidate = null
  let since = 0
  return (hand, now) => {
    const previous = samples.at(-1)
    samples = advanceFreeWindow(samples, hand, now)
    const last = samples.at(-1)
    const count = samples.length
    const interrupted = Boolean(previous && (!last || last.timestampMs - previous.timestampMs >= FREE_MAXIMUM_GAP_MS))
    if (count < FREE_MINIMUM_SAMPLES || last.timestampMs - samples[0].timestampMs < FREE_MINIMUM_SPAN_MS) {
      candidate = null
      return { count, state: interrupted ? 'interrupted' : count ? 'collecting' : 'missing' }
    }

    // Only successive accepted decisions for the same letter accumulate time.
    // A timer alone must never confirm a pose after the camera stops.
    let result
    try {
      result = match(samples)
    } catch {
      candidate = null
      return { count, state: 'unavailable' }
    }
    if (candidate !== result.candidate) since = last.timestampMs
    candidate = result.candidate
    const elapsed = candidate ? last.timestampMs - since : 0
    const state = !candidate ? 'unsure' : elapsed >= FREE_CONFIRMATION_MS ? 'confirmed' : 'pending'
    return { count, state, elapsed, result }
  }
}

// Keep only the closest recording for each distinct letter in each ranking.
export function rankFreeMatches(samples, matrices, jointCutoff = FREE_MATCH_LIMITS.joints) {
  function rank(key, values, divisor) {
    const byLetter = new Map()
    for (const [index, vector] of matrices[key].entries()) {
      const entry = matrices.labels[index]
      const distance = Math.hypot(...vector.map((value, i) => value - values[i])) / divisor
      if (!(byLetter.get(entry.letter)?.distance <= distance)) byLetter.set(entry.letter, { ...entry, distance })
    }
    const [best, runnerUp] = [...byLetter.values()].sort((a, b) => a.distance - b.distance)
    const distanceLimit = key === 'joints' ? jointCutoff : FREE_MATCH_LIMITS.pose
    const minimumRelativeGap = FREE_MATCH_LIMITS.minimumRelativeGap
    const closeRace = Boolean(runnerUp &&
      runnerUp.distance - best.distance <= runnerUp.distance * minimumRelativeGap)
    const relativeGap = runnerUp ? (runnerUp.distance ? (runnerUp.distance - best.distance) / runnerUp.distance : 0) : null
    return { best, runnerUp, closeRace, withinLimit: Boolean(best && best.distance <= distanceLimit),
      distanceLimit, minimumRelativeGap, relativeGap }
  }
  // Report root mean square per joint for positions and distance in the weighted pose vector.
  const joints = rank('joints', buildJointVector(samples).values, Math.sqrt(21))
  let pose = null
  try {
    pose = rank('pose', buildPoseVector(summarizeMeasurements(samples)).values, 1)
  } catch {
    // An unavailable backup measurement must not block the joint matcher.
  }
  // The pose summary remains available for diagnostics. Only joint ranking decides the headline.
  const candidate = joints.withinLimit && !joints.closeRace ? joints.best.letter : null
  return { joints, pose, candidate }
}
