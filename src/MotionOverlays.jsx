const points = [[0, 'Wrist'], [4, 'Thumb tip'], [8, 'Index fingertip'],
  [12, 'Middle fingertip'], [16, 'Ring fingertip'], [20, 'Pinky fingertip']]

// Display preferences belong to the preview and never change the recording.
export default function MotionOverlays({ options, update, hasMotion }) {
  function change(key, value) {
    update(previous => ({ ...previous, [key]: value }))
  }
  return <fieldset className="motion-overlays">
    <legend>Overlays</legend>
    <div>
      {Object.entries({ hands: 'Hand landmarks', path: 'Motion path', markers: 'Target points' })
        .map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={options[key]} onChange={e => change(key, e.target.checked)} />
          {label}
        </label>)}
    </div>
    <div>
      <label>Track point <select value={options.index} onChange={e => change('index', Number(e.target.value))}>
        {points.map(([index, label]) => <option key={index} value={index}>{label}</option>)}
      </select></label>
      <label>Path mode <select value={options.mode} onChange={e => change('mode', e.target.value)}>
        <option value="complete">Complete path</option>
        <option value="progressive">Progressive path</option>
      </select></label>
    </div>
    {!hasMotion && <small>Mark at least two targets to see a motion path.</small>}
  </fieldset>
}
