import FingerGuide from './FingerGuide.jsx'
import { baseAnimation, fingerControls, jointControls } from './demoAdjustments.js'

// A shared labelled range keeps keyboard steps and the displayed units
// consistent. The two main sliders also describe their endpoints.
function Range({ axis, angles, guideValue, label, min, max, value, change, ends }) {
  const displayed = Math.round(value) + (ends ? '%' : '°')
  return <label className="digit-range">
    <FingerGuide axis={axis} angles={angles} value={guideValue ?? value} />
    <span>{label}</span><output>{displayed}</output>
    <input aria-label={label} type="range" min={min} max={max} step="1" value={Math.round(value)}
      aria-valuetext={displayed} onChange={event => change(event.target.valueAsNumber)} />
    {ends && <small><span>{ends[0]}</span><span>{ends[1]}</span></small>}
  </label>
}

// Store deltas only. Reset angles leaves the two main controls intact.
// The displayed values include any changes to the shared hand controls.
export default function FingerControls({ draft, edits, index, onChange }) {
  const row = baseAnimation(draft.animation, edits, draft.relationships).fingers[index]
  const offsets = edits.precision?.[index] ?? {}
  const { start, curl, side, main, angles, rest } = fingerControls(row, index, offsets)
  // Match the V2 spread fade. The stored fan angle still applies when
  // the user straightens the finger, so the slider remains editable.
  const flex = Math.max(0, Math.min(1, (angles[0] - 60) / 30))
  const fade = flex * flex * (3 - 2 * flex)
  const fine = jointControls.some(([key]) => offsets[key])
  function change(key, value) {
    onChange({ ...offsets, [key]: value })
  }
  return <div className="digit-controls">
    <Range axis="curl" angles={angles} label="Finger curl" min={0} max={100} value={curl} ends={['Straight', 'Closed']}
      change={value => change('curl', value - start)} />
    <Range axis="side" guideValue={side * (.20 - .11 * fade)} label="Sideways movement" min={-100} max={100} value={side} ends={['Left', 'Right']}
      change={value => change('side', value)} />
    <details>
      <summary>Fine adjustments {fine && <small>Manual</small>}</summary>
      <div className="digit-fine">
        {[0, 1, 2, 4, 3].map(i => {
          const [key, label, min, max] = jointControls[i]
          const origin = main[i]
          const center = key === 'fan' ? rest : 0
          return <Range key={key} axis={key} label={label}
            guideValue={key === 'fan' ? ((offsets.fan ? angles[i] : origin) - rest) * (1 - fade) : undefined} min={Math.min(min + center, Math.round(origin))}
            max={Math.max(max + center, Math.round(origin))} value={key === 'fan' && !offsets.fan ? origin : angles[i]}
            change={value => change(key, value === Math.round(origin) ? 0 : value - origin)} />
        })}
        <button type="button" disabled={!fine}
          onClick={() => onChange({ curl: offsets.curl, side: offsets.side })}>Reset angles</button>
      </div>
      <p>Green shows movement from the gray reference. Arrows show direction.</p>
      {fade > 0 && <p className="spread-hint">{fade > .99
        ? 'Spread has little or no effect at this bend. Use knuckle turn or straighten the finger.'
        : 'Spread has less effect as the finger closes. Try knuckle turn for more sideways movement.'}</p>}
    </details>
  </div>
}
