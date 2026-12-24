import { revisionLandmarks } from '../src/extraction.js'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validateRecording } from '../src/recordingData.js'
import { revisionAnnotation, staticTime } from '../src/gestureAnnotation.js'
import { generateRecordingFeatures, recordingFeatureFile } from '../src/recordingFeatures.js'
import { FREE_MATCH_LIMITS, FREE_CONFIRMATION_MS, FREE_MAXIMUM_GAP_MS, FREE_WINDOW_MS,
  FREE_MINIMUM_SAMPLES, FREE_MINIMUM_SPAN_MS, rightHandReference } from '../src/freeRecognition.js'
import { compareReports, evaluate } from './recognitionBenchmark.js'

const data = fileURLToPath(new URL('../data/', import.meta.url))
const root = join(data, 'recordings')
const output = join(data, 'derived', 'benchmark')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const directories = path => readdirSync(path, { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort()

// Rebuild both sides in memory so feature experiments do not require writing
// new drafts. Hash actual video bytes to catch changed or duplicate sources.
function load(letter, recordingId) {
  const folder = join(root, letter, recordingId)
  const metadata = read(join(folder, 'metadata.json'))
  const annotation = read(join(folder, 'annotation.json'))
  const landmarks = read(join(folder, 'landmarks.json'))
  const name = metadata.video.filename
  if (!/^source\.[a-z0-9]{1,12}$/.test(name)) throw Error('Invalid source filename')
  const hash = digest(readFileSync(join(folder, name)))
  const { startMs, endMs } = annotation
  const targetPoseMs = staticTime(annotation)
  const { frames } = validateRecording(landmarks, recordingId, hash)
  if (![startMs, endMs, targetPoseMs].every(Number.isFinite) || startMs > targetPoseMs || targetPoseMs >= endMs ||
      startMs !== landmarks.startMs || endMs !== landmarks.endMs ||
      frames[0].timestampMs < startMs || frames.at(-1).timestampMs >= endMs) throw Error('Invalid annotation or interval')
  const features = generateRecordingFeatures({ letter, pose: targetPoseMs / 1000, frames })
  const file = recordingFeatureFile({ metadata, annotation }, features)
  const ref = rightHandReference(file, annotation, metadata, letter, recordingId)
  if (!ref) throw Error('Incompatible right-hand reference or inconsistent identity')
  const saved = read(join(folder, 'features.json'))
  const stored = rightHandReference(saved, annotation, metadata, letter, recordingId)
  const sameVectors = stored && JSON.stringify(stored) === JSON.stringify(ref)
  return { ...ref, frames, samples: features.samples, hash, startMs,
    manifest: { letter, recordingId, hash, targetPoseMs, frames: frames.length,
      input: digest(JSON.stringify([metadata, revisionAnnotation(annotation), revisionLandmarks(landmarks)])), matchesSaved: Boolean(sameVectors) } }
}

// Fail visibly on corrupted inputs, while allowing unfinished drafts without
// features and motion letters to coexist with static examples.
const records = [], skipped = []
for (const letter of directories(root).filter(name => /^[A-Z]$/.test(name))) {
  for (const id of directories(join(root, letter)).filter(name => /^rec-(?:\d{5,}|[0-9a-f-]{36})$/.test(name))) {
    if (['J', 'Z'].includes(letter) || !existsSync(join(root, letter, id, 'features.json'))) {
      skipped.push({ letter, id, reason: 'Motion letter or no features' })
      continue
    }
    try {
      records.push(load(letter, id))
    } catch (error) {
      throw Error(letter + '/' + id + ': ' + error.message)
    }
  }
}
if (!records.length) throw Error('No static recordings found. Restore the local data/recordings library.')
const manifest = records.map(r => r.manifest)
const dataset = digest(JSON.stringify(manifest.map(r => r.input)))
const settings = { ...FREE_MATCH_LIMITS, windowMs: FREE_WINDOW_MS, minimumSamples: FREE_MINIMUM_SAMPLES,
  minimumSpanMs: FREE_MINIMUM_SPAN_MS, maximumGapMs: FREE_MAXIMUM_GAP_MS, confirmationMs: FREE_CONFIRMATION_MS }
const report = { schemaVersion: 1, dataset, settings, manifest, skipped, ...evaluate(records) }
const total = report.results.joints.target.total
if (!total) throw Error('Every letter lacks a separate source for testing.')
console.log(records.length, 'recordings,', new Set(records.map(r => r.hash)).size, 'unique sources,', total,
  'eligible folds,', skipped.length, 'skipped drafts,', manifest.filter(r => !r.matchesSaved).length, 'changed vectors')
for (const fold of report.folds) if (fold.skipped) console.warn(fold.recordingId, fold.skipped)

// Keep the first baseline immutable. Latest and its deltas can be regenerated.
mkdirSync(output, { recursive: true })
const baselinePath = join(output, 'baseline.json')
const json = obj => JSON.stringify(obj, null, 2) + '\n'
if (!existsSync(baselinePath)) {
  writeFileSync(baselinePath, json(report), { flag: 'wx' })
  console.log('Saved first baseline.')
}
const changes = compareReports(report, read(baselinePath))
writeFileSync(join(output, 'latest.json'), json({ ...report, changes }))
console.log('Local reports in data/derived/benchmark/')
for (const [method, stats] of Object.entries(report.results)) {
  const t = stats.target
  console.log(method, '| nearest correct', t.nearestCorrect, '| target correct', t.correct, '| wrong', t.incorrect,
    '| unsure', t.unsure, '| unavailable', t.unavailable, '| replay clips with hit', stats.clipsWithHit,
    '| with wrong confirmation', stats.clipsWithWrongConfirmation)
  if (changes) console.log('Change from baseline', changes[method])
}
if (!changes) console.warn('Input set or schema changed. Skipping comparison with the original baseline.')

// Sparse matrices in JSON retain every confusion, including pending and
// unavailable frames. Print the main letter-level results for quick inspection.
console.table(Object.entries(report.results.joints.target.matrix).map(([letter, row]) => {
  const folds = report.folds.filter(f => f.letter === letter && !f.skipped)
  return { letter, tested: folds.length, jointCorrect: row[letter] ?? 0, unsure: row.unsure ?? 0,
    wrong: Object.keys(row).filter(k => k !== letter && k.length === 1).join(','),
    poseCorrect: report.results.pose.target.matrix[letter][letter] ?? 0,
    replayHits: folds.filter(f => f.joints.replay.firstHitMs !== null).length }
}))
