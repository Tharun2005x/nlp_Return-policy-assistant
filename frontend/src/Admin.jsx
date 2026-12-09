import { useState } from 'react'
import { Download, FileUp, Trash2 } from 'lucide-react'
import { exportCsv } from './api.js'
import {
  Bars, Button, countsBy, Field, models, Notice, Panel, percent, QueryState,
  recordColumns, Stat, Table, useAction, useQuery,
} from './ui.jsx'

export function Policies() {
  const query = useQuery('/policies')
  const upload = useAction()
  const remove = useAction()
  const [file, setFile] = useState(null)
  const [fileInput, setFileInput] = useState(0)
  const [selected, setSelected] = useState('')
  const busy = upload.busy || remove.busy
  function submit(event) {
    event.preventDefault()
    if (!file) return
    const data = new FormData()
    data.append('file', file)
    upload.run('/policies', { method: 'POST', data }, () => {
      setFile(null)
      setFileInput((value) => value + 1)
      query.refresh()
    })
  }
  return <div className="space-y-5">
    <Panel title="Upload a policy PDF" description="Choose a searchable PDF up to 10 MB. Uploading the same filename updates its indexed content.">
      <form className="form" onSubmit={submit}>
        <Field label="Policy file"><input key={fileInput} type="file" accept=".pdf,application/pdf" required
          disabled={busy} onChange={(event) => setFile(event.target.files[0] || null)} /></Field>
        <Button type="submit" busy={upload.busy} disabled={busy || !file}><FileUp size={16} />Upload and index</Button>
        <Notice error>{upload.error}</Notice>
        <Notice>{upload.value && upload.value.filename + ' indexed ? ' + upload.value.chunks_stored + ' searchable passages'}</Notice>
      </form>
    </Panel>
    <Panel title="Indexed documents">
      <QueryState query={query}>{(policies) => <Table rows={policies} empty="No policies have been indexed."
        columns={[
          ['filename', 'Document'], ['pages', 'Pages'], ['chunks', 'Passages'],
          ['action', 'Manage', (_, row) => <Button variant="secondary" disabled={busy}
            aria-label={'Delete ' + row.filename} onClick={() => setSelected(row.filename)}><Trash2 size={16} />Delete</Button>],
        ]} />}</QueryState>
      {selected && <div className="confirm-block">
        <p>Permanently delete <strong>{selected}</strong> and its indexed passages?</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => setSelected('')}>Cancel</Button>
          <Button variant="danger" busy={remove.busy} disabled={upload.busy}
            onClick={() => remove.run('/policies/' + encodeURIComponent(selected), { method: 'DELETE' }, () => {
              setSelected(''); query.refresh()
            })}>Delete policy</Button>
        </div>
      </div>}
      <Notice error>{remove.error}</Notice>
      <Notice>{remove.value && remove.value.filename + ' removed.'}</Notice>
    </Panel>
  </div>
}

export function ModelLab() {
  const query = useQuery('/metrics')
  return <QueryState query={query}>{(metrics) => <div className="grid gap-5 xl:grid-cols-2">
    {Object.entries(models).filter(([key]) => metrics[key]).map(([key, name]) => {
      const metric = metrics[key]
      const labels = metrics.labels
      const max = Math.max(1, ...metric.confusion_matrix.flat())
      const rows = labels.map((label, index) => ({ label, ...metric.confusion_matrix[index] }))
      return <Panel key={key} title={name}>
        <div className="mb-5 grid gap-3 sm:grid-cols-2">
          <Stat label="Accuracy" value={percent(metric.accuracy)} /><Stat label="Macro F1" value={percent(metric.macro_f1)} />
        </div>
        <h3 className="mb-2">Confusion matrix</h3><p className="muted mb-3 text-sm">Rows are actual labels. Columns are predictions.</p>
        <Table rows={rows} columns={[['label', 'Actual'], ...labels.map((label, index) =>
          [index, label, (value) => <span className="matrix-value" style={{ backgroundColor: 'rgba(36,132,103,' + (0.07 + value / max * .32) + ')' }}>{value}</span>])]} />
        <details className="report"><summary>Per-category metrics</summary>
          <Table rows={labels.map((label) => ({ label, ...metric.report[label] }))}
            columns={[[ 'label', 'Category' ], ['precision', 'Precision', percent], ['recall', 'Recall', percent], ['f1-score', 'F1', percent], ['support', 'Support']]} />
        </details>
      </Panel>
    })}
  </div>}</QueryState>
}

export function Analytics() {
  const summary = useQuery('/analytics/summary')
  const history = useQuery('/records?limit=1000')
  const risk = useAction()
  const [text, setText] = useState('')
  return <div className="space-y-5">
    <QueryState query={summary}>{(data) => <>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Logged returns" value={data.total_returns} />
        <Stat label="Average confidence" value={percent(data.average_confidence)} />
        <Stat label="Low-confidence reviews" value={data.high_risk_count} detail="Below 55% classifier confidence" />
      </div>
      <Panel title="Return reasons"><Bars entries={Object.entries(data.reason_counts).sort((a, b) => b[1] - a[1])} /></Panel>
    </>}</QueryState>
    <QueryState query={history}>{(records) => <>
      <Panel title="Monthly activity" description="Based on the latest 1,000 records.">
        <Bars entries={countsBy(records.map((row) => ({ month: row.created_at?.slice(0, 7) })), 'month')
          .sort(([a], [b]) => a.localeCompare(b)).slice(-12)} />
      </Panel>
      <Panel title="Recent returns" action={<Button variant="secondary" disabled={!records.length}
        onClick={() => exportCsv('operations_analytics.csv', records)}><Download size={16} />Export data</Button>}>
        <Table rows={records.slice(0, 20)} columns={recordColumns} />
      </Panel>
    </>}</QueryState>
    <Panel title="Complaint risk screening" description="Use the wording of a complaint to flag signals for manual review.">
      <form className="form" onSubmit={(event) => { event.preventDefault(); if (text.trim()) risk.run('/risk/score', { method: 'POST', data: { comment: text.trim() } }) }}>
        <Field label="Customer complaint"><textarea rows={3} required value={text} onChange={(event) => setText(event.target.value)} /></Field>
        <Button type="submit" busy={risk.busy} disabled={!text.trim()}>Screen complaint</Button>
        <Notice error>{risk.error}</Notice>
        {risk.value && <div className="result-text">
          <strong>{risk.value.risk_level} ? {percent(risk.value.risk_score)}</strong>
          {risk.value.signals.map((signal) => <p key={signal}>{signal}</p>)}
          <small>{risk.value.method}</small>
        </div>}
      </form>
    </Panel>
  </div>
}
