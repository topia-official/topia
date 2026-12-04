import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { BlockRecord } from '../types/block.js'
import { exportPageToMarkdown } from '../io/markdown-exporter.js'
import { simpleTableCell, simpleTableCellColors, simpleTableGrid } from './simple-table-grid.js'
import { TopiaEngine } from './workspace-service.js'

let dir: string
let engine: TopiaEngine
let page: string
let table: BlockRecord
const bold = [['章节名', [['b']]]]
const merge = (rowIds = table.content.slice(0, 2), columnIds = ['col_1', 'col_2']) =>
  engine.editSimpleTable(table.id, { type: 'merge', range: { rowIds, columnIds } })
const record = (id = table.id) => engine.getBlock(id)!

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'topia-table-merges-'))
  engine = new TopiaEngine({ workspaceDir: dir })
  page = engine.getSpaces()[0].pages[0]
  table = engine.createBlock({ parentId: page, type: 'table' })
  for (const properties of [
    { col_1: bold, cells: ['旧值', '甲', '不变'] },
    { cells: ['乙', '丙', '留存'] },
    { cells: ['丁', '戊', '己'] }
  ]) engine.createBlock({ parentId: table.id, type: 'table_row', properties })
  table = record()
})

afterEach(() => {
  engine.close()
  rmSync(dir, { recursive: true, force: true })
})

it('keeps the rich anchor, clears covered legacy cells, and restores them with one undo', () => {
  const [first, second] = table.content
  const cell = (row: string, column: string) => simpleTableCell(record(row), column)
  const before = [record(first).properties, record(second).properties]
  const applied = merge()
  const range = { rowIds: [first, second], columnIds: ['col_1', 'col_2'] }
  expect(applied.format.table_block_cell_merges).toEqual([range])
  expect(cell(first, 'col_1')).toEqual(bold)
  expect(cell(first, 'col_2')).toEqual([])
  expect(cell(second, 'col_1')).toEqual([])
  expect(cell(second, 'col_2')).toEqual([])
  expect(cell(second, 'col_3')).toEqual([['留存']])
  expect(() => engine.updateBlockProperties(second, { col_1: [['late write']] })).toThrow(/merged/)
  engine.undo()
  expect(record().format).toEqual(table.format)
  expect([record(first).properties, record(second).properties]).toEqual(before)
  engine.redo()
  const expanded = engine.editSimpleTable(table.id, { type: 'unmerge', range })
  expect(expanded.format.table_block_cell_merges).toEqual([])
  expect(cell(first, 'col_1')).toEqual(bold)
  expect(cell(second, 'col_2')).toEqual([])
  engine.undo()
  expect(record().format).toEqual(applied.format)
})

it('rejects stale geometry and partial overlaps, and updates merged geometry atomically on deletion', () => {
  const [first, second, third] = table.content
  merge()
  const last = engine.tx.getRecentTransactions(1)[0].id
  expect(() => merge([first, third])).toThrow(/contiguous/)
  expect(() => merge([first, second], ['col_2', 'col_3'])).toThrow(/entire merged cell/)
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(last)

  merge([first, second], ['col_1', 'col_2', 'col_3'])
  expect(record().format.table_block_cell_merges?.[0].columnIds).toHaveLength(3)
  expect(simpleTableCell(record(second), 'col_3')).toEqual([])
  engine.undo()
  expect(simpleTableCell(record(second), 'col_3')).toEqual([['留存']])

  engine.editSimpleTable(table.id, { type: 'deleteRow', id: second })
  expect(record(second).alive).toBe(false)
  expect(record().format.table_block_cell_merges).toEqual([])
  expect(record(first).properties.col_1).toEqual(bold)
  engine.undo()
  expect(record(second).alive).toBe(true)
  expect(record().format.table_block_cell_merges).toHaveLength(1)
  engine.editSimpleTable(table.id, { type: 'deleteColumn', id: 'col_2' })
  expect(record().format.table_block_column_order).toEqual(['col_1', 'col_3'])
  expect(record().format.table_block_cell_merges).toEqual([])
  engine.undo()
  expect(record().format.table_block_cell_merges).toHaveLength(1)
})

