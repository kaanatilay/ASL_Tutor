import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildDraft, nextRecordingId, openDraft, refreshDemoFeatures, reserveRecordingId, saveDraft } from '../src/recordingDraft.js'
import { demoFeatureName, extractDemoFeatures } from '../src/demoFeatures.js'
import { gestureFields, readGesture, staticTime } from '../src/gestureAnnotation.js'
import { readSelectedFolder } from '../src/recordingLibrary.js'

// Model folder handles in memory so tests can verify file layout and recovery.
function directory(name) {
  const files = new Map()
  const directories = new Map()
  return {
    name,
    kind: 'directory',
    files,
    failNextWrite: null,
    async getDirectoryHandle(key, { create = false } = {}) {
      if (create && !directories.has(key)) directories.set(key, directory(key))
      if (!directories.has(key)) throw new DOMException('Missing folder', 'NotFoundError')
      return directories.get(key)
    },
    async getFileHandle(key, { create = false } = {}) {
      if (create && !files.has(key)) files.set(key, new File([], key))
      if (!files.has(key)) throw new DOMException('Missing file', 'NotFoundError')
      return {
        getFile: async () => files.get(key),
        createWritable: async () => {
          let pending
          return {
            write: async value => {
              if (this.failNextWrite === key) {
                this.failNextWrite = null
                throw new Error('Write failed')
              }
              pending = new File([value], key)
            },
            close: async () => files.set(key, pending),
            abort: async () => {},
          }
        },
      }
    },
    async *values() { yield* directories.values() },
    async removeEntry(key) { files.delete(key); directories.delete(key) },
  }
}

test('a draft round trips through one letter and recording folder', async () => {
  const file = new File(['video bytes'], 'my-sign.mp4')
  const recordingId = 'rec-00001'
  const result = { letter: 'B', start: 1, end: 2, pose: 1.5, frames: Array.from({ length: 20 }, (_, i) => ({ timestampMs: 1000 + i * 50, hands: [] })) }
  const root = directory('recordings')
  assert.equal(await saveDraft(root, await buildDraft(file, recordingId, 3, result)), `recordings/B/${recordingId}/`)
  const folder = await (await root.getDirectoryHandle('B')).getDirectoryHandle(recordingId)
  assert.deepEqual([...folder.files.keys()].sort(), ['annotation.json', 'landmarks.json', 'metadata.json', 'source.mp4'])
  const opened = await openDraft(folder)
  assert.equal(opened.recordingId, recordingId)
  assert.equal(opened.file.name, file.name)
  assert.equal(await opened.file.text(), await file.text())
  assert.deepEqual(opened.result, result)

  // A disk error during retracking must leave the previous annotation readable.
  folder.failNextWrite = 'landmarks.json'
  const update = await buildDraft(file, recordingId, 3, { ...result, end: 2.5, frames: Array.from({ length: 30 }, (_, i) => ({ timestampMs: 1000 + i * 50, hands: [] })) })
  await assert.rejects(saveDraft(root, update), /Write failed/)
  assert.deepEqual((await openDraft(folder)).result, result)
  await saveDraft(root, update)
  assert.equal((await openDraft(folder)).result.end, 2.5)

  folder.files.set('source.mp4', new File(['wrong bytes'], 'source.mp4'))
  await assert.rejects(openDraft(folder), /source video does not match/)
  folder.files.delete('landmarks.json')
  await assert.rejects(openDraft(folder), /Missing landmarks.json/)
})

test('motion edits preserve unset slots, boundaries, video and frames without static exports', async () => {
  const root = directory('recordings')
  const file = new File(['motion clip'], 'j.mp4')
  const id = 'rec-00009'
  const result = { letter: 'J', start: 1, end: 2, pose: null, targets: [1, null, 1.5, 2],
    frames: [{ timestampMs: 1000, hands: [] }] }
  const draft = await buildDraft(file, id, 3, result)
  assert.deepEqual(draft.annotation.targetPoses.map(pose => pose.timeMs), [1000, null, 1500, 2000])
  await saveDraft(root, draft)
  const folder = await (await root.getDirectoryHandle('J')).getDirectoryHandle(id)
  const opened = await openDraft(folder)
  assert.deepEqual(opened.result, result)
  // A browser directory input supplies relative paths instead of handles.
  const selected = [...folder.files].map(([name, file]) => {
    const copy = new File([file], name)
    return Object.assign(copy, { webkitRelativePath: id + '/' + name })
  })
  assert.deepEqual((await readSelectedFolder(selected)).result, result)
  await assert.rejects(readSelectedFolder(selected.filter(file => file.name !== 'annotation.json')), /Missing annotation/)
  assert.throws(() => readSelectedFolder([{ webkitRelativePath: 'J/' + id + '/source.mp4' }]), /single recording/)
  const updated = { ...opened.result, targets: [1.2, 1.6] }
  await saveDraft(root, await buildDraft(opened.file, opened.recordingId, 3, updated))
  assert.deepEqual((await openDraft(folder)).result, updated)
  assert.deepEqual([...folder.files.keys()].sort(), ['annotation.json', 'landmarks.json', 'metadata.json', 'source.mp4'])
  await assert.rejects(buildDraft(file, id, 3, { ...result, targets: [1.4, null, 1.3] }), /target times/)
  await assert.rejects(saveDraft(root, { ...draft, features: {} }), /static features/)
  const { targets: _targets, ...asStatic } = result
  await assert.rejects(saveDraft(root, await buildDraft(file, id, 3, { ...asStatic, frames: Array.from({ length: 20 }, (_, i) => ({ timestampMs: 1000 + i * 50, hands: [] })) })), /separate recording ID/)
  assert.deepEqual((await openDraft(folder)).result, updated)
})

