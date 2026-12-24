import { adjustAnimation } from '../src/demoAdjustments.js'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildDraft } from '../src/recordingDraft.js'
import { localRecordingStorage } from '../tools/localRecordingStorage.js'

test('local draft API previews without writes, saves four files, and retains the counter', async () => {
  const project = await mkdtemp(join(tmpdir(), 'asl-draft-'))
  let middleware
  localRecordingStorage(project).configureServer({ middlewares: { use: handler => { middleware = handler } } })
  const server = createServer((req, res) => middleware(req, res, () => res.writeHead(404).end()))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const url = `http://127.0.0.1:${server.address().port}/__asl/recording-drafts`
    const headers = { 'X-ASL-Local': '1' }
    const root = join(project, 'data', 'recordings')
    const read = await fetch(url, { headers })
    assert.deepEqual(await read.json(), { id: 'rec-00001' })
    await assert.rejects(stat(root), { code: 'ENOENT' })

    const file = new File(['video bytes'], 'new.mp4')
    const result = { letter: 'A', start: 1.1, end: 1.3, pose: null,
      frames: [1100, 1150, 1200, 1250].map(timestampMs => ({ timestampMs, hands: [] })) }
    const draft = await buildDraft(file, 'rec-00001', 3, result)
    const save = (payload = draft, { newDraft = true, generateFeatures = false } = {}) => {
      const body = new FormData()
      body.set('source', file)
      for (const key of ['metadata', 'annotation', 'landmarks']) body.set(key, JSON.stringify(payload[key]))
      if (generateFeatures) body.set('generateFeatures', '1')
      return fetch(url, { method: 'POST', headers: { ...headers, 'X-ASL-New-Draft': newDraft ? '1' : '0' }, body })
    }
    assert.equal((await fetch(url)).status, 403)
    const saved = await save()
    assert.deepEqual(await saved.json(), { path: 'data/recordings/A/rec-00001/' })
    const folder = join(root, 'A', 'rec-00001')
    assert.deepEqual((await readdir(folder)).sort(), ['annotation.json', 'landmarks.json', 'metadata.json', 'source.mp4'])
    // Synthetic, non-degenerate geometry checks feature export without camera dependencies.
    const points = Array.from({ length: 21 }, (_, i) => ({ x: i * .003, y: i === 0 ? 0 : .06 + i * .002, z: i * .001 }))
    const hand = { landmarks: points, worldLandmarks: points, handedness: [{ categoryName: 'Right', score: .95 }] }
    const frames = [1100, 1150, 1200, 1250].map(timestampMs => ({ timestampMs, hands: [hand] }))
    const featured = await buildDraft(file, 'rec-00001', 3, { ...result, pose: 1.2, frames })
    const featureSave = await save(featured, { newDraft: false, generateFeatures: true })
    assert.deepEqual(await featureSave.json(), { path: 'data/recordings/A/rec-00001/' })
    const featurePath = join(folder, 'features.json')
    const demoPath = join(folder, 'demo-features.json')
    const demo = JSON.parse(await readFile(demoPath, 'utf8'))
    assert.equal(demo.recordingId, 'rec-00001')
    assert.equal(demo.keyPoses[0].sampleCount, 4)
    const features = JSON.parse(await readFile(featurePath, 'utf8'))
    assert.deepEqual(features.samples.map(sample => sample.timestampMs), [1100, 1150, 1200, 1250])
    assert.equal(features.jointVector.values.length, 63)
    assert.equal(features.poseVector.values.length, 63)
    const vocabularyUrl = url.replace('recording-drafts', 'recognition-vocabulary')
    const vocabulary = await (await fetch(vocabularyUrl, { headers })).json()
    assert.deepEqual(vocabulary, { references: [{ letter: 'A', recordingId: 'rec-00001',
      joints: features.jointVector.values, pose: features.poseVector.values }], incompatible: 0 })
    // Review reads existing draft files and ties approval to the previewed revision.
    const demoUrl = url.replace('recording-drafts', 'demonstrations') + '?letter=A'
    const takeUrl = demoUrl + '&id=rec-00001'
    const { revision, result: preview } = await (await fetch(takeUrl, { headers })).json()
    assert.equal(preview.pose, 1.2)
    // Preparation checks source identity and returns a draft without writing
    // a new approval or accepting a damaged measurements file.
    const list = () => fetch(demoUrl + '&prepare=1', { headers }).then(response => response.json())
    const generate = rev => fetch(takeUrl + '&generate=1&revision=' + rev, { headers })
    const library = await list()
    assert.equal(library.recommended, 'rec-00001')
    assert.equal(library.takes[0].revision, revision)
    assert.equal(library.takes[0].sampleCount, 4)
    const generated = await (await generate(revision)).json()
    assert.equal(generated.source.revision, demo.sourceRevision)
    assert.equal(generated.animation.fingers.length, 4)
    assert.equal((await generate('stale')).status, 409)
    await assert.rejects(stat(join(root, '.demo-A.json')), { code: 'ENOENT' })
    // Save the reviewed motion separately from recordings and approvals.
    const edits = { fingers: [null, 'curved'], yawDeg: 32, thumb: { mode: 'under', covering: 2, exposure: .55 } }
    const previewMotion = adjustAnimation(generated.animation, edits, generated.relationships)
    const saveMotion = (expected, changes = {}) => fetch(takeUrl + '&draft=1&revision=' + revision, {
      method: 'POST', headers, body: JSON.stringify({ expected, edits, original: generated, preview: previewMotion, ...changes }),
    })
    assert.equal((await saveMotion(null, { edits: { closure: 105 } })).status, 400)
    assert.equal((await saveMotion(null, { preview: {} })).status, 409)
    const first = await (await saveMotion(null)).json()
    assert.equal(first.recordingRevision, revision)
    assert.deepEqual(first.animation, previewMotion)
    assert.deepEqual(first.edits, edits)
    assert.deepEqual(first.draft, generated)
    assert.deepEqual((await list()).saved, first)
    assert.equal((await saveMotion(null)).status, 409)
    // Practice must never return editable drafts or source details.
    const playback = () => fetch(demoUrl + '&playback=1', { headers })
    assert.deepEqual(await (await playback()).json(), { animation: null })

    // Approval freezes the reviewed snapshot and rejects stale tabs.
    const approve = (draft, previous = '') => fetch(takeUrl + '&approveDraft=' + draft + '&previous=' + previous,
      { method: 'POST', headers })
    const base = join(project, 'data', 'demonstrations', 'A')
    assert.equal((await approve('stale')).status, 409)
    assert.deepEqual((await list()).versions, [])
    assert.equal((await list()).nextVersion, 1)
    const v1 = await (await approve(first.revision)).json()
    assert.equal(v1.version, 1)
    assert.deepEqual(v1.animation, first.animation)
    assert.equal((await approve(first.revision, first.revision)).status, 409)
    const archive = join(base, 'versions', 'v001.json')
    const originalBytes = await readFile(archive, 'utf8')
    const second = await (await saveMotion(first.revision, { edits: {}, preview: generated.animation })).json()
    assert.deepEqual((await list()).approved, v1)
    assert.deepEqual(await (await playback()).json(), { animation: first.animation, version: 1 })
    assert.equal((await approve(second.revision)).status, 409)
    // An occupied version after a failed switch must be reflected in the
    // preview. A stale preview cannot silently write to a different path.
    const occupied = join(base, 'versions', 'v004.json')
    await writeFile(occupied, 'reserved')
    assert.deepEqual((await list()).versions, ['v001.json', 'v004.json'])
    assert.equal((await list()).nextVersion, 5)
    const conflict = await fetch(takeUrl + '&approveDraft=' + second.revision +
      '&previous=' + first.revision + '&nextVersion=2', { method: 'POST', headers })
    assert.equal(conflict.status, 409)
    assert.deepEqual((await list()).approved, v1)
    await rm(occupied)
    assert.equal((await list()).nextVersion, 2)
    const v2 = await (await approve(second.revision, first.revision)).json()
    assert.equal(v2.version, 2)
    assert.deepEqual(v2.animation, generated.animation)
    assert.deepEqual((await list()).approved, v2)
    assert.deepEqual((await list()).saved, second)
    assert.equal(await readFile(archive, 'utf8'), originalBytes)
    assert.equal(await readFile(join(base, 'versions', 'v002.json'), 'utf8'),
      await readFile(join(base, 'approved.json'), 'utf8'))
    assert.equal(second.id, first.id)
    assert.notEqual(second.revision, first.revision)
    assert.equal((await saveMotion(first.revision)).status, 409)
    await assert.rejects(stat(join(root, '.demo-A.json')), { code: 'ENOENT' })
    await writeFile(demoPath, '{}')
    assert.equal((await list()).recommended, null)
    assert.equal((await generate(revision)).status, 409)
    assert.equal(await readFile(demoPath, 'utf8'), '{}')
    await writeFile(demoPath, JSON.stringify(demo))
    const reviewedUrl = takeUrl + '&revision=' + revision
    assert.equal(await (await fetch(reviewedUrl + '&video=1', { headers })).text(), 'video bytes')
    const approval = { id: 'rec-00001', revision, version: '3d' }
    assert.deepEqual(await (await fetch(reviewedUrl + '&version=3d', { method: 'POST', headers })).json(), { approval })
    assert.deepEqual(await (await fetch(demoUrl, { headers })).json(), { takes: ['rec-00001'], approval })
    const updated = await buildDraft(file, 'rec-00001', 3, { ...result, end: 1.25, frames: result.frames.slice(0, 3) })
    assert.equal((await save(updated, { newDraft: false })).status, 200)
    assert.equal((await fetch(reviewedUrl + '&version=3d', { method: 'POST', headers })).status, 409)
    await assert.rejects(stat(featurePath), { code: 'ENOENT' })
    await assert.rejects(stat(demoPath), { code: 'ENOENT' })
    assert.deepEqual(await (await fetch(vocabularyUrl, { headers })).json(), { references: [], incompatible: 1 })
    await rm(folder, { recursive: true })
    assert.deepEqual((await list()).saved, second)
    const snapshot = join(project, 'data', 'demonstrations', 'A', 'draft.json')
    await writeFile(snapshot, '{}')
    assert.match((await list()).draftError, /preserved/)
    // Playback survives a missing source and damaged draft, but refuses
    // damaged approval data instead of promoting a draft or old version.
    assert.deepEqual(await (await playback()).json(), { animation: generated.animation, version: 2 })
    await writeFile(join(base, 'approved.json'), '{}')
    assert.equal((await playback()).status, 409)
    const stale = await save()
    assert.equal(stale.status, 409)
    assert.deepEqual(await stale.json(), { id: 'rec-00002' })
    await assert.rejects(stat(folder), { code: 'ENOENT' })

    // Even a normally static letter can carry motion. Do not report these
    // intentional drafts as broken references in Free Practice.
    const motion = await buildDraft(file, 'rec-00002', 3, { ...result, targets: [null, 1.2], frames })
    assert.equal((await save(motion, { generateFeatures: true })).status, 400)
    assert.equal((await save(motion)).status, 200)
    assert.deepEqual(await (await fetch(vocabularyUrl, { headers })).json(), { references: [], incompatible: 0 })
    assert.deepEqual((await readdir(join(root, 'A', 'rec-00002'))).sort(),
      ['annotation.json', 'landmarks.json', 'metadata.json', 'source.mp4'])
  } finally {
    await new Promise(resolve => server.close(resolve))
    await rm(project, { recursive: true, force: true })
  }
})
