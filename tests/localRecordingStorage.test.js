import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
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
    const result = { letter: 'A', start: 1, end: 2, pose: null, frames: [{ timestampMs: 1000, hands: [] }] }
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
    const reviewedUrl = takeUrl + '&revision=' + revision
    assert.equal(await (await fetch(reviewedUrl + '&video=1', { headers })).text(), 'video bytes')
    const approval = { id: 'rec-00001', revision, version: '3d' }
    assert.deepEqual(await (await fetch(reviewedUrl + '&version=3d', { method: 'POST', headers })).json(), { approval })
    assert.deepEqual(await (await fetch(demoUrl, { headers })).json(), { takes: ['rec-00001'], approval })
    const updated = await buildDraft(file, 'rec-00001', 3, { ...result, end: 1.5 })
    assert.equal((await save(updated, { newDraft: false })).status, 200)
    assert.equal((await fetch(reviewedUrl + '&version=3d', { method: 'POST', headers })).status, 409)
    await assert.rejects(stat(featurePath), { code: 'ENOENT' })
    assert.deepEqual(await (await fetch(vocabularyUrl, { headers })).json(), { references: [], incompatible: 1 })
    await rm(folder, { recursive: true })
    const stale = await save()
    assert.equal(stale.status, 409)
    assert.deepEqual(await stale.json(), { id: 'rec-00002' })
    await assert.rejects(stat(folder), { code: 'ENOENT' })
  } finally {
    await new Promise(resolve => server.close(resolve))
    await rm(project, { recursive: true, force: true })
  }
})
