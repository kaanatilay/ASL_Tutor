import { useEffect, useRef, useState } from 'react'
import './App.css'
import useHandTracking from './useHandTracking'
import PerformancePanel from './PerformancePanel.jsx'
import AlphabetTutor from './AlphabetTutor.jsx'
import RecordingPreparation from './RecordingPreparation.jsx'
import FreePracticePanel from './FreePracticePanel.jsx'
import { usePracticeVocabulary } from './usePracticeVocabulary.js'

// A small vector camera icon stays crisp without loading an external image.
function CameraIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="3" /><path d="m16 10 5-3v10l-5-3" /></svg>
}

// Switching pages unmounts the practice page and releases its camera and 3D resources.
export default function App() {
  const demoGuard = useRef(null)
  const recordingGuard = useRef(null)
  function practice() {
    const leave = () => setPage('practice')
    if (recordingGuard.current) recordingGuard.current(leave)
    else leave()
  }
  const [page, setPage] = useState('practice')
  return <>
    <nav className="top-navigation" aria-label="Main navigation">
      <button aria-current={page === 'practice' ? 'page' : undefined} onClick={() => demoGuard.current ? demoGuard.current(practice) : practice()}>Practice</button>
      <button aria-current={page === 'data' ? 'page' : undefined} onClick={() => setPage('data')}>Data preparation</button>
    </nav>
    {page === 'practice' ? <Practice /> : <RecordingPreparation demoGuard={demoGuard} recordingGuard={recordingGuard} />}
  </>
}

