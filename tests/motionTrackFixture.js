// Make each landmark travel a different distance along the same sampled path.
// A null point represents lost tracking and a null mark an unset editor slot.
export function track(path, marks) {
  const samples = path.map((p, j) => ({
    timeMs: j * 50, untilMs: Math.min(j + 1, path.length - 1) * 50, sampleMs: j * 50,
    status: p ? 'usable' : 'missing',
    points: p && Array.from({ length: 21 }, (_, i) => ({ x: p[0] * (i + 1), y: p[1] * (i + 1) })),
  }))
  const targets = marks.map(timeMs => {
    const index = Math.floor(timeMs / 50)
    return { timeMs, sampleIndex: timeMs !== null && samples[index].points ? index : null }
  })
  return { ready: true, samples, targets, selected: { method: 'open-hand', scale: 90 } }
}