test('the library counter survives deletion and rejects a stale ID preview', async () => {
  const root = directory('recordings')
  assert.equal(await nextRecordingId(root), 'rec-00001')
  assert.equal(root.files.size, 0)
  const letter = await root.getDirectoryHandle('Z', { create: true })
  await letter.getDirectoryHandle('rec-00008', { create: true })
  assert.equal(await nextRecordingId(root), 'rec-00009')
  assert.equal(await reserveRecordingId(root, 'rec-00009'), 'rec-00009')
  await root.removeEntry('Z')
  assert.equal(await nextRecordingId(root), 'rec-00010')
  assert.equal(await reserveRecordingId(root, 'rec-00009'), 'rec-00010')
  assert.equal(await nextRecordingId(root), 'rec-00010')
})

// A held synthetic pose with a known extended index and no approach motion.
async function trackedDraft() {
  const points = [{ x: 0, y: 0, z: 0 }]
  for (const x of [-2, -1, 0, 1, 2]) {
    for (let j = 0; j < 4; j++) points.push({ x: x * .02, y: .07 + j * .02, z: 0 })
  }
  const hand = { landmarks: points, worldLandmarks: points, handedness: [{ categoryName: 'Right', score: .99 }] }
  const frames = [1100, 1150, 1200, 1250].map(timestampMs => ({ timestampMs, hands: [hand] }))
  return buildDraft(new File(['sample'], 'test.mp4'), 'rec-00001', 3, { letter: 'B', start: 1.1, end: 1.3, pose: 1.2, frames })
}

test('upgrading a legacy static annotation preserves the demo revision and recognition file', async () => {
  const root = directory('recordings')
  const draft = await trackedDraft()
  const { annotation } = draft
  assert.equal(annotation.schemaVersion, 2)
  assert.equal(annotation.gestureType, 'static')
  assert.deepEqual(annotation.targetPoses, [{ timeMs: 1200 }])
  assert.ok(!('targetPoseMs' in annotation))
  const legacy = { schemaVersion: 1, recordingId: annotation.recordingId, inputSha256: annotation.inputSha256,
    letter: 'B', startMs: 1100, endMs: 1300, targetPoseMs: 1200, reviewStatus: 'draft' }
  assert.deepEqual(draft.landmarks.extraction, { method: 'fixed-20hz-v1', timing: 'fixed' })
  const { extraction: _timing, ...untagged } = draft.landmarks
  await saveDraft(root, { ...draft, annotation: legacy, landmarks: untagged })
  const folder = await (await root.getDirectoryHandle('B')).getDirectoryHandle('rec-00001')
  const demo = await folder.files.get(demoFeatureName).text()
  const features = new File(['existing measurements'], 'features.json')
  folder.files.set('features.json', features)
  assert.equal((await openDraft(folder)).result.pose, 1.2)
  await saveDraft(root, draft)
  assert.equal(await folder.files.get(demoFeatureName).text(), demo)
  assert.equal(folder.files.get('features.json'), features)
  annotation.targetPoses[0].timeMs = null
  await saveDraft(root, draft)
  assert.equal((await openDraft(folder)).result.pose, null)
  assert.equal(folder.files.has('features.json'), false)
})

test('only valid static targets enter static comparisons, including the legacy format', () => {
  const interval = { startMs: 10, endMs: 20 }
  const gesture = (type, times) => ({ ...interval, ...gestureFields(type, times) })
  assert.equal(staticTime({ ...interval, schemaVersion: 1, targetPoseMs: 10 }), 10)
  const moving = gesture('motion', [10, null, 20])
  assert.deepEqual(readGesture(moving).timesMs, [10, null, 20])
  assert.equal(staticTime(moving), null)
  for (const invalid of [gesture('static', []), gesture('static', [10, 11]), gesture('static', [20]),
    gesture('motion', [15, null, 14]), gesture('motion', ['10']), gesture('unknown', [10]),
    { ...moving, targetPoseMs: 10 }, { ...interval, schemaVersion: 1 }]) {
    assert.equal(readGesture(invalid), null)
  }
})

