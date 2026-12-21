import { useEffect, useState } from 'react'
import DemoPlayer from './DemoPlayer.jsx'
import AnimatedDemo from './AnimatedDemo.jsx'
import { hasAnimation } from './gestureAnimation.js'
import HandViewer from './HandViewer.jsx'
import request from './demonstrationRequest.js'

function RecordedDemonstration({ letter }) {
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

// Each selection starts with the current approval. Keying this component
// by letter also resets a previous manual switch to recorded playback.
function PracticeDemo({ letter, hand, setHand }) {
  const [animated, setAnimated] = useState(true)
  const [source, setSource] = useState(import.meta.env.DEV ? null : {})
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const controller = new AbortController()
    request({ letter, playback: '1' }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setSource(value) })
      .catch(() => { if (!controller.signal.aborted) setSource({ failed: true }) })
    return () => controller.abort()
  }, [letter])

  // Wait for approval lookup before mounting a viewer. This avoids briefly
  // playing a different gesture or treating a late response as a manual edit.
  if (!source) return <p className="tutor-message" role="status">Loading demonstration…</p>
  const available = Boolean(source.animation) || hasAnimation(letter)
  return <>
    {source.failed && <p role="status">Could not load the approved animation. Checking alternatives.</p>}
    {available && <div className="demo-source">
      <button type="button" aria-pressed={animated} onClick={() => setAnimated(true)}>Animated demo</button>
      <button type="button" aria-pressed={!animated} onClick={() => setAnimated(false)}>Recorded demo</button>
      {animated && <label className="viewer-select">Hand
        <select value={hand} onChange={event => setHand(event.target.value)}>
          <option>Right</option><option>Left</option>
        </select>
      </label>}
    </div>}
    {animated && available
      ? <AnimatedDemo letter={letter} hand={hand} definition={source.animation ?? undefined} />
      : <RecordedDemonstration letter={letter} />}
  </>
}

export default function AlphabetTutor({ paused, demoMode, setDemoMode, handStatus, handSampleRef, cameraState, selectedHand, onSelectHand, liveVideoRef }) {
  const [letter, setLetter] = useState(null)
  const [hand, setHand] = useState(selectedHand === 'Left' ? 'Left' : 'Right')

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
    {demoMode ? letter ? <PracticeDemo key={letter} letter={letter} hand={hand} setHand={setHand} />
      : <p className="tutor-message" role="status">Choose a letter to play its demonstration.</p>
      : <HandViewer paused={paused} handStatus={handStatus} handSampleRef={handSampleRef} liveVideoRef={liveVideoRef}
        cameraState={cameraState} selectedHand={selectedHand} onSelectHand={onSelectHand} />}
    <div className="alphabet-grid" aria-label="Choose a letter">
      {Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', item => <button type="button" key={item}
        className={letter === item ? 'letter selected' : 'letter'} aria-pressed={letter === item}
        onClick={() => chooseLetter(item)}>{item}</button>)}
    </div>
  </aside>
}
