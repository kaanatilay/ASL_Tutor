// Gaps are allowed while editing. Compare each set time with the last known
// target, even when an unset target sits between them.
export function motionError(start, times, end) {
  let previous = null
  for (const [index, time] of times.entries()) {
    if (time === null) continue
    if ((start !== null && time < start) || (end !== null && time > end)) {
      return `Target ${index + 1} must be within Start and End.`
    }
    if (previous !== null && time <= times[previous]) {
      return `Target ${index + 1} must be after Target ${previous + 1}.`
    }
    previous = index
  }
  return ''
}

// Odd grid tracks hold cards. Even tracks hold the insertion buttons.
// Reverse alternate rows visually while preserving keyboard order.
export function snakeCell(index, columns) {
  const row = Math.floor(index / columns)
  const offset = index % columns
  const column = row % 2 ? columns - offset - 1 : offset
  return { gridRow: row * 2 + 1, gridColumn: column * 2 + 1 }
}
