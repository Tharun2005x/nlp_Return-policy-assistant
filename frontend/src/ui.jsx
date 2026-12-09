import { useEffect, useState } from 'react'
import { AlertCircle, LoaderCircle } from 'lucide-react'
import { request } from './api.js'

export const models = {
  tfidf_logreg: 'TF-IDF + Logistic Regression',
  distilbert: 'DistilBERT Transformer',
}
export const actions = {
  Sizing: 'Flag the size chart and fit guide.',
  'Damaged Item': 'Escalate to warehouse quality and packaging.',
  'Wrong Product': 'Audit SKU barcodes and fulfillment picking.',
  'Late Delivery': 'Review carrier performance and delivery commitments.',
}
export const reasons = Object.keys(actions)
export const percent = (value) => (Number(value) * 100).toFixed(1) + '%'

export function useQuery(path) {
  const [version, setVersion] = useState(0)
  const [state, setState] = useState({ value: null, error: '', busy: true })
  useEffect(() => {
    const controller = new AbortController()
    request(path, { signal: controller.signal })
      .then((value) => setState({ value, error: '', busy: false }))
      .catch((error) => {
        if (!controller.signal.aborted) setState({ value: null, error: error.message, busy: false })
      })
    return () => controller.abort()
  }, [path, version])
  const refresh = () => {
    setState((current) => ({ ...current, error: '', busy: true }))
    setVersion((current) => current + 1)
  }
  return { ...state, refresh }
}

export function useAction() {
  const [state, setState] = useState({ value: null, error: '', busy: false })
  async function run(path, options, onSuccess) {
    setState({ value: null, error: '', busy: true })
    try {
      const value = await request(path, options)
      setState({ value, error: '', busy: false })
      onSuccess?.(value)
    } catch (error) {
      setState({ value: null, error: error.message, busy: false })
    }
  }
  return { ...state, run }
}

export function Panel({ title, description, action, children, className = '' }) {
  return <section className={'panel ' + className}>
    {(title || action) && <div className="panel-heading">
      <div>{title && <h2>{title}</h2>}{description && <p>{description}</p>}</div>{action}
    </div>}
    {children}
  </section>
}

export function Button({ children, variant = 'primary', busy = false, disabled, className = '', ...props }) {
  return <button type="button" className={'button button-' + variant + ' ' + className}
    disabled={disabled || busy} {...props}>
    {busy && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
    {children}
  </button>
}

export function Field({ label, children, hint }) {
  return <label className="field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>
}

export function Notice({ children, error = false }) {
  if (!children) return null
  return <div className={'notice ' + (error ? 'notice-error' : '')} role={error ? 'alert' : 'status'}>
    {error && <AlertCircle size={18} className="shrink-0" />}{children}
  </div>
}

export function QueryState({ query, children }) {
  if (query.busy) return <Notice>Loading?</Notice>
  if (query.error) return <><Notice error>{query.error}</Notice><Button variant="secondary" onClick={query.refresh}>Retry</Button></>
  return children(query.value)
}

export function Stat({ label, value, detail }) {
  return <div className="stat"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</div>
}

export function Bars({ entries, format = String }) {
  const maximum = Math.max(1, ...entries.map(([, value]) => value))
  if (!entries.length) return <p className="muted">No data to display yet.</p>
  return <div className="space-y-4">{entries.map(([label, value]) => <div key={label}>
    <div className="mb-2 flex justify-between gap-4 text-sm"><span>{label}</span><strong>{format(value)}</strong></div>
    <div className="track" aria-hidden="true"><span style={{ width: (value / maximum) * 100 + '%' }} /></div>
  </div>)}</div>
}

export function Table({ columns, rows, empty = 'No records found.' }) {
  if (!rows.length) return <div className="empty">{empty}</div>
  return <div className="table-scroll" tabIndex={0} aria-label="Scrollable table">
    <table>
      <thead><tr>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={row.id ?? index}>
        {columns.map(([key, , format]) => <td key={key}>{format ? format(row[key], row) : row[key] ?? '?'}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
}

export const recordColumns = [
  ['order_id', 'Order ID'], ['comment', 'Complaint'], ['predicted_reason', 'Return reason'],
  ['confidence', 'Confidence', percent], ['model_used', 'Model', (value) => models[value] || value],
]

export function countsBy(rows, key) {
  const counts = new Map()
  for (const row of rows) {
    const item = row[key]
    if (item && item !== 'nan') counts.set(item, (counts.get(item) || 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])
}
