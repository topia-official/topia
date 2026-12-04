import { plainTextToRichText, SIMPLE_TABLE_COLORS, type BlockRecord, type RichText, type SimpleTableCellColors, type SimpleTableColor, type SimpleTableRange } from '../types/block.js'

// Bound the work of a single IPC edit without limiting the total size of a table.
export const MAX_SIMPLE_TABLE_GROWTH = 100

export interface SimpleTableRect {
  top: number
  left: number
  bottom: number
  right: number
}

export interface SimpleTableSpan extends SimpleTableRect {
  range: SimpleTableRange
}

export function simpleTableColumns(table: BlockRecord, rows: BlockRecord[]): string[] {
  const order = table.format.table_block_column_order
  if (Array.isArray(order) && order.length && order.every(id => typeof id === 'string' && id) && new Set(order).size === order.length) return order
  const width = rows.reduce((count, row) => Math.max(count, Array.isArray(row.properties.cells) ? row.properties.cells.length : 0), 1)
  return Array.from({ length: width }, (_, i) => 'col_' + (i + 1))
}

export function simpleTableCell(row: BlockRecord, column: string): RichText {
  const legacy = Array.isArray(row.properties.cells) && /^col_\d+$/.test(column)
    ? row.properties.cells[Number(column.slice(4)) - 1] : undefined
  const value = (Object.hasOwn(row.properties, column) ? row.properties[column] : undefined) ?? legacy
  if (typeof value === 'string') return plainTextToRichText(value)
  return Array.isArray(value) ? value.filter(part => Array.isArray(part) && typeof part[0] === 'string') : []
}

export function isSimpleTableColor(value: unknown): value is SimpleTableColor {
  return (SIMPLE_TABLE_COLORS as readonly unknown[]).includes(value)
}

export function simpleTableCellColors(row: BlockRecord, column: string): SimpleTableCellColors {
  const cells = row.format.table_row_cell_colors
  const color = cells && Object.hasOwn(cells, column) ? cells[column] : undefined
  return {
    ...(isSimpleTableColor(color?.text) ? { text: color.text } : {}),
    ...(isSimpleTableColor(color?.background) ? { background: color.background } : {})
  }
}

export function simpleTableRect(rowIds: string[], columns: string[], range: SimpleTableRange): SimpleTableRect | undefined {
  if (!Array.isArray(range?.rowIds) || !Array.isArray(range.columnIds) || !range.rowIds.length || !range.columnIds.length) return
  const top = rowIds.indexOf(range.rowIds[0])
  const left = columns.indexOf(range.columnIds[0])
  if (top < 0 || left < 0 || top + range.rowIds.length > rowIds.length || left + range.columnIds.length > columns.length ||
      !rowIds.slice(top, top + range.rowIds.length).every((id, i) => id === range.rowIds[i]) ||
      !columns.slice(left, left + range.columnIds.length).every((id, i) => id === range.columnIds[i])) return
  return { top, left, bottom: top + range.rowIds.length - 1, right: left + range.columnIds.length - 1 }
}

export function tableRectsIntersect(a: SimpleTableRect, b: SimpleTableRect): boolean {
  return a.top <= b.bottom && a.bottom >= b.top && a.left <= b.right && a.right >= b.left
}

export function simpleTableGrid(table: BlockRecord, rows: BlockRecord[]) {
  const columns = simpleTableColumns(table, rows)
  const rowIds = rows.map(row => row.id)
  const spans: SimpleTableSpan[] = []
  const slots = new Map<number, SimpleTableSpan>()
  const stored = table.format.table_block_cell_merges
  if (Array.isArray(stored)) for (const range of stored) {
    const rect = simpleTableRect(rowIds, columns, range)
    if (!rect || (rect.top === rect.bottom && rect.left === rect.right) || spans.some(span => tableRectsIntersect(span, rect))) continue
    const span = { ...rect, range }
    spans.push(span)
    for (let r = span.top; r <= span.bottom; r++) {
      for (let c = span.left; c <= span.right; c++) slots.set(r * columns.length + c, span)
    }
  }
  return { columns, rowIds, spans,
    spanAt: (r: number, c: number) => c >= 0 && c < columns.length ? slots.get(r * columns.length + c) : undefined }
}

/** Resolve a rectangle to unique visible cells, including the anchors of merged cells it touches. */
export function simpleTableAnchors(grid: ReturnType<typeof simpleTableGrid>, rect: SimpleTableRect): Map<number, string[]> {
  const byRow = new Map<number, Set<string>>()
  for (let r = rect.top; r <= rect.bottom; r++) {
    for (let c = rect.left; c <= rect.right; c++) {
      const span = grid.spanAt(r, c)
      const row = span?.top ?? r
      const columns = byRow.get(row) ?? new Set<string>()
      columns.add(grid.columns[span?.left ?? c])
      byRow.set(row, columns)
    }
  }
  return new Map([...byRow].map(([row, columns]) => [row, [...columns]]))
}

export interface SimpleTableTrackGroup {
  start: number
  end: number
}

// Every axis boundary crossed by a span joins its adjacent tracks. Overlapping
// spans on different rows or columns therefore move as one connected group.
export function simpleTableTrackGroups(grid: ReturnType<typeof simpleTableGrid>, axis: 'row' | 'column'): SimpleTableTrackGroup[] {
  const count = axis === 'row' ? grid.rowIds.length : grid.columns.length
  const boundaries = new Array<number>(count).fill(0)
  for (const span of grid.spans) {
    const from = axis === 'row' ? span.top : span.left
    const to = axis === 'row' ? span.bottom : span.right
    boundaries[from]++
    boundaries[to]--
  }
  const groups: SimpleTableTrackGroup[] = []
  let start = 0, crossed = 0
  for (let end = 0; end < count; end++) {
    crossed += boundaries[end]
    if (crossed === 0) {
      groups.push({ start, end })
      start = end + 1
    }
  }
  return groups
}