function Practice() {
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const streamRef = useRef(null)
  const mountedRef = useRef(false)
  // A shared ref passes frequent tracking samples without rerendering the page.
  const handSampleRef = useRef(null)
  const recognitionRef = useRef(null)
  const [cameraState, setCameraState] = useState('off')
  const [cameraError, setCameraError] = useState('')
  const [selectedHand, setSelectedHand] = useState('auto')
  // Keep the test independent of the viewer when switching between Live and Demo.
  const [mirrorPaused, setMirrorPaused] = useState(false)
  const [demoMode, setDemoMode] = useState(false)
  const [freePractice, setFreePractice] = useState(false)
  const [vocabularyRevision, setVocabularyRevision] = useState(0)
  const [overlayTarget, setOverlayTarget] = useState(null)
  const [showTracking, setShowTracking] = useState(true)
  const vocabulary = usePracticeVocabulary(vocabularyRevision)
  const letters = [...new Set(vocabulary.library?.matrices.labels.map(entry => entry.letter))].sort()
  const { feedback: trackingFeedback, handStatus } = useHandTracking(cameraState, videoRef, canvasRef, handSampleRef, recognitionRef)

  // Release every camera track when the page component leaves the screen.
  // The mounted flag also handles permission requests resolved after leaving.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      streamRef.current?.getTracks().forEach(track => track.stop())
    }
  }, [])

  // Attach the live stream directly to the video: no recording or upload occurs.
  useEffect(() => {
    if (cameraState === 'on' && videoRef.current) {
      videoRef.current.srcObject = streamRef.current
    }
  }, [cameraState])

  // Request video only after an explicit click; microphone access is never requested.
  async function enableCamera() {
    setCameraError('')
    setCameraState('requesting')
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('unsupported')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' }, audio: false,
      })
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      streamRef.current = stream
      setCameraState('on')
    } catch (error) {
      if (!mountedRef.current) return
      const messages = {
        NotAllowedError: 'Camera access was not allowed. Check your browser camera permissions, then try again.',
        NotFoundError: 'No camera was found. Connect a webcam and try again.',
        NotReadableError: 'Your camera could not start. Close other apps using it, then try again.',
      }
      setCameraError(messages[error.name] || 'Camera access is unavailable. Use localhost or a secure HTTPS address and check your camera connection.')
      setCameraState('off')
    }
  }

  // Stopping tracks releases the physical camera, rather than just hiding its image.
  function stopCamera() {
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraState('off')
  }

  return (
    <main className="homepage">
      <header className="page-header">
        <a className="brand" href="./">ASL<span>_Tutor</span><span className="brand-dot" /></a>
        {/* Pair the hook with illustrated steps to leave more room for practice. */}
        <div className="header-content">
          <div className="header-hook">
            <p className="eyebrow">A little practice. A new way to connect.</p>
            <h1>Small gestures. <span>New connections.</span></h1>
          </div>
          <div className="journey-guide">
            <p className="intro">Make room for a little discovery.</p>
            <ol className="journey-steps">
              <li><span className="step-icon letter-icon" aria-hidden="true">A</span><span>Pick a letter</span></li>
              <li><span className="step-icon" aria-hidden="true"><CameraIcon /></span><span>Find your frame</span></li>
              <li><span className="step-icon" aria-hidden="true">✧</span><span>Start your ASL journey</span></li>
            </ol>
          </div>
        </div>
      </header>

      <div className="practice-layout">
        <section className="practice-card" aria-labelledby="practice-title">
          <div className="section-heading"><h2 id="practice-title">Your practice space</h2>
            <div className="practice-heading-actions">
              <button type="button" role="switch" className="free-practice-toggle" aria-checked={freePractice}
                onClick={() => {
                  if (!freePractice) setVocabularyRevision(revision => revision + 1)
                  setFreePractice(!freePractice)
                }}><span className="free-practice-switch" aria-hidden="true" />Free Practice</button>
              <span className="status"><i className={cameraState === 'on' ? 'live-dot' : ''} />{cameraState === 'on' ? 'Camera on' : 'Camera off'}</span>
            </div>
          </div>
          <div className="practice-matching-header">
            <h3>Experimental live matching</h3>
            <details className="practice-vocabulary">
              <summary>System vocabulary · {vocabulary.library ? `${letters.length} ${letters.length === 1 ? 'letter' : 'letters'}`
                : vocabulary.error || !import.meta.env.DEV ? 'Unavailable' : 'Loading…'}</summary>
              {letters.length ? <ul aria-label="Recognizable letters">{letters.map(letter => <li key={letter}>{letter}</li>)}</ul>
                : <p>{vocabulary.error || (!import.meta.env.DEV ? 'Start with npm run dev to load the local vocabulary.'
                  : vocabulary.library ? 'No compatible right-hand references found.' : 'Loading vocabulary…')}</p>}
            </details>
            <label className="practice-tracking-option"><input type="checkbox" checked={showTracking}
              onChange={event => setShowTracking(event.target.checked)} /> Show live tracking skeleton</label>
          </div>
          <div ref={setOverlayTarget} className={`camera-stage ${cameraState === 'on' ? 'camera-active' : ''}`}>
            {cameraState === 'on' ? (
              <>
                <video ref={videoRef} autoPlay playsInline muted aria-label="Live mirrored webcam preview" />
                <canvas ref={canvasRef} className="hand-overlay" style={{ visibility: showTracking ? 'visible' : 'hidden' }} aria-hidden="true" />
                <button className="stop-button" onClick={stopCamera}>Turn off camera</button>
              </>
            ) : (
              <div className="camera-prompt">
                <div className="camera-icon"><CameraIcon /></div>
                <span className="prompt-kicker">YOUR NEXT CHAPTER STARTS WITH A HELLO</span>
                <h3>Ready to wave hello?</h3>
                <p>We need your permission to turn on the camera.<br />Get comfortable. This space is yours.</p>
                <button className="primary-button" onClick={enableCamera} disabled={cameraState === 'requesting'}><CameraIcon />{cameraState === 'requesting' ? 'Waiting for permission…' : 'Enable camera'}</button>
                {cameraError && <p className="camera-error" role="alert">{cameraError}</p>}
              </div>
            )}
            <div className={`feedback-panel ${handStatus.some(hand => hand.warning) ? 'tracking-warning' : ''}`} role="status"><span className="feedback-spark" aria-hidden="true">✧</span><div><strong>Your hand tracking</strong><p>{trackingFeedback}</p></div></div>
          </div>
          <p className="privacy-note"><span aria-hidden="true">◉</span> Live video is not recorded or uploaded. Live measurements are buffered briefly in memory. No microphone access.</p>
          {import.meta.env.DEV && <PerformancePanel paused={mirrorPaused} onPause={setMirrorPaused}
            cameraOn={cameraState === 'on'} freePractice={freePractice} demoMode={demoMode} handStatus={handStatus} />}
          <FreePracticePanel enabled={freePractice} cameraOn={cameraState === 'on'} recognitionRef={recognitionRef}
            vocabulary={vocabulary} overlayTarget={overlayTarget} />
        </section>

        <AlphabetTutor paused={mirrorPaused} demoMode={demoMode} setDemoMode={setDemoMode} handStatus={handStatus} handSampleRef={handSampleRef} cameraState={cameraState} liveVideoRef={videoRef}
          selectedHand={selectedHand} onSelectHand={setSelectedHand} />
      </div>
      <footer>Take your time. Make it your own.</footer>
    </main>
  )
}



