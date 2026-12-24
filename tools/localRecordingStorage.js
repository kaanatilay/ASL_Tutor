import { approveDemo, demoInventory, readApprovedDemo, readDemoDraft, saveDemoDraft } from './demoDraftStorage.js'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { nextRecordingId, openDraft, reserveRecordingId, saveDraft } from '../src/recordingDraft.js'
import { generateRecordingFeatures, recordingFeatureFile } from '../src/recordingFeatures.js'
import { rightHandReference } from '../src/freeRecognition.js'
import { demoFeatureName, extractDemoFeatures } from '../src/demoFeatures.js'
import { generateDemo } from '../src/demoGenerator.js'
import { readGesture } from '../src/gestureAnnotation.js'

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
export function folderAt(path) {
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
    // Archive numbering needs all occupied names, including files. Keep
    // the existing directory-only iterator for recording discovery.
    async entryNames() {
      if (!(await statIfPresent(path))?.isDirectory()) throw missing(basename(path))
      return readdir(path)
    },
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
    // History files are append-only. Exclusive creation fails if the
    // destination already exists, even after a concurrent filesystem change.
    async writeNewFile(name, bytes) {
      await writeFile(await entryPath(name), bytes, { flag: 'wx' })
    },
    async removeEntry(name) {
      await rm(await entryPath(name))
    },
  }
}

const route = '/__asl/recording-drafts'
const vocabularyRoute = '/__asl/recognition-vocabulary'
const demoRoute = '/__asl/demonstrations'

async function demoRecording(root, letter, id) {
  const folder = await (await root.getDirectoryHandle(letter)).getDirectoryHandle(id)
  const draft = await openDraft(folder)
  if (draft.result.letter !== letter) throw new Error('Recording label does not match its folder.')
  const revision = createHash('sha256').update(JSON.stringify(draft.result))
    .update(createHash('sha256').update(new Uint8Array(await draft.file.arrayBuffer())).digest('hex')).digest('hex')
  return { ...draft, revision }
}

// Check the saved measurements against the validated source. Preview requests
// never repair files or change the approved demonstration.
async function preparationTake(root, letter, id) {
  const draft = await demoRecording(root, letter, id)
  const { features, reason } = await extractDemoFeatures(draft.inputs)
  const { start, end, pose } = draft.result
  const take = { id, revision: draft.revision, result: { letter, start, end, pose } }
  if (!features) return { take: { ...take, reason } }
  const folder = await (await root.getDirectoryHandle(letter)).getDirectoryHandle(id)
  let saved
  try {
    const file = await (await folder.getFileHandle(demoFeatureName)).getFile()
    saved = JSON.parse(await file.text())
  } catch (error) {
    if (error.name !== 'NotFoundError' && !(error instanceof SyntaxError)) throw error
  }
  if (JSON.stringify(saved) !== JSON.stringify(features)) {
    return { take: { ...take, reason: 'Demo measurements are missing or outdated. Re-save this recording in Recordings.' } }
  }
  const { sampleCount, excludedCount, hands } = saved.keyPoses[0]
  return { features: saved, take: { ...take, sourceRevision: saved.sourceRevision, sampleCount, excludedCount, deviation: hands[0].palm.maxDeviationDeg } }
}

// Prefer complete, stable target windows. A bad recording stays selectable
// for diagnosis without blocking the rest of the letter's library.
async function preparationList(root, letter, ids) {
  const takes = []
  for (const id of ids.sort()) {
    try {
      takes.push((await preparationTake(root, letter, id)).take)
    } catch (error) {
      takes.push({ id, reason: error.message })
    }
  }
  const eligible = takes.filter(take => !take.reason)
  eligible.sort((a, b) => a.excludedCount - b.excludedCount || b.sampleCount - a.sampleCount || a.deviation - b.deviation)
  return { takes, recommended: eligible[0]?.id ?? null }
}