test('demo data is deterministic without recognition export and refresh only changes the sidecar', async () => {
  const root = directory('recordings')
  const draft = await trackedDraft()
  await saveDraft(root, draft)
  const folder = await (await root.getDirectoryHandle('B')).getDirectoryHandle('rec-00001')
  const saved = await folder.files.get(demoFeatureName).text()
  assert.equal(folder.files.has('features.json'), false)
  const hand = JSON.parse(saved).keyPoses[0].hands[0]
  assert.equal(hand.fingers[0].state, 'extended')
  assert.deepEqual(hand.approach.halfwayMs, [null, null, null, null, null])
  assert.equal((await refreshDemoFeatures(folder, 'B')).status, 'current')
  folder.files.delete(demoFeatureName)
  const originals = new Map(folder.files)
  assert.equal((await refreshDemoFeatures(folder, 'B')).status, 'missing')
  assert.equal(folder.files.has(demoFeatureName), false)
  await refreshDemoFeatures(folder, 'B', true)
  assert.equal(await folder.files.get(demoFeatureName).text(), saved)
  for (const [name, file] of originals) assert.equal(folder.files.get(name), file)
  folder.files.set(demoFeatureName, new File(['{}'], demoFeatureName))
  assert.equal((await refreshDemoFeatures(folder, 'B', true)).status, 'outdated')
  assert.equal(await folder.files.get(demoFeatureName).text(), saved)
  await assert.rejects(refreshDemoFeatures(folder, 'A', true), /label/)
  folder.files.delete('landmarks.json')
  await assert.rejects(refreshDemoFeatures(folder, 'B', true), /Missing landmarks/)
})

test('target and track edits invalidate demo data and failed writes restore the draft', async () => {
  const root = directory('recordings')
  const draft = await trackedDraft()
  await saveDraft(root, draft)
  const folder = await (await root.getDirectoryHandle('B')).getDirectoryHandle('rec-00001')
  draft.annotation.targetPoses[0].timeMs = 1150
  folder.failNextWrite = demoFeatureName
  await assert.rejects(saveDraft(root, draft), /Write failed/)
  assert.equal((await openDraft(folder)).result.pose, 1.2)
  assert.equal((await refreshDemoFeatures(folder, 'B')).status, 'current')
  folder.files.set('annotation.json', new File([JSON.stringify(draft.annotation)], 'annotation.json'))
  assert.equal((await refreshDemoFeatures(folder, 'B', true)).status, 'outdated')
  draft.landmarks.frames[0].hands[0].worldLandmarks[8].x += .001
  folder.files.set('landmarks.json', new File([JSON.stringify(draft.landmarks)], 'landmarks.json'))
  assert.equal((await refreshDemoFeatures(folder, 'B')).status, 'outdated')
  draft.annotation.targetPoses[0].timeMs = null
  await saveDraft(root, draft)
  assert.equal(folder.files.has(demoFeatureName), false)
})

test('motion letters, ambiguous hands and collapsed segments do not produce static demo files', async () => {
  const draft = await trackedDraft()
  draft.annotation.letter = 'J'
  assert.match((await extractDemoFeatures(draft)).reason, /static/)
  draft.annotation.letter = 'B'
  const hand = draft.landmarks.frames[0].hands[0]
  for (const frame of draft.landmarks.frames) frame.hands.push(hand)
  assert.match((await extractDemoFeatures(draft)).reason, /usable/)
  for (const frame of draft.landmarks.frames) frame.hands.pop()
  hand.worldLandmarks[8] = hand.worldLandmarks[7]
  assert.match((await extractDemoFeatures(draft)).reason, /Collapsed/)
})

test('approach timing uses sustained movement before the target, in thumb-to-pinky order', async () => {
  const draft = await trackedDraft()
  // Move only the index tip outside the hold, then return to the stationary target.
  const start = structuredClone(draft.landmarks.frames[0])
  start.timestampMs = 1000
  start.hands[0].worldLandmarks[8].y -= .03 // Half the 6 cm index-to-pinky palm width.
  draft.landmarks.frames.unshift(start)
  const { features } = await extractDemoFeatures(draft)
  const { approach } = features.keyPoses[0].hands[0]
  assert.deepEqual(approach.path[0].distances, [0, 50, 0, 0, 0])
  assert.deepEqual(approach.halfwayMs, [null, -100, null, null, null])
  assert.equal(approach.path.at(-1).relativeMs, 0)
})
