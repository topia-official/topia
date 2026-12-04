import { richTextToPlainText, type BlockRecord } from '../types/block.js'
import { simpleTableCell, simpleTableColumns, simpleTableGrid } from './simple-table-grid.js'

type ReadBlock = (id: string) => BlockRecord | undefined
type RowText = (row: BlockRecord) => string

export function simpleTableSearchText(row: BlockRecord, read: ReadBlock, layouts: Map<string, RowText>): string {
  if (row.parent_table !== 'block') return ''
  let rowText = layouts.get(row.parent_id)
  if (!rowText) {
    const table = read(row.parent_id)
    rowText = table?.alive && table.type === 'table' ? tableRowProjection(table, read) : () => ''
    layouts.set(row.parent_id, rowText)
  }
  return rowText(row)
}

function tableRowProjection(table: BlockRecord, read: ReadBlock): RowText {
  const columns = simpleTableColumns(table, [])
  if (columns === table.format.table_block_column_order && !table.format.table_block_cell_merges?.length) {
    // Most edits affect one row in a table with explicit columns and no merged cells.
    const rows = new Set(table.content)
    return row => rows.has(row.id) ? columns.map(column => richTextToPlainText(simpleTableCell(row, column))).filter(Boolean).join('\n') : ''
  }

  const rows = table.content.map(read).filter((row): row is BlockRecord => !!row?.alive && row.type === 'table_row' &&
    row.parent_table === 'block' && row.parent_id === table.id)
  const grid = simpleTableGrid(table, rows)
  const positions = new Map(grid.rowIds.map((id, index) => [id, index]))
  return row => {
    const r = positions.get(row.id)
    if (r === undefined) return ''
    return grid.columns.flatMap((column, c) => {
      const span = grid.spanAt(r, c)
      return span && (span.top !== r || span.left !== c) ? [] : [richTextToPlainText(simpleTableCell(row, column))]
    }).filter(Boolean).join('\n')
  }
}

export function simpleTableSearchDependencies(previous: BlockRecord | undefined, next: BlockRecord | undefined, read: ReadBlock): string[] {
  if (previous?.type === 'table' || next?.type === 'table') {
    const tracks = (table: BlockRecord | undefined) => JSON.stringify([
      table?.type, table?.format.table_block_column_order, table?.format.table_block_cell_merges
    ])
    const before = previous?.content ?? [], after = next?.content ?? []
    if (tracks(previous) !== tracks(next)) return [...before, ...after]
    if (JSON.stringify(before) === JSON.stringify(after)) return []
    if (!next || next.format.table_block_cell_merges?.length || simpleTableColumns(next, []) !== next.format.table_block_column_order) {
      return [...before, ...after]
    }
    // Appending or reordering plain rows does not change the other rows' visible cells.
    const beforeIds = new Set(before), afterIds = new Set(after)
    return [...before.filter(id => !afterIds.has(id)), ...after.filter(id => !beforeIds.has(id))]
  }
  if (previous?.type !== 'table_row' && next?.type !== 'table_row') return []

  // A legacy table takes its width from the widest stored row. Low-level edits
  // to legacy cells can change which explicit cells are visible on other rows.
  const owner = (row: BlockRecord | undefined) => row?.alive && row.type === 'table_row' && row.parent_table === 'block' ? row.parent_id : undefined
  const legacyWidth = (row: BlockRecord | undefined) => owner(row) && Array.isArray(row?.properties.cells) ? row.properties.cells.length : 0
  const membershipChanged = owner(previous) !== owner(next)
  if (legacyWidth(previous) === legacyWidth(next) && !membershipChanged) return []
  const tables = new Set([owner(previous), owner(next)])
  return [...tables].flatMap(id => {
    const table = id && read(id)
    return table && table.type === 'table' && (simpleTableColumns(table, []) !== table.format.table_block_column_order ||
      membershipChanged && table.format.table_block_cell_merges?.length) ? table.content : []
  })
}
