import { useState } from 'react'
import { ArrowRight, Check, Download, FileUp, Search } from 'lucide-react'
import { download, exportCsv } from './api.js'
import {
  actions, Bars, Button, countsBy, Field, models, Notice, Panel, percent, QueryState,
  reasons, recordColumns, Stat, Table, useAction, useQuery,
} from './ui.jsx'

const examples = [
  ['Sizing', 'ORD-701', 'The dress runs too tight around the shoulders and waist.'],
  ['Damaged item', 'ORD-702', 'The zipper broke on first use and the side seam arrived torn.'],
  ['Wrong product', 'ORD-703', 'I ordered a blue jacket but received a red sweater.'],
  ['Late delivery', 'ORD-704', 'The package arrived eight days after the promised delivery date.'],
]

export function ModelPicker({ value, onChange }) {
  return <label className="model-select"><span>Classifier</span>
    <select aria-label="Classification model" value={value} onChange={(event) => onChange(event.target.value)}>
      {Object.entries(models).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
}

export function Triage({ model }) {
  const [orderId, setOrderId] = useState('')
  const [comment, setComment] = useState('')
  const [showResult, setShowResult] = useState(false)
  const run = useAction()
  const result = showResult ? run.value : null
  function submit(event) {
    event.preventDefault()
    if (!comment.trim()) return
    setShowResult(true)
    run.run('/predict', { method: 'POST', data: { order_id: orderId.trim(), comment: comment.trim(), model_type: model } })
  }
  return <div className="space-y-5">
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
      <Panel title="Complaint details">
        <form className="form" onSubmit={submit}>
          <Field label="Order ID" hint="Optional"><input value={orderId} onChange={(event) => { setOrderId(event.target.value); setShowResult(false) }}
            placeholder="e.g. ORD-702" disabled={run.busy} /></Field>
          <Field label="Customer complaint"><textarea required value={comment}
            onChange={(event) => { setComment(event.target.value); setShowResult(false) }}
            placeholder="Enter the customer's description of the issue?" rows={5} disabled={run.busy} /></Field>
          <Notice error>{showResult && run.error}</Notice>
          <Button type="submit" busy={run.busy} disabled={!comment.trim()}>
            {run.busy ? 'Classifying?' : 'Classify and log return'}{!run.busy && <ArrowRight size={17} />}
          </Button>
        </form>
      </Panel>
      <Panel title="Try an example" description="Load a sample into the complaint form." className="examples">
        {examples.map(([label, id, text]) => <Button key={id} variant="secondary" disabled={run.busy}
          onClick={() => { setOrderId(id); setComment(text); setShowResult(false) }}>
          {label}<ArrowRight className="ml-auto" size={15} />
        </Button>)}
      </Panel>
    </div>
    {result && <Panel title={result.predicted_reason} description={result.order_id + ' ? ' + (models[result.model_used] || result.model_used)}
      action={<span className="badge"><Check size={14} />Return logged</span>}>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <Stat label="Model confidence" value={percent(result.confidence)} />
          <div><h3>Recommended action</h3><p className="muted">{actions[result.predicted_reason] || 'Route to support.'}</p></div>
        </div>
        <Bars entries={Object.entries(result.probabilities || {}).sort((a, b) => b[1] - a[1])} format={percent} />
      </div>
    </Panel>}
  </div>
}

export function Batch({ model }) {
  const [file, setFile] = useState(null)
  const [showResult, setShowResult] = useState(false)
  const run = useAction()
  function submit(event) {
    event.preventDefault()
    if (!file) return
    const data = new FormData()
    data.append('file', file)
    data.append('model_type', model)
    setShowResult(true)
    run.run('/predict-batch', { method: 'POST', data })
  }
  const result = showResult ? run.value : null
  const rows = result?.results || []
  const productColumn = ['product_name', 'product'].find((key) => rows.some((row) => row[key]))
  const categoryColumn = ['product_category', 'category'].find((key) => rows.some((row) => row[key]))
  const columns = [...recordColumns]
  if (productColumn) columns.push([productColumn, 'Product'])
  if (categoryColumn) columns.push([categoryColumn, 'Category'])
  return <div className="space-y-5">
    <Panel title="Upload a returns file" description="Include a comment or review column. Order ID and product information are optional."
      action={<Button variant="secondary" onClick={() => exportCsv('sample_returns.csv',
        examples.map(([, order_id, comment]) => ({ order_id, comment })))}><Download size={16} />Sample CSV</Button>}>
      <form className="form" onSubmit={submit}>
        <Field label="Returns CSV"><input type="file" accept=".csv,text/csv" required disabled={run.busy}
          onChange={(event) => { setFile(event.target.files[0] || null); setShowResult(false) }} /></Field>
        <Notice error>{showResult && run.error}</Notice>
        <Button type="submit" busy={run.busy} disabled={!file}><FileUp size={17} />Classify batch</Button>
      </form>
    </Panel>
    {result && <>
      <Panel title="Batch results" description={result.total_processed + ' complaints classified'}
        action={<Button variant="secondary" disabled={!rows.length} onClick={() => exportCsv('classified_returns.csv', rows)}><Download size={16} />Export CSV</Button>}>
        <Table rows={rows.slice(0, 100)} columns={columns} empty="The file contained no nonempty complaints." />
        {rows.length > 100 && <p className="muted mt-3 text-sm">Showing the first 100 results. The export includes every row.</p>}
      </Panel>
      {(productColumn || categoryColumn) && <div className="grid gap-5 md:grid-cols-2">
        {productColumn && <Panel title="Returns by product"><Bars entries={countsBy(rows, productColumn).slice(0, 12)} /></Panel>}
        {categoryColumn && <Panel title="Returns by product category"><Bars entries={countsBy(rows, categoryColumn).slice(0, 12)} /></Panel>}
      </div>}
    </>}
  </div>
}

export function Records({ admin }) {
  const query = useQuery('/records?limit=200')
  const clear = useAction()
  const [search, setSearch] = useState('')
  const [reason, setReason] = useState('')
  const [confirm, setConfirm] = useState(false)
  const needle = search.trim().toLowerCase()
  const rows = (query.value || []).filter((row) => (!reason || row.predicted_reason === reason) &&
    [row.order_id, row.comment].some((value) => String(value ?? '').toLowerCase().includes(needle)))
  return <div className="space-y-5">
    <Panel title="Classification history" description="The latest 200 logged returns."
      action={<Button variant="secondary" disabled={!rows.length || query.busy}
        onClick={() => exportCsv('return_records.csv', rows)}><Download size={16} />Export CSV</Button>}>
      <div className="filters">
        <Field label="Search order ID or complaint"><div className="search-field"><Search size={17} />
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search records" />
        </div></Field>
        <Field label="Return reason"><select value={reason} onChange={(event) => setReason(event.target.value)}>
          <option value="">All categories</option>{reasons.map((item) => <option key={item}>{item}</option>)}
        </select></Field>
      </div>
      <QueryState query={query}>{() => <Table rows={rows} columns={[...recordColumns, ['created_at', 'Logged', (value) => value?.slice(0, 10) || '?']]} />}</QueryState>
    </Panel>
    {admin && <Panel title="Clear return records" description="Permanently delete the entire classification history.">
      <label className="check"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} /> I confirm deletion of all return records</label>
      <Button variant="danger" busy={clear.busy} disabled={!confirm} onClick={() => clear.run('/records', { method: 'DELETE' }, () => { setConfirm(false); query.refresh() })}>Clear all records</Button>
      <Notice error>{clear.error}</Notice><Notice>{clear.value?.message}</Notice>
    </Panel>}
  </div>
}

