import { createHash, randomUUID } from 'node:crypto'
import { adjustAnimation, validPrecision } from '../src/demoAdjustments.js'

// Only the local adapter knows the directory structure. The record itself
// carries portable IDs and a snapshot of both automatic and edited motion.
async function demoFolder(data, letter, create) {
  const demos = await data.getDirectoryHandle('demonstrations', { create })
  return demos.getDirectoryHandle(letter, { create })
}

// Detect accidental damage before offering a file for editing or replacement.
function checksum(record) {
  return createHash('sha256').update(JSON.stringify(record)).digest('hex')
}

export async function readDemoDraft(data, letter) {
  try {
    const folder = await demoFolder(data, letter, false)
    const file = await (await folder.getFileHandle('draft.json')).getFile()
    const { digest, ...saved } = JSON.parse(await file.text())
    if (digest === checksum(saved) && saved.schemaVersion === 1 && saved.model === 'asl_hand_v2' &&
        saved.draft.source.letter === letter && saved.status === 'draft') return { saved }
  } catch (error) {
    if (error.name === 'NotFoundError') return { saved: null }
  }
  return { draftError: 'The local draft is unreadable or incompatible. It has been preserved. Check the file before saving.' }
}

// Accept only the controls exposed by the editor. The shared adjustment
// functions check angle, placement and strength limits during reconstruction.
function validEdits(edits) {
  const fields = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => keys.includes(key))
  if (!fields(edits, ['fingers', 'thumb', 'yawDeg', 'spacing', 'closure', 'precision'])) return false
  if (edits.precision !== undefined && !validPrecision(edits.precision)) return false
  const { fingers = [], thumb } = edits
  if (!Array.isArray(fingers) || fingers.length > 4 ||
      !fingers.every(state => [null, 'extended', 'curved', 'folded'].includes(state))) return false
  if (thumb === undefined) return true
  if (!fields(thumb, ['mode', 'contact', 'covering', 'exposure'])) return false
  if (thumb.mode === 'contact') return ['index', 'middle', 'ring', 'pinky'].includes(thumb.contact)
  if (thumb.mode === 'under' || thumb.mode === undefined) {
    return (thumb.mode === undefined || [1, 2, 3].includes(thumb.covering)) &&
      (thumb.exposure === undefined || (Number.isFinite(thumb.exposure) && thumb.exposure >= 0 && thumb.exposure <= 1))
  }
  return ['alongside', 'diagonal', 'outside', 'spread', 'openCurve'].includes(thumb.mode)
}

// Called inside the recording write queue. Reject outdated previews and
// stale tabs before opening a writer, even if the source ID stayed the same.
export async function saveDemoDraft(data, letter, req, draft, recordingRevision, send) {
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    if (body.length > 65536) throw new Error('Demo draft is too large.')
  }
  const { expected, edits, original, preview } = JSON.parse(body)
  const { saved, draftError } = await readDemoDraft(data, letter)
  if (draftError || expected !== (saved?.revision ?? null)) {
    return send(409, { error: draftError || 'Another tab changed the draft. Reload references before saving.' })
  }
  if (!validEdits(edits)) throw new Error('Invalid gesture settings.')
  const animation = adjustAnimation(draft.animation, edits, draft.relationships)
  if (JSON.stringify(original) !== JSON.stringify(draft) || JSON.stringify(preview) !== JSON.stringify(animation)) {
    return send(409, { error: 'The source or generated motion changed. Reload references and recreate the demo.' })
  }
  const now = new Date().toISOString()
  const record = {
    schemaVersion: 1, model: 'asl_hand_v2', status: 'draft', variantId: 'default',
    id: saved?.id ?? randomUUID(), revision: randomUUID(), ownerId: 'local-user',
    createdAt: saved?.createdAt ?? now, updatedAt: now, recordingRevision, draft, edits, animation,
  }
  await replaceRecord(await demoFolder(data, letter, true), 'draft.json', encode(record))
  return send(200, record)
}