it('duplicates a merged table with new row identities and preserves spans in Markdown source', () => {
  merge()
  const copy = engine.duplicateBlock(table.id)
  const { spans } = simpleTableGrid(copy, copy.content.map(record))
  expect(spans).toHaveLength(1)
  expect(spans[0].range.rowIds).toEqual(copy.content.slice(0, 2))
  expect(spans[0].range.rowIds).not.toContain(table.content[0])
  expect(record(copy.content[0]).properties.col_1).toEqual(bold)
  const markdown = exportPageToMarkdown(engine, page)
  expect(markdown).toContain('data-cell-merges="[{&quot;row&quot;:1,&quot;column&quot;:1,&quot;rows&quot;:2,&quot;columns&quot;:2}]"')
  expect(markdown).toContain('**章节名** |  | 不变')
  expect(markdown).not.toContain('丙')
})

it('rolls back covered-cell writes when the merge layout cannot be saved', () => {
  const originalRows = table.content.map(record)
  const latest = engine.tx.getRecentTransactions(1)[0].id
  engine.db.exec(`CREATE TEMP TRIGGER reject_merge BEFORE UPDATE ON blocks
    WHEN OLD.id = '${table.id}' BEGIN SELECT RAISE(ABORT, 'merge layout write failed'); END`)
  expect(() => merge()).toThrow(/merge layout write failed/)
  expect(record()).toEqual(table)
  expect(table.content.map(record)).toEqual(originalRows)
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)
})

it('resizes both axes atomically and restores the cells, spans and fitted widths on undo', () => {
  merge()
  engine.updateBlockFormat(table.id, { table_block_fit_to_page: true })
  const before = record()
  const [first, second, third] = before.content
  const beforeRows = [first, second, third].map(id => record(id).properties)
  let events = 0
  engine.subscribe(() => { events++ })

  const shrunk = engine.editSimpleTable(table.id, { type: 'resize', rows: 1, columns: 1,
    expectedVersion: before.version, fittedWidths: [140, 146, 154] })
  expect(events).toBe(1)
  expect(shrunk.content).toEqual([first])
  expect(record(second).alive).toBe(false)
  expect(record(third).alive).toBe(false)
  expect(shrunk.format).toMatchObject({ table_block_column_order: ['col_1'], table_block_cell_merges: [],
    table_block_fit_to_page: false, table_block_column_widths: { col_1: 140 } })
  expect(record(first).properties.col_1).toEqual(bold)

  engine.undo()
  expect(record().content).toEqual(before.content)
  expect(record().format).toEqual(before.format)
  expect(before.content.map(id => record(id).properties)).toEqual(beforeRows)
  expect(before.content.every(id => record(id).alive)).toBe(true)
  engine.redo()
  expect(record().content).toEqual([first])
  expect(record().format).toEqual(shrunk.format)

  const grown = engine.editSimpleTable(table.id, { type: 'resize', rows: 4, columns: 3, expectedVersion: record().version })
  expect(grown.content).toHaveLength(4)
  expect(grown.content.slice(1).every(id => record(id).type === 'table_row' && record(id).parent_id === table.id)).toBe(true)
  expect(grown.format.table_block_column_order).toMatchObject(['col_1', expect.stringMatching(/^col_/), expect.stringMatching(/^col_/)])
  expect(new Set(grown.format.table_block_column_order as string[]).size).toBe(3)
  expect(grown.content).not.toContain(second)
  engine.undo()
  expect(record().content).toEqual(shrunk.content)
  expect(record().format).toEqual(shrunk.format)
})

it('rejects stale and oversized resize requests before modifying a table', () => {
  const version = record().version
  engine.createBlock({ parentId: table.id, type: 'table_row' })
  const state = record()
  const latest = engine.tx.getRecentTransactions(1)[0].id
  expect(() => engine.editSimpleTable(table.id, { type: 'resize', rows: 2, columns: 3, expectedVersion: version })).toThrow(/changed/)
  expect(() => engine.editSimpleTable(table.id, { type: 'resize', rows: 1000000, columns: 3, expectedVersion: state.version })).toThrow(/dimensions/)
  expect(engine.editSimpleTable(table.id, { type: 'resize', rows: 4, columns: 3, expectedVersion: state.version })).toEqual(state)
  expect(record()).toEqual(state)
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)
})

