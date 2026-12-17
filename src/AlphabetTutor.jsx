import { useEffect, useState } from 'react'
import DemoPlayer from './DemoPlayer.jsx'
import HandViewer from './HandViewer.jsx'
import request from './demonstrationRequest.js'

function ApprovedDemonstration({ letter }) {
  const [draft, setDraft] = useState(null)
  const [message, setMessage] = useState('Loading demonstration…')

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    async function load() {
      const { approval, takes } = await request({ letter }, controller.signal)
      if (approval?.version !== '3d' || !takes.includes(approval.id)) {
        if (!controller.signal.aborted) setMessage('No approved demo yet.')
        return
      }
      const reviewed = await request({ letter, id: approval.id }, controller.signal)
      if (controller.signal.aborted) return
      if (reviewed.revision !== approval.revision) {
        setMessage('This recording changed and needs review in Data preparation.')
        return
      }
      setDraft({ ...reviewed, id: approval.id })
    }
    load().catch(error => { if (!controller.signal.aborted) setMessage(`Could not load demonstration: ${error.message}`) })
    return () => controller.abort()
  }, [letter])

  if (draft) return <DemoPlayer draft={draft} autoplay showSource={false} />
  return <p className="tutor-message" role="status">{import.meta.env.DEV ? message : 'Start the local development server to load demonstrations.'}</p>
}

export default function AlphabetTutor({ handStatus, handSampleRef, cameraState, selectedHand, onSelectHand }) {
  const [demoMode, setDemoMode] = useState(false)
  const [letter, setLetter] = useState(null)

  function showLiveMirror() {
    setDemoMode(false)
    setLetter(null)
  }

  function chooseLetter(nextLetter) {
    if (letter === nextLetter) return showLiveMirror()
    setLetter(nextLetter)
    setDemoMode(true)
  }

  return <aside className="alphabet-card tutor-panel" aria-labelledby="alphabet-title">
    <div className="section-heading tutor-heading">
      <h2 id="alphabet-title">Meet the alphabet</h2>
      <button type="button" role="switch" aria-label="Demo" aria-checked={demoMode} className="free-practice-toggle tutor-switch"
        onClick={() => demoMode ? showLiveMirror() : setDemoMode(true)}>
        <span>Live mirror</span><span className="free-practice-switch" aria-hidden="true" /><span>Demo</span>
      </button>
    </div>
    {demoMode ? letter ? <ApprovedDemonstration key={letter} letter={letter} />
      : <p className="tutor-message" role="status">Choose a letter to play its demonstration.</p>
      : <HandViewer tutor handStatus={handStatus} handSampleRef={handSampleRef}
        cameraState={cameraState} selectedHand={selectedHand} onSelectHand={onSelectHand} />}
    <div className="alphabet-grid" aria-label="Choose a letter">
      {Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', item => <button type="button" key={item}
        className={letter === item ? 'letter selected' : 'letter'} aria-pressed={letter === item}
        onClick={() => chooseLetter(item)}>{item}</button>)}
    </div>
  </aside>
}
