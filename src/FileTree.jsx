// Use the same keyboard-accessible disclosure and text labels in both
// preparation screens. Folder branches are derived from the visible rows.
function branches(entries, prefix = '') {
  return entries.map(({ name, status, children }, i) => {
    const last = i === entries.length - 1
    return <div key={name}>
      <div className="file-line">
        <span><span aria-hidden="true">{prefix}{last ? '\u2514\u2500\u2500 ' : '\u251c\u2500\u2500 '}</span>{name}</span>
        {status && <small data-action={status}>{status}</small>}
      </div>
      {children && branches(children, prefix + (last ? '    ' : '\u2502   '))}
    </div>
  })
}

export default function FileTree({ title, root, entries, expanded = false, children }) {
  return <details className="file-tree" open={expanded}>
    <summary>{title}</summary>
    <div className="recording-file-tree" role="group" aria-label={title}>
      {root}
      {branches(entries)}
    </div>
    {children}
  </details>
}

// Describe only the next action. A draft save never implies approval.
export function DemoFiles({ letter, saved, approved, versions = [], nextVersion, savingDraft, approving, expanded, draftError, approvalError }) {
  const title = savingDraft ? 'Save draft files' : approving ? 'Approval files' : 'Local demo files'
  const entries = []
  if (saved || savingDraft || draftError) entries.push({ name: 'draft.json',
    status: draftError ? 'Check file' : savingDraft ? saved ? 'Will update' : 'Will create' : 'Preserved' })
  if (approved || approving || approvalError) entries.push({ name: 'approved.json',
    status: approvalError ? 'Check files' : approving ? approved ? 'Will update' : 'Will create' : 'Preserved' })
  const history = versions.map(name => ({ name, status: 'Preserved' }))
  if (approving) history.push({ name: 'v' + String(nextVersion).padStart(3, '0') + '.json', status: 'Will create' })
  if (history.length) entries.push({ name: 'versions/', children: history })
  return <FileTree title={title} root="data/demonstrations/" expanded={expanded}
    entries={[{ name: letter + '/', children: entries }]}>
    {!entries.length && <p>No files yet. Create demo previews the motion in memory. Save draft writes it here.</p>}
  </FileTree>
}
