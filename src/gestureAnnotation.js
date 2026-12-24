import { motionError } from './motionMarks.js'

// Version 2 stores one slot for a static pose and one or more for motion.
// Null means the author has not assigned a time to that slot yet.
export function gestureFields(gestureType, timesMs) {
  return { schemaVersion: 2, gestureType, targetPoses: timesMs.map(timeMs => ({ timeMs })) }
}

// Read original static drafts without changing the file or guessing from
// the letter. Reject mixed formats so two conflicting targets cannot coexist.
export function readGesture(annotation) {
  const { schemaVersion, gestureType, targetPoses, startMs, endMs } = annotation ?? {}
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < 0 || startMs >= endMs) return null
  if (schemaVersion === 1 && gestureType === undefined && targetPoses === undefined) {
    return readGesture({ startMs, endMs, ...gestureFields('static', [annotation.targetPoseMs]) })
  }
  if (schemaVersion !== 2 || 'targetPoseMs' in annotation ||
      !['static', 'motion'].includes(gestureType) || !Array.isArray(targetPoses) || !targetPoses.length) return null
  const timesMs = targetPoses.map(pose => pose?.timeMs)
  if (timesMs.some(time => time !== null && !Number.isFinite(time))) return null
  if (gestureType === 'static') {
    const [time] = timesMs
    if (timesMs.length !== 1 || (time !== null && (time < startMs || time >= endMs))) return null
  } else if (motionError(startMs, timesMs, endMs)) return null
  return { gestureType, timesMs }
}

// Static consumers must never use the first point of a moving gesture.
export function staticTime(annotation) {
  const gesture = readGesture(annotation)
  return gesture?.gestureType === 'static' ? gesture.timesMs[0] : null
}

// Preserve the original serialized field order for existing demo revisions
// and benchmark IDs. Only the storage representation of a static time changes.
export function revisionAnnotation(annotation) {
  const gesture = readGesture(annotation)
  if (annotation?.schemaVersion !== 2 || gesture?.gestureType !== 'static') return annotation
  const { recordingId, inputSha256, letter, startMs, endMs, reviewStatus } = annotation
  return { schemaVersion: 1, recordingId, inputSha256, letter, startMs, endMs,
    targetPoseMs: gesture.timesMs[0], reviewStatus }
}
