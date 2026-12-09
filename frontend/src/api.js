const prefix = import.meta.env.DEV ? '/api' : ''

export async function request(path, { method = 'GET', data, signal } = {}) {
  const json = data !== undefined && !(data instanceof FormData)
  const response = await fetch(prefix + path, {
    method,
    signal,
    headers: json ? { 'Content-Type': 'application/json' } : undefined,
    body: json ? JSON.stringify(data) : data,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(typeof payload?.detail === 'string' ? payload.detail : 'Request failed (' + response.status + ').')
  }
  if (payload === null) throw new Error('The API returned an unexpected response.')
  return payload
}

export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function csvCell(value) {
  let text = String(value ?? '')
  if (typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}

export function exportCsv(name, rows) {
  if (!rows.length) return
  const columns = [...new Set(rows.flatMap(Object.keys))]
  const lines = [columns.map(csvCell).join(',')]
  rows.forEach((row) => lines.push(columns.map((column) => csvCell(row[column])).join(',')))
  download(name, lines.join('\r\n'), 'text/csv;charset=utf-8')
}
