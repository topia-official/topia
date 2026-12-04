import { randomUUID } from 'node:crypto'
import type { BlockFormat, BlockRecord, ClipboardParagraphFormat, ClipboardSimpleTable } from '../types/block.js'

export function createClipboardTableBlocks(id: string, parentId: string, source: ClipboardSimpleTable, now: number,
  rest?: ClipboardParagraphFormat): { table: BlockRecord; rows: BlockRecord[] } {
  const columns = source.columns.map((_, index) => `col_${index + 1}`)
  const base = { parent_table: 'block' as const, alive: true, version: 1, created_time: now, last_edited_time: now }
  const rows: BlockRecord[] = source.rows.map(row => {
    const colors = Object.fromEntries(row.flatMap((cell, c) => cell.colors ? [[columns[c], cell.colors]] : []))
    return { ...base, id: randomUUID(), parent_id: id, type: 'table_row', content: [],
      properties: Object.fromEntries(row.flatMap((cell, c) => cell.value.length ? [[columns[c], cell.value]] : [])),
      format: Object.keys(colors).length ? { table_row_cell_colors: colors } : {} }
  })
  const format: BlockFormat = { ...rest, table_block_column_order: columns }
  if (source.headerRow) format.table_block_header_row = true
  if (source.headerColumn) format.table_block_header_column = true
  if (source.fitWidth) format.table_block_fit_to_page = true
  const widths = source.columns.flatMap((column, c) => column.width !== undefined ? [[columns[c], column.width]] : [])
  const alignments = source.columns.flatMap((column, c) => column.alignment !== undefined ? [[columns[c], column.alignment]] : [])
  if (widths.length) format.table_block_column_widths = Object.fromEntries(widths)
  if (alignments.length) format.table_block_column_alignments = Object.fromEntries(alignments)
  const rowIds = rows.map(row => row.id)
  if (source.merges.length) format.table_block_cell_merges = source.merges.map(({ top, left, bottom, right }) => ({
    rowIds: rowIds.slice(top, bottom + 1), columnIds: columns.slice(left, right + 1)
  }))
  return { rows, table: { ...base, id, parent_id: parentId, type: 'table', content: rowIds, properties: {}, format } }
}
