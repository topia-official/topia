import { afterEach, beforeEach, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TopiaEngine } from '../engine/workspace-service.js'
import { simpleTableCell, simpleTableCellColors, simpleTableGrid } from '../engine/simple-table-grid.js'
import { richTextToPlainText } from '../types/block.js'
import { exportPageToMarkdown, exportWorkspaceToDirectory } from './markdown-exporter.js'
import { importWorkspaceDirectory } from './workspace-importer.js'

let dir: string
let source: string
let engine: TopiaEngine

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'topia-markdown-tables-'))
  source = join(dir, 'source')
  mkdirSync(source)
  engine = new TopiaEngine({ workspaceDir: join(dir, 'workspace') })
})

afterEach(() => {
  engine.close()
  rmSync(dir, { recursive: true, force: true })
})

function pageContent(title: string, workspace = engine) {
  const id = workspace.getPageTree().find(page => page.title === title)!.id
  return workspace.getBlock(id)!.content.map(blockId => workspace.getBlock(blockId)!)
}

it('imports actual GFM cells, alignment, inline links, and tables nested in list items', () => {
  writeFileSync(join(source, 'Referenced.md'), '# Referenced\n\n目标页面')
  writeFileSync(join(source, 'Notes.md'), [
    '# Notes', '', '导语', '| 名称 | 说明 | 数值 |', '| :--- | :---: | ---: |',
    '| **重点** | `a\\|b` &amp; 字符<br />第二行 | 1**°** / 1% |',
    '| [目标](Referenced.md) | 仅两列 |', '## 下一节', '',
    '- 嵌套段落', '    | 单列 |', '    | ------- |', '    | 可编辑 |', '',
    '坏表 | 列数', '| --- |', '',
    '```md', '| 示例 |', '| --- |', '| 内容 |', '```'
  ].join('\n'))
  const before = engine.getSpaces()[0].pages
  const report = importWorkspaceDirectory(engine, source)
  expect(report).toMatchObject({ pagesImported: 2, databasesImported: 0, warnings: [] })
  const blocks = pageContent('Notes')
  expect(blocks.map(b => b.type)).toEqual(['text', 'table', 'sub_header', 'bulleted_list', 'text', 'code'])
  const table = blocks[1]
  expect(table.format).toMatchObject({ table_block_header_row: true, table_block_column_order: ['col_1', 'col_2', 'col_3'],
    table_block_column_alignments: { col_1: 'left', col_2: 'center', col_3: 'right' } })
  const rows = table.content.map(id => engine.getBlock(id)!)
  expect(rows).toHaveLength(3)
  expect(rows.every(row => row.type === 'table_row' && row.parent_id === table.id)).toBe(true)
  expect(simpleTableCell(rows[1], 'col_1')).toEqual([['重点', [['b']]]])
  expect(simpleTableCell(rows[1], 'col_3')).toEqual([['1'], ['°', [['b']]], [' / 1%']])
  expect(simpleTableCell(rows[1], 'col_2')[0]).toEqual(['a|b', [['c']]])
  expect(richTextToPlainText(simpleTableCell(rows[1], 'col_2'))).toBe('a|b & 字符\n第二行')
  const target = engine.getPageTree().find(page => page.title === 'Referenced')!.id
  expect(simpleTableCell(rows[2], 'col_1')).toEqual([['目标', [['p', target]]]])
  expect(simpleTableCell(rows[2], 'col_3')).toEqual([])
  const nested = engine.getBlock(blocks[3].content[0])!
  expect(nested.type).toBe('table')
  expect(engine.getBlock(nested.content[1])!.properties.col_1).toEqual([['可编辑']])
  expect(exportPageToMarkdown(engine, engine.getPageTree().find(page => page.title === 'Notes')!.id)).toContain('| :--- | :---: | ---: |')
  expect(engine.getRecentTransactions(1)[0].author).toBe('import')
  engine.undo()
  expect(engine.getSpaces()[0].pages).toEqual(before)
  engine.redo()
  expect(pageContent('Notes')[1].content).toEqual(table.content)
})

