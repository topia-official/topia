// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { BlockRecord, BlockSubtree, BlockType, RichText } from '@topia/core/shared'
import { readRichClipboard } from './clipboard.js'
import { canCutSelectedBlocksLosslessly, writeSelectedBlockClipboard } from './selected-block-clipboard.js'

function block(id: string, type: BlockType, parent = 'root', content: string[] = []): BlockRecord {
  return { id, type, parent_id: parent, parent_table: 'block', content, properties: { title: [[id]] },
    format: {}, alive: true, version: 1, created_time: 0, last_edited_time: 0 }
}

function tree(...records: BlockRecord[]): BlockSubtree {
  const root = block('root', 'page', 'space', records.filter(b => b.parent_id === 'root').map(b => b.id))
  return { root, blocks: Object.fromEntries([root, ...records].map(b => [b.id, b])) }
}

function transfer() {
  const fields = new Map<string, string>()
  return { getData: (k: string) => fields.get(k) ?? '', setData: (k: string, v: string) => fields.set(k, v) } as DataTransfer
}
const stored = () => undefined

describe('selected whole blocks', () => {
  it('includes collapsed children once in document order, with live marks, empty titles and checkbox state', () => {
    const toggle = block('fold', 'toggle', 'root', ['list'])
    toggle.format.toggle_collapsed = true
    const task = block('task', 'to_do', 'list')
    task.properties.checked = [['Yes']]
    const subtree = tree(toggle, block('list', 'numbered_list', 'fold', ['task']), task, block('end', 'header'))
    const ids = new Set(['end', 'task', 'fold'])
    const live = (id: string): RichText | undefined => id === 'list' ? [] : id === 'task' ? [['新', [['b']]]] : undefined
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, ids, subtree, live)).toBe(true)
    expect(data.getData('text/plain')).toBe('fold\n  1. \n     - [x] 新\n# end')
    expect(readRichClipboard(data)).toEqual([
      { type: 'toggle', title: [['fold']], format: { toggle_collapsed: true } }, { type: 'numbered_list', title: [], depth: 1 },
      { type: 'to_do', title: [['新', [['b']]]], checked: true, depth: 2 }, { type: 'header', title: [['end']] }
    ])
    expect(canCutSelectedBlocksLosslessly(ids, subtree, live)).toBe(true)
  })

  it('writes Markdown markers for whole blocks and retains the original titles in HTML', () => {
    const subtree = tree(block('one', 'header'), block('two', 'sub_header'), block('three', 'sub_sub_header'), block('four', 'heading_4'),
      block('item', 'bulleted_list', 'root', ['task']), block('task', 'to_do', 'item', ['body']),
      block('body', 'text', 'task'), block('citation', 'quote'), block('rule', 'divider'))
    subtree.blocks.body.properties.title = [['first\nsecond']]
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, new Set(subtree.root.content), subtree, stored)).toBe(true)
    expect(data.getData('text/plain')).toBe('# one\n## two\n### three\n#### four\n- item\n  - [ ] task\n    first\n    second\n> citation\n---')
    expect(readRichClipboard(data)?.map(p => p.title)).toEqual([
      [['one']], [['two']], [['three']], [['four']], [['item']], [['task']], [['first\nsecond']], [['citation']], [['rule']]
    ])
  })

  it('copies numbered list levels, continues across details and preserves a manual style change', () => {
    const first = block('计划', 'numbered_list', 'root', ['准备'])
    const second = block('执行', 'numbered_list')
    const alpha = block('准备', 'numbered_list', first.id, ['准备细节'])
    const roman = block('准备细节', 'numbered_list', alpha.id, ['备注'])
    const deepest = block('备注', 'numbered_list', roman.id)
    const manual = block('手动字母编号', 'numbered_list')
    manual.format.list_format = 'letters'
    const subtree = tree(first, alpha, roman, deepest, block('补充', 'bulleted_list'), second, manual)
    const ids = new Set(subtree.root.content)
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, ids, subtree, stored)).toBe(true)
    expect(data.getData('text/plain')).toBe('1. 计划\n   1. 准备\n      1. 准备细节\n         1. 备注\n- 补充\n2. 执行\n1. 手动字母编号')
    const template = document.createElement('template')
    template.innerHTML = data.getData('text/html')
    expect([...template.content.querySelectorAll('ol')].map(list => [list.type, list.start]))
      .toEqual([['', 1], ['a', 1], ['i', 1], ['', 1], ['', 2], ['a', 1]])
    expect(readRichClipboard(data)?.map(block => [block.depth ?? 0, block.format?.list_format]))
      .toEqual([[0, undefined], [1, undefined], [2, undefined], [3, undefined], [0, undefined], [0, undefined], [0, 'letters']])
    expect(canCutSelectedBlocksLosslessly(ids, subtree, stored)).toBe(true)
  })

  it('round-trips block color on a single text paragraph without adding inline marks', () => {
    const text = block('text', 'text')
    text.format.block_color = 'purple_background'
    const subtree = tree(text)
    const ids = new Set([text.id])
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, ids, subtree, stored)).toBe(true)
    expect(readRichClipboard(data)).toEqual([{ type: 'text', title: [['text']], format: text.format }])
    expect(canCutSelectedBlocksLosslessly(ids, subtree, stored)).toBe(true)
  })

  it('keeps explicit expanded state, nested callout emoji and text color independent', () => {
    const toggle = block('heading', 'toggle_header_2', 'root', ['note'])
    toggle.format = { toggle_collapsed: false, block_color: 'blue' }
    const note = block('note', 'callout', 'heading')
    note.properties.title = [['note', [['h', 'red']]]]
    note.format = { page_icon: '👩🏽‍💻', block_color: 'yellow_background' }
    const subtree = tree(toggle, note)
    const ids = new Set([toggle.id])
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, ids, subtree, stored)).toBe(true)
    expect(readRichClipboard(data)).toEqual([
      { type: toggle.type, title: [['heading']], format: toggle.format },
      { type: 'callout', title: note.properties.title, format: note.format, depth: 1 }
    ])
    expect(data.getData('text/plain')).toBe('## heading\n  note')
    expect(canCutSelectedBlocksLosslessly(ids, subtree, stored)).toBe(true)
    note.format.custom_size = 10
    expect(canCutSelectedBlocksLosslessly(ids, subtree, stored)).toBe(false)
  })

  it.each(['https://example.org/pic.png', 'topia-asset://private', '💡💡', 'img', '<svg/>'])(
    'drops an unsupported icon on copy and prevents cut (%s)', icon => {
      const note = block('note', 'callout')
      note.format = { block_color: 'green', page_icon: icon }
      const ids = new Set([note.id])
      const subtree = tree(note)
      const data = transfer()
      expect(writeSelectedBlockClipboard(data, ids, subtree, stored)).toBe(true)
      expect(readRichClipboard(data)).toEqual([{ type: 'callout', title: [['note']], format: { block_color: 'green' } }])
      expect(data.getData('text/html')).not.toContain(icon)
      expect(canCutSelectedBlocksLosslessly(ids, subtree, stored)).toBe(false)
    })

  it('discards invalid HTML format values and fields on inapplicable block types', () => {
    const data = transfer()
    data.setData('text/html',
      '<p data-ln-block-color="constructor" data-ln-page-icon="💡" data-ln-toggle-collapsed="true">a</p>' +
      '<h4 data-ln-type="toggle_header_4" data-ln-toggle-collapsed="yes">b</h4>' +
      '<aside data-ln-type="callout" data-ln-page-icon="https://invalid/icon" data-ln-source="private" data-ln-block-color="red">c</aside>')
    expect(readRichClipboard(data)).toEqual([
      { type: 'text', title: [['a']] }, { type: 'toggle_header_4', title: [['b']] },
      { type: 'callout', title: [['c']], format: { block_color: 'red' } }
    ])
  })

  it('flattens columns in order and copies only display text for opaque blocks', () => {
    const subtree = tree(block('columns', 'column_list', 'root', ['a', 'b']),
      block('a', 'column', 'columns', ['page', 'file']), block('page', 'page', 'a', ['hidden']),
      block('hidden', 'text', 'page'), block('file', 'file', 'a'),
      block('b', 'column', 'columns', ['db', 'ref']), block('db', 'collection_view', 'b', ['row']),
      block('row', 'page', 'db'), block('ref', 'synced_reference', 'b', ['mirror']), block('mirror', 'text', 'ref'))
    subtree.blocks.file.properties = { caption: [['<photo>']], source: [['topia-asset://private']] }
    subtree.blocks.ref.format.synced_source_id = 'hidden'
    const live = vi.fn(stored)
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, new Set(['columns', 'hidden', 'mirror']), subtree, live)).toBe(true)
    expect(data.getData('text/plain')).toBe('page\n<photo>\ndb\nref')
    expect(data.getData('text/html')).not.toMatch(/private|<photo>|hidden|mirror/)
    expect(canCutSelectedBlocksLosslessly(new Set(['columns']), subtree, live)).toBe(false)
    expect(canCutSelectedBlocksLosslessly(new Set(['file']), subtree, live)).toBe(false)
    expect(writeSelectedBlockClipboard(data, new Set(['hidden', 'row', 'mirror']), subtree, live)).toBe(false)
  })

  it('copies table cells in column order, including legacy values', () => {
    const table = block('table', 'table', 'root', ['row'])
    table.format.table_block_column_order = ['new', 'col_1']
    const row = block('row', 'table_row', 'table')
    row.properties = { new: [['second']], cells: ['first'] }
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, new Set(['table']), tree(table, row), stored)).toBe(true)
    expect(data.getData('text/plain')).toBe('second\tfirst')
    expect(readRichClipboard(data)).toMatchObject([{ type: 'table', table: { rows: [[{ value: [['second']] }, { value: [['first']] }]] } }])
  })

  it('carries structured tables inside mixed selections and reads altered HTML without using stale metadata', () => {
    const table = block('table', 'table', 'root', ['row'])
    table.properties = {}
    table.format = { table_block_column_order: ['left', 'right'], table_block_header_row: true, table_block_column_widths: { right: 210 } }
    const row = block('row', 'table_row', 'table')
    row.properties = { left: [['折行\n文本', [['b']]]], right: [['右格']] }
    const paragraph = block('intro', 'text')
    const source = tree(paragraph, table, row)
    const ids = new Set(['intro', 'table'])
    const data = transfer()
    expect(writeSelectedBlockClipboard(data, ids, source, stored)).toBe(true)
    expect(data.getData('text/plain')).toBe('intro\n"折行\n文本"\t右格')
    expect(canCutSelectedBlocksLosslessly(ids, source, stored)).toBe(true)
    expect(readRichClipboard(data)).toMatchObject([{ type: 'text' }, { type: 'table', table: {
      headerRow: true, columns: [{}, { width: 210 }], rows: [[{ value: [['折行\n文本', [['b']]]] }, { value: [['右格']] }]]
    } }])
    const html = data.getData('text/html').replace('>右格<', '>外部修改<')
    data.setData('text/html', html)
    expect(readRichClipboard(data)).toMatchObject([{ type: 'text' }, { type: 'table', table: {
      columns: [{}, {}], rows: [[{ value: [['折行\n文本', [['b']]]] }, { value: [['外部修改']] }]]
    } }])
    row.properties.dormant = [['不能无损剪切']]
    expect(canCutSelectedBlocksLosslessly(ids, source, stored)).toBe(false)
  })

  it('refuses destructive cuts for partial snapshots, extra properties, unsupported types or marks', () => {
    const parent = block('parent', 'text', 'root', ['child'])
    const child = block('child', 'text', 'parent')
    const subtree = tree(parent, child)
    const ids = new Set(['parent'])
    const safe = () => canCutSelectedBlocksLosslessly(ids, subtree, stored)
    expect(safe()).toBe(true)
    expect(canCutSelectedBlocksLosslessly(new Set(['parent', 'stale']), subtree, stored)).toBe(false)
    expect(canCutSelectedBlocksLosslessly(ids, subtree, () => [['edited', [['p', 'page-id']]]])).toBe(false)
    child.properties.description = [['extra']]
    expect(safe()).toBe(false)
    delete child.properties.description
    child.type = 'code'
    expect(safe()).toBe(false)
    child.type = 'text'
    child.properties.title = [['relative', [['a', '/private']]]]
    expect(safe()).toBe(false)
    expect(canCutSelectedBlocksLosslessly(ids, subtree, () => [['relative']])).toBe(false)
    child.properties.title = []
    parent.content.push('missing')
    expect(safe()).toBe(false)
    parent.content.pop()
    child.content.push('parent')
    expect(safe()).toBe(false)
  })

  it('leaves the clipboard alone when no selected row is reachable', () => {
    const subtree = tree()
    const data = transfer()
    data.setData('text/plain', 'existing')
    for (const ids of [new Set<string>(), new Set(['root', 'absent'])]) {
      expect(writeSelectedBlockClipboard(data, ids, subtree, stored)).toBe(false)
      expect(canCutSelectedBlocksLosslessly(ids, subtree, stored)).toBe(false)
    }
    expect(data.getData('text/plain')).toBe('existing')
  })
})