// Approval records reference the exact reviewed clip and track by their revision.
async function demonstrationRequest(root, data, req, url, res, send) {
  const letter = url.searchParams.get('letter') ?? ''
  const id = url.searchParams.get('id')
  if (!/^[A-Z]$/.test(letter) || (id !== null && !/^rec-(?:\d{5,}|[0-9a-f-]{36})$/.test(id))) {
    return send(400, { error: 'Invalid letter or recording ID.' })
  }
  const approvalName = `.demo-${letter}.json`
  if (req.method === 'GET' && !id) {
    // Practice needs only the frozen motion. Do not enumerate recordings
    // or send the editor's source metadata and draft settings to the player.
    if (url.searchParams.has('playback')) {
      const { approved, approvalError } = await readApprovedDemo(data, letter)
      if (approvalError) return send(409, { error: approvalError })
      return send(200, approved ? { animation: approved.animation, version: approved.version } : { animation: null })
    }
    const takes = []
    for await (const entry of root.values()) {
      if (entry.name !== letter) continue
      for await (const folder of entry.values()) {
        if (/^rec-(?:\d{5,}|[0-9a-f-]{36})$/.test(folder.name)) takes.push(folder.name)
      }
    }
    if (url.searchParams.has('prepare')) {
      const library = await preparationList(root, letter, takes)
      return send(200, { ...library, ...await readDemoDraft(data, letter), ...await demoInventory(data, letter) })
    }
    let approval = null
    try {
      approval = JSON.parse(await (await (await root.getFileHandle(approvalName)).getFile()).text())
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error
    }
    return send(200, { takes: takes.sort(), approval })
  }
  if (!id || !['GET', 'POST'].includes(req.method)) return send(405, { error: 'Unsupported request.' })
  const saving = req.method === 'POST' && url.searchParams.has('draft')
  if (req.method === 'POST' && url.searchParams.has('approveDraft')) {
    const { take } = await preparationTake(root, letter, id)
    if (take.reason) return send(409, { error: take.reason })
    return approveDemo(data, letter, take, url.searchParams, send)
  }
  if (saving || (req.method === 'GET' && url.searchParams.has('generate'))) {
    const { take, features } = await preparationTake(root, letter, id)
    if (take.reason) return send(409, { error: take.reason })
    if (url.searchParams.get('revision') !== take.revision) {
      return send(409, { error: 'The recording changed. Reload the references before generating.' })
    }
    const generated = generateDemo(features)
    if (saving) return saveDemoDraft(data, letter, req, generated, take.revision, send)
    return send(200, generated)
  }
  const draft = await demoRecording(root, letter, id)
  if (req.method === 'POST') {
    if (url.searchParams.get('revision') !== draft.revision) return send(409, { error: 'This recording changed. Preview it again before approving.' })
    const approval = { id, revision: draft.revision, version: url.searchParams.get('version') }
    if (!['video', '3d'].includes(approval.version)) return send(400, { error: 'Choose a demonstration version.' })
    const handle = await root.getFileHandle(approvalName, { create: true })
    const writer = await handle.createWritable()
    try {
      await writer.write(JSON.stringify(approval))
      await writer.close()
    } catch (error) {
      await writer.abort().catch(() => {})
      throw error
    }
    return send(200, { approval })
  }
  if (url.searchParams.has('video')) {
    if (url.searchParams.get('revision') !== draft.revision) return send(409, { error: 'This recording changed. Reload the preview.' })
    const extension = draft.file.name.split('.').at(-1).toLowerCase()
    const types = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogv: 'video/ogg', m4v: 'video/mp4' }
    res.writeHead(200, { 'Content-Type': types[extension] ?? 'application/octet-stream', 'Cache-Control': 'no-store' })
    return res.end(Buffer.from(await draft.file.arrayBuffer()))
  }
  return send(200, { result: draft.result, revision: draft.revision, filename: draft.file.name })
}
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
        // Motion recordings intentionally have no static recognition file.
        const annotation = await read('annotation.json')
        if (readGesture(annotation)?.gestureType === 'motion') continue
        const [features, metadata] = await Promise.all(['features.json', 'metadata.json'].map(read))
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
        const url = new URL(req.url, 'http://localhost')
        if (![route, vocabularyRoute, demoRoute].includes(url.pathname)) return next()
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
          if (url.pathname === demoRoute) {
            if (req.method !== 'POST') return demonstrationRequest(root, folderAt(data), req, url, res, send)
            const write = queue.then(() => demonstrationRequest(root, folderAt(data), req, url, res, send))
            queue = write.catch(() => {})
            return write
          }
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
