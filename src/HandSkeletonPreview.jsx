const chains = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [17, 0]]

// Orthographic SVG views share bounds and scale. Front/side/top expose depth
// while preserving the coordinates used by Data Preparation.
export function Skeleton({ samples, bounds, view, title }) {
  const axes = view === 'front' ? ['x', 'y'] : view === 'side' ? ['z', 'y'] : ['x', 'z']
  const [horizontal, vertical] = axes
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, .1)
  const project = p => [180 + (p[horizontal] - (bounds.minX + bounds.maxX) / 2) * 300 / span,
    180 - (p[vertical] - (bounds.minY + bounds.maxY) / 2) * 300 / span]
  return <svg viewBox="0 0 360 360" role="img" aria-label={title} className="comparison-skeleton">
    <title>{title}</title>
    <path d="M180 10V350M10 180H350" stroke="#dce8ee" />
    {samples.map(({ points, color, label }) => <g key={label} fill={color} stroke={color}>
      {chains.map((chain, i) => <polyline key={i} points={chain.map(index => project(points[index]).join(',')).join(' ')} fill="none" strokeWidth="2" />)}
      {points.map((point, i) => <circle key={i} cx={project(point)[0]} cy={project(point)[1]} r="3"><title>{`${label} joint ${i}`}</title></circle>)}
    </g>)}
  </svg>
}
