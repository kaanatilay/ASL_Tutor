import { REST, UNKNOWN } from './recognitionSession.js'

const percent = (n, total) => total ? (100 * n / total).toFixed(1) + '%' : '—'
const time = ms => Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0')

// Exclude collecting, pending and lost tracking from decision percentages.
// Show their counts as well so poor coverage remains visible.
function Scores({ title, row, unknown = false }) {
  const decisions = row.correct + row.incorrect + row.unsure
  const common = Object.entries(row.confusions).sort((a, b) => b[1] - a[1])[0]
  return <section className="test-scores">
    <strong>{title} · {row.attempts} {row.attempts === 1 ? 'take' : 'takes'}</strong>
    <dl>
      <dt>{unknown ? 'Rejected' : 'Correct'}</dt><dd>{percent(row.correct, decisions)} ({row.correct})</dd>
      <dt>{unknown ? 'False accepts' : 'Incorrect'}</dt><dd>{percent(row.incorrect, decisions)} ({row.incorrect})</dd>
      {!unknown && <><dt>Unsure</dt><dd>{percent(row.unsure, decisions)} ({row.unsure})</dd></>}
      <dt>Tracking available</dt><dd>{percent(row.updates - row.unavailable, row.updates)}</dd>
      <dt>Collecting / pending</dt><dd>{row.collecting} / {row.pending}</dd>
      {!unknown && <>
        <dt>Takes with correct hit</dt><dd>{row.hits} / {row.attempts}</dd>
        <dt>Mean time to first hit</dt><dd>{row.hits ? Math.round(row.firstHitTotalMs / row.hits) + ' ms' : '—'}</dd>
        <dt>Lost correct match</dt><dd>{row.losses}</dd>
      </>}
      <dt>Most frequent wrong letter</dt><dd>{common ? common[0] + ' (' + common[1] + ')' : '—'}</dd>
    </dl>
  </section>
}

// Targets label observations only. They never enter the matching algorithm.
export default function RecognitionTestPanel({ test, references, cutoff }) {
  const letters = [...new Set(references.map(r => r.letter))].sort()
  const { running, selected, takes, latest, byTarget } = test
  const ready = test.available && (letters.includes(selected) || selected === UNKNOWN || selected === REST)
  const choose = target => <button key={target} type="button" aria-pressed={selected === target}
    onClick={() => test.select(target)}>{target}</button>
  const rank = match => match ? match.letter + ' · ' + match.distance.toFixed(3) : '—'

  return <details className="performance-panel recognition-test">
    <summary>Recognition diagnostics · Dev
      <span className={running ? 'perf-running' : ''}>{running ? '● Recording' : takes ? 'Paused' : 'Ready'} {time(test.elapsedMs)}</span>
    </summary>
    <p>Choose the intended gesture. Changing it pauses recording. Position your hand before resuming.</p>
    <div className="test-letters" role="group" aria-label="Intended letter">{letters.map(choose)}</div>
    <div className="viewer-controls">{choose(UNKNOWN)}{choose(REST)}</div>
    <p><strong>{selected ?? 'Select a target'}</strong> · {takes} {takes === 1 ? 'take' : 'takes'} · Cutoff {cutoff.toFixed(2)}</p>
    <div className="viewer-controls">
      {running ? <button type="button" onClick={test.pause}>Pause</button>
        : <button type="button" disabled={!ready} onClick={() => test.start(references, cutoff)}>{takes ? 'Resume' : 'Start test'}</button>}
      <button type="button" disabled={running || !takes} onClick={test.exportTest}>Export session</button>
      <button type="button" disabled={running || !takes} onClick={() => {
        if (window.confirm('Clear every take in this session? Export first to keep a copy.')) test.reset()
      }}>Reset session</button>
    </div>
    {!test.available && <p className="perf-warning">Enable the camera and load a local vocabulary to start.</p>}
    <p>Collapse to keep recording. Pause and export before leaving Practice or refreshing.</p>
    {latest && <dl>
      <dt>Last update · {latest.target}</dt><dd>{latest.displayedResult}</dd>
      <dt>Closest · distance</dt><dd>{rank(latest.joints?.best)}</dd>
      <dt>Runner-up · distance</dt><dd>{rank(latest.joints?.runnerUp)}</dd>
    </dl>}
    {takes > 0 && <>
      <p>Percentages count decisions. Pending, collecting and unavailable updates are separate.
        Unknown tests count unsure as rejection. Rest is excluded.</p>
      <div className="test-results">
        <Scores title="All letters" row={test.letters} />
        {selected && selected !== REST && byTarget[selected] &&
          <Scores title={selected} row={byTarget[selected]} unknown={selected === UNKNOWN} />}
      </div>
      <p>First hit starts at Start or Resume. A loss means a correct match changed to another state.
        Select a letter to review its combined takes.</p>
    </>}
  </details>
}