it('applies independent colors to visible cells and exports and duplicates their appearance', () => {
  const [first, second, third] = table.content
  merge()
  const range = { rowIds: [second, third], columnIds: ['col_2', 'col_3'] }
  const paint = (channel: 'text' | 'background', color: 'blue' | 'yellow' | null) =>
    engine.editSimpleTable(table.id, { type: 'colorCells', expectedVersion: record().version, range, channel, color })
  let notifications = 0
  engine.subscribe(() => { notifications++ })
  paint('text', 'blue')
  expect(notifications).toBe(1)
  expect(simpleTableCellColors(record(first), 'col_1')).toEqual({ text: 'blue' })
  expect(simpleTableCellColors(record(second), 'col_2')).toEqual({})
  expect(simpleTableCellColors(record(second), 'col_3')).toEqual({ text: 'blue' })
  expect(simpleTableCellColors(record(third), 'col_1')).toEqual({})
  expect(simpleTableCell(record(first), 'col_1')).toEqual(bold)

  paint('background', 'yellow')
  const before = engine.tx.getRecentTransactions(1)[0].id
  paint('background', 'yellow')
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(before)
  expect(notifications).toBe(2)
  const both = { text: 'blue', background: 'yellow' }
  expect(simpleTableCellColors(record(first), 'col_1')).toEqual(both)
  paint('text', null)
  expect(simpleTableCellColors(record(first), 'col_1')).toEqual({ background: 'yellow' })
  engine.undo()
  expect(simpleTableCellColors(record(first), 'col_1')).toEqual(both)

  const copy = engine.duplicateBlock(table.id)
  expect(simpleTableCellColors(record(copy.content[0]), 'col_1')).toEqual(both)
  expect(exportPageToMarkdown(engine, page)).toContain('data-cell-colors="[{&quot;row&quot;:1,&quot;column&quot;:1,&quot;text&quot;:&quot;blue&quot;,&quot;background&quot;:&quot;yellow&quot;}')
})

it('clears merged anchors and legacy values in one undoable edit without clearing appearance', () => {
  const [first, second] = table.content
  merge()
  const range = { rowIds: [second], columnIds: ['col_2', 'col_3'] }
  const expectedVersion = record().version
  engine.editSimpleTable(table.id, { type: 'colorCells', expectedVersion, range, channel: 'background', color: 'blue' })
  const before = record()
  engine.editSimpleTable(table.id, { type: 'clearCells', expectedVersion, range })
  expect(simpleTableCell(record(first), 'col_1')).toEqual([])
  expect(simpleTableCell(record(second), 'col_3')).toEqual([])
  expect(simpleTableCell(record(first), 'col_3')).toEqual([['不变']])
  expect(simpleTableCellColors(record(first), 'col_1')).toEqual({ background: 'blue' })
  expect(record().format).toEqual(before.format)
  engine.undo()
  expect(simpleTableCell(record(first), 'col_1')).toEqual(bold)
  expect(simpleTableCell(record(second), 'col_3')).toEqual([['留存']])
  engine.redo()
  expect(simpleTableCell(record(second), 'col_3')).toEqual([])
})

it('inserts tracks inside a span with stable identities, preserves cell styles, and undoes each insertion', () => {
  const [first, second, third] = table.content
  merge()
  engine.editSimpleTable(table.id, { type: 'colorCells', expectedVersion: record().version,
    range: { rowIds: [second], columnIds: ['col_3'] }, channel: 'text', color: 'blue' })
  const before = record()
  const withRow = engine.editSimpleTable(table.id, { type: 'insertRow', id: second, side: 'before', expectedVersion: before.version })
  const row = withRow.content[1]
  expect(withRow.content).toEqual([first, row, second, third])
  expect(record(row)).toMatchObject({ type: 'table_row', properties: {} })
  expect(withRow.format.table_block_cell_merges).toEqual([{ rowIds: [first, row, second], columnIds: ['col_1', 'col_2'] }])

  const withColumn = engine.editSimpleTable(table.id, { type: 'insertColumn', id: 'col_1', side: 'after', expectedVersion: withRow.version })
  const column = (withColumn.format.table_block_column_order as string[])[1]
  expect(withColumn.format.table_block_column_order).toEqual(['col_1', column, 'col_2', 'col_3'])
  expect(withColumn.format.table_block_cell_merges).toEqual([{ rowIds: [first, row, second], columnIds: ['col_1', column, 'col_2'] }])
  expect(simpleTableCell(record(second), 'col_3')).toEqual([['留存']])
  expect(simpleTableCellColors(record(second), 'col_3')).toEqual({ text: 'blue' })

  engine.undo()
  expect(record().format).toEqual(withRow.format)
  engine.undo()
  expect(record().format).toEqual(before.format)
  expect(record().content).toEqual(before.content)
  engine.redo()
  engine.redo()
  expect(record().format).toEqual(withColumn.format)
})

