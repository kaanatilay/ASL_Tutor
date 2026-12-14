import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildDraft, nextRecordingId, openDraft, reserveRecordingId, saveDraft } from '../src/recordingDraft.js'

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
  const result = { letter: 'B', start: 1, end: 2, pose: 1.5, frames: [{ timestampMs: 1000, hands: [] }] }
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
  const update = await buildDraft(file, recordingId, 3, { ...result, end: 2.5 })
  await assert.rejects(saveDraft(root, update), /Write failed/)
  assert.deepEqual((await openDraft(folder)).result, result)
  await saveDraft(root, update)
  assert.equal((await openDraft(folder)).result.end, 2.5)

  folder.files.set('source.mp4', new File(['wrong bytes'], 'source.mp4'))
  await assert.rejects(openDraft(folder), /source video does not match/)
  folder.files.delete('landmarks.json')
  await assert.rejects(openDraft(folder), /Missing landmarks.json/)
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
