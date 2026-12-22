import { useId } from 'react'

// Project the three linked segments from the active hinge. Isolate one
// angle for fine controls so neighboring bends cannot hide the joint.
function points(bends, lateral, oblique) {
  const path = [[0, 0]]
  let angle = lateral
  for (const [i, length] of [24, 18, 14].entries()) {
    angle += bends[i]
    const radians = angle * Math.PI / 180
    const [x, y] = path[i]
    path.push([x + length * Math.sin(radians), y - length * Math.cos(radians)])
  }
  // Tilt the turn diagram to distinguish its local axis from palm spread.
  return oblique ? path.map(([x, y]) => [x - .32 * y, y * .78 + .22 * x]) : path
}

// Use a neutral reference and a marked pivot for each slider. The arc shows the direction of increasing values.
export default function FingerGuide({ axis, value, angles }) {
  const id = useId()
  const hinge = Math.max(0, ['base', 'middle', 'tip'].indexOf(axis))
  const lateral = ['side', 'fan', 'turn'].includes(axis)
  const turn = axis === 'turn'
  const bends = [0, 0, 0]
  if (!lateral) bends[hinge] = value
  const current = points(axis === 'curl' ? angles : bends, lateral ? value : 0, turn)
  const reference = points([0, 0, 0], 0, turn)
  const [x, y] = reference[hinge]
  // Reserve space below the pivot for a tight curl and above it for
  // the extended reference. Scale only if the pose exceeds the frame.
  const bottom = Math.max(0, ...current.map(point => point[1]))
  const scale = lateral ? 1 : Math.min(1, 62 / (56 + bottom))
  const top = hinge === 2 ? 12 : 7
  const origin = lateral ? turn ? '29 64' : '38 65' :
    [12, 19, 26][hinge] + ' ' + (top + 56 * scale)
  const radius = [33, 24, 21][hinge]
  const arc = lateral ? 'M-23 -29 Q0 -47 23 -29' :
    'M5 -' + radius + ' Q' + radius + ' -' + radius + ' ' + radius + ' -2'

  return <svg className="finger-guide" viewBox="0 0 76 76" aria-hidden="true">
    <defs>
      <linearGradient id={id + 'shade'} gradientUnits="userSpaceOnUse" x1="-12" y1="-45" x2="34" y2="-5">
        <stop stopColor="#128366" /><stop offset=".42" stopColor="#65d5a6" /><stop offset="1" stopColor="#229b79" />
      </linearGradient>
      <marker id={id + 'arrow'} markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto-start-reverse">
        <path d="M0 0 L5 2.5 0 5Z" fill="#21556b" />
      </marker>
    </defs>
    <g transform={'translate(' + origin + ') scale(' + scale + ')'} strokeLinecap="round" strokeLinejoin="round">
      <polyline points={reference.join(' ')} fill="none" stroke="#ccdbe3" strokeWidth="10" />
      {turn && <ellipse rx="17" ry="6" stroke="#7597ab" strokeDasharray="3 3" fill="none" />}
      {current.slice(1).map(([endX, endY], i) => {
        const [startX, startY] = current[i]
        const line = { x1: startX, y1: startY, x2: endX, y2: endY }
        return <g key={i}>
          <line {...line} stroke={i < hinge ? '#809baa' : '#19775e'} strokeWidth="11" />
          <line {...line} stroke={i < hinge ? '#b7cdd8' : 'url(#' + id + 'shade)'} strokeWidth="9" />
        </g>
      })}
      {current.slice(0, 3).map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy}
        r={i === hinge ? 3.7 : 1.8} fill={i === hinge ? '#12674f' : '#f1fbfa'} stroke="white" />)}
      <path transform={'translate(' + x + ' ' + y + ')' + (turn ? ' rotate(22)' : '')}
        d={arc} stroke="#21556b" strokeWidth="1.7" fill="none"
        markerStart={lateral ? 'url(#' + id + 'arrow)' : undefined} markerEnd={'url(#' + id + 'arrow)'} />
    </g>
  </svg>
}