it('keeps spans separate from tracks inserted outside them and restricts header changes to the live first track', () => {
  const merged = merge()
  const [first] = merged.content
  const inserted = engine.editSimpleTable(table.id, { type: 'insertRow', id: first, side: 'before', expectedVersion: merged.version })
  const newFirst = inserted.content[0]
  expect(newFirst).not.toBe(first)
  expect(inserted.format.table_block_cell_merges).toEqual(merged.format.table_block_cell_merges)
  const latest = engine.tx.getRecentTransactions(1)[0].id
  expect(() => engine.editSimpleTable(table.id, { type: 'insertColumn', id: 'col_1', side: 'after', expectedVersion: merged.version })).toThrow(/changed/)
  expect(() => engine.editSimpleTable(table.id, { type: 'setHeader', axis: 'row', id: first, enabled: true, expectedVersion: inserted.version })).toThrow(/first/)
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)

  engine.editSimpleTable(table.id, { type: 'setHeader', axis: 'row', id: newFirst, enabled: true, expectedVersion: inserted.version })
  expect(record().format.table_block_header_row).toBe(true)
  engine.undo()
  expect(record().format).toEqual(inserted.format)
})

it('moves connected merged rows together and snaps drops to the edges of other merged groups', () => {
  const [first, second, third] = table.content
  const fourth = engine.createBlock({ parentId: table.id, type: 'table_row' }).id
  const fifth = engine.createBlock({ parentId: table.id, type: 'table_row' }).id
  merge([first, second], ['col_1'])
  merge([second, third], ['col_2', 'col_3'])
  const before = record()
  const move = (id: string, target: string, side: 'before' | 'after', expectedVersion = record().version) =>
    engine.editSimpleTable(table.id, { type: 'moveTrack', axis: 'row', id, target, side, expectedVersion })
  const latest = engine.tx.getRecentTransactions(1)[0].id
  expect(move(second, third, 'after')).toEqual(before)
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)
  const moved = move(second, fifth, 'after')
  expect(moved.content).toEqual([fourth, fifth, first, second, third])
  expect(simpleTableGrid(moved, moved.content.map(record)).spans).toHaveLength(2)
  expect(record(second).properties.cells).toEqual(['乙', '丙', '留存'])
  expect(() => move(fifth, second, 'after', before.version)).toThrow(/changed/)
  engine.undo()
  expect(record().content).toEqual(before.content)

  expect(move(fourth, second, 'before').content).toEqual([fourth, first, second, third, fifth])
  engine.undo()
  expect(record().content).toEqual(before.content)
})

it('reorders columns by identity without changing widths, legacy values, or cell colors', () => {
  const [first, , third] = table.content
  merge()
  engine.updateBlockFormat(table.id, { table_block_column_widths: { col_1: 110, col_2: 180, col_3: 140 }, table_block_header_column: true })
  engine.editSimpleTable(table.id, { type: 'colorCells', expectedVersion: record().version, channel: 'background', color: 'blue',
    range: { rowIds: [third], columnIds: ['col_2'] } })
  const before = record()
  const moved = engine.editSimpleTable(table.id, { type: 'moveTrack', axis: 'column', id: 'col_2', target: 'col_3', side: 'after',
    expectedVersion: before.version })
  expect(moved.format.table_block_column_order).toEqual(['col_3', 'col_1', 'col_2'])
  expect(moved.format.table_block_column_widths).toEqual(before.format.table_block_column_widths)
  expect(moved.format.table_block_header_column).toBe(true)
  expect(simpleTableCell(record(first), 'col_1')).toEqual(bold)
  expect(simpleTableCell(record(third), 'col_2')).toEqual([['戊']])
  expect(simpleTableCellColors(record(third), 'col_2')).toEqual({ background: 'blue' })
  expect(simpleTableGrid(moved, moved.content.map(record)).spans[0]).toMatchObject({ left: 1, right: 2 })
  engine.undo()
  expect(record().format).toEqual(before.format)
})

