import { join } from 'node:path'
import { folderAt } from './localRecordingStorage.js'
import { refreshDemoFeatures } from '../src/recordingDraft.js'

// Audit by default. Only --write can regenerate derived files, and only
// after the same validation used for opening an individual recording.
const write = process.argv.includes('--write')
const root = await folderAt(join(process.cwd(), 'data')).getDirectoryHandle('recordings')
const counts = {}
for await (const letter of root.values()) {
  if (!/^[A-Z]$/.test(letter.name)) continue
  for await (const folder of letter.values()) {
    if (!folder.name.startsWith('rec-')) continue
    const { status, reason } = await refreshDemoFeatures(folder, letter.name, write)
      .catch(error => ({ status: 'invalid', reason: error.message }))
    counts[status] = (counts[status] ?? 0) + 1
    if (reason) console.warn(letter.name, folder.name, status, reason)
    if (status === 'invalid' || (!write && ['missing', 'outdated'].includes(status))) process.exitCode = 1
  }
}
console.log(write ? 'Demo refresh (pre-write counts)' : 'Demo audit', counts)
