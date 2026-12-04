import { databaseDateText, isDatabaseDate, isFormulaPage, isValidRichText, normalizeDatabaseCellDate, richTextToPlainText,
  type BlockRecord, type PropertySchema, type RichText } from '@topia/core/shared'

type CellMetadata = { type: 'title'; value: RichText } |
  { type: 'date'; value: NonNullable<ReturnType<typeof normalizeDatabaseCellDate>> } |
  { type: 'relation'; collection: string; value: string[] }

export interface GridClipboardCell {
  text: string
  metadata?: CellMetadata
}

export function gridCellText(property: PropertySchema, value: unknown): string {
  if (['date', 'formula', 'rollup'].includes(property.type) && isDatabaseDate(value)) return databaseDateText(value)
  if (isFormulaPage(value)) return value.title
  return Array.isArray(value) ? value.map(item => isFormulaPage(item) ? item.title : item).join(', ') : String(value ?? '')
}

export function gridFillValue(source: PropertySchema, target: PropertySchema, raw: unknown): unknown {
  if (source.type === 'files' || target.type === 'files') return undefined
  if (source.type === 'relation' || target.type === 'relation') {
    return source.type === 'relation' && target.type === 'relation' && source.relation?.collection_id &&
      source.relation.collection_id === target.relation?.collection_id ? raw ?? [] : undefined
  }
  if (source.type === 'multi_select' && target.type === 'multi_select' && Array.isArray(raw)) {
    return raw.every(value => target.options?.some(o => o.value === value)) ? raw : undefined
  }
  if (target.type === 'date' && (source.type === 'date' || isDatabaseDate(raw))) return normalizeDatabaseCellDate(raw ?? null)
  return parseCellText(target, gridCellText(source, raw))
}

function encodeField(value: string, separator: string): string {
  return /["\r\n]/.test(value) || value.includes(separator)
    ? '"' + value.replaceAll('"', '""') + '"' : value
}

export function gridClipboardCell(property: PropertySchema, value: unknown, related?: Record<string, BlockRecord>): GridClipboardCell {
  if (property.type === 'title') {
    const text = richTextToPlainText(value)
    return isValidRichText(value) ? { text, metadata: { type: 'title', value } } : { text }
  }
  if (property.type === 'relation' && property.relation?.collection_id) {
    const ids = Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
    const text = ids.map(id => related?.[id]?.alive ? richTextToPlainText(related[id].properties.title) || 'Untitled' : 'Unavailable page').join(', ')
    return { text, metadata: { type: 'relation', collection: property.relation.collection_id, value: ids } }
  }
  if (property.type === 'date' || isDatabaseDate(value)) {
    const date = normalizeDatabaseCellDate(value)
    if (date) return { text: databaseDateText(date), metadata: { type: 'date', value: date } }
  }
  if (property.type === 'multi_select' && Array.isArray(value)) {
    return { text: value.map(label => encodeField(String(label), ',')).join(',') }
  }
  return { text: gridCellText(property, value) }
}

export function encodeGridText(rows: string[][]): string {
  return rows.map(row => row.map(value => encodeField(value, '\t')).join('\t')).join('\n')
}

export function decodeGridText(text: string, separator: '\t' | ',' = '\t'): string[][] {
  const quotedField = separator === ',' ? /^"(?:[^"]|"")*"(?=[,\n]|$)/ : /^"(?:[^"]|"")*"(?=[\t\n]|$)/
  const source = text.replace(/\r\n?/g, '\n')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (ch === '"') {
      if (quoted && source[i + 1] === '"') { field += '"'; i++; continue }
      if (quoted) { quoted = false; continue }
      if ((!field || (separator === ',' && !field.trim())) && quotedField.test(source.slice(i))) {
        field = ''
        quoted = true
        continue
      }
    }
    if (!quoted && (ch === separator || ch === '\n')) {
      row.push(field)
      field = ''
      if (ch === '\n') { rows.push(row); row = [] }
    } else {
      field += ch
    }
  }
  if (row.length || field || !source.endsWith('\n')) rows.push([...row, field])
  return rows
}

export function writeGridClipboard(data: DataTransfer, rows: GridClipboardCell[][]): void {
  data.setData('text/plain', encodeGridText(rows.map(row => row.map(cell => cell.text))))
  const template = document.createElement('template')
  const table = template.content.ownerDocument.createElement('table')
  table.dataset.topiaGrid = '1'
  template.content.append(table)
  const body = table.createTBody()
  for (const row of rows) {
    const tr = body.insertRow()
    for (const cell of row) {
      const td = tr.insertCell()
      td.textContent = cell.text
      td.style.whiteSpace = 'pre-wrap'
      if (cell.metadata) td.dataset.topiaCell = JSON.stringify(cell.metadata)
    }
  }
  data.setData('text/html', template.innerHTML)
}

