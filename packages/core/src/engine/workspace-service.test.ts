import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AssetStore,
  HEADING_TYPES,
  getDefaultWorkspaceDir,
  getWorkspaceDirOverride,
  TopiaEngine,
  pageLinkTarget,
  exportPageToMarkdown,
  isInlineSubpage,
  richTextToPlainText,
  workspaceLink,
  type RichText,
  type WorkspaceChangeEvent
} from '../index.js'

describe('TopiaEngine & TransactionEngine', () => {
  let tmpDir: string
  let engine: TopiaEngine

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'topia-test-'))
    engine = new TopiaEngine({ workspaceDir: tmpDir })
  })

  afterEach(() => {
    engine.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('finds an existing workspace under the former default and prefers the Topia override', () => {
    const branded = join(tmpDir, '.topia', 'default')
    const previous = join(tmpDir, '.localnotion', 'default')
    expect(getDefaultWorkspaceDir(tmpDir)).toBe(branded)
    const legacy = new TopiaEngine({ workspaceDir: previous })
    try {
      expect(getDefaultWorkspaceDir(tmpDir)).toBe(previous)
      expect(getWorkspaceDirOverride({ LOCALNOTION_WORKSPACE_DIR: previous })).toBe(previous)
      expect(getWorkspaceDirOverride({
        LOCALNOTION_WORKSPACE_DIR: previous, TOPIA_WORKSPACE_DIR: branded
      })).toBe(branded)
      expect(legacy.getPageTree()[0].title).toContain('Topia')
    } finally {
      legacy.close()
    }
  })

  it('renames a workspace without moving its pages and supports undo', () => {
    const space = engine.getSpaces()[0]
    expect(() => engine.renameSpace(space.id, '   ')).toThrow()
    engine.renameSpace(space.id, '  学习工作区  ')
    expect(engine.getSpaces()[0]).toMatchObject({ id: space.id, name: '学习工作区', pages: space.pages })
    engine.undo()
    expect(engine.getSpaces()[0]).toMatchObject({ id: space.id, name: space.name, pages: space.pages })
  })

  it('reports a single toggle change for disclosure, undo and redo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const toggle = engine.createBlock({ parentId, type: 'toggle_header_2', format: { block_color: 'blue' } })
    const events: WorkspaceChangeEvent[] = []
    engine.subscribe(event => events.push(event))

    engine.updateBlockFormat(toggle.id, { toggle_collapsed: true })
    expect(events.at(-1)?.toggleChange).toEqual({ block: engine.getBlock(toggle.id), canUndo: true, canRedo: false })
    engine.undo()
    expect(events.at(-1)?.toggleChange).toEqual({ block: engine.getBlock(toggle.id), canUndo: true, canRedo: true })
    expect(engine.getBlock(toggle.id)?.format).toEqual(toggle.format)
    engine.redo()
    expect(events.at(-1)?.toggleChange?.block.format).toEqual({ ...toggle.format, toggle_collapsed: true })

    engine.updateBlockFormat(toggle.id, { toggle_collapsed: false, block_color: 'red' })
    expect(events.at(-1)?.toggleChange).toBeUndefined()
  })

  it('changes and removes a workspace icon with undo', () => {
    const space = engine.getSpaces()[0]
    engine.setSpaceIcon(space.id, ' 🚀 ')
    expect(engine.getSpaces()[0]).toMatchObject({ id: space.id, name: space.name, pages: space.pages, icon: '🚀' })
    engine.setSpaceIcon(space.id, '')
    expect(engine.getSpaces()[0].icon).toBeUndefined()
    engine.undo()
    expect(engine.getSpaces()[0].icon).toBe('🚀')
    engine.undo()
    expect(engine.getSpaces()[0].icon).toBe(space.icon)
  })

  it('converts a mixed selection in one undo while preserving block data', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const blocks = (['quote', 'callout', 'toggle_header_1', 'toggle_header_2', 'toggle_header_3', 'code'] as const)
      .map(type => engine.createBlock({
        parentId, type, properties: {
          title: [['annotated', [['b']]]], language: [['typescript']],
          ...(type === 'code' ? { checked: [['Yes']] } : {})
        }, format: { block_color: 'blue' }
      }))
    const child = engine.createBlock({ parentId: blocks[0].id, type: 'text' })
    const correct = engine.createBlock({ parentId, type: 'to_do' })
    const ids = blocks.map(block => block.id)
    const events: WorkspaceChangeEvent[] = []
    engine.subscribe(event => events.push(event))
    engine.turnBlocksInto([...ids, correct.id, ids[0]], 'to_do')
    expect(events).toHaveLength(1)
    expect(events[0].changed.block).toEqual(ids)
    for (const block of blocks) {
      expect(engine.getBlock(block.id)).toMatchObject({
        type: 'to_do', properties: { ...block.properties, checked: block.properties.checked ?? [['No']] },
        format: block.format
      })
    }
    expect(engine.getBlock(correct.id)).toEqual(correct)
    expect(engine.getBlock(ids[0])?.content).toEqual([child.id])
    const latest = engine.tx.getRecentTransactions(1)[0].id
    engine.turnBlocksInto(ids, 'to_do')
    engine.turnBlocksInto([], 'text')
    expect(events).toHaveLength(1)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)
    engine.undo()
    for (const block of blocks) {
      expect(engine.getBlock(block.id)?.type).toBe(block.type)
      expect(engine.getBlock(block.id)?.properties).toEqual(block.properties)
    }
  })

  it('rejects unsupported targets, missing blocks, special blocks and trashed selections atomically', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const valid = engine.createBlock({ parentId, type: 'text' })
    const special = engine.createBlock({ parentId, type: 'table' })
    const trashed = engine.createBlock({ parentId, type: 'header' })
    const hidden = engine.createBlock({ parentId: trashed.id, type: 'header' })
    engine.trashBlock(trashed.id)
    const latest = engine.tx.getRecentTransactions(1)[0].id
    const events: WorkspaceChangeEvent[] = []
    engine.subscribe(event => events.push(event))
    for (const id of ['missing', special.id, trashed.id, hidden.id, parentId]) {
      expect(() => engine.turnBlocksInto([valid.id, id], 'header')).toThrow()
    }
    expect(() => engine.turnBlocksInto([valid.id], 'quote')).toThrow()
    expect(engine.getBlock(valid.id)).toEqual(valid)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)
    expect(events).toEqual([])
  })

  it('updates FTS ownership and title/body columns across page conversion, undo and redo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const branch = engine.createBlock({ parentId, type: 'toggle', title: 'Branch' })
    const leaf = engine.createBlock({ parentId: branch.id, type: 'text', title: 'Leaf' })
    const nested = engine.createBlock({ parentId: branch.id, type: 'page', title: 'Nested' })
    const deep = engine.createBlock({ parentId: nested.id, type: 'text', title: 'Deep' })
    const row = (id: string) => engine.db.get(
      'SELECT page_id, title, body FROM blocks_fts WHERE block_id = ?', id
    )
    const check = (isPage: boolean) => {
      const owner = isPage ? branch.id : parentId
      expect(row(branch.id)).toEqual({ page_id: owner, title: isPage ? 'Branch' : '', body: isPage ? '' : 'Branch' })
      expect(row(leaf.id)).toEqual({ page_id: owner, title: '', body: 'Leaf' })
      expect(row(deep.id)).toEqual({ page_id: nested.id, title: '', body: 'Deep' })
    }
    engine.turnBlocksInto([branch.id, nested.id], 'page')
    check(true)
    engine.undo()
    check(false)
    engine.redo()
    check(true)
    engine.turnBlockInto(branch.id, 'text')
    check(false)
    engine.undo()
    check(true)
  })

  it.each(['before', 'after', 'replace'] as const)('inserts a complete simple table (%s) with one undo', placement => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const anchor = engine.createBlock({ parentId: page.id, type: 'text', format: { block_color: 'blue' } })
    const input = placement === 'before' ? { beforeId: anchor.id } :
      placement === 'after' ? { afterId: anchor.id } : { replaceBlockId: anchor.id }
    const events: WorkspaceChangeEvent[] = []
    engine.subscribe(event => events.push(event))
    const table = engine.createSimpleTable({ parentId: page.id, ...input })
    const inserted = placement === 'before' ? [table.id, anchor.id] :
      placement === 'after' ? [anchor.id, table.id] : [anchor.id]
    expect(events).toHaveLength(1)
    expect(engine.getBlock(page.id)?.content).toEqual(inserted)
    if (placement === 'replace') expect(table.id).toBe(anchor.id)
    expect(table.format.table_block_column_order).toEqual(['col_1', 'col_2', 'col_3'])
    expect(new Set(table.content).size).toBe(3)
    for (const id of table.content) expect(engine.getBlock(id)).toMatchObject({
      type: 'table_row', parent_id: table.id, properties: {}, alive: true
    })
    engine.undo()
    expect(engine.getBlock(page.id)?.content).toEqual([anchor.id])
    expect(engine.getBlock(anchor.id)).toMatchObject({
      type: 'text', content: [], format: anchor.format, properties: anchor.properties
    })
    if (placement !== 'replace') expect(engine.getBlock(table.id)).toBeUndefined()
    for (const id of table.content) expect(engine.getBlock(id)).toBeUndefined()
    engine.redo()
    expect(engine.getBlock(table.id)?.content).toEqual(table.content)
    expect(engine.getBlock(page.id)?.content).toEqual(inserted)
    for (const id of table.content) expect(engine.getBlock(id)?.parent_id).toBe(table.id)
  })

  it('rolls back a simple table if SQLite rejects its second row', () => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const previous = engine.tx.getRecentTransactions(1)[0].id
    const countBlocks = () => engine.db.get<{ n: number }>('SELECT count(*) AS n FROM blocks')!.n
    const count = countBlocks()
    const events: WorkspaceChangeEvent[] = []
    engine.subscribe(event => events.push(event))
    engine.db.exec(`CREATE TEMP TRIGGER reject_second_row BEFORE INSERT ON blocks
      WHEN NEW.type = 'table_row' AND EXISTS (
        SELECT 1 FROM blocks WHERE parent_id = NEW.parent_id AND type = 'table_row'
      ) BEGIN SELECT RAISE(ABORT, 'reject second row'); END`)
    expect(() => engine.createSimpleTable({ parentId: page.id })).toThrow(/reject second row/)
    expect(engine.getBlock(page.id)?.content).toEqual([])
    expect(countBlocks()).toBe(count)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(previous)
    expect(events).toHaveLength(0)
  })

  it('keeps visit order independent of edits and scopes title and body searches before limiting', () => {
    const space = engine.getSpaces()[0]
    const a = engine.createPage({ parentId: space.id, parentTable: 'space', title: '外层 A' })
    const b = engine.createPage({ parentId: space.id, parentTable: 'space', title: '内层 B' })
    const nested = engine.createPage({ parentId: b.id, parentTable: 'block', title: '子页针' })
    for (let i = 0; i < 4; i++) engine.createBlock({ parentId: a.id, type: 'text', title: '多处匹配' })
    const match = engine.createBlock({ parentId: nested.id, type: 'text', title: '多处匹配 %' })
    const edited = engine.getBlock(b.id)!.last_edited_time
    engine.recordPageVisit(b.id)
    expect(engine.search('', 10, { recentOnly: true }).map(h => h.pageId)).toEqual([b.id])
    expect(engine.getBlock(b.id)!.last_edited_time).toBe(edited)
    engine.recordPageVisit(a.id)
    engine.recordPageVisit(b.id)
    engine.createBlock({ parentId: a.id, type: 'text', title: 'edited later' })
    expect(engine.search('', 2, { recentOnly: true }).map(h => h.pageId)).toEqual([b.id, a.id])
    expect(engine.search('多处匹配', 1, { withinPageId: b.id })[0]?.blockId).toBe(match.id)
    expect(engine.search('匹配', 10, { titleOnly: true })).toEqual([])
    expect(engine.search('页针', 10, { titleOnly: true })[0]?.pageId).toBe(nested.id)
    expect(engine.search('%').some(h => h.blockId === match.id)).toBe(true)
    engine.trashBlock(nested.id)
    expect(engine.getTrashedPages().find(p => p.id === nested.id)?.originalPath).toEqual([space.name, '内层 B'])
  })

  it('ranks exact titles before shorter result limits and returns nested page paths', () => {
    const space = engine.getSpaces()[0]
    const parent = engine.createPage({ parentId: space.id, parentTable: 'space', title: '项目库' })
    const exact = engine.createPage({ parentId: parent.id, parentTable: 'block', title: '发布周报' })
    const longer = engine.createPage({ parentId: space.id, parentTable: 'space', title: '发布周报模板' })
    for (let i = 0; i < 5; i++) engine.createBlock({ parentId: longer.id, type: 'text', title: '发布周报' })
    expect(engine.search('发布周报', 1)).toMatchObject([{ blockId: exact.id, pagePath: ['项目库'] }])
    expect(engine.search('发布周报', 2).map(hit => hit.blockId)).toEqual([exact.id, longer.id])
  })

  it('finds separated Chinese terms and treats quoted phrases as exact', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({ parentId: space.id, parentTable: 'space', title: '搜索样本' })
    const prefix = '准备资料🧭'.repeat(30)
    const scattered = engine.createBlock({ parentId: page.id, type: 'text', title: prefix + '内测发布完成后，再核对执行方案' })
    const exact = engine.createBlock({ parentId: page.id, type: 'text', title: '执行发布 方案，今天完成。 milestone plan' })
    engine.createBlock({ parentId: page.id, type: 'text', title: 'milestone planner' })
    const results = engine.search('发布 方案')
    expect(results.map(hit => hit.blockId)).toEqual([exact.id, scattered.id])
    expect(results[1].snippet).toContain('内测发布完成后，再核对执行方案')
    expect(engine.search('"发布 方案"').map(hit => hit.blockId)).toEqual([exact.id])
    expect(engine.search('"milestone plan"').map(hit => hit.blockId)).toEqual([exact.id])
    expect(engine.search('"milestone plan" "执行"').map(hit => hit.blockId)).toEqual([exact.id])
  })

  it('preserves endpoint formatting, children and undo boundaries when replacing a text range', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const first = engine.createBlock({ parentId, type: 'text', properties: { title: [['甲乙', [['b']]]] } })
    const mid = engine.createBlock({ parentId, type: 'divider' })
    const last = engine.createBlock({ parentId, type: 'quote', properties: { title: [['丙丁', [['i']]]] } })
    const child = engine.createBlock({ parentId: last.id, type: 'text', title: '保留' })
    const ids = [first.id, mid.id, last.id]
    const merged = engine.replaceTextRange(ids, 1, 1, '新')
    expect(merged.properties.title).toEqual([['甲', [['b']]], ['新'], ['丁', [['i']]]])
    expect(merged.content).toEqual([child.id])
    expect(engine.getBlock(child.id)?.parent_id).toBe(first.id)
    expect(engine.getBlock(mid.id)?.alive).toBe(false)
    expect(engine.getBlock(last.id)?.alive).toBe(false)
    engine.undo()
    expect(engine.getBlock(parentId)?.content.slice(-3)).toEqual(ids)
    expect(engine.getBlock(first.id)?.properties).toEqual(first.properties)
    expect(engine.getBlock(last.id)?.properties).toEqual(last.properties)
    expect(engine.getBlock(child.id)?.parent_id).toBe(last.id)
    expect(engine.getBlock(last.id)?.content).toEqual([child.id])
  })

  it.each([
    { from: 0, to: 0, expected: ['中文', '第二段甲乙丙'] },
    { from: 1, to: 1, expected: ['甲中文', '第二段乙丙'] },
    { from: 1, to: 2, expected: ['甲中文', '第二段丙'] },
    { from: 3, to: 3, expected: ['甲乙丙中文', '第二段'] }
  ])('pastes real paragraphs at $from..$to and undoes both in one step', ({ from, to, expected }) => {
    const parentId = engine.getSpaces()[0].pages[0]
    const source = engine.createBlock({ parentId, type: 'text', title: '甲乙丙' })
    const next = engine.createBlock({ parentId, type: 'text', title: '相邻块' })
    const before = engine.getBlock(parentId)!.content
    const priorTx = engine.getRecentTransactions(1)[0].id
    const tail = engine.replaceTextRange([source.id], from, to, '中文\r\n第二段')
    const after = engine.getBlock(parentId)!.content
    expect(after.slice(-3)).toEqual([source.id, tail.id, next.id])
    expect([source.id, tail.id].map(id => richTextToPlainText(engine.getBlock(id)?.properties.title))).toEqual(expected)
    expect(engine.getRecentTransactions(2)[1].id).toBe(priorTx)
    engine.undo()
    expect(engine.getBlock(parentId)!.content).toEqual(before)
    expect(engine.getBlock(source.id)?.properties).toEqual(source.properties)
    expect(engine.getBlock(tail.id)).toBeUndefined()
    engine.redo()
    expect(engine.getBlock(parentId)!.content).toEqual(after)
  })

  it('preserves blank lines, whitespace, endpoint marks and children across a pasted selection', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const first = engine.createBlock({ parentId, type: 'quote', properties: { title: [['开头', [['b']]]] } })
    const mid = engine.createBlock({ parentId, type: 'text', title: '被替换的中段' })
    const last = engine.createBlock({ parentId, type: 'text', properties: { title: [['段尾', [['a', 'https://example.org']]]] } })
    const child = engine.createBlock({ parentId: last.id, type: 'text', title: '保留子块' })
    const ids = [first.id, mid.id, last.id]
    const tail = engine.replaceTextRange(ids, 1, 1, ' 一 \r\r二\n')
    const result = engine.getBlock(parentId)!.content.slice(-4).map(id => engine.getBlock(id)!)
    expect(result.map(b => richTextToPlainText(b.properties.title))).toEqual(['开 一 ', '', '二', '尾'])
    expect(result[0].properties.title).toEqual([['开', [['b']]], [' 一 ']])
    expect(tail.properties.title).toEqual([['尾', [['a', 'https://example.org']]]])
    expect(tail.content).toEqual([child.id])
    expect(engine.getBlock(child.id)?.parent_id).toBe(tail.id)
    expect(engine.getBlock(mid.id)?.alive).toBe(false)
    engine.undo()
    expect(engine.getBlock(parentId)!.content.slice(-3)).toEqual(ids)
    expect(engine.getBlock(last.id)?.content).toEqual([child.id])
    expect(engine.getBlock(child.id)?.parent_id).toBe(last.id)
  })

  it('parses multiline Markdown in the paste transaction and retains the suffix after a divider', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const source = engine.createBlock({ parentId, type: 'text', title: '原文' })
    const tail = engine.replaceTextRange([source.id], 0, 1, '# 标题\n## 二级\n### 三级\n- [x] 完成\n- 项目\n1. 步骤\n> 引用\n---')
    const ids = engine.getBlock(parentId)!.content
    const blocks = ids.slice(ids.indexOf(source.id)).map(id => engine.getBlock(id)!)
    expect(blocks.map(b => b.type)).toEqual(['header', 'sub_header', 'sub_sub_header', 'to_do',
      'bulleted_list', 'numbered_list', 'quote', 'divider', 'text'])
    expect(blocks.map(b => richTextToPlainText(b.properties.title))).toEqual(['标题', '二级', '三级', '完成', '项目', '步骤', '引用', '', '文'])
    expect(blocks[3].properties.checked).toEqual([['Yes']])
    expect(blocks.at(-1)?.id).toBe(tail.id)
    engine.undo()
    expect(engine.getBlock(source.id)?.type).toBe('text')
    expect(engine.getBlock(source.id)?.properties).toEqual(source.properties)
    expect(engine.getBlock(parentId)?.content.at(-1)).toBe(source.id)
  })

  it.each(['before', 'after', 'left', 'right'] as const)('copies a dragged subtree %s in one undo step', zone => {
    const parentId = engine.getSpaces()[0].pages[0]
    const source = engine.createBlock({ parentId, type: 'text', title: 'source' })
    engine.createBlock({ parentId: source.id, type: 'text', title: 'child' })
    const target = engine.createBlock({ parentId, type: 'quote', title: 'target' })
    const original = engine.getBlock(parentId)!.content
    const copy = engine.duplicateBlockAt(source.id, target.id, zone)
    expect(copy.id).not.toBe(source.id)
    expect(copy.content).toHaveLength(1)
    expect(engine.getBlock(copy.content[0])?.parent_id).toBe(copy.id)
    engine.undo()
    expect(engine.getBlock(copy.id)).toBeUndefined()
    expect(engine.getBlock(parentId)?.content).toEqual(original)
    engine.redo()
    expect(engine.getBlock(copy.id)?.alive).toBe(true)
  })

  it('recovers transaction depth after a deferred constraint fails at commit', () => {
    const db = engine.db
    db.exec('CREATE TABLE parents(id INTEGER PRIMARY KEY)')
    db.exec('CREATE TABLE children(id INTEGER REFERENCES parents DEFERRABLE INITIALLY DEFERRED)')
    expect(() => db.runInTransaction(() =>
      db.runInTransaction(() => db.run('INSERT INTO children VALUES (1)'))
    )).toThrow(/foreign key/i)
    expect(db.all('SELECT * FROM children')).toEqual([])
    db.runInTransaction(() => {
      db.run('INSERT INTO parents VALUES (2)')
      db.runInTransaction(() => db.run('INSERT INTO children VALUES (2)'))
    })
    expect(db.all('SELECT id FROM children')).toEqual([{ id: 2 }])
  })

  it('retains failed undo and redo targets for a successful retry', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const block = engine.createBlock({ parentId, type: 'text' })
    for (const command of ['undo', 'redo'] as const) {
      engine.db.exec(`CREATE TEMP TRIGGER reject_log BEFORE INSERT ON transactions
        BEGIN SELECT RAISE(ABORT, 'log unavailable'); END`)
      expect(() => engine[command]()).toThrow(/log unavailable/)
      engine.db.exec('DROP TRIGGER reject_log')
      expect(engine[command]()).toBeDefined()
      expect(Boolean(engine.getBlock(block.id))).toBe(command === 'redo')
    }
  })

  it('prunes permanently deleted history from both stacks while keeping independent edits', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const keep = engine.createBlock({ parentId, type: 'text', title: 'before' })
    const gone = engine.createBlock({ parentId, type: 'text' })
    engine.updateBlockProperties(keep.id, { title: [['after']] })
    engine.trashBlock(gone.id)
    engine.restoreBlock(gone.id)
    engine.undo()
    expect(engine.tx.canRedo).toBe(true)
    engine.permanentlyDeleteBlock(gone.id)
    expect(engine.tx.canRedo).toBe(false)
    engine.undo()
    expect(engine.getBlock(keep.id)?.properties.title).toEqual([['before']])
    expect(engine.getBlock(gone.id)).toBeUndefined()
    expect(engine.getBlock(parentId)?.content).not.toContain(gone.id)
  })

  it('purges detached children, owned database records and legacy orphans in one transaction', () => {
    const space = engine.getSpaces()[0]
    const makePage = (title: string, parentId?: string) => engine.createPage({
      parentId: parentId ?? space.id, parentTable: parentId ? 'block' : 'space', title
    })
    const parent = makePage('Parent')
    const child = makePage('Detached', parent.id)
    const body = engine.createBlock({ parentId: child.id, type: 'text', title: 'Owned content' })
    const database = engine.createDatabase({ parentId: parent.id, parentTable: 'block', inline: true, name: 'Owned database' })
    const row = engine.createDatabaseRow(database.collection.id, {}, 'Owned row')
    const missingParent = makePage('Old parent')
    const orphan = makePage('Old orphan', missingParent.id)
    engine.batchTrashBlocks([child.id, parent.id, orphan.id])
    engine.db.run('DELETE FROM blocks WHERE id = ?', missingParent.id)
    const before = engine.getRecentTransactions(1)[0].id
    engine.db.exec("CREATE TRIGGER fail_purge BEFORE DELETE ON blocks BEGIN SELECT RAISE(ABORT, 'purge unavailable'); END")
    expect(() => engine.emptyTrash()).toThrow('purge unavailable')
    expect(engine.getTrashedPages()).toHaveLength(3)
    expect(engine.getDatabaseBundle(database.collection.id)?.rows.map(record => record.id)).toContain(row.id)
    engine.db.exec('DROP TRIGGER fail_purge')
    engine.emptyTrash()
    expect(engine.getTrashedPages()).toEqual([])
    for (const id of [parent.id, child.id, body.id, row.id, orphan.id]) expect(engine.getBlock(id)).toBeUndefined()
    expect(engine.getDatabaseBundle(database.collection.id)).toBeUndefined()
    expect(engine.getBlock(space.pages[0])?.alive).toBe(true)
    expect(engine.getRecentTransactions(2).map(record => record.label === 'Empty trash' ? record.label : record.id))
      .toEqual(['Empty trash', before])
    engine.emptyTrash()
    expect(engine.getRecentTransactions(2)[1].id).toBe(before)
  })

  it('removes only the slash command and applies formatting in one undoable edit', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const title: RichText = [['提示 ', [['b']]], ['/red background'], ['后文', [['i']]]]
    const block = engine.createBlock({ parentId, type: 'quote', properties: { title } })
    const input = { blockId: block.id, from: 3, query: 'red background',
      change: { kind: 'color', value: 'red_background' } } as const
    const changed = engine.applySlashBlockFormat(input)
    expect(changed.properties.title).toEqual([['提示 ', [['b']]], ['后文', [['i']]]])
    expect(changed.format.block_color).toBe('red_background')
    expect(() => engine.applySlashBlockFormat(input)).toThrow('命令所在的块已变化')
    engine.undo()
    expect(engine.getBlock(block.id)).toMatchObject({ type: 'quote', properties: { title }, format: {} })
    expect(engine.getBlock(block.id)?.format.block_color).toBeUndefined()
    engine.redo()
    expect(engine.getBlock(block.id)?.format.block_color).toBe('red_background')
  })

  it('indexes a link-to-page block as a reference without moving or indexing it as a page', () => {
    const space = engine.getSpaces()[0]
    const source = engine.createPage({ parentId: space.id, parentTable: 'space', title: '读取入口' })
    const target = engine.createPage({ parentId: space.id, parentTable: 'space', title: '网页引用目标' })
    const slot = engine.createBlock({ parentId: source.id, type: 'text', title: '/link' })
    const label = '网页引用目标'
    const tail = engine.replaceTextRange([slot.id], 0, 5, [
      { type: 'link_to_page', title: [[label, [['p', target.id, label]]]] }
    ])
    expect(tail.type).toBe('text')
    expect(engine.getBlock(slot.id)?.type).toBe('link_to_page')
    expect(pageLinkTarget(engine.getBlock(slot.id)?.properties.title)).toBe(target.id)
    expect(engine.getPageTree().find(page => page.id === source.id)?.children).toEqual([])
    expect(engine.getPageTree().some(page => page.id === target.id)).toBe(true)
    expect(engine.search(label, 10, { titleOnly: true }).map(hit => hit.pageId)).toEqual([target.id])
    expect(engine.getBacklinks(target.id)).toMatchObject([{ id: source.id, blockId: slot.id }])
    engine.updateBlockProperties(target.id, { title: [['改名后目标']] })
    expect(richTextToPlainText(engine.getBlock(slot.id)?.properties.title)).toBe('改名后目标')
    engine.trashBlock(slot.id)
    expect(engine.getBacklinks(target.id)).toEqual([])
    expect(engine.getBlock(target.id)?.alive).toBe(true)
  })

  it('restores a database record with its original inline database and hidden ancestors', () => {
    const space = engine.getSpaces()[0]
    const folder = engine.createPage({ parentId: space.id, parentTable: 'space', title: '研究归档' })
    const page = engine.createPage({ parentId: folder.id, parentTable: 'block', title: '论文资料' })
    const db = engine.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '实验' })
    const row = engine.createDatabaseRow(db.collection.id, {}, '组合实验')
    const separate = engine.createDatabaseRow(db.collection.id, {}, '已废弃')
    engine.batchTrashBlocks([row.id, separate.id, db.block.id, folder.id])
    expect(engine.getTrashedPages().map(item => item.id)).toContain(db.block.id)
    expect(engine.getTrashedPages().find(item => item.id === row.id)?.originalPath)
      .toEqual([space.name, '研究归档', '论文资料', '实验'])
    engine.restoreBlock(row.id)
    expect(engine.getBlock(folder.id)?.content).toContain(page.id)
    expect(engine.getBlock(page.id)?.content).toContain(db.block.id)
    expect(engine.getDatabaseBundle(db.collection.id)?.rows.map(item => item.id)).toEqual([row.id])
    expect(engine.search('组合实验').some(hit => hit.pageId === row.id)).toBe(true)
    expect(engine.getTrashedPages().map(item => item.id)).toEqual([separate.id])

    engine.undo()
    for (const item of [folder, db.block, row]) expect(engine.getBlock(item.id)?.alive).toBe(false)
    engine.db.run('DELETE FROM collections WHERE id = ?', db.collection.id)
    expect(() => engine.restoreBlock(row.id)).toThrow('原数据库已不可用')
    expect(engine.getBlock(row.id)?.alive).toBe(false)
  })

  it('pastes a live synced reference across pages and rejects the same reference in a cloned workspace', () => {
    const space = engine.getSpaces()[0].id
    const origin = engine.createPage({ parentId: space, parentTable: 'space' })
    const destination = engine.createPage({ parentId: space, parentTable: 'space' })
    const source = engine.createBlock({ parentId: origin.id, type: 'synced_block' })
    const child = engine.createBlock({ parentId: source.id, type: 'text', title: 'before' })
    const link = engine.getSyncedClipboardLink(source.id)
    expect(engine.getBlock(origin.id)?.content).toEqual([source.id])
    expect(link).toMatch(/^topia-sync:/)
    const mirror = engine.pasteSyncedClipboardLink(link.replace('topia-sync:', 'localnotion-sync:'), destination.id)
    expect(engine.getBlock(destination.id)?.content).toEqual([mirror.id])
    expect(engine.getSyncedClipboardLink(mirror.id)).toBe(link)
    engine.updateBlockProperties(child.id, { title: [['after']] })
    expect(engine.getBlockSubtree(destination.id)?.blocks[child.id].properties.title).toEqual([['after']])

    const clonePath = mkdtempSync(join(tmpdir(), 'topia-sync-clone-'))
    try {
      engine.db.run('VACUUM INTO ?', join(clonePath, 'workspace.sqlite'))
      const clone = new TopiaEngine({ workspaceDir: clonePath })
      try {
        expect(clone.getBlock(source.id)?.type).toBe('synced_block')
        expect(() => clone.pasteSyncedClipboardLink(link, destination.id)).toThrow('仅在原工作区有效')
        expect(clone.getBlock(destination.id)?.content).toEqual([mirror.id])
      } finally {
        clone.close()
      }
    } finally {
      rmSync(clonePath, { recursive: true, force: true })
    }
    engine.trashBlock(source.id)
    expect(() => engine.pasteSyncedClipboardLink(link, destination.id)).toThrow('找不到原始同步块')
  })

  it('rejects direct and transitive synced expansion cycles but permits shared targets', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const a = engine.createBlock({ parentId, type: 'synced_block' })
    const b = engine.createBlock({ parentId, type: 'synced_block' })
    engine.createSyncedReference(b.id, a.id)
    engine.createSyncedReference(b.id, a.id)
    expect(() => engine.createSyncedReference(a.id, a.id)).toThrow(/cycle/i)
    const mirror = engine.createSyncedReference(a.id, parentId)
    expect(() => engine.moveBlock({
      blockId: mirror.id, targetParentId: b.id, targetParentTable: 'block'
    })).toThrow(/cycle/i)
    expect(engine.getBlock(mirror.id)?.parent_id).toBe(parentId)
    expect(engine.getBlock(b.id)?.content).toEqual([])
  })

  it('reindexes descendants on move, trash, and undo including nested pages', () => {
    const spaceId = engine.getSpaces()[0].id
    const a = engine.createPage({ parentId: spaceId, parentTable: 'space', title: 'A' })
    const b = engine.createPage({ parentId: spaceId, parentTable: 'space', title: 'B' })
    const parent = engine.createBlock({ parentId: a.id, type: 'text' })
    const leaf = engine.createBlock({ parentId: parent.id, type: 'text', title: '深层正文' })
    const nested = engine.createPage({ parentId: parent.id, parentTable: 'block', title: '深层页面' })
    const searchIndex = () => engine.db.get<{ page_id: string }>(
      'SELECT page_id FROM blocks_fts WHERE block_id = ?', leaf.id
    )?.page_id
    engine.moveBlock({ blockId: parent.id, targetParentId: b.id, targetParentTable: 'block' })
    expect(searchIndex()).toBe(b.id)
    expect(engine.search('正文')[0]?.pageId).toBe(b.id)
    engine.trashBlock(b.id)
    expect(searchIndex()).toBeUndefined()
    expect(engine.search('深层')).toEqual([])
    expect(engine.search('').some(hit => hit.blockId === nested.id)).toBe(false)
    engine.undo()
    expect(engine.search('深层页面')[0]?.pageId).toBe(nested.id)
    engine.undo()
    expect(searchIndex()).toBe(a.id)
  })

  it('trashes multiple blocks in one transaction and restores exact sibling order', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const a = engine.createBlock({ parentId, type: 'text' })
    const b = engine.createBlock({ parentId, type: 'text' })
    const child = engine.createBlock({ parentId: a.id, type: 'text' })
    const original = engine.getBlock(parentId)!.content
    const events: WorkspaceChangeEvent[] = []
    const unsubscribe = engine.subscribe(event => events.push(event))
    engine.batchTrashBlocks([a.id, child.id, b.id, a.id, 'missing'], 'mcp')
    engine.batchTrashBlocks([a.id, b.id])
    expect(events).toHaveLength(1)
    expect(events[0].author).toBe('mcp')
    for (const block of [a, b, child]) expect(engine.getBlock(block.id)?.alive).toBe(false)
    engine.undo()
    for (const block of [a, b, child]) expect(engine.getBlock(block.id)?.alive).toBe(true)
    expect(engine.getBlock(parentId)?.content).toEqual(original)
    expect(engine.getBlock(a.id)?.content).toEqual([child.id])
    unsubscribe()
  })

  it.each(['body edit', 'new child', 'hidden page'])('rejects a stale cut after a remote %s', change => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const sibling = engine.createBlock({ parentId: page.id, type: 'text' })
    const root = engine.createBlock({ parentId: page.id, type: 'toggle' })
    const child = engine.createBlock({ parentId: root.id, type: 'text', title: 'copied' })
    const snapshot = [sibling, engine.getBlock(root.id)!, child]
    const remote = new TopiaEngine({ workspaceDir: tmpDir })
    try {
      if (change === 'body edit') remote.updateBlockProperties(child.id, { title: [['remote']] }, 'mcp')
      if (change === 'new child') remote.createBlock({ parentId: child.id, type: 'text', author: 'mcp' })
      if (change === 'hidden page') remote.trashBlock(page.id, 'mcp')
      const before = snapshot.map(b => remote.getBlock(b.id))
      const latest = remote.getRecentTransactions(1)[0].id
      expect(() => engine.trashCopiedBlocks([sibling.id, root.id], snapshot)).toThrow()
      expect(remote.getRecentTransactions(1)[0].id).toBe(latest)
      expect(snapshot.map(b => remote.getBlock(b.id))).toEqual(before)
      expect(remote.getBlock(page.id)?.content).toEqual([sibling.id, root.id])
    } finally { remote.close() }
  })

  it('cuts only outermost copied blocks in one undoable transaction', () => {
    const page = engine.getSpaces()[0].pages[0]
    const root = engine.createBlock({ parentId: page, type: 'toggle' })
    const child = engine.createBlock({ parentId: root.id, type: 'text', title: 'body' })
    const peer = engine.createBlock({ parentId: page, type: 'callout' })
    const original = engine.getBlock(page)!.content
    const snapshot = [child, peer, engine.getBlock(root.id)!]
    const remote = new TopiaEngine({ workspaceDir: tmpDir })
    try {
      remote.updateBlockProperties(child.id, { title: [['body']] }, 'mcp')
      expect(remote.getBlock(child.id)!.version).toBeGreaterThan(child.version)
      const latest = remote.getRecentTransactions(1)[0].id
      engine.trashCopiedBlocks([child.id, peer.id, root.id], snapshot)
      expect(remote.getRecentTransactions(2)[1].id).toBe(latest)
      expect(remote.getBlock(page)?.content).toEqual(original.filter(id => id !== root.id && id !== peer.id))
      expect(remote.getBlock(root.id)).toMatchObject({ alive: false, content: [child.id] })
      expect(remote.getBlock(peer.id)?.alive).toBe(false)
      expect(remote.getBlock(child.id)?.alive).toBe(true)
      engine.undo()
      expect(remote.getBlock(page)?.content).toEqual(original)
      expect(remote.getBlock(root.id)).toMatchObject({ alive: true, content: [child.id] })
      expect(remote.getBlock(peer.id)?.alive).toBe(true)
    } finally { remote.close() }
  })

  it('rejects missing, duplicate and unreachable copied records before trashing', () => {
    const page = engine.getSpaces()[0].pages[0]
    const root = engine.createBlock({ parentId: page, type: 'toggle' })
    const child = engine.createBlock({ parentId: root.id, type: 'text' })
    const extra = engine.createBlock({ parentId: page, type: 'text' })
    const saved = engine.getBlock(root.id)!
    const latest = engine.getRecentTransactions(1)[0].id
    for (const snapshot of [[saved], [child], [saved, child, child], [saved, child, extra]]) {
      expect(() => engine.trashCopiedBlocks([root.id], snapshot)).toThrow()
    }
    expect(engine.getRecentTransactions(1)[0].id).toBe(latest)
    expect(engine.getBlock(root.id)).toEqual(saved)
  })

  it('projects pages through live containers in content order across promotion and undo', () => {
    const space = engine.getSpaces()[0]
    const root = engine.createPage({ parentId: space.id, parentTable: 'space' })
    const after = engine.createBlock({ parentId: root.id, type: 'page' })
    const column = engine.createBlock({ parentId: root.id, type: 'column', beforeId: after.id })
    const before = engine.createBlock({ parentId: root.id, type: 'page', beforeId: column.id })
    const toggle = engine.createBlock({ parentId: column.id, type: 'toggle' })
    const text = engine.createBlock({ parentId: toggle.id, type: 'text', title: 'Promoted' })
    const nested = engine.createBlock({ parentId: text.id, type: 'page' })
    const children = () => engine.getPageTree(space.id).find(node => node.id === root.id)!.children
    const original = children()
    expect(original.map(node => node.id)).toEqual([before.id, nested.id, after.id])
    expect(original[1].parent_id).toBe(text.id)

    engine.turnBlocksInto([text.id], 'page')
    const promoted = children()
    expect(promoted.map(node => node.id)).toEqual([before.id, text.id, after.id])
    expect(promoted[1]).toMatchObject({
      title: 'Promoted', parent_id: toggle.id, has_children: true, children: [original[1]]
    })
    engine.undo()
    expect(children()).toEqual(original)
    engine.redo()
    engine.trashBlock(toggle.id)
    expect(children().map(node => node.id)).toEqual([before.id, after.id])
    engine.undo()
    expect(children()).toEqual(promoted)
  })

  it('seeds default workspace with page tree and breadcrumbs', () => {
    const spaces = engine.getSpaces()
    expect(spaces).toHaveLength(1)
    expect(spaces[0].name).toBe('Personal')

    const tree = engine.getPageTree(spaces[0].id)
    expect(tree).toHaveLength(1)
    expect(tree[0].title).toBe('欢迎使用桃源 · Welcome to Topia')
    expect(tree[0].children).toHaveLength(1)
    expect(tree[0].children[0].title).toBe('架构设计笔记')

    const crumbs = engine.getBreadcrumbs(tree[0].children[0].id)
    expect(crumbs.map((c) => c.title)).toEqual(['欢迎使用桃源 · Welcome to Topia', '架构设计笔记'])
  })

  it('commits atomic transactions and reverses cleanly via undo/redo', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Roadmap',
      icon: '🗺️'
    })

    const b1 = engine.createBlock({
      parentId: page.id,
      type: 'text',
      title: 'First paragraph'
    })
    const b2 = engine.createBlock({
      parentId: page.id,
      type: 'to_do',
      title: 'Ship M0',
      properties: { checked: [['No']] }
    })

    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, b2.id])

    // Update b2 title
    engine.updateBlockProperties(b2.id, { title: [['Ship M0 Today']], checked: [['Yes']] })
    expect(richTextToPlainText(engine.getBlock(b2.id)?.properties.title)).toBe('Ship M0 Today')
    expect(engine.tx.canUndo).toBe(true)

    // Undo property edit
    engine.undo()
    expect(richTextToPlainText(engine.getBlock(b2.id)?.properties.title)).toBe('Ship M0')
    expect(engine.tx.canRedo).toBe(true)

    // Undo b2 creation
    engine.undo()
    expect(engine.getBlock(b2.id)).toBeUndefined()
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id])

    // Redo b2 creation and edit
    engine.redo()
    expect(engine.getBlock(b2.id)).toBeDefined()
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, b2.id])

    engine.redo()
    expect(richTextToPlainText(engine.getBlock(b2.id)?.properties.title)).toBe('Ship M0 Today')
  })

  it('prevents cyclic block moves and rolls back atomically', () => {
    const space = engine.getSpaces()[0]
    const parent = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Parent'
    })
    const child = engine.createPage({
      parentId: parent.id,
      parentTable: 'block',
      title: 'Child'
    })
    const grandChild = engine.createPage({
      parentId: child.id,
      parentTable: 'block',
      title: 'GrandChild'
    })

    expect(() =>
      engine.moveBlock({
        blockId: parent.id,
        targetParentId: grandChild.id,
        targetParentTable: 'block'
      })
    ).toThrow(/Cycle detected/)

    // Verify rollback preserved original structure intact
    expect(engine.getBlock(parent.id)?.parent_id).toBe(space.id)
    expect(engine.getSpaces()[0].pages).toContain(parent.id)
    expect(engine.getBlock(grandChild.id)?.content).toEqual([])
  })

  it('supports English FTS5 and Chinese substring search while hiding trashed items', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: '数据库架构设计'
    })
    engine.createBlock({
      parentId: page.id,
      type: 'text',
      title: 'Supports Formula 2.0 and 双向关联 Relation'
    })

    const enHits = engine.search('Formula')
    expect(enHits.some((h) => h.pageId === page.id)).toBe(true)

    const zhHits = engine.search('双向关联')
    expect(zhHits.some((h) => h.pageId === page.id)).toBe(true)

    const titleHits = engine.search('架构设计')
    expect(titleHits.some((h) => h.pageId === page.id)).toBe(true)

    // Trash page -> disappears from search
    engine.trashBlock(page.id)
    expect(engine.search('双向关联').some((h) => h.pageId === page.id)).toBe(false)
    expect(engine.getTrashedPages().some((p) => p.id === page.id)).toBe(true)

    // Restore page -> back in search
    engine.restoreBlock(page.id)
    expect(engine.getBlock(page.id)?.alive).toBe(true)
    expect(engine.search('数据库架构设计').some((h) => h.pageId === page.id)).toBe(true)
  })

  it('resolves workspace links against the live ownership path, including moved block anchors', () => {
    const space = engine.getSpaces()[0]
    const first = engine.createPage({ parentId: space.id, parentTable: 'space', title: '原始页' })
    const second = engine.createPage({ parentId: space.id, parentTable: 'space', title: '新位置' })
    const anchor = engine.createBlock({ parentId: first.id, type: 'text', title: '目标段落' })
    const pageLink = workspaceLink({ pageId: first.id })
    const blockLink = workspaceLink({ pageId: first.id, blockId: anchor.id })
    expect(engine.resolveWorkspaceLink(pageLink)).toEqual({ pageId: first.id, title: '原始页' })
    expect(engine.resolveWorkspaceLink(blockLink)).toEqual({ pageId: first.id, blockId: anchor.id, title: '原始页' })
    expect(engine.resolveWorkspaceLink(pageLink + '/invalid')).toBeUndefined()
    expect(engine.resolveWorkspaceLink(pageLink + '#missing')).toBeUndefined()
    expect(engine.resolveWorkspaceLink('https://' + first.id)).toBeUndefined()

    const reference = engine.createBlock({ parentId: second.id, type: 'text', properties: { title: [['查看', [['a', pageLink]]]] } })
    expect(engine.getBacklinks(first.id).map(page => page.id)).toEqual([second.id])
    engine.trashBlock(reference.id)
    expect(engine.getBacklinks(first.id)).toEqual([])
    engine.moveBlock({ blockId: anchor.id, targetParentId: second.id, targetParentTable: 'block' })
    engine.trashBlock(first.id)
    expect(engine.resolveWorkspaceLink(pageLink)).toBeUndefined()
    expect(engine.resolveWorkspaceLink(blockLink)).toEqual({ pageId: second.id, blockId: anchor.id, title: '新位置' })
    engine.trashBlock(second.id)
    expect(engine.resolveWorkspaceLink(blockLink)).toBeUndefined()
  })

  it('resolves live tab titles for records and inline databases outside the sidebar tree', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const database = engine.createDatabase({ parentId, parentTable: 'block', name: 'Inline projects', inline: true })
    const row = engine.createDatabaseRow(database.collection.id, {}, 'Project notes')
    engine.updateBlockFormat(row.id, { page_icon: '📌' })
    const paragraph = engine.createBlock({ parentId: row.id, type: 'text', title: 'Body' })
    const ids = [database.block.id, row.id, row.id, paragraph.id]
    expect(engine.getTabPageMetadata(ids)).toEqual({
      [database.block.id]: expect.objectContaining({ title: 'Inline projects',
        databaseViews: [{ id: database.view.id, name: database.view.name, type: database.view.type, pinned: false }] }),
      [row.id]: { title: 'Project notes', icon: '📌' }
    })
    engine.trashBlock(parentId)
    expect(engine.getTabPageMetadata(ids)).toEqual({})
  })

  it('tracks page mentions as backlinks and resolves synced block subtrees', () => {
    const space = engine.getSpaces()[0]
    const targetPage = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Target Spec',
      icon: '🎯'
    })
    const sourcePage = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Meeting Notes',
      icon: '📝'
    })

    const reference = engine.createBlock({
      parentId: sourcePage.id,
      type: 'text',
      properties: {
        title: [['See '], ['Target Spec', [['p', targetPage.id]]]]
      }
    })

    const backlinks = engine.getBacklinks(targetPage.id)
    expect(backlinks).toHaveLength(1)
    expect(backlinks[0]).toMatchObject({ id: sourcePage.id, blockId: reference.id })
    engine.trashBlock(sourcePage.id)
    expect(engine.getBacklinks(targetPage.id)).toEqual([])
    engine.restoreBlock(sourcePage.id)

    // Synced block resolution
    const syncedOrigin = engine.createBlock({
      parentId: sourcePage.id,
      type: 'synced_block'
    })
    const syncedChild = engine.createBlock({
      parentId: syncedOrigin.id,
      type: 'text',
      title: 'Shared across pages'
    })
    const syncedRef = engine.createBlock({
      parentId: targetPage.id,
      type: 'synced_reference',
      format: { synced_source_id: syncedOrigin.id }
    })

    const nested = engine.createPage({parentId:targetPage.id,parentTable:'block',title:'Nested'})
    const nestedText = engine.createBlock({parentId:nested.id,type:'text',title:'Nested body'})
    expect(engine.getBlockSubtree(targetPage.id)?.blocks[nestedText.id]).toBeDefined()
    const subtree = engine.getBlockSubtree(targetPage.id, 'page')
    expect(subtree?.blocks[nested.id]).toBeDefined()
    expect(subtree?.blocks[nestedText.id]).toBeUndefined()
    expect(subtree?.blocks[syncedRef.id]).toBeDefined()
    expect(subtree?.blocks[syncedOrigin.id]).toBeDefined()
    expect(subtree?.blocks[syncedChild.id]).toBeDefined()
  })

  it('refreshes complete page mentions, table cells and search atomically on rename and undo', () => {
    const space = engine.getSpaces()[0]
    const source = engine.createPage({ parentId: space.id, parentTable: 'space', title: '引用来源' })
    const previous = '春季路线图', next = '发布路线图'
    const target = engine.createPage({ parentId: space.id, parentTable: 'space', title: previous })
    const live = (label: string) => [['p', target.id, label]] as [['p', string, string]]
    const split = engine.createBlock({ parentId: source.id, type: 'text', properties: { title: [
      ['春季', [['b'], ...live(previous)]], ['路线图', live(previous)], ['参照']
    ] } })
    const prose = engine.createBlock({ parentId: source.id, type: 'text', properties: { title: [[previous, live(previous)]] } })
    const alias = engine.createBlock({ parentId: source.id, type: 'text', properties: { title: [
      [next, [['p', target.id]]], [' '], ['路线图', live(previous)], [' '], ['点这里', [['a', workspaceLink({ pageId: target.id })]]]
    ] } })
    const table = engine.createSimpleTable({ parentId: source.id })
    const row = engine.updateBlockProperties(table.content[0], {
      col_1: [[previous, live(previous)]], cells: ['legacy string', [[previous, live(previous)]]]
    })
    const timeline = engine.getPageHistory(source.id).map(record => record.id)
    const changes: WorkspaceChangeEvent[] = []
    engine.subscribe(change => changes.push(change))
    engine.updateBlockProperties(target.id, { title: [[next]] })
    expect(changes).toHaveLength(1)
    expect(changes[0].changed.block).toEqual(expect.arrayContaining([target.id, split.id, prose.id, row.id]))
    expect(changes[0].changed.block).not.toContain(alias.id)
    expect(engine.getBlock(split.id)).toMatchObject({ last_edited_time: split.last_edited_time, properties: { title: [
      ['发布', [['b'], ...live(next)]], ['路线图', live(next)], ['参照']
    ] } })
    expect(engine.getBlock(alias.id)).toEqual(alias)
    expect(engine.getBlock(row.id)?.properties.col_1).toEqual([[next, live(next)]])
    expect(engine.getBlock(row.id)?.properties.cells).toEqual(['legacy string', [[next, live(next)]]])
    expect(engine.search(next).map(hit => hit.blockId)).toEqual(expect.arrayContaining([target.id, prose.id, row.id]))
    expect(engine.search(previous)).toEqual([])
    expect(exportPageToMarkdown(engine, source.id)).toContain('[' + next + '](')
    expect(engine.getPageHistory(source.id).map(record => record.id)).toEqual(timeline)
    engine.undo()
    expect(engine.getBlock(split.id)?.properties.title).toEqual(split.properties.title)
    expect(engine.getBlock(row.id)?.properties.col_1).toEqual(row.properties.col_1)
    expect(engine.getBlock(alias.id)).toEqual(alias)
    engine.redo()
    // A clipboard captured before the rename and a delayed write both use the latest label.
    engine.updateBlockProperties(prose.id, { title: [[previous, live(previous)], ['补记']] })
    expect(engine.getBlock(prose.id)?.properties.title).toEqual([[next, live(next)], ['补记']])
  })

  it('migrates legacy full-title references on open and keeps written labels intact', () => {
    const space = engine.getSpaces()[0]
    const target = engine.createPage({ parentId: space.id, parentTable: 'space', title: '旧名字' })
    const source = engine.createPage({ parentId: space.id, parentTable: 'space', title: '来源' })
    const paragraph = engine.createBlock({ parentId: source.id, type: 'text', properties: { title: [
      ['旧名字', [['p', target.id]]], [' '], ['手写文字', [['p', target.id]]]
    ] } })
    engine.db.run('DELETE FROM kv_state WHERE key = ?', 'live_page_mentions_version')
    engine.close()
    engine = new TopiaEngine({ workspaceDir: tmpDir })
    engine.updateBlockProperties(target.id, { title: [['新名字']] })
    expect(engine.getBlock(paragraph.id)?.properties.title).toEqual([
      ['新名字', [['p', target.id, '新名字']]], [' '], ['手写文字', [['p', target.id]]]
    ])
  })

  it('creates a named child and replaces the exact inline command in one undoable write', () => {
    const parentPageId = engine.getSpaces()[0].pages[0]
    const name = '冬季 发布清单'
    const prefix = '查看 '
    const suffix = ' 下周更新'
    const query = '[[' + name
    const expectedText = prefix + query + suffix
    const source = engine.createBlock({ parentId: parentPageId, type: 'bulleted_list', properties: { title: [
      [prefix, [['b']]], [query], [suffix, [['i']]]
    ] } })
    const input = { parentPageId, sourceBlockId: source.id, from: prefix.length, to: prefix.length + query.length, expectedText }
    const initialChildren = engine.getBlock(parentPageId)!.content
    const changes: WorkspaceChangeEvent[] = []
    engine.subscribe(event => changes.push(event))
    expect(() => engine.createReferencedSubpage({ ...input, expectedText: '旧版本' })).toThrow(/段落已变化/)
    expect(engine.getBlock(parentPageId)?.content).toEqual(initialChildren)
    expect(changes).toEqual([])

    const result = engine.createReferencedSubpage(input)
    expect(result.caret).toBe(prefix.length + name.length)
    expect(result.source).toMatchObject({ type: 'bulleted_list', properties: { title: [
      [prefix, [['b']]], [name, [['p', result.pageId, name]]], [suffix, [['i']]]
    ] } })
    expect(engine.getBlock(result.pageId)).toMatchObject({
      parent_id: parentPageId, parent_table: 'block', properties: { title: [[name]] }, format: { page_inline_parent_id: parentPageId }
    })
    expect(engine.getPageTree().find(page => page.id === parentPageId)?.children.some(page => page.id === result.pageId)).toBe(true)
    expect(exportPageToMarkdown(engine, parentPageId).match(/\[冬季 发布清单\]\(/g)).toHaveLength(1)
    expect(changes).toHaveLength(1)
    expect(changes[0].changed.block).toEqual(expect.arrayContaining([parentPageId, source.id, result.pageId]))

    engine.undo()
    expect(engine.getBlock(source.id)?.properties.title).toEqual(source.properties.title)
    expect(engine.getBlock(result.pageId)).toBeUndefined()
    expect(engine.getBlock(parentPageId)?.content).toEqual(initialChildren)
    engine.redo()
    expect(engine.getBlock(result.pageId)?.parent_id).toBe(parentPageId)
    expect(engine.getBlock(source.id)?.properties.title).toEqual(result.source.properties.title)
    expect(() => engine.createReferencedSubpage(input)).toThrow(/段落已变化/)

    const copiedParent = engine.duplicateBlock(parentPageId)
    const copiedChild = copiedParent.content.map(id => engine.getBlock(id)).find(isInlineSubpage)
    expect(copiedChild?.parent_id).toBe(copiedParent.id)
    expect(isInlineSubpage(engine.duplicateBlock(result.pageId))).toBe(false)
    engine.moveBlock({ blockId: result.pageId, targetParentId: copiedParent.id, targetParentTable: 'block' })
    expect(isInlineSubpage(engine.getBlock(result.pageId))).toBe(false)
  })

  it('rolls back subpage creation if the paragraph write fails', () => {
    const parentPageId = engine.getSpaces()[0].pages[0]
    const expectedText = '+明天的计划'
    const source = engine.createBlock({ parentId: parentPageId, type: 'text', title: expectedText })
    const before = engine.getBlock(parentPageId)
    const history = engine.getRecentTransactions(1)
    engine.db.exec(`CREATE TEMP TRIGGER reject_reference BEFORE UPDATE OF properties ON blocks
      WHEN OLD.id = '${source.id}' BEGIN SELECT RAISE(ABORT, 'test write failed'); END;`)
    expect(() => engine.createReferencedSubpage({ parentPageId, sourceBlockId: source.id, from: 0, to: expectedText.length, expectedText }))
      .toThrow('test write failed')
    expect(engine.getBlock(parentPageId)).toEqual(before)
    expect(engine.getBlock(source.id)).toEqual(source)
    expect(engine.getRecentTransactions(1)).toEqual(history)
    expect(engine.search('明天的计划', 10, { titleOnly: true })).toEqual([])
  })

  it('searches writable creation locations and commits a referenced page to a space, page or database', () => {
    const space = engine.getSpaces()[0]
    const parentPageId = space.pages[0]
    const folder = engine.createPage({ parentId: parentPageId, parentTable: 'block', title: '团队资料' })
    const inaccessible = engine.createPage({ parentId: folder.id, parentTable: 'block', title: '归档资料' })
    engine.updateBlockFormat(inaccessible.id, { page_locked: true })
    const db = engine.createDatabase({ parentId: folder.id, parentTable: 'block', inline: true, name: '资料清单' })
    const template = engine.createDatabaseTemplate(db.collection.id)
    engine.createBlock({ parentId: template.id, type: 'text', title: '模板正文' })
    engine.setDatabaseDefaultTemplate(db.collection.id, null, template.id)
    expect(engine.searchPageCreationLocations('资料')).toEqual([
      expect.objectContaining({ type: 'page', id: folder.id }),
      expect.objectContaining({ type: 'database', id: db.collection.id, path: expect.arrayContaining(['团队资料']) })
    ])
    expect(engine.searchPageCreationLocations('').map(location => location.id)).toContain(space.id)

    const raw = '+交付说明'
    const source = engine.createBlock({ parentId: parentPageId, type: 'text', title: raw })
    const input = { parentPageId, sourceBlockId: source.id, from: 0, to: raw.length, expectedText: raw }
    expect(() => engine.createReferencedPage({ ...input, destination: { type: 'page', id: inaccessible.id } })).toThrow(/位置已不可用/)
    expect(engine.getBlock(source.id)?.properties.title).toEqual([[raw]])

    for (const [type, id, table] of [['space', space.id, 'space'], ['page', folder.id, 'block'], ['database', db.collection.id, 'collection']] as const) {
      const result = engine.createReferencedPage({ ...input, destination: { type, id } })
      const created = engine.getBlockSubtree(result.pageId)!
      expect(created.root).toMatchObject({ parent_id: id, parent_table: table, properties: { title: [['交付说明']] } })
      expect(created.root.format.page_inline_parent_id).toBeUndefined()
      expect(engine.resolveWorkspaceLink(workspaceLink({ pageId: result.pageId }))?.pageId).toBe(result.pageId)
      expect(result.source.properties.title).toEqual([['交付说明', [['p', result.pageId, '交付说明']]], [' ']])
      if (type === 'database') expect(created.blocks[created.root.content[0]]?.properties.title).toEqual([['模板正文']])
      engine.undo()
      expect(engine.getBlock(result.pageId)).toBeUndefined()
      expect(engine.getBlock(source.id)?.properties.title).toEqual([[raw]])
      engine.redo()
      expect(engine.getBlock(result.pageId)?.parent_id).toBe(id)
      engine.undo()
    }
  })

  it('replaces media in place and restores the original file in one undo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const original = engine.putAsset({ filename: 'before.png', mimeType: 'image/png', data: Uint8Array.of(17) })
    const source = AssetStore.getProtocolUrl(original.id)
    const image = engine.createBlock({
      parentId, type: 'image',
      properties: { title: [['before.png']], source: [[source]], caption: [['保留这句说明', [['b']]]] },
      format: { block_width: 320, media_alignment: 'right', display_source: source }
    })
    engine.createBlock({ parentId, type: 'text', properties: { title: [['Still after the image']] } })
    const beforeOrder = engine.getBlock(parentId)!.content
    const replacement = { filename: '新图.webp', mimeType: '', data: Uint8Array.of(21) }

    expect(() => engine.replaceBlockAttachment(image.id, source, { ...replacement, filename: 'wrong.pdf' })).toThrow(/相同/)
    expect(engine.getBlock(image.id)?.format.display_source).toBe(source)
    const updated = engine.replaceBlockAttachment(image.id, source, replacement)
    const after = updated.format.display_source!
    expect(after).not.toBe(source)
    expect(engine.getAsset(after.slice('topia-asset://'.length))?.mime_type).toBe('image/webp')
    expect(updated).toMatchObject({
      id: image.id, type: 'image', parent_id: parentId,
      properties: { title: [['新图.webp']], caption: image.properties.caption, source: [[after]] },
      format: { block_width: 320, media_alignment: 'right', display_source: after }
    })
    expect(engine.getBlock(parentId)?.content).toEqual(beforeOrder)
    expect(() => engine.replaceBlockAttachment(image.id, source, replacement)).toThrow(/已更改/)
    engine.undo()
    expect(engine.getBlock(image.id)?.properties).toEqual(image.properties)
    expect(engine.getBlock(image.id)?.format).toEqual(image.format)
    expect(engine.resolveAssetFilePath(original.id)).toBeDefined()
    engine.redo()
    expect(engine.getBlock(image.id)?.format.display_source).toBe(after)

    engine.updateBlockFormat(parentId, { page_locked: true })
    expect(() => engine.replaceBlockAttachment(image.id, after, replacement)).toThrow(/不可编辑/)
  })

  it('deduplicates local assets by SHA-256 and emits typed change events', () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])
    const first = engine.putAsset({
      filename: 'diagram.png',
      mimeType: 'image/png',
      data: bytes
    })
    const second = engine.putAsset({
      filename: 'diagram-copy.png',
      mimeType: 'image/png',
      data: bytes
    })

    expect(second.id).toBe(first.id)
    expect(AssetStore.getProtocolUrl(first.id)).toBe(`topia-asset://${first.id}`)
    const resolved = engine.resolveAssetFilePath(first.id)
    expect(resolved?.asset.size_bytes).toBe(bytes.byteLength)

    const events: WorkspaceChangeEvent[] = []
    const unsub = engine.subscribe((e) => events.push(e))
    const space = engine.getSpaces()[0]
    const mcpPage = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Created by AGY MCP',
      author: 'mcp'
    })
    unsub()

    expect(events).toHaveLength(1)
    expect(events[0].author).toBe('mcp')
    expect(events[0].changed.block).toContain(mcpPage.id)
  })

  it.each(HEADING_TYPES)('keeps %s for title text split onto the next line', type => {
    const parentId = engine.getSpaces()[0].pages[0]
    const title: RichText = [['⚡'], ['充电菜单', [['b']]]]
    const heading = engine.createBlock({ parentId, type, properties: { title } })
    const section = engine.createBlock({ parentId: heading.id, type: 'toggle_header_3', title: '运动类' })
    const tail = engine.splitBlock(heading.id, [title[0]], [title[1]])
    expect(tail).toMatchObject({ type, parent_id: parentId, properties: { title: [title[1]] } })
    expect(engine.getBlock(heading.id)?.content).toEqual([section.id])
    expect(engine.getBlock(parentId)?.content.slice(-2)).toEqual([heading.id, tail.id])
    engine.undo()
    expect(engine.getBlock(tail.id)).toBeUndefined()
    expect(engine.getBlock(heading.id)?.properties.title).toEqual(title)
    expect(engine.splitBlock(heading.id, title, []).type).toBe('text')
  })

  it('keeps a collapsed toggle heading at the same level when splitting its title', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const heading = engine.createBlock({
      parentId, type: 'toggle_header_3', title: '标题正文', format: { toggle_collapsed: true }
    })
    const next = engine.splitBlock(heading.id, [['标题']], [['正文']])
    expect(next).toMatchObject({ parent_id: parentId, type: 'toggle_header_3',
      format: { toggle_collapsed: true }, properties: { title: [['正文']] } })
  })

  it('splits an expanded toggle heading into a child heading of the same level and reverses the split', () => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const toggle = engine.createBlock({ parentId: page.id, type: 'toggle_header_2',
      properties: { title: [['标题'], ['正文', [['i']]]] }, format: { toggle_collapsed: true } })
    const existing = engine.createBlock({ parentId: toggle.id, type: 'text', title: '已有正文' })
    // A workspace search hit can reveal this saved, closed toggle for the current reader.
    const first = engine.splitBlock(toggle.id, [['标题']], [['正文', [['i']]]], undefined, 'user', true)
    expect(engine.getBlock(toggle.id)).toMatchObject({ content: [first.id, existing.id],
      format: { toggle_collapsed: true }, properties: { title: [['标题']] } })
    expect(first).toMatchObject({ parent_id: toggle.id, type: 'sub_header', properties: { title: [['正文', [['i']]]] } })
    engine.undo()
    expect(engine.getBlock(first.id)).toBeUndefined()
    expect(engine.getBlock(toggle.id)).toMatchObject({ content: [existing.id], properties: toggle.properties })
    engine.redo()
    expect(engine.getBlock(toggle.id)?.content).toEqual([first.id, existing.id])
  })

  it('adds editable content to an empty toggle only once across two readers', () => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const toggle = engine.createBlock({ parentId: page.id, type: 'toggle' })
    const secondReader = new TopiaEngine({ workspaceDir: tmpDir })
    try {
      const child = engine.ensureToggleChild(toggle.id)
      const latest = engine.getRecentTransactions(1)[0].id
      expect(secondReader.ensureToggleChild(toggle.id).id).toBe(child.id)
      expect(engine.getRecentTransactions(1)[0].id).toBe(latest)
      expect(engine.getBlock(toggle.id)?.content).toEqual([child.id])
      engine.undo()
      expect(secondReader.getBlock(toggle.id)?.content).toEqual([])
    } finally {
      secondReader.close()
    }
  })

  it('keeps following headings and paragraphs independent when a toggle heading is opened or closed', () => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const section = engine.createBlock({ parentId: page.id, type: 'toggle_header_2', title: 'Section' })
    const existing = engine.createBlock({ parentId: section.id, type: 'text', title: 'Existing child' })
    const body = engine.createBlock({ parentId: page.id, type: 'text', title: 'Section text' })
    const sub = engine.createBlock({ parentId: page.id, type: 'toggle_header_3', title: 'Subsection',
      format: { toggle_collapsed: true } })
    const deep = engine.createBlock({ parentId: page.id, type: 'heading_4', title: 'Lower heading' })
    const peer = engine.createBlock({ parentId: page.id, type: 'sub_header', title: 'Next section' })
    const trailing = engine.createBlock({ parentId: page.id, type: 'text', title: 'Outside the section' })
    const before = engine.getBlock(page.id)!.content

    engine.updateBlockFormat(section.id, { toggle_collapsed: true })
    expect(engine.getBlock(page.id)?.content).toEqual(before)
    expect(engine.getBlock(section.id)).toMatchObject({
      content: [existing.id], format: { toggle_collapsed: true }
    })
    expect(engine.getBlock(sub.id)?.format.toggle_collapsed).toBe(true)
    for (const id of [body.id, sub.id, deep.id, peer.id, trailing.id]) expect(engine.getBlock(id)?.parent_id).toBe(page.id)

    engine.undo()
    expect(engine.getBlock(page.id)?.content).toEqual(before)
    expect(engine.getBlock(section.id)?.content).toEqual([existing.id])
    expect(engine.getBlock(sub.id)?.parent_id).toBe(page.id)
    expect(engine.getBlock(section.id)?.format.toggle_collapsed).toBeUndefined()
    engine.redo()
    engine.updateBlockFormat(section.id, { toggle_collapsed: false })
    expect(engine.getBlock(sub.id)?.format.toggle_collapsed).toBe(true)
    engine.updateBlockFormat(sub.id, { toggle_collapsed: false })
    expect(engine.getBlock(sub.id)).toMatchObject({ content: [], format: { toggle_collapsed: false } })
    expect(engine.getBlock(page.id)?.content).toEqual(before)
  })

  it('nests or copies a block into a toggle only when requested', () => {
    const page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' })
    const section = engine.createBlock({ parentId: page.id, type: 'toggle_header_4', title: 'Small heading' })
    const body = engine.createBlock({ parentId: page.id, type: 'text', title: 'Section text' })
    const boundary = engine.createBlock({ parentId: page.id, type: 'header', title: 'Higher heading' })
    const toggle = engine.createBlock({ parentId: page.id, type: 'toggle', title: 'Ordinary toggle' })
    const following = engine.createBlock({ parentId: page.id, type: 'text', title: 'Independent paragraph' })

    expect(engine.indentBlock(body.id)?.parent_id).toBe(section.id)
    expect(engine.getBlock(section.id)?.content).toEqual([body.id])
    expect(engine.outdentBlock(body.id)?.parent_id).toBe(page.id)
    expect(engine.getBlock(section.id)?.content).toEqual([])
    const copied = engine.duplicateBlockAt(boundary.id, section.id, 'inside')
    expect(copied.parent_id).toBe(section.id)
    expect(engine.getBlock(page.id)?.content).toEqual([section.id, body.id, boundary.id, toggle.id, following.id])
    engine.undo()
    expect(engine.getBlock(section.id)?.content).toEqual([])
    engine.updateBlockFormat(toggle.id, { toggle_collapsed: true })
    expect(engine.getBlock(toggle.id)?.content).toEqual([])
  })

  it('splits, merges, duplicates, indents/outdents, and wraps blocks into columns atomically', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Editor Ops'
    })
    const b1 = engine.createBlock({ parentId: page.id, type: 'text', title: 'Hello World' })
    const b2 = engine.splitBlock(b1.id, [['Hello ']], [['World']])

    expect(richTextToPlainText(engine.getBlock(b1.id)?.properties.title)).toBe('Hello ')
    expect(richTextToPlainText(engine.getBlock(b2.id)?.properties.title)).toBe('World')
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, b2.id])

    // Indent b2 under b1, then outdent back
    engine.indentBlock(b2.id)
    expect(engine.getBlock(b1.id)?.content).toEqual([b2.id])
    engine.outdentBlock(b2.id)
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, b2.id])

    // Duplicate b1
    const dup = engine.duplicateBlock(b1.id)
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, dup.id, b2.id])

    // Merge dup into b1
    engine.mergeBlocks(dup.id, b1.id, [['Hello Hello ']])
    expect(engine.getBlock(dup.id)?.alive).toBe(false)
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, b2.id])

    // Wrap b1 and b2 into 2 columns
    engine.wrapBlocksInColumns(b1.id, b2.id, 'right')
    const pageAfterCol = engine.getBlock(page.id)!
    expect(pageAfterCol.content).toHaveLength(1)
    const colList = engine.getBlock(pageAfterCol.content[0])!
    expect(colList.type).toBe('column_list')
    expect(colList.content).toHaveLength(2)

    // Move b2 back out of its column and collapse empty column automatically
    const rightColId = colList.content[1]
    engine.moveBlock({
      blockId: b2.id,
      targetParentId: page.id,
      targetParentTable: 'block'
    })
    engine.cleanupEmptyColumn(rightColId)
    expect(engine.getBlock(page.id)?.content).toEqual([b1.id, b2.id])
    expect(engine.getBlock(colList.id)?.alive).toBe(false)

    // Comments
    const comment = engine.addComment(page.id, 'Looks solid!')
    expect(engine.listComments(page.id)).toHaveLength(1)
    engine.resolveComment(comment.id, true)
    expect(engine.listComments(page.id)[0].resolved).toBe(true)
  })
})
