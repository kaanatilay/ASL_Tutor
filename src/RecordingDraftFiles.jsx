import { useEffect, useRef, useState } from 'react'
import { buildDraft } from './recordingDraft.js'
import { generateRecordingFeatures, recordingFeatureFile } from './recordingFeatures.js'
import RecordingFeaturePreview from './RecordingFeaturePreview.jsx'

const draftEndpoint = '/__asl/recording-drafts'
const localHeaders = { 'X-ASL-Local': '1' }

const tabs = [
  ['video', 'Source video'],
  ['metadata', 'metadata.json'],
  ['annotation', 'annotation.json'],
  ['landmarks', 'landmarks.json'],
]

export default function RecordingDraftFiles({ recording, result, duration, recordingId, setRecordingId }) {
  const [active, setActive] = useState('video')
  const [prepared, setPrepared] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [proposal, setProposal] = useState(null)
  const [generated, setGenerated] = useState(null)
  const [featureError, setFeatureError] = useState('')
  const saving = useRef(false)
  const id = recordingId ?? proposal
  const draft = prepared?.result === result && prepared.id === id ? prepared.draft : null
  const canSaveLocally = import.meta.env.DEV
  const folderLabel = id ?? 'rec-…'
  const sourceName = draft?.metadata.video.filename ?? 'source video'
  const features = generated?.result === result ? generated.features : null
  const featureFile = features && draft ? recordingFeatureFile(draft, features) : null

  function generate() {
    setFeatureError('')
    try {
      setGenerated({ result, features: generateRecordingFeatures(result) })
    } catch (error) {
      setGenerated(null)
      setFeatureError(error.message)
    }
  }

  // Read-only until Save. The proposed ID is shown before any directory is created.
  useEffect(() => {
    if (!canSaveLocally || recordingId) return
    const controller = new AbortController()
    fetch(draftEndpoint, { headers: localHeaders, signal: controller.signal }).then(async response => {
      const value = await response.json()
      if (!response.ok) throw new Error(value.error)
      if (!controller.signal.aborted) setProposal(value.id)
    }).catch(error => {
      if (!controller.signal.aborted) setMessage(`Could not read the next recording ID: ${error.message}`)
    })
    return () => controller.abort()
  }, [canSaveLocally, recordingId])

  // Preview the actual export objects. Ignore a hash result if the example changed meanwhile.
  useEffect(() => {
    let current = true
    buildDraft(recording.file, id, duration, result).then(value => {
      if (current) setPrepared({ result, id, draft: value })
    }).catch(error => {
      if (current) setMessage(`Could not prepare files: ${error.message}`)
    })
    return () => { current = false }
  }, [recording, result, duration, id])

  async function save() {
    if (saving.current || !canSaveLocally || !draft || !id) return
    saving.current = true
    setBusy(true)
    setMessage('')
    try {
      const body = new FormData()
      body.set('source', draft.file)
      body.set('metadata', JSON.stringify(draft.metadata))
      body.set('annotation', JSON.stringify(draft.annotation))
      body.set('landmarks', JSON.stringify(draft.landmarks))
      if (featureFile) body.set('generateFeatures', '1')
      const response = await fetch(draftEndpoint, {
        method: 'POST', headers: { ...localHeaders, 'X-ASL-New-Draft': recordingId ? '0' : '1' }, body,
      })
      const value = await response.json()
      if (response.status === 409) {
        setProposal(value.id)
        setMessage('The next ID changed. Review the updated destination and save again.')
        return
      }
      if (!response.ok) throw new Error(value.error)
      setRecordingId(id)
      setMessage(`Saved to ${value.path}`)
    } catch (error) {
      if (error.name !== 'AbortError') setMessage(`Could not save draft: ${error.message}`)
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  function previewJson() {
    if (!draft || active === 'video') return null
    if (active === 'features') return featureFile
    if (active !== 'landmarks') return draft[active]
    const { frames, ...header } = draft.landmarks
    return { ...header, frames: frames.slice(0, 1) }
  }

  return <>
    <RecordingFeaturePreview result={result} features={features} generate={generate} error={featureError} />
    <section className="annotation-panel" aria-label="Recording files">
    <h2>Recording files</h2>
    <p><strong>Destination</strong></p>
    <pre className="recording-file-tree" aria-label="Files to be saved">{[
      'data/recordings/',
      `└── ${result.letter}/`,
      `    └── ${folderLabel}/`,
      `        ├── ${sourceName}`,
      '        ├── metadata.json',
      '        ├── annotation.json',
      featureFile ? '        ├── landmarks.json' : '        └── landmarks.json',
      ...(featureFile ? ['        └── features.json'] : []),
    ].join('\n')}</pre>
    <p>Save draft creates the folders shown above if needed.</p>
    <div className="recording-file-tabs" role="group" aria-label="File to preview">
      {tabs.map(([id, label]) => <button key={id} type="button" aria-pressed={active === id}
        onClick={() => setActive(id)}>{id === 'video' && draft ? draft.metadata.video.filename : label}</button>)}
      {featureFile && <button type="button" aria-pressed={active === 'features'}
        onClick={() => setActive('features')}>features.json</button>}
    </div>
    <div className="recording-file-preview">
      {active === 'video' ? <div className="inspection-stage">
        <video src={recording.url} controls playsInline preload="metadata" aria-label="Source file preview" />
      </div> : draft ? <>
        {active === 'landmarks' && <p>Showing 1 of {draft.landmarks.frames.length} samples.</p>}
        <pre>{JSON.stringify(previewJson(), null, 2)}</pre>
      </> : <p>Preparing file preview…</p>}
    </div>
    <div className="data-actions">
      <button type="button" disabled={busy || !canSaveLocally || !draft || !id} onClick={save}>
        {busy ? 'Saving…' : 'Save draft'}
      </button>
    </div>
    {!canSaveLocally && <p>Start ASL Tutor with <code>npm run dev</code> to save to the local library.</p>}
    {message && <p role="status">{message}</p>}
    </section>
  </>
}
