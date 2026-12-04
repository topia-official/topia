import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine, richTextToPlainText, type ClipboardParagraph } from '../index.js'
import { isValidClipboardParagraphFormat, type ClipboardParagraph as SharedParagraph } from '../shared.js'

describe('structured paragraph paste', () => {
  let dir: string, page: string, engine: TopiaEngine
  const block = (id: string) => engine.getBlock(id)!
  const create = (title: string, parentId = page) => engine.createBlock({ parentId, type: 'text', title })
  const para = (type: SharedParagraph['type'], text: string, depth = 0): ClipboardParagraph =>
    ({ type, title: [[text]], depth })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ln-rich-paste-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' }).id
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('replaces an empty paragraph with a real table and undoes the whole paste in one step', () => {
    const target = create('')
    const table: ClipboardParagraph = { type: 'table', title: [], table: {
      columns: [{ width: 200 }, { alignment: 'right' }], headerRow: true, headerColumn: false, fitWidth: true,
      rows: [[{ value: [['计划', [['b']]]] }, { value: [] }],
        [{ value: [['旧的覆盖值']] }, { value: [['细节', [['a', 'https://example.org']]]], colors: { background: 'green' } }]],
      merges: [{ top: 0, bottom: 1, left: 0, right: 0 }]
    } }
    const before = engine.getRecentTransactions(1)[0].id
    const tail = engine.replaceTextRange([target.id], 0, 0, [table])
    const grid = block(target.id)
    expect(grid.type).toBe('table')
    expect(grid.format).toMatchObject({ table_block_header_row: true, table_block_fit_to_page: true,
      table_block_column_widths: { col_1: 200 }, table_block_column_alignments: { col_2: 'right' },
      table_block_cell_merges: [{ rowIds: grid.content, columnIds: ['col_1'] }] })
    expect(block(grid.content[1])).toMatchObject({ parent_id: grid.id, properties: { col_1: [['旧的覆盖值']],
      col_2: [['细节', [['a', 'https://example.org']]]] }, format: { table_row_cell_colors: { col_2: { background: 'green' } } } })
    expect(block(page).content).toEqual([grid.id, tail.id])
    expect(tail.type).toBe('text')
    expect(engine.search('细节')).toMatchObject([{ blockId: grid.content[1] }])
    expect(engine.search('旧的覆盖值')).toEqual([])
    expect(engine.getRecentTransactions(2)[1].id).toBe(before)
    engine.undo()
    expect(block(page).content).toEqual([target.id])
    expect(block(target.id)).toEqual(expect.objectContaining({ type: 'text', content: [] }))
    expect(engine.search('细节')).toEqual([])
  })

  it('rejects invalid table clipboard data before touching the destination', () => {
    const target = create('目标')
    const table: ClipboardParagraph = { type: 'table', title: [], table: {
      columns: [{}], rows: [[{ value: [['不安全', [['a', 'javascript:alert(1)']]]] }]],
      headerRow: false, headerColumn: false, fitWidth: false, merges: []
    } }
    expect(() => engine.replaceTextRange([target.id], 0, 2, [table])).toThrow(/clipboard table/)
    table.table!.rows[0][0] = { value: [] }
    table.table!.merges = [{ top: 0, left: 0, bottom: 100, right: 100 }]
    expect(() => engine.replaceTextRange([target.id], 0, 2, [table])).toThrow(/clipboard table/)
    expect(block(target.id)).toEqual(target)
  })

  it.each([
    { left: '甲🦊', right: '乙', inserted: '' },
    { left: '', right: '乙', inserted: '写' },
    { left: '甲', right: '', inserted: '' },
    { left: '', right: '', inserted: '' },
  ])('replaces only the paragraph break between "$left" and "$right"', ({ left, right, inserted }) => {
    const list = create('list')
    const a = engine.createBlock({ parentId: list.id, type: 'to_do',
      properties: { checked: [['Yes']], title: left ? [[left, [['b']]]] : [] } })
    const b = engine.createBlock({ parentId: list.id, type: 'numbered_list',
      properties: { title: right ? [[right, [['i']]]] : [] } })
    const child = create('nested', b.id)
    const next = create('next', list.id)
    const prior = engine.getRecentTransactions(1)[0].id
    const observer = new TopiaEngine({ workspaceDir: dir })
    try {
      // Both keyboard directions normalize to these document-order UTF-16 offsets.
      const tail = engine.replaceTextRange([a.id, b.id], left.length, 0, inserted)
      const title = [...a.properties.title!, ...(inserted ? [[inserted]] : []), ...b.properties.title!]
      const merged = () => {
        expect(observer.getBlock(list.id)?.content).toEqual([a.id, next.id])
        expect(observer.getBlock(a.id)).toMatchObject({ type: 'to_do', properties: { title, checked: [['Yes']] }, content: [child.id] })
        expect(observer.getBlock(b.id)?.alive).toBe(false)
        expect(observer.getBlock(child.id)?.parent_id).toBe(a.id)
      }
      merged()
      expect(tail.id).toBe(a.id)
      expect(richTextToPlainText(tail.properties.title).length - right.length).toBe(left.length + inserted.length)
      expect(engine.getRecentTransactions(2)[1].id).toBe(prior)
      engine.undo()
      expect(observer.getBlock(list.id)?.content).toEqual([a.id, b.id, next.id])
      expect(observer.getBlock(a.id)?.properties).toEqual(a.properties)
      expect(observer.getBlock(b.id)).toMatchObject({ alive: true, properties: b.properties, content: [child.id] })
      expect(observer.getBlock(child.id)?.parent_id).toBe(b.id)
      engine.redo()
      merged()
    } finally { observer.close() }
  })

  it('promotes children at the consumed list item’s position on a parent-to-child separator cut', () => {
    const a = engine.createBlock({ parentId: page, type: 'bulleted_list', title: '父' })
    const b = engine.createBlock({ parentId: a.id, type: 'numbered_list', title: '子' })
    const first = create('one', b.id), second = create('two', b.id), deep = create('deep', first.id)
    const sibling = create('after B', a.id)
    const verify = () => {
      expect(block(a.id).content).toEqual([first.id, second.id, sibling.id])
      expect([first, second, sibling].map(item => block(item.id).parent_id)).toEqual([a.id, a.id, a.id])
      expect(block(first.id).content).toEqual([deep.id])
      expect(block(deep.id).parent_id).toBe(first.id)
    }
    const tail = engine.replaceTextRange([a.id, b.id], 1, 0, '')
    expect(tail.id).toBe(a.id)
    expect(richTextToPlainText(tail.properties.title)).toBe('父子')
    verify()
    engine.undo()
    expect(block(a.id).content).toEqual([b.id, sibling.id])
    expect(block(b.id).content).toEqual([first.id, second.id])
    engine.redo()
    verify()
  })

  it('keeps the left endpoint nested when a separator leads out of a list', () => {
    const list = engine.createBlock({ parentId: page, type: 'numbered_list', title: 'list' })
    const a = create('末', list.id), b = create('段'), child = create('child', b.id), following = create('next')
    const tail = engine.replaceTextRange([a.id, b.id], 1, 0, [para('text', '新')])
    expect(tail.id).toBe(a.id)
    expect(tail.parent_id).toBe(list.id)
    expect(richTextToPlainText(tail.properties.title)).toBe('末新段')
    expect(block(list.id).content).toEqual([a.id])
    expect(block(page).content).toEqual([list.id, following.id])
    expect(tail.content).toEqual([child.id])
    expect(block(child.id).parent_id).toBe(a.id)
    engine.undo()
    expect(block(page).content).toEqual([list.id, b.id, following.id])
    expect(block(a.id).content).toEqual([])
    expect(block(child.id).parent_id).toBe(b.id)
    engine.redo()
    expect(block(a.id).content).toEqual([child.id])
    expect(block(child.id).parent_id).toBe(a.id)
  })

  it('pastes structure over only a separator, keeping both marked endpoints and moving children with the suffix', () => {
    const a = engine.createBlock({ parentId: page, type: 'header', properties: { title: [['A', [['b']]]] } })
    const b = engine.createBlock({ parentId: page, type: 'quote', properties: { title: [['🦊B', [['i']]]] } })
    const child = create('child', b.id), after = create('after')
    const tail = engine.replaceTextRange([a.id, b.id], 1, 0, [
      para('bulleted_list', 'list'), { type: 'to_do', title: [['新', [['c']]]], checked: true, depth: 1 }
    ])
    const root = block(page).content[1]
    const verify = () => {
      expect(block(page).content).toEqual([a.id, root, after.id])
      expect(block(a.id)).toMatchObject({ type: a.type, properties: a.properties })
      expect(block(root)).toMatchObject({ type: 'bulleted_list', parent_id: page, content: [tail.id] })
      expect(block(tail.id)).toMatchObject({ type: 'to_do', parent_id: root, content: [child.id],
        properties: { title: [['新', [['c']]], ['🦊B', [['i']]]], checked: [['Yes']] } })
      expect(block(child.id).parent_id).toBe(tail.id)
    }
    verify()
    engine.undo()
    expect(block(page).content).toEqual([a.id, b.id, after.id])
    expect(block(b.id)).toMatchObject({ properties: b.properties, content: [child.id], alive: true })
    expect(block(child.id).parent_id).toBe(b.id)
    engine.redo()
    verify()
  })

  it('rejects cuts through a UTF-16 surrogate pair before any block or history write', () => {
    const first = create('甲🌙')
    const last = create('🌙乙')
    const before = engine.getRecentTransactions(1)[0].id
    for (const [from, to] of [[2, 2], [1, 1]]) {
      expect(() => engine.replaceTextRange([first.id, last.id], from, to, '')).toThrow()
    }
    expect(block(first.id).properties.title).toEqual([['甲🌙']])
    expect(block(last.id).alive).toBe(true)
    expect(engine.getRecentTransactions(1)[0].id).toBe(before)
  })

  it('retains marked endpoints and nests the returned caret block before the next sibling', () => {
    const first = engine.createBlock({ parentId: page, type: 'quote', properties: { title: [['甲原', [['b']]]] } })
    const last = engine.createBlock({ parentId: page, type: 'text', properties: { title: [['删🦊尾', [['i']]]] } })
    const next = create('next')
    const payload: ClipboardParagraph[] = [
      para('header', '标题'), para('bulleted_list', '一级'), para('numbered_list', '二级', 1),
      { ...para('to_do', '三级', 2), checked: true }, para('to_do', '同级', 1),
      para('bulleted_list', '第二项'), { type: 'quote', title: [['原样 / ### ', [['a', 'https://example.org']]],
        ['字', [['h', 'red'], ['_']]]], depth: 1 }
    ]
    const prior = engine.getRecentTransactions(1)[0].id
    const tail = engine.replaceTextRange([first.id, last.id], 1, 1, payload)
    const roots = block(page).content
    expect(roots.map(id => block(id).type)).toEqual(['quote', 'header', 'bulleted_list', 'bulleted_list', 'text'])
    expect(roots[0]).toBe(first.id)
    expect(roots.at(-1)).toBe(next.id)
    expect(block(first.id).properties.title).toEqual([['甲', [['b']]]])
    const [second, peer] = block(roots[2]).content.map(block)
    expect([second.parent_id, peer.parent_id]).toEqual([roots[2], roots[2]])
    expect(block(second.content[0])).toMatchObject({ type: 'to_do', parent_id: second.id, properties: { checked: [['Yes']] } })
    expect(peer.properties.checked).toEqual([['No']])
    expect(block(roots[3]).content).toEqual([tail.id])
    expect(tail.parent_id).toBe(roots[3])
    expect(tail.properties.title).toEqual([...payload.at(-1)!.title, ['🦊尾', [['i']]]])
    expect(richTextToPlainText(tail.properties.title).length - '🦊尾'.length).toBe('原样 / ### 字'.length)
    expect(engine.getRecentTransactions(2)[1].id).toBe(prior)
    engine.undo()
    expect(block(page).content).toEqual([first.id, last.id, next.id])
    expect(block(first.id).properties).toEqual(first.properties)
    expect(block(last.id).properties).toEqual(last.properties)
    expect(engine.getBlock(tail.id)).toBeUndefined()
    engine.redo()
    expect(block(page).content).toEqual(roots)
    expect(block(tail.id).properties.title).toEqual(tail.properties.title)
  })

  it('orders pasted children before existing children and opens their retained toggle parent', () => {
    const parent = engine.createBlock({ parentId: page, type: 'toggle', format: { toggle_collapsed: true } })
    const existing = create('older', parent.id)
    const tail = engine.replaceTextRange([parent.id], 0, 0, [para('toggle_header_2', 'root'), para('text', 'child', 1)])
    expect(block(parent.id)).toMatchObject({ type: 'toggle_header_2', content: [tail.id, existing.id],
      format: { toggle_collapsed: false } })
    expect(tail.parent_id).toBe(parent.id)
    engine.undo()
    expect(block(parent.id)).toMatchObject({ type: 'toggle', content: [existing.id], format: { toggle_collapsed: true } })
  })

  it('pastes styled toggles and callouts as a single undoable tree', () => {
    const dest = engine.createBlock({ parentId: page, type: 'text', format: { block_color: 'red', block_width: 300 } })
    const prior = engine.getRecentTransactions(1)[0].id
    const rootFormat = { block_color: 'purple_background', toggle_collapsed: true }
    const calloutFormat = { block_color: 'orange', page_icon: '👩🏽‍💻' }
    const tail = engine.replaceTextRange([dest.id], 0, 0, [
      { ...para('toggle_header_1', 'Parent'), format: rootFormat },
      { ...para('callout', 'Child', 1), format: calloutFormat },
      { ...para('toggle', 'Grandchild', 2), format: { toggle_collapsed: false } }
    ])
    const [child] = block(dest.id).content
    const checkTree = () => {
      expect(block(dest.id)).toMatchObject({ type: 'toggle_header_1', content: [child] })
      expect(block(dest.id).format).toEqual({ ...rootFormat, block_width: 300 })
      expect(block(child)).toMatchObject({ type: 'callout', parent_id: dest.id, content: [tail.id], format: calloutFormat })
      expect(block(tail.id)).toMatchObject({ type: 'toggle', parent_id: child, format: { toggle_collapsed: false } })
    }
    checkTree()
    expect(engine.getRecentTransactions(2)[1].id).toBe(prior)
    engine.undo()
    expect(block(dest.id)).toMatchObject({ type: dest.type, format: dest.format, properties: dest.properties, content: [] })
    expect(engine.getBlock(child)).toBeUndefined()
    expect(engine.getBlock(tail.id)).toBeUndefined()
    engine.redo()
    checkTree()
  })

  it('keeps destination styles when clipboard text merges into an existing paragraph', () => {
    const format = { page_icon: '💡', block_color: 'blue_background' }
    const dest = engine.createBlock({ parentId: page, type: 'callout', title: 'before', format })
    const tail = engine.replaceTextRange([dest.id], 1, 5, [{ ...para('text', 'X'), format: { block_color: 'red' } }])
    expect(tail).toMatchObject({ id: dest.id, type: 'callout', format })
    expect(richTextToPlainText(tail.properties.title)).toBe('bXe')
    const atStart = engine.replaceTextRange([dest.id], 0, 0, [
      { ...para('toggle', 'prefix'), format: { toggle_collapsed: true } }
    ])
    expect(atStart).toMatchObject({ id: dest.id, type: 'callout', format })
    expect(richTextToPlainText(atStart.properties.title)).toBe('prefixbXe')
  })

  it('rejects malformed metadata anywhere in the payload before committing', () => {
    const dest = create('unchanged')
    const prior = engine.getRecentTransactions(1)[0].id
    const invalid: (readonly [SharedParagraph['type'], unknown])[] = [
      ['text', null], ['text', []], ['text', { page_cover: 'x' }], ['text', { block_color: 'chartreuse' }],
      ['text', { block_color: 42 }], ['text', { toggle_collapsed: false }], ['toggle', { toggle_collapsed: 1 }],
      ['toggle_header_2', { page_icon: '💡' }], ['callout', { page_icon: '' }], ['callout', { page_icon: '💡💡' }],
      ...['https://example.org/icon.png', '//example.org', 'data:image/png,abc', 'javascript:alert(1)']
        .map(icon => ['callout', { page_icon: icon }] as const)
    ]
    for (const [type, format] of invalid) {
      expect(isValidClipboardParagraphFormat(type, format)).toBe(false)
      const payload = [para('text', 'valid'), { ...para(type, 'invalid'), format }]
      expect(() => engine.replaceTextRange([dest.id], 0, 0, payload as ClipboardParagraph[])).toThrow(/format/)
    }
    expect(block(dest.id)).toEqual(dest)
    expect(block(page).content).toEqual([dest.id])
    expect(engine.getRecentTransactions(1)[0].id).toBe(prior)
  })

  it('uses literal runs for structured text and preserves the first block when cutting through its descendants', () => {
    const parent = engine.createBlock({ parentId: page, type: 'bulleted_list', title: '开头' })
    const child = create('旧', parent.id)
    const grandchild = create('保留', child.id)
    const tail = engine.replaceTextRange([parent.id, child.id], 1, 1, [{ type: 'text', title: [['# 字', [['c']]]] }])
    expect(tail.id).toBe(parent.id)
    expect(tail.properties.title).toEqual([['开'], ['# 字', [['c']]]])
    expect(tail.content).toEqual([grandchild.id])
    expect(block(grandchild.id).parent_id).toBe(tail.id)
    engine.undo()
    const cut = engine.replaceTextRange([parent.id, child.id], 1, 1, '')
    expect(cut.id).toBe(parent.id)
    expect(cut.content).toEqual([grandchild.id])
  })

  it('moves unselected forests out of all removed blocks in their original document order', () => {
    const first = create('first'), middle = create('middle')
    const a = create('A', middle.id), selectedChild = create('selected', middle.id)
    const b = create('B', selectedChild.id), c = create('C', middle.id), last = create('last')
    const d = create('D', last.id), deep = create('deep', b.id)
    const tail = engine.replaceTextRange([first.id, middle.id, selectedChild.id, last.id], 1, 1, [para('text', 'X'), para('quote', 'Y')])
    expect(tail.content).toEqual([a.id, b.id, c.id, d.id])
    for (const id of tail.content) expect(block(id).parent_id).toBe(tail.id)
    expect(block(b.id).content).toEqual([deep.id])
    expect(engine.search('deep').some(hit => hit.blockId === deep.id)).toBe(true)
    engine.undo()
    expect(block(middle.id).content).toEqual([a.id, selectedChild.id, c.id])
    expect(block(selectedChild.id).content).toEqual([b.id])
    expect(block(last.id).content).toEqual([d.id])
    engine.redo()
    expect(block(tail.id).content).toEqual(tail.content)
  })

  it('rejects malformed clipboard data without writes or a history entry', () => {
    const dest = create('untouched')
    const invalid: unknown[] = [[], null, {}, [{ type: 'page', title: [] }], [{ type: 'text', title: [], id: page }],
      [para('text', 'X', 1)], [para('text', 'X'), para('text', 'Y', 2)], [para('text', '', -1)], [para('text', '', 0.5)],
      [{ ...para('text', ''), checked: true }], [{ ...para('to_do', ''), checked: 'Yes' }],
      [{ type: 'text', title: [[12]] }], [{ type: 'text', title: [['X', [['unknown']]]] }],
      [{ type: 'text', title: [['X', [['b', { alive: false }]]]] }],
      [{ type: 'text', title: [['X', [['a', 'javascript:alert(1)']]]] }],
      [{ type: 'text', title: [['X', [['d', { type: 'date', start_date: '2025-03-01', format: {} }]]]] }]]
    const before = engine.getRecentTransactions(1)[0].id
    for (const data of invalid) expect(() => engine.replaceTextRange([dest.id], 0, 1, data as ClipboardParagraph[])).toThrow()
    expect(engine.getRecentTransactions(1)[0].id).toBe(before)
    expect(block(dest.id)).toEqual(dest)
  })

  it('detects stale order, trashed ancestors and different page owners before editing', () => {
    const first = create('first'), last = create('last')
    const other = engine.createPage({ parentId: page, parentTable: 'block' })
    const nested = create('nested', other.id)
    const input = [para('header', 'new')]
    expect(() => engine.replaceTextRange([last.id, first.id], 1, 1, input)).toThrow(/order/)
    expect(() => engine.replaceTextRange([first.id, nested.id], 1, 1, input)).toThrow(/pages/)
    engine.trashBlock(other.id)
    expect(() => engine.replaceTextRange([nested.id], 1, 1, input)).toThrow()
    expect(block(first.id).properties).toEqual(first.properties)
  })

  it('stores one parent content edit for a wide paste and rolls back if a write fails', () => {
    const first = create('old')
    const payload = Array.from({ length: 200 }, (_, i) => para('text', String(i)))
    const before = engine.getRecentTransactions(1)[0].id
    engine.db.exec(`CREATE TEMP TRIGGER fail_paste BEFORE INSERT ON blocks
      WHEN json_extract(NEW.properties, '$.title[0][0]') = '150'
      BEGIN SELECT RAISE(ABORT, 'paste failed'); END`)
    expect(() => engine.replaceTextRange([first.id], 0, 3, payload)).toThrow(/paste failed/)
    expect(block(first.id)).toEqual(first)
    expect(block(page).content).toEqual([first.id])
    expect(engine.getRecentTransactions(1)[0].id).toBe(before)
    engine.db.exec('DROP TRIGGER fail_paste')
    const tail = engine.replaceTextRange([first.id], 0, 3, payload)
    expect(block(page).content.at(-1)).toBe(tail.id)
    const edits = engine.getRecentTransactions(1)[0].operations.filter(op => op.id === page)
    expect(edits).toHaveLength(1)
    expect(block(page).content).toHaveLength(200)
  })
})
