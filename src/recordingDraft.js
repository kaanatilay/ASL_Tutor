import { validateRecording } from './recordingData.js'
import { fixedMethod, revisionLandmarks, trackingFields, validateTiming } from './extraction.js'
import { gestureFields, readGesture, revisionAnnotation } from './gestureAnnotation.js'
import { demoFeatureName, extractDemoFeatures } from './demoFeatures.js'

const shortIdPattern = /^rec-(\d{5,})$/
const idPattern = /^rec-(?:\d{5,}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/
const sourcePattern = /^source\.[a-z0-9]{1,12}$/
const jsonNames = ['annotation.json', 'landmarks.json', 'metadata.json']
export const counterName = '.asl-recording-counter.json'
const json = value => JSON.stringify(value, null, 2) + '\n'

async function fingerprint(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

// Read the high-water mark and account for short-ID folders copied into this library.
export async function nextRecordingId(root) {
  let last = 0
  let handle
  try {
    handle = await root.getFileHandle(counterName)
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
  }
  if (handle) {
    const counter = await readJson(root, counterName)
    last = counter?.last
    if (!Number.isSafeInteger(last) || last < 0) throw new Error('The recording counter is invalid.')
  }
  for await (const letter of root.values()) {
    if (letter.kind !== 'directory' || !/^[A-Z]$/.test(letter.name)) continue
    for await (const entry of letter.values()) {
      const number = entry.kind === 'directory' && shortIdPattern.exec(entry.name)?.[1]
      if (number) last = Math.max(last, Number(number))
    }
  }
  if (!Number.isSafeInteger(last + 1)) throw new Error('No more recording IDs are available.')
  return `rec-${String(last + 1).padStart(5, '0')}`
}

// Reserve before writing the draft. A failed save can leave a gap but cannot recycle its ID.
export async function reserveRecordingId(root, id) {
  const next = await nextRecordingId(root)
  if (id !== next) return next
  await writeFile(root, counterName, json({ last: Number(shortIdPattern.exec(id)[1]) }))
  return id
}

// Preserve the video bytes and tie each export to the same ID, source and interval.
export async function buildDraft(file, recordingId, duration, result) {
  const extension = /\.([a-z0-9]{1,12})$/i.exec(file.name)?.[1]?.toLowerCase() ?? 'video'
  const sourceName = `source.${extension}`
  const inputSha256 = await fingerprint(await file.arrayBuffer())
  const identity = { schemaVersion: 1, recordingId, inputSha256 }
  const interval = { startMs: result.start * 1000, endMs: result.end * 1000 }
  // Editor times are seconds. Keep every slot, including unfinished poses,
  // when converting to milliseconds for the annotation file.
  const motion = result.targets !== undefined
  const times = motion ? result.targets : [result.pose]
  const annotation = { ...identity, letter: result.letter, ...interval,
    ...gestureFields(motion ? 'motion' : 'static', times.map(time => time === null ? null : time * 1000)),
    reviewStatus: 'draft' }
  if (!readGesture(annotation)) throw new Error('Check the target times and recording interval.')
  // Static tracking always samples the complete 20 Hz grid.
  const extraction = motion ? result.extraction : { method: fixedMethod, timing: 'fixed' }
  const landmarks = { ...identity, ...interval, ...trackingFields(extraction), frames: result.frames }
  if (!motion) validateTiming(landmarks, false)
  const metadata = { ...identity, kind: 'asl-tutor-recording-draft', letter: result.letter,
    video: { filename: sourceName, originalName: file.name, bytes: file.size, durationMs: duration * 1000 } }
  return { metadata, annotation, landmarks, file }
}

async function readFile(folder, name) {
  try {
    return await (await folder.getFileHandle(name)).getFile()
  } catch (error) {
    if (error.name === 'NotFoundError') throw new Error(`Missing ${name} in the selected recording folder.`)
    throw error
  }
}

async function readJson(folder, name) {
  const file = await readFile(folder, name)
  const contents = await file.text()
  try {
    return JSON.parse(contents)
  } catch {
    throw new Error(`${name} does not contain valid JSON.`)
  }
}

// Validate identity and time ranges before putting imported samples on the player.
export async function openDraft(folder) {
  const [annotation, landmarks, metadata] = await Promise.all(jsonNames.map(name => readJson(folder, name)))
  const id = metadata?.recordingId
  const source = metadata?.video
  if (metadata?.kind !== 'asl-tutor-recording-draft' || metadata.schemaVersion !== 1 ||
      !idPattern.test(id) || folder.name !== id || !/^[A-Z]$/.test(metadata.letter) ||
      typeof source?.filename !== 'string' || !sourcePattern.test(source.filename) ||
      typeof source.originalName !== 'string' || !Number.isFinite(source.durationMs)) {
    throw new Error('Select a V2 recording ID folder containing all four draft files.')
  }
  const { startMs, endMs } = annotation ?? {}
  const gesture = readGesture(annotation)
  if (!gesture || annotation.recordingId !== id ||
      annotation.inputSha256 !== metadata.inputSha256 || annotation.letter !== metadata.letter ||
      annotation.reviewStatus !== 'draft' || endMs > source.durationMs) {
    throw new Error('annotation.json does not match the recording or has invalid times.')
  }
  // Preserve the exact legacy result shape for static demo revision checks.
  const times = gesture.timesMs.map(time => time === null ? null : time / 1000)
  const selection = gesture.gestureType === 'motion' ? { pose: null, targets: times } : { pose: times[0] }
  if (!landmarks || landmarks.startMs !== startMs || landmarks.endMs !== endMs) {
    throw new Error('landmarks.json does not match the annotated interval.')
  }
  validateRecording(landmarks, id, metadata.inputSha256)
  const savedVideo = await readFile(folder, source.filename)
  const bytes = await savedVideo.arrayBuffer()
  if (savedVideo.size !== source.bytes || await fingerprint(bytes) !== metadata.inputSha256) {
    throw new Error('The source video does not match the draft fingerprint.')
  }
  validateTiming(landmarks, gesture.gestureType === 'motion', bytes)
  // Static editor results are also used to identify existing demo revisions.
  if (gesture.gestureType === 'motion' && landmarks.extraction) selection.extraction = landmarks.extraction
  const file = new File([savedVideo], source.originalName, { type: savedVideo.type })
  return { file, recordingId: id, inputs: { metadata, annotation, landmarks }, result: { letter: annotation.letter, start: startMs / 1000,
    end: endMs / 1000, ...selection, frames: landmarks.frames } }
}

async function writeFile(folder, name, data) {
  const handle = await folder.getFileHandle(name, { create: true })
  const stream = await handle.createWritable()
  try {
    await stream.write(data)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => {})
    throw error
  }
}

// Rebuild only the demo sidecar after openDraft has verified the video and
// track. Comparison also detects damaged, outdated or manually edited files.
export async function refreshDemoFeatures(folder, letter, write = false) {
  const { inputs } = await openDraft(folder)
  if (inputs.metadata.letter !== letter) throw new Error('Recording label does not match its folder.')
  const { features, reason } = await extractDemoFeatures(inputs)
  let existing
  try {
    existing = await (await (await folder.getFileHandle(demoFeatureName)).getFile()).text()
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
  }
  if (!features) return { status: existing === undefined ? 'skipped' : 'invalid', reason }
  const contents = json(features)
  if (existing === contents) return { status: 'current' }
  if (write) await writeFile(folder, demoFeatureName, contents)
  return { status: existing === undefined ? 'missing' : 'outdated' }
}

export async function saveDraft(root, draft) {
  const { file, metadata, annotation, landmarks, features } = draft
  const gesture = readGesture(annotation)
  if (!gesture) throw new Error('Invalid gesture annotation.')
  if (gesture.gestureType === 'motion' && features) throw new Error('Motion drafts cannot include static features.')
  const { features: demo } = await extractDemoFeatures(draft)
  const letterFolder = await root.getDirectoryHandle(metadata.letter, { create: true })
  const folder = await letterFolder.getDirectoryHandle(metadata.recordingId, { create: true })
  const previous = new Map()
  const featureName = 'features.json'
  for (const name of [...jsonNames, featureName, demoFeatureName]) {
    try {
      previous.set(name, await (await folder.getFileHandle(name)).getFile())
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error
    }
  }

  // Never replace a static reference and its derived files with a motion draft.
  if (previous.has('annotation.json')) {
    const saved = readGesture(JSON.parse(await previous.get('annotation.json').text()))
    if (saved?.gestureType !== gesture.gestureType) throw new Error('Use a separate recording ID for this gesture type.')
  }

  // Keep an existing source immutable. A relabel writes to a different letter folder.
  const sourceName = metadata.video.filename
  let existingSource
  try {
    existingSource = await (await folder.getFileHandle(sourceName)).getFile()
  } catch (error) {
    if (error.name !== 'NotFoundError') throw error
  }
  if (existingSource && (existingSource.size !== file.size ||
      await fingerprint(await existingSource.arrayBuffer()) !== metadata.inputSha256)) {
    throw new Error('This recording folder contains a different source video.')
  }
  if (!existingSource) await writeFile(folder, sourceName, file)

  // Restore replaced JSON files if a later write fails during an update.
  const contents = { 'annotation.json': annotation, 'landmarks.json': landmarks, 'metadata.json': metadata }
  const written = []
  try {
    for (const name of jsonNames) {
      await writeFile(folder, name, json(contents[name]))
      written.push(name)
    }
    if (features) {
      await writeFile(folder, featureName, json(features))
      written.push(featureName)
    } else if (previous.has(featureName) &&
        (!previous.has('annotation.json') ||
         json(revisionAnnotation(JSON.parse(await previous.get('annotation.json').text()))) !== json(revisionAnnotation(annotation)) ||
         !previous.has('landmarks.json') ||
         json(revisionLandmarks(JSON.parse(await previous.get('landmarks.json').text()))) !== json(revisionLandmarks(landmarks)))) {
      // Features from a previous interval or track must not follow the updated draft.
      await folder.removeEntry(featureName)
      written.push(featureName)
    }
    // Demo extraction follows the track even if recognition export is off.
    // Include the sidecar in the same rollback as the other draft files.
    if (demo) {
      await writeFile(folder, demoFeatureName, json(demo))
      written.push(demoFeatureName)
    } else if (previous.has(demoFeatureName)) {
      await folder.removeEntry(demoFeatureName)
      written.push(demoFeatureName)
    }
  } catch (error) {
    try {
      for (const name of written.reverse()) {
        if (previous.has(name)) await writeFile(folder, name, previous.get(name))
        else await folder.removeEntry(name)
      }
    } catch {
      throw new Error('The save and recovery did not finish. Check the recording folder before opening it.')
    }
    throw error
  }
  return `${root.name}/${metadata.letter}/${metadata.recordingId}/`
}
