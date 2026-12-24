import { clockText } from './frameNavigation.js'

export default function RecordingPlayback({ playback, duration, busy }) {
  const { clock, speed, playing, stepping, hint, step, choose, toggle, keys } = playback
  const disabled = busy || !duration
  return <div className="annotation-panel recording-playback" role="group" aria-label="Recording playback" onKeyDown={keys}>
    <div className="playback-controls">
      {[-1, 0, 1].map(direction => {
        const label = direction < 0 ? 'Previous frame' : direction > 0 ? 'Next frame' : playing ? 'Pause' : 'Play'
        const shortcut = direction < 0 ? ',' : direction > 0 ? '.' : 'Space'
        return <button key={direction} type="button" aria-label={label} title={`${label} (${shortcut})`}
          aria-keyshortcuts={shortcut} disabled={disabled} aria-disabled={stepping}
          onClick={() => !stepping && (direction ? step(direction) : toggle())}>
          {direction < 0 ? '│◀' : direction > 0 ? '▶│' : playing ? 'Ⅱ' : '▶'}
        </button>
      })}
      <span className="playback-clock"><span ref={clock}>00:00.000</span> / {duration ? clockText(duration) : '—'}</span>
    </div>
    <div className="playback-controls"><span>Playback speed</span>
      {[.1, .25, .5, 1].map(rate => <button type="button" key={rate} disabled={disabled || stepping}
        aria-pressed={speed === rate} onClick={() => choose(rate)}>{rate}×</button>)}
    </div>
    <small role="status">{hint || 'Approximate frame steps · Comma / period to step · Space to play or pause'}</small>
  </div>
}
