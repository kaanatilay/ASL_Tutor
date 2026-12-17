import { useState } from 'react'
import { Skeleton } from './HandSkeletonPreview.jsx'
import { FEATURE_VERSION } from './recordingFeatures.js'

function PoseView({ points, title, side }) {
  const projected = side ? points.map(point => ({ x: point.z, y: point.y, z: point.x })) : points
  const x = projected.map(point => point.x)
  const y = projected.map(point => point.y)
  const bounds = { minX: Math.min(...x), maxX: Math.max(...x), minY: Math.min(...y), maxY: Math.max(...y) }
  return <figure>
    <Skeleton title={title} samples={[{ points: projected, color: '#087e8b', label: title }]}
      bounds={bounds} view="front" />
    <figcaption>{title}</figcaption>
  </figure>
}

export default function RecordingFeaturePreview({ result, features, generate, error }) {
  const [side, setSide] = useState(false)
  const [inspectedTime, setInspectedTime] = useState(null)
  const sample = features?.samples.find(item => item.timestampMs === inspectedTime) ??
    features?.samples.find(item => item.timestampMs === features.representativeTimestampMs)
  const original = sample && result.frames.find(frame => frame.timestampMs === sample.timestampMs).hands[0].worldLandmarks
  return <section className="annotation-panel" aria-label="Normalization">
    <h2>Normalization</h2>
    <p>Generate both comparison representations from the usable samples around Target pose.</p>
    <div className="data-actions">
      <button type="button" onClick={generate}>Generate features</button>
    </div>
    {error && <p className="annotation-validation" role="status">{error}</p>}
    {features && <>
      <p>{FEATURE_VERSION} · {features.samples.length} samples used · {features.excluded.length} excluded near Target pose.</p>
      <div className="data-actions">
        <label>Inspect tracked sample
          <select value={sample.timestampMs} onChange={event => setInspectedTime(Number(event.target.value))}>
            {features.samples.map(item => <option key={item.timestampMs} value={item.timestampMs}>
              {(item.timestampMs / 1000).toFixed(3)} s{item.timestampMs === features.representativeTimestampMs ? ' · nearest target' : ''}
            </option>)}
          </select>
        </label>
        <button type="button" aria-pressed={side} onClick={() => setSide(value => !value)}>Side view</button>
      </div>
      <div className="comparison-views">
        <PoseView points={original} title="Original tracked points" side={side} />
        <PoseView points={sample.points} title="Palm-relative points" side={side} />
      </div>
      <p>Each skeleton is fitted to its panel. Palm width before normalization: {(sample.scaleMeters * 100).toFixed(2)} cm.</p>
      <p>Saved representations: mean normalized joint positions and the V1 pose summary.</p>
    </>}
  </section>
}
