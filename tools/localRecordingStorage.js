import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { nextRecordingId, openDraft, reserveRecordingId, saveDraft } from '../src/recordingDraft.js'
import { generateRecordingFeatures, recordingFeatureFile } from '../src/recordingFeatures.js'
import { rightHandReference } from '../src/freeRecognition.js'

async function statIfPresent(path) {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) throw new Error('Recording storage cannot use symbolic links.')
    return info
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function missing(name) {
  return new DOMException(`Missing ${name}.`, 'NotFoundError')
}

// Match the folder operations already used by draft validation and saving.
function folderAt(path) {
  async function entryPath(name) {
    if (!name || basename(name) !== name || name === '.' || name === '..' || /[\\/:]/.test(name)) {
      throw new Error('Invalid recording file or folder name.')
    }
    if (!(await statIfPresent(path))?.isDirectory()) throw missing(basename(path))
    return join(path, name)
  }

  return {
    name: basename(path),
    kind: 'directory',
    async *values() {
      if (!await statIfPresent(path)) return
      for (const entry of await readdir(path, { withFileTypes: true })) {
        if (entry.isDirectory()) yield folderAt(join(path, entry.name))
      }
    },
    async getDirectoryHandle(name, { create = false } = {}) {
      const target = await entryPath(name)
      if (create) {
        await mkdir(target).catch(error => { if (error.code !== 'EEXIST') throw error })
      }
      if (!(await statIfPresent(target))?.isDirectory()) throw missing(name)
      return folderAt(target)
    },
    async getFileHandle(name, { create = false } = {}) {
      const target = await entryPath(name)
      const info = await statIfPresent(target)
      if (!info && !create) throw missing(name)
      if (info && !info.isFile()) throw new Error(`${name} is not a regular file.`)
      return {
        async getFile() {
          return new File([await readFile(target)], name)
        },
        async createWritable() {
          // Stage the bytes so an interrupted write does not truncate the previous file.
          const temporary = join(path, `.draft-${randomUUID()}.tmp`)
          return {
            async write(value) {
              const bytes = typeof value === 'string' ? value : new Uint8Array(await value.arrayBuffer())
              await writeFile(temporary, bytes, { flag: 'wx' })
            },
            close: () => rename(temporary, target),
            abort: () => rm(temporary, { force: true }),
          }
        },
      }
    },
    async removeEntry(name) {
      await rm(await entryPath(name))
    },
  }
}

const route = '/__asl/recording-drafts'
const vocabularyRoute = '/__asl/recognition-vocabulary'
const maxBytes = 256 * 1024 * 1024

// Return only matching data. Videos and annotations stay out of the camera flow.
async function readVocabulary(root) {
  const references = []
  let incompatible = 0
  for await (const letter of root.values()) {
    if (!/^[A-Z]$/.test(letter.name)) continue
    for await (const folder of letter.values()) {
      if (!/^rec-(?:\d{5,}|[0-9a-f-]{36})$/.test(folder.name)) continue
      try {
        const read = async name => JSON.parse(await (await (await folder.getFileHandle(name)).getFile()).text())
        const [features, annotation, metadata] = await Promise.all(['features.json', 'annotation.json', 'metadata.json'].map(read))
        const reference = rightHandReference(features, annotation, metadata, letter.name, folder.name)
        if (reference) references.push(reference)
        else incompatible++
      } catch {
        incompatible++
      }
    }
  }
  return { references, incompatible }
}

async function readDraftForm(req, origin) {
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBytes) {
      req.resume()
      throw new Error('The video and draft files must fit within 256 MiB.')
    }
    chunks.push(chunk)
  }
  const form = await new Request(origin + route, {
    method: 'POST', headers: { 'Content-Type': req.headers['content-type'] ?? '' }, body: Buffer.concat(chunks),
  }).formData()
  const file = form.get('source')
  const metadataText = form.get('metadata')
  if (!(file instanceof File) || typeof metadataText !== 'string') throw new Error('Missing source video or metadata.')
  const metadata = JSON.parse(metadataText)
  const annotation = form.get('annotation')
  const landmarks = form.get('landmarks')
  if (typeof annotation !== 'string' || typeof landmarks !== 'string') throw new Error('Missing draft JSON.')
  const files = new Map([
    [metadata?.video?.filename, file],
    ['metadata.json', new File([metadataText], 'metadata.json')],
    ['annotation.json', new File([annotation], 'annotation.json')],
    ['landmarks.json', new File([landmarks], 'landmarks.json')],
  ])
  const opened = await openDraft({
    name: metadata?.recordingId,
    async getFileHandle(name) {
      if (!files.has(name)) throw missing(name)
      return { getFile: async () => files.get(name) }
    },
  })
  const draft = { file, metadata, annotation: JSON.parse(annotation), landmarks: JSON.parse(landmarks) }
  if (form.get('generateFeatures') === '1') {
    draft.features = recordingFeatureFile(draft, generateRecordingFeatures(opened.result))
  }
  return draft
}

export function localRecordingStorage(projectRoot) {
  const data = join(projectRoot, 'data')
  const path = join(data, 'recordings')
  const root = folderAt(path)
  let queue = Promise.resolve()

  return {
    name: 'asl-local-recording-storage',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== route && req.url !== vocabularyRoute) return next()
        const send = (status, body) => {
          res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
          res.end(JSON.stringify(body))
        }
        const host = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '')
        const loopback = ['::1', '127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
        const origin = `http://${req.headers.host}`
        if (!host || !loopback || (req.headers.origin && req.headers.origin !== origin) ||
            req.headers['x-asl-local'] !== '1') return send(403, { error: 'Local app access is required.' })

        async function handle() {
          // The proposal reads the counter without creating files or directories.
          await statIfPresent(data)
          if (req.url === vocabularyRoute) {
            if (req.method !== 'GET') return send(405, { error: 'Unsupported request.' })
            return send(200, await readVocabulary(root))
          }
          if (req.method === 'GET') return send(200, { id: await nextRecordingId(root) })
          if (req.method !== 'POST') return send(405, { error: 'Unsupported request.' })
          const draft = await readDraftForm(req, origin)
          const { recordingId } = draft.metadata
          const write = queue.then(async () => {
            await mkdir(data, { recursive: true })
            await statIfPresent(path)
            await mkdir(path, { recursive: true })
            if (req.headers['x-asl-new-draft'] === '1') {
              const nextId = await reserveRecordingId(root, recordingId)
              if (nextId !== recordingId) return send(409, { id: nextId })
            }
            return send(200, { path: `data/${await saveDraft(root, draft)}` })
          })
          // An unsuccessful save must not prevent subsequent requests from running.
          queue = write.catch(() => {})
          return write
        }
        handle().catch(error => send(400, { error: error.message }))
      })
    },
  }
}
