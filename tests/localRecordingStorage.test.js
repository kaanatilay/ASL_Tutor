import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises'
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
    const save = () => {
      const body = new FormData()
      body.set('source', file)
      for (const key of ['metadata', 'annotation', 'landmarks']) body.set(key, JSON.stringify(draft[key]))
      return fetch(url, { method: 'POST', headers: { ...headers, 'X-ASL-New-Draft': '1' }, body })
    }
    assert.equal((await fetch(url)).status, 403)
    const saved = await save()
    assert.deepEqual(await saved.json(), { path: 'data/recordings/A/rec-00001/' })
    const folder = join(root, 'A', 'rec-00001')
    assert.deepEqual((await readdir(folder)).sort(), ['annotation.json', 'landmarks.json', 'metadata.json', 'source.mp4'])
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
