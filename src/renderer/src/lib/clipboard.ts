const escapeHtml = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const cleanCell = (value: unknown) =>
  String(value ?? '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim()

const CELL_STYLE = 'border:1px solid #999;padding:2px 6px;'

const toHtml = (rows: string[][], header?: string[]) => {
  const cells = (row: string[], tag: 'th' | 'td') =>
    `<tr>${row.map((cell) => `<${tag} style="${CELL_STYLE}">${escapeHtml(cell)}</${tag}>`).join('')}</tr>`
  return (
    '<meta charset="utf-8"><table style="border-collapse:collapse;">' +
    (header ? `<thead>${cells(header, 'th')}</thead>` : '') +
    `<tbody>${rows.map((row) => cells(row, 'td')).join('')}</tbody></table>`
  )
}

export const copyTable = async (rows: unknown[][], header?: unknown[]) => {
  const body = rows.map((row) => row.map(cleanCell))
  const head = header?.map(cleanCell)
  const text = (head ? [head, ...body] : body).map((row) => row.join('\t')).join('\n')
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([toHtml(body, head)], { type: 'text/html' })
      })
    ])
  } catch {
    await navigator.clipboard.writeText(text)
  }
}
