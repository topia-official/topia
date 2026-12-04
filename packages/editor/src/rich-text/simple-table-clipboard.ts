import { isValidClipboardSimpleTable, richTextToPlainText, simpleTableCell, simpleTableCellColors, simpleTableGrid,
  type BlockRecord, type ClipboardParagraph, type ClipboardSimpleTable } from '@topia/core/shared'
import { clipboardTableText } from './clipboard.js'

const tableFields = new Set(['table_block_column_order', 'table_block_header_row', 'table_block_header_column', 'table_block_fit_to_page',
  'table_block_column_widths', 'table_block_column_alignments', 'table_block_cell_merges', 'block_color'])

export function captureSimpleTable(table: BlockRecord, rows: BlockRecord[], depth: number): { block: ClipboardParagraph; complete: boolean } | undefined {
  const grid = simpleTableGrid(table, rows)
  const widths = table.format.table_block_column_widths
  const alignments = table.format.table_block_column_alignments
  const data: ClipboardSimpleTable = {
    headerRow: table.format.table_block_header_row === true,
    headerColumn: table.format.table_block_header_column === true,
    fitWidth: table.format.table_block_fit_to_page === true,
    columns: grid.columns.map(id => ({ ...(widths && Object.hasOwn(widths, id) && { width: widths[id] }),
      ...(alignments && Object.hasOwn(alignments, id) && { alignment: alignments[id] }) })),
    rows: rows.map(row => grid.columns.map(id => {
      const colors = simpleTableCellColors(row, id)
      return { value: simpleTableCell(row, id), ...(Object.keys(colors).length && { colors }) }
    })),
    merges: grid.spans.map(({ top, left, bottom, right }) => ({ top, left, bottom, right }))
  }
  if (!isValidClipboardSimpleTable(data)) return
  const plain = clipboardTableText(data)
  const block: ClipboardParagraph = { type: 'table', table: data, title: plain ? [[plain]] : [], depth,
    ...(table.format.block_color && { format: { block_color: table.format.block_color } }) }
  const columns = new Set(grid.columns)
  const onlyActiveColumns = (value: object | undefined) => !value || Object.keys(value).every(id => columns.has(id))
  const complete = rows.length === table.content.length && Object.keys(table.format).every(key => tableFields.has(key)) &&
    Object.keys(table.properties).every(key => key === 'title' && !richTextToPlainText(table.properties.title)) &&
    onlyActiveColumns(widths) && onlyActiveColumns(alignments) &&
    grid.spans.length === (table.format.table_block_cell_merges?.length ?? 0) && rows.every(row => {
      if (row.content.length || Object.keys(row.format).some(key => key !== 'table_row_cell_colors') ||
          !onlyActiveColumns(row.format.table_row_cell_colors)) return false
      if (Object.keys(row.properties).some(key => key !== 'cells' && !columns.has(key))) return false
      if (!Array.isArray(row.properties.cells)) return row.properties.cells === undefined
      return row.properties.cells.every((value, c) => {
        const id = `col_${c + 1}`
        if (value === '' || value == null || (Array.isArray(value) && !value.length)) return true
        return columns.has(id) && (row.properties[id] == null ||
          JSON.stringify(simpleTableCell(row, id)) === JSON.stringify(typeof value === 'string' ? [[value]] : value))
      })
    })
  return { block, complete }
}
