// Index the normalized sequence without copying landmarks or removing gaps.
// Inclusive bounds let consumers visit observed steps from firstIndex + 1
// through lastIndex. A singleton keeps its pose but contributes zero steps.
export function analyzeMotionIntervals(track) {
  if (!track.ready) return { ...track, runs: [], intervals: [] }
  const { samples, targets } = track
  const runs = []
  const membership = new Map()
  let run
  for (const [index, sample] of samples.entries()) {
    if (sample.status !== 'usable' || !sample.points) {
      run = null
      continue
    }
    // A clipped final observation can have no hold time and still finish
    // a real step. Compare capture times, not the length of its own hold.
    const previous = samples[index - 1]
    if (!run || previous.untilMs < sample.timeMs || previous.sampleMs >= sample.sampleMs) {
      run = { firstIndex: index, lastIndex: index, stepCount: 0 }
      runs.push(run)
    } else {
      run.lastIndex = index
      run.stepCount++
    }
    membership.set(index, run)
  }

  // Use the same endpoint rules for a target pair and the entire gesture.
  // Displacement remains available across a tracking interruption.
  function describe(i, j) {
    const from = targets[i]
    const to = targets[j]
    const start = membership.get(from.sampleIndex)
    const end = membership.get(to.sampleIndex)
    const unset = from.timeMs === null || to.timeMs === null
    const durationMs = unset ? null : to.timeMs - from.timeMs
    let status
    if (unset) status = 'unset'
    else if (!start || !end) status = 'missing-endpoint'
    else if (durationMs <= 0 || samples[to.sampleIndex].sampleMs <= samples[from.sampleIndex].sampleMs) {
      status = 'insufficient-samples'
    } else if (start !== end) status = 'interrupted'
    else status = 'complete'
    return {
      fromTarget: i + 1, toTarget: j + 1, durationMs, status,
      fromIndex: from.sampleIndex, toIndex: to.sampleIndex,
      canMeasureDisplacement: status === 'complete' || status === 'interrupted',
      canMeasurePath: status === 'complete',
    }
  }
  // Preserve every adjacent slot even when an interior target is unset.
  const intervals = targets.slice(1).map((_, i) => describe(i, i + 1))
  return { ready: true, runs, intervals, gesture: describe(0, targets.length - 1) }
}
