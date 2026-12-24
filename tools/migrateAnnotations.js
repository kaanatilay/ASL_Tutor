// Run from the project root. Default to a read-only rehearsal. --write first
// makes an independent local copy of both libraries, including hidden files.
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { folderAt } from './localRecordingStorage.js'
import { openDraft } from '../src/recordingDraft.js'
import { gestureFields, revisionAnnotation } from '../src/gestureAnnotation.js'
import { extractDemoFeatures } from '../src/demoFeatures.js'
import { generateRecordingFeatures, recordingFeatureFile } from '../src/recordingFeatures.js'
import { rightHandReference } from '../src/freeRecognition.js'

const libraries = ['recordings', 'demonstrations']
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const json = value => JSON.stringify(value, null, 2) + '\n'
const read = path => JSON.parse(readFileSync('data/' + path, 'utf8'))

// Inventory every file, including counters, playback pointers and archives.
function inventory(root) {
  const files = {}
  function visit(path) {
    for (const entry of readdirSync(root + '/' + path, { withFileTypes: true })) {
      const child = path + '/' + entry.name
      if (entry.isDirectory()) visit(child)
      else {
        assert(entry.isFile(), 'Unexpected library entry: ' + child)
        files[child] = hash(readFileSync(root + '/' + child))
      }
    }
  }
  libraries.forEach(visit)
  return files
}

// Open the actual video and track. Recompute static vectors and demo data
// using the proposed annotation before any files can be replaced.
async function audit(files) {
  const replacements = new Map()
  const sources = new Map()
  for (const path of Object.keys(files).filter(name => name.endsWith('/annotation.json'))) {
    const folder = path.slice(0, -'/annotation.json'.length)
    const { result, inputs, recordingId } = await openDraft(folderAt('data/' + folder))
    const { annotation, metadata } = inputs
    assert.equal(folder, `recordings/${result.letter}/${recordingId}`)
    if (annotation.schemaVersion === 1) {
      const { targetPoseMs, ...fields } = annotation
      inputs.annotation = { ...fields, ...gestureFields('static', [targetPoseMs]) }
      // Refuse to discard unknown data or alter the historical source fingerprint.
      assert.equal(JSON.stringify(revisionAnnotation(inputs.annotation)), JSON.stringify(annotation))
      replacements.set(path, json(inputs.annotation))
    }
    const features = read(folder + '/features.json')
    const saved = rightHandReference(features, inputs.annotation, metadata, result.letter, recordingId)
    assert(saved, 'Incompatible recognition features: ' + folder)
    const rebuilt = recordingFeatureFile(inputs, generateRecordingFeatures(result))
    assert.deepEqual(rightHandReference(rebuilt, inputs.annotation, metadata, result.letter, recordingId), saved)
    const demo = read(folder + '/demo-features.json')
    assert.deepEqual((await extractDemoFeatures(inputs)).features, demo)
    sources.set(folder, { demo: demo.sourceRevision, recording: hash(JSON.stringify(result) + metadata.inputSha256) })
  }

  // Check both generations of approval pointers against the source revisions.
  let links = 0
  for (const path of Object.keys(files)) {
    if (/^recordings\/\.demo-[A-Z]\.json$/.test(path)) {
      const pointer = read(path)
      const letter = path.split('-')[1][0]
      assert.equal(sources.get(`recordings/${letter}/${pointer.id}`)?.recording, pointer.revision, path)
      links++
    } else if (path.startsWith('demonstrations/') && path.endsWith('.json')) {
      const demo = read(path)
      const source = demo.draft.source
      assert.equal(source.letter, path.split('/')[1])
      assert.deepEqual(sources.get(`recordings/${source.letter}/${source.recordingId}`),
        { demo: source.revision, recording: demo.recordingRevision }, path)
      links++
    }
  }
  console.log('Validated', sources.size, 'static recordings and', links, 'demo links.')
  return replacements
}

// A same-directory rename avoids leaving half-written JSON after interruption.
function replace(path, contents) {
  const temp = path + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, contents, { flag: 'wx' })
  renameSync(temp, path)
}

const before = inventory('data')
const changes = await audit(before)
console.log('Annotations to upgrade:', changes.size)
if (process.argv.includes('--write') && changes.size) {
  const backup = 'data/backups/annotations-' + new Date().toISOString().replaceAll(':', '-')
  mkdirSync('data/backups', { recursive: true })
  mkdirSync(backup)
  for (const name of libraries) cpSync('data/' + name, backup + '/' + name, { recursive: true })
  assert.deepEqual(inventory(backup), before)
  writeFileSync(backup + '/manifest.json', json(before), { flag: 'wx' })
  console.log('Verified backup:', backup, Object.keys(before).length, 'files')
  const expected = { ...before }
  const written = []
  try {
    assert.deepEqual(inventory('data'), before)
    for (const [path, text] of changes) {
      assert.equal(hash(readFileSync('data/' + path)), before[path], path)
      replace('data/' + path, text)
      written.push(path)
      expected[path] = hash(text)
    }
    assert.deepEqual(inventory('data'), expected)
    assert.equal((await audit(expected)).size, 0)
    console.log('Verified migration. Only the planned annotations changed.')
  } catch (error) {
    // Never overwrite an intervening edit during recovery.
    for (const path of written) {
      if (hash(readFileSync('data/' + path)) === expected[path]) {
        replace('data/' + path, readFileSync(backup + '/' + path))
      }
    }
    throw error
  }
}