function encode(record) {
  return JSON.stringify({ ...record, digest: checksum(record) }, null, 2)
}

// Stage mutable files before switching to the new complete snapshot.
async function replaceRecord(folder, name, bytes) {
  const writer = await (await folder.getFileHandle(name, { create: true })).createWritable()
  try {
    await writer.write(bytes)
    await writer.close()
  } catch (error) {
    await writer.abort()
    throw error
  }
}

// The active copy is self-contained, so viewing it never depends on the
// current draft, generator or availability of the original recording.
export async function readApprovedDemo(data, letter) {
  try {
    const folder = await demoFolder(data, letter, false)
    const file = await (await folder.getFileHandle('approved.json')).getFile()
    const { digest, ...approved } = JSON.parse(await file.text())
    if (digest === checksum(approved) && approved.status === 'approved' &&
        approved.schemaVersion === 1 && approved.model === 'asl_hand_v2' &&
        approved.draft.source.letter === letter && Number.isSafeInteger(approved.version) &&
        approved.version > 0) return { approved }
  } catch (error) {
    if (error.name === 'NotFoundError') return { approved: null }
  }
  return { approvalError: 'Cannot read the approved demo. Check approved.json before replacing it.' }
}

// Approve only the saved revision seen by the reviewer. Recheck the active
// approval too, so a second tab cannot replace an unseen version.
export async function approveDemo(data, letter, take, params, send) {
  const { saved, draftError } = await readDemoDraft(data, letter)
  const { approved, approvalError } = await readApprovedDemo(data, letter)
  if (draftError || approvalError || !saved || saved.revision !== params.get('approveDraft') ||
      saved.draft.source.recordingId !== take.id || saved.recordingRevision !== take.revision ||
      saved.draft.source.revision !== take.sourceRevision || approved?.revision === saved.revision ||
      params.get('previous') !== (approved?.revision ?? '')) {
    return send(409, { error: draftError || approvalError || 'Draft, source or approval changed. Reload references and review again.' })
  }

  // Archive first. A failed switch leaves the old approval intact. Skip
  // occupied numbers on retry, including any left by an interrupted write.
  const folder = await demoFolder(data, letter, false)
  const history = await folder.getDirectoryHandle('versions', { create: true })
  const { nextVersion: version } = await versionPlan(history, approved)
  if (params.has('nextVersion') && params.get('nextVersion') !== String(version)) {
    return send(409, { error: 'Version history changed. Reload references to review the new destination.' })
  }
  const record = { ...saved, status: 'approved', version, approvedAt: new Date().toISOString(), approvedBy: 'local-user' }
  const bytes = encode(record)
  const name = 'v' + String(version).padStart(3, '0') + '.json'
  await history.writeNewFile(name, bytes)
  await replaceRecord(folder, 'approved.json', bytes)
  return send(200, record)
}

// Share the exact archive inventory between the read-only tree and the
// approval writer. Missing folders are normal before the first approval.
async function versionPlan(history, approved) {
  const versions = []
  let highest = approved?.version ?? 0
  if (history) {
    for (const name of await history.entryNames()) {
      const match = /^v([0-9]+)[.]json$/.exec(name)
      if (!match) continue
      highest = Math.max(highest, Number(match[1]))
      versions.push(name)
    }
  }
  if (!Number.isSafeInteger(highest + 1)) throw new Error('Invalid demo version number.')
  versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  return { versions, nextVersion: highest + 1 }
}

export async function demoInventory(data, letter) {
  const state = await readApprovedDemo(data, letter)
  try {
    const folder = await demoFolder(data, letter, false)
    const history = await folder.getDirectoryHandle('versions')
    return { ...state, ...await versionPlan(history, state.approved) }
  } catch (error) {
    if (error.name !== 'NotFoundError') return { ...state, approvalError: 'Cannot read version history. Check the versions folder.' }
    return { ...state, ...await versionPlan(null, state.approved) }
  }
}