it('indexes visible rich and legacy cells and removes deleted columns from search until undo', () => {
  const [first, second] = table.content
  expect(engine.search('章节名')).toMatchObject([{ pageId: page, blockId: first, blockType: 'table_row' }])
  expect(engine.search('旧值')).toEqual([])
  expect(engine.search('留存')).toMatchObject([{ pageId: page, blockId: second }])
  expect(engine.search('留存', 25, { titleOnly: true })).toEqual([])

  engine.editSimpleTable(table.id, { type: 'deleteColumn', id: 'col_3', expectedVersion: record().version })
  expect(engine.search('留存')).toEqual([])
  expect(simpleTableCell(record(second), 'col_3')).toEqual([['留存']])
  engine.undo()
  expect(engine.search('留存')).toMatchObject([{ blockId: second }])

  const space = engine.getSpaces()[0]
  const destination = engine.createPage({ parentId: space.id, parentTable: 'space', title: '另一个页面' })
  engine.moveBlock({ blockId: table.id, targetParentId: destination.id, targetParentTable: 'block' })
  expect(engine.search('章节名')).toMatchObject([{ pageId: destination.id, blockId: first }])
  engine.trashBlock(destination.id)
  expect(engine.search('章节名')).toEqual([])
  engine.undo()
  expect(engine.search('章节名')).toMatchObject([{ pageId: destination.id, blockId: first }])
})

it('refreshes search when stored merge geometry changes without modifying row values', () => {
  const [first, second] = table.content
  engine.updateBlockProperties(second, { col_2: [['被覆盖的关键词']] })
  expect(engine.search('被覆盖的关键词')).toMatchObject([{ blockId: second }])
  engine.updateBlockFormat(table.id, { table_block_cell_merges: [{ rowIds: [first, second], columnIds: ['col_1', 'col_2'] }] })
  expect(engine.search('被覆盖的关键词')).toEqual([])
  expect(engine.search('章节名')).toMatchObject([{ blockId: first }])
  engine.undo()
  expect(engine.search('被覆盖的关键词')).toMatchObject([{ blockId: second }])
})

it('reindexes legacy siblings when another row changes the visible width', () => {
  const [first, second] = table.content
  engine.updateBlockProperties(first, { col_4: [['临时显示的新列']] })
  expect(engine.search('临时显示的新列')).toEqual([])
  engine.updateBlockProperties(second, { cells: ['乙', '丙', '留存', ''] })
  expect(engine.search('临时显示的新列')).toMatchObject([{ blockId: first }])
  engine.undo()
  expect(engine.search('临时显示的新列')).toEqual([])
})

it('backfills existing table rows on workspace open without creating an edit or changing row contents', () => {
  const prior = record(table.content[0])
  const recent = engine.tx.getRecentTransactions(1)[0].id
  engine.db.run("DELETE FROM blocks_fts WHERE block_id IN (SELECT id FROM blocks WHERE type = 'table_row')")
  engine.db.run("DELETE FROM kv_state WHERE key = 'simple_table_search_version'")
  expect(engine.search('章节名')).toEqual([])
  engine.close()
  engine = new TopiaEngine({ workspaceDir: dir })
  expect(engine.search('章节名')).toMatchObject([{ blockId: prior.id }])
  expect(record(prior.id)).toEqual(prior)
  expect(engine.tx.getRecentTransactions(1)[0].id).toBe(recent)
  engine.close()
  engine = new TopiaEngine({ workspaceDir: dir })
  expect(engine.search('章节名')).toMatchObject([{ blockId: prior.id }])
})