it('round-trips authored layout, column order, formatting, and workspace-relative links', () => {
  const parentId = engine.getSpaces()[0].id
  const page = engine.createPage({ title: 'Layout', parentId, parentTable: 'space' })
  const target = engine.createPage({ title: 'Target', parentId, parentTable: 'space' })
  const table = engine.createSimpleTable({ parentId: page.id })
  const [first, second, last] = table.content
  const text = ' 反斜杠 \\ 和竖线 | 与 & 符号\n第二行 '
  const code = 'a\\|b && <f>\n` c `'
  engine.updateBlockProperties(first, { col_1: [['重点', [['b']]]], col_3: [[text], [code, [['c']]]] })
  engine.updateBlockProperties(last, { col_3: [['内部链接', [['p', target.id]]]], col_2: [['颜色', [['h', 'red']]]] })
  engine.updateBlockFormat(table.id, { table_block_column_order: ['col_3', 'col_1', 'col_2'],
    table_block_header_row: false, table_block_header_column: true, table_block_fit_to_page: true,
    table_block_column_widths: { col_3: 244, col_1: 116 }, table_block_column_alignments: { col_2: 'right' } })
  const merged = engine.editSimpleTable(table.id, { type: 'merge', range: { rowIds: [first, second], columnIds: ['col_1', 'col_2'] } })
  engine.editSimpleTable(table.id, { type: 'colorCells', expectedVersion: merged.version, channel: 'background', color: 'blue',
    range: { rowIds: [last], columnIds: ['col_2'] } })
  const archive = exportWorkspaceToDirectory(engine, join(dir, 'archive'))
  const restored = new TopiaEngine({ workspaceDir: join(dir, 'restored') })
  try {
    expect(importWorkspaceDirectory(restored, archive.outputDir).warnings).toEqual([])
    const result = pageContent('Layout', restored)[0]
    const rows = result.content.map(id => restored.getBlock(id)!)
    expect(rows).toHaveLength(3)
    expect(result.format).toMatchObject({ table_block_header_row: false, table_block_header_column: true, table_block_fit_to_page: true,
      table_block_column_widths: { col_1: 244, col_2: 116 }, table_block_column_alignments: { col_3: 'right' } })
    expect(simpleTableGrid(result, rows).spans).toMatchObject([{ top: 0, left: 1, bottom: 1, right: 2 }])
    expect(result.format.table_block_cell_merges?.[0].rowIds).toEqual(result.content.slice(0, 2))
    expect(result.content).not.toContain(first)
    const restoredText = simpleTableCell(rows[0], 'col_1')
    expect(richTextToPlainText(restoredText)).toBe(text + code)
    expect(restoredText.some(([, marks]) => marks?.some(([kind]) => kind === 'b'))).toBe(false)
    const codeParts = restoredText.filter(([, marks]) => marks?.some(([kind]) => kind === 'c'))
    expect(richTextToPlainText(codeParts)).toBe(code)
    expect(simpleTableCell(rows[0], 'col_2')).toEqual([['重点', [['b']]]])
    const targetId = restored.getPageTree().find(page => page.title === 'Target')!.id
    expect(simpleTableCell(rows[2], 'col_1')).toEqual([['内部链接', [['p', targetId]]]])
    expect(simpleTableCell(rows[2], 'col_3')).toEqual([['颜色', [['h', 'red']]]])
    expect(simpleTableCellColors(rows[2], 'col_3')).toEqual({ background: 'blue' })
  } finally { restored.close() }
})

it('keeps manually edited cells visible, skips invalid metadata, and recognizes older exports', () => {
  writeFileSync(join(source, 'Tables.md'), [
    '<div data-localnotion="table" data-cell-merges="[{&quot;row&quot;:1,&quot;column&quot;:1,&quot;rows&quot;:2,&quot;columns&quot;:2}]"',
    'data-cell-colors="{}">'
  ].join(' ') + '\n\n' + [
    '| | |', '| --- | --- |', '| 原合并 | |', '| | 编辑后仍显示 |', '', '</div>', '',
    '<div data-topia="table" data-header-row="true" data-column-widths="[142,&quot;bad&quot;]">', '',
    '| | |', '| --- | --- |', '| 文本 | &lt;img src=x&gt; |', '', '</div>'
  ].join('\n'))
  importWorkspaceDirectory(engine, source)
  const [old, explicit] = pageContent('Tables')
  expect(old.type).toBe('table')
  expect(old.format.table_block_header_row).toBe(false)
  expect(old.content).toHaveLength(2)
  expect(old.format.table_block_cell_merges).toBeUndefined()
  expect(engine.getBlock(old.content[1])!.properties.col_2).toEqual([['编辑后仍显示']])
  expect(explicit.format.table_block_header_row).toBe(true)
  expect(explicit.format.table_block_column_widths).toEqual({ col_1: 142 })
  expect(engine.getBlock(explicit.content[1])!.properties.col_2).toEqual([['<img src=x>']])
})
