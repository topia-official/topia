import { richTextToPlainText, type BlockRecord, type BlockProperties } from '../types/block.js'
import type { PropertySchema } from '../types/collection.js'
import { simpleTableCell, simpleTableColumns } from './simple-table-grid.js'

export function simpleTableData(table: BlockRecord, rows: BlockRecord[]) {
  const columns = simpleTableColumns(table, rows)
  const header = table.format.table_block_header_row === true ? rows[0] : undefined
  const names = new Set<string>()
  const schema: Record<string, PropertySchema> = {}
  const properties = columns.map((column, index) => {
    const base = (header && richTextToPlainText(simpleTableCell(header, column)).trim()) ||
      (index === 0 ? 'Name' : 'Column ' + (index + 1))
    let name = base
    for (let suffix = 2; names.has(name); suffix++) name = base + ' (' + suffix + ')'
    names.add(name)
    const id = index === 0 ? 'title' : 'column_' + (index + 1)
    schema[id] = { id, name, type: index === 0 ? 'title' : 'text' }
    return id
  })
  const records = (header ? rows.slice(1) : rows).map(row => {
    const values: BlockProperties = {}
    columns.forEach((column, index) => {
      const cell = simpleTableCell(row, column)
      values[properties[index]] = index === 0 ? cell : richTextToPlainText(cell)
    })
    return { id: row.id, values }
  })
  const widths = table.format.table_block_column_widths
  const viewProperties = columns.map((column, index) => {
    const width = widths && typeof widths === 'object' ? (widths as Record<string, unknown>)[column] : undefined
    return {
      property: properties[index], visible: true,
      width: typeof width === 'number' && Number.isFinite(width) ? Math.max(64, width) : 160
    }
  })
  return { schema, header, records, viewProperties }
}