function unixNewlines(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

function readCellMetadata(raw: string | undefined, text: string): CellMetadata | undefined {
  if (!raw) return
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return
  const { type, value, collection } = parsed as Record<string, unknown>
  if (type === 'title' && isValidRichText(value) && unixNewlines(richTextToPlainText(value)) === unixNewlines(text)) return { type, value }
  if (type === 'date') {
    const date = normalizeDatabaseCellDate(value)
    if (date && databaseDateText(date) === text) return { type, value: date }
  }
  if (type === 'relation' && typeof collection === 'string' && Array.isArray(value) && value.every(id => typeof id === 'string')) {
    return { type, collection, value }
  }
}

function externalCellText(cell: HTMLTableCellElement): string {
  const fragment = cell.cloneNode(true) as HTMLTableCellElement
  fragment.querySelectorAll('script, style, template, svg, table, [hidden], [aria-hidden="true"]').forEach(node => node.remove())
  fragment.querySelectorAll('br').forEach(node => node.replaceWith('\n'))
  const text = unixNewlines(fragment.textContent ?? '')
  return text === '\u00a0' ? '' : text
}

function externalGrid(table: HTMLTableElement): GridClipboardCell[][] | undefined {
  const rows = Array.from(table.rows)
  if (!rows.length) return
  const matrix: GridClipboardCell[][] = rows.map(() => [])
  const lastInSection = new Map(rows.map((row, i) => [row.parentElement, i]))
  for (const [r, row] of rows.entries()) {
    const remaining = lastInSection.get(row.parentElement)! - r + 1
    let c = 0
    for (const cell of row.cells) {
      while (matrix[r][c]) c++
      const width = cell.colSpan
      const height = Math.min(cell.rowSpan || remaining, remaining)
      // HTML can declare enormous spans without a correspondingly large clipboard.
      if ((c + width) * rows.length > 50_000) return
      const text = externalCellText(cell)
      for (let dy = 0; dy < height; dy++) {
        const destination = matrix[r + dy]
        for (let dx = 0; dx < width; dx++) {
          if (destination[c + dx]) return
          destination[c + dx] = { text: dy === 0 && dx === 0 ? text : '' }
        }
      }
      c += width
    }
  }
  if (!matrix.some(row => row.length)) return
  return matrix.map(row => Array.from(row, cell => cell ?? { text: '' }))
}

export function readGridClipboard(data: DataTransfer, tabularOnly = false): GridClipboardCell[][] | undefined {
  const plain = data.getData('text/plain')
  const html = data.getData('text/html')
  if (/<table[\s>]/i.test(html)) {
    const template = document.createElement('template')
    template.innerHTML = html
    const internal = template.content.querySelector<HTMLTableElement>('table[data-topia-grid="1"], table[data-localnotion-grid="1"]')
    if (internal) {
      const rows = Array.from(internal.rows, row => Array.from(row.cells, cell => ({
        text: cell.textContent ?? '', raw: cell.dataset.topiaCell ?? cell.dataset.localnotionCell
      })))
      // A fallback plain flavor edited by another app takes precedence over stale metadata.
      if (rows.length && unixNewlines(encodeGridText(rows.map(row => row.map(cell => cell.text)))) === unixNewlines(plain)) {
        if (tabularOnly && rows.length === 1 && rows[0].length <= 1) return
        return rows.map(row => row.map(({ text, raw }) => ({ text, metadata: readCellMetadata(raw, text) })))
      }
    } else {
      const table = template.content.querySelector('table')
      const rows = table && externalGrid(table)
      if (rows) return tabularOnly && rows.length === 1 && rows[0].length <= 1 ? undefined : rows
    }
  }
  if (!data.types.includes('text/plain')) return
  const rows = decodeGridText(plain)
  // Ordinary multiline text should still paste into the active text field.
  if (tabularOnly && !rows.some(row => row.length > 1)) return
  return rows.map(row => row.map(text => ({ text })))
}

export function parsePastedCell(property: PropertySchema, { text: value, metadata }: GridClipboardCell, related?: Record<string, BlockRecord>): unknown {
  if (property.type === 'title' && metadata?.type === 'title') return metadata.value
  if (property.type === 'date' && metadata?.type === 'date') return metadata.value
  if (property.type === 'relation' && metadata?.type === 'relation' && metadata.collection === property.relation?.collection_id &&
      metadata.value.every(id => {
        const row = related?.[id]
        return row?.alive && row.type === 'page' && row.parent_table === 'collection' && row.parent_id === metadata.collection
      })) return metadata.value
  if (property.type === 'select') return value.trim() ? value : null
  if (property.type === 'multi_select') {
    return decodeGridText(value, ',').flat().filter(label => label.trim())
  }
  return parseCellText(property, value)
}

// Undefined skips values that cannot be represented by this column.
export function parseCellText(property: PropertySchema, value: string): unknown {
  switch (property.type) {
    case 'title': case 'text': case 'url': case 'email': case 'phone_number': return value
    case 'number': {
      if (!value.trim()) return null
      const n = Number(value)
      return Number.isFinite(n) ? n : undefined
    }
    case 'checkbox':
      return /^(true|false|1|0|yes|no|)$/i.test(value.trim()) ? /^(true|1|yes)$/i.test(value.trim()) : undefined
    case 'select': case 'status':
      return value ? (property.options?.some(o => o.value === value) ? value : undefined) : null
    case 'multi_select': {
      const options = value.split(',').map(v => v.trim()).filter(Boolean)
      return options.every(v => property.options?.some(o => o.value === v)) ? options : undefined
    }
    case 'date': {
      if (!value.trim()) return null
      const [start, end, extra] = value.trim().split(/\s*→\s*/)
      return extra !== undefined ? undefined : normalizeDatabaseCellDate({ start, end })
    }
    default: return undefined
  }
}
