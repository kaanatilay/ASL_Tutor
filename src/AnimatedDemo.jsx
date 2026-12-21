import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import HandViewer from './HandViewer.jsx'
import { duration, targetTime } from './gestureAnimation.js'

export default function AnimatedDemo({ letter, hand, definition }) {
  const clock = useRef(0)
  const animation = useRef(definition ?? letter)
  const demo = useMemo(() => ({ animation, clock }), [])
  const [ready, setReady] = useState(false)
  const [speed, setSpeed] = useState(1)

  // Restart the gesture while keeping the hand, camera and playback speed.
  useLayoutEffect(() => {
    animation.current = definition ?? letter
    if (!definition) clock.current = 0
  }, [letter, definition])

  const onTime = useCallback(seconds => { clock.current = seconds }, [])
  const controls = <Playback key={letter} definition={definition} onTime={onTime} ready={ready} speed={speed} setSpeed={setSpeed} />
  return <HandViewer demo={demo} selectedHand={hand} cameraState="off" onModelReady={setReady} sceneOverlay={controls} />
}

// Remount only the timeline on a letter change. Time updates stay here
// instead of re-rendering the viewer and its settings every frame.
function Playback({ definition, onTime, ready, speed, setSpeed }) {
  const elapsedTime = useRef(0)
  const [playing, setPlaying] = useState(true)
  const [time, setTime] = useState(0)
  // Publish the same absolute time for manual seeks and playback.
  const seek = useCallback(seconds => {
    elapsedTime.current = seconds
    onTime(seconds)
    setTime(seconds)
  }, [onTime])
  // Reveal each edit at full flexion, keeping the loaded hand and camera.
  // The initial draft still autoplays, including under React Strict Mode.
  const previousDefinition = useRef(definition)
  useLayoutEffect(() => {
    if (definition && definition !== previousDefinition.current) {
      setPlaying(false)
      seek(targetTime)
    }
    previousDefinition.current = definition
  }, [definition, seek])
  useEffect(() => {
    if (!ready || !playing) return
    let frame, previous = performance.now()
    function tick(now) {
      const elapsed = Math.max(0, Math.min(now - previous, 150))
      previous = now
      seek((elapsedTime.current + elapsed * speed / 1000) % duration)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [ready, playing, speed, seek])

  return <div className="demo-playback" role="group" aria-label="Demonstration playback">
    <div className="demo-playback-actions">
      <button type="button" disabled={!ready} onClick={() => setPlaying(value => !value)}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" disabled={!ready} onClick={() => { setPlaying(false); seek(targetTime) }}>Target pose</button>
      <button type="button" aria-label="Half speed" aria-pressed={speed === .5}
        onClick={() => setSpeed(speed === 1 ? .5 : 1)}>{speed}×</button>
    </div>
    <label className="demo-timeline">
      <input aria-label="Demonstration timeline" type="range" min="0" max={duration} step=".01" value={time}
        onChange={event => seek(event.target.valueAsNumber)} />
      <span>{time.toFixed(1)} / {duration.toFixed(1)} s</span>
    </label>
  </div>
}
