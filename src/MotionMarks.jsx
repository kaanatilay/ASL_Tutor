import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { snakeCell } from './motionMarks.js'

// Measure the editor itself so changes in panel width also reflow the path.
export default function MotionMarks({ marks, active, select, insert, busy, jump }) {
  const grid = useRef(null)
  const [capacity, setCapacity] = useState(1)
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setCapacity(Math.max(1, Math.floor((entry.contentRect.width + 44) / (120 + 44))))
    })
    observer.observe(grid.current)
    return () => observer.disconnect()
  }, [])

  const columns = Math.min(capacity, marks.length)
  const template = Array(columns).fill('minmax(0, 1fr)').join(' 44px ')
  return <div ref={grid} className="motion-path" style={{ gridTemplateColumns: template }}
    role="group" aria-label="Time to adjust">
    {marks.map(({ id, label, time }, index) => {
      const cell = snakeCell(index, columns)
      const next = snakeCell(index + 1, columns)
      const turn = cell.gridRow !== next.gridRow
      // The midpoint is the connector, including the downward step at a turn.
      const gap = { gridColumn: (cell.gridColumn + next.gridColumn) / 2,
        gridRow: (cell.gridRow + next.gridRow) / 2 }
      return <Fragment key={id}>
        <MarkCard label={label} time={time} cell={cell} selected={active === id}
          select={() => select(id)} jump={jump} busy={busy} />
        {index < marks.length - 1 && <div className={turn ? 'motion-gap turn' : 'motion-gap'} style={gap}>
          <button type="button" disabled={busy} aria-label={`Insert target after ${label}`}
            onClick={() => insert(index)}>+</button>
        </div>}
      </Fragment>
    })}
  </div>
}

// Jump and selection are sibling buttons so reviewing a different mark
// leaves the current edit selection intact.
export function MarkCard({ label, time, cell, reached, selected, select, jump, busy }) {
  const title = 'Jump to ' + label.replace(' (optional)', '')
  return <div className="recording-mark" style={cell} data-reached={reached}>
    <button type="button" className="motion-card" aria-pressed={selected} onClick={select}>
      <strong>{label}</strong><span>{time === null ? 'Unset' : `${time.toFixed(3)} s`}</span>
    </button>
    {time !== null && <button type="button" className="mark-jump" disabled={busy}
      title={title} aria-label={title} onClick={() => jump(time)}>
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M3 4v12M7 4l9 6-9 6z" strokeLinejoin="round" />
      </svg>
    </button>}
  </div>
}
