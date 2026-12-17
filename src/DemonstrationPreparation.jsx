import { useEffect, useState } from 'react'
import DemoPlayer from './DemoPlayer.jsx'
import request from './demonstrationRequest.js'

export default function DemonstrationPreparation({ letter }) {
  const [library, setLibrary] = useState(null)
  const [take, setTake] = useState('')
  const [loaded, setLoaded] = useState(null)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    request({ letter }, controller.signal).then(value => {
      if (controller.signal.aborted) return
      setLibrary(value)
      setTake(value.takes.includes(value.approval?.id) ? value.approval.id : (value.takes[0] ?? ''))
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message) })
    return () => controller.abort()
  }, [letter])
  useEffect(() => {
    if (!take) return
    const controller = new AbortController()
    request({ letter, id: take }, controller.signal).then(value => {
      if (!controller.signal.aborted) setLoaded({ ...value, id: take })
    }).catch(error => { if (!controller.signal.aborted) setMessage(error.message) })
    return () => controller.abort()
  }, [letter, take])

  const draft = loaded?.id === take ? loaded : null
  const approval = library?.approval
  async function approve() {
    setSaving(true)
    setMessage('')
    try {
      const result = await request({ letter, id: take, version: '3d', revision: draft.revision }, undefined, 'POST')
      setLibrary(current => ({ ...current, approval: result.approval }))
      setMessage(`Saved ${take} as the 3D demonstration for ${letter}.`)
    } catch (error) { setMessage(error.message) }
    finally { setSaving(false) }
  }

  return <section className="annotation-panel" aria-label="Demonstration review">
    <h2>Demonstrations · {letter}</h2>
    {!import.meta.env.DEV && <p>Start the local development server to review recordings.</p>}
    {import.meta.env.DEV && !library && !message && <p role="status">Loading recordings…</p>}
    {library && (library.takes.length ? <div className="data-actions">
      <label>Reference recording <select value={take} disabled={saving} onChange={event => {
        setMessage('')
        setTake(event.target.value)
      }}>
        {library.takes.map(id => <option key={id} value={id}>{id}{id === approval?.id ? ' · selected demo' : ''}</option>)}
      </select></label>
    </div> : <p>No saved recordings for {letter}.</p>)}
    {take && !draft && !message && <p role="status">Loading selected recording…</p>}
    {draft && <>
      {approval?.id === take && approval.revision !== draft.revision && <p>This recording changed and needs review again.</p>}
      <DemoPlayer key={draft.id + draft.revision} draft={draft} />
      <div className="data-actions">
        <button type="button" disabled={saving} onClick={approve}>Approve 3D demonstration</button>
      </div>
    </>}
    {message && <p role="status">{message}</p>}
  </section>
}