export function Studio() {
  const analysis = useAction()
  const translation = useAction()
  const [comment, setComment] = useState('')
  const [reason, setReason] = useState('Unknown')
  const [text, setText] = useState('')
  const [language, setLanguage] = useState('en')
  return <div className="space-y-5">
    <div className="grid gap-5 lg:grid-cols-2">
      <Panel title="Complaint analysis">
        <form className="form" onSubmit={(event) => { event.preventDefault(); if (comment.trim()) analysis.run('/ai/analyze', { method: 'POST', data: { comment: comment.trim(), predicted_reason: reason } }) }}>
          <Field label="Customer complaint"><textarea required rows={5} value={comment} onChange={(event) => setComment(event.target.value)} /></Field>
          <Field label="Classifier category"><select value={reason} onChange={(event) => setReason(event.target.value)}>
            {['Unknown', ...reasons].map((item) => <option key={item}>{item}</option>)}
          </select></Field>
          <Button type="submit" busy={analysis.busy} disabled={!comment.trim()}>Analyze complaint</Button>
          <Notice error>{analysis.error}</Notice>
        </form>
      </Panel>
      <Panel title="Translation">
        <form className="form" onSubmit={(event) => { event.preventDefault(); if (text.trim()) translation.run('/ai/translate', { method: 'POST', data: { text: text.trim(), target_language: language } }) }}>
          <Field label="Text to translate"><textarea required rows={5} value={text} onChange={(event) => setText(event.target.value)} /></Field>
          <Field label="Target language"><select value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="en">English</option><option value="hi">Hindi</option><option value="te">Telugu</option>
          </select></Field>
          <Button type="submit" busy={translation.busy} disabled={!text.trim()}>Translate text</Button>
          <Notice error>{translation.error}</Notice>
        </form>
        {translation.value && <div className="result-text mt-5">
          <p>{translation.value.translated_text}</p><small>{translation.value.mode}</small>
          <Button variant="secondary" onClick={() => download('translation.txt', translation.value.translated_text, 'text/plain')}><Download size={16} />Download translation</Button>
        </div>}
      </Panel>
    </div>
    {analysis.value && <Panel title="Analysis result" description={analysis.value.mode || analysis.value.analysis_mode}
      action={<Button variant="secondary" onClick={() => download('complaint_analysis.json', JSON.stringify(analysis.value, null, 2), 'application/json')}><Download size={16} />Export JSON</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Sentiment" value={analysis.value.sentiment} /><Stat label="Emotion" value={analysis.value.emotion} />
        <Stat label="Primary issue" value={analysis.value.primary_issue} />
      </div>
      <div className="result-text mt-5">
        <h3>Summary</h3><p>{analysis.value.summary}</p>
        {!!analysis.value.secondary_issues?.length && <><h3>Additional issues</h3><p>{analysis.value.secondary_issues.join(', ')}</p></>}
        <h3>Recommended action</h3><p>{analysis.value.recommended_action}</p>
        <h3>Suggested customer reply</h3><p>{analysis.value.customer_reply}</p>
      </div>
    </Panel>}
  </div>
}
