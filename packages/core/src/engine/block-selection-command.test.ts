import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TopiaEngine, type BlockSelectionCommand, type BlockType } from '../index.js'

describe('editSelectedBlocks', () => {
  let dir: string, page: string, engine: TopiaEngine
  const add = (parentId = page, type: BlockType = 'text') => engine.createBlock({ parentId, type }).id
  const block = (id: string) => engine.getBlock(id)!
  const children = (id = page) => block(id).content
  const edit = (ids: string[], command: BlockSelectionCommand, revealed?: string[]) =>
    engine.editSelectedBlocks(page, ids, command, revealed)
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ln-selection-'))
    engine = new TopiaEngine({ workspaceDir: dir, inMemory: true })
    page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' }).id
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('duplicates ordered runs in one reversible event and remaps references between runs', () => {
    const a = add(page, 'synced_block'), child = add(a), b = add(), gap = add()
    const ref = engine.createSyncedReference(a, gap).id
    const event = vi.fn()
    engine.subscribe(event)
    const [ac, bc, rc] = edit([ref, b, child, a, b], 'duplicate')
    const verify = () => {
      expect(children()).toEqual([a, b, ac, bc, gap])
      expect(children(gap)).toEqual([ref, rc])
      expect(block(rc).format.synced_source_id).toBe(ac)
      expect(children(ac)).toHaveLength(1)
      expect(children(ac)[0]).not.toBe(child)
      expect(block(children(ac)[0]).parent_id).toBe(ac)
    }
    verify()
    expect(event).toHaveBeenCalledTimes(1)
    engine.undo()
    expect(children()).toEqual([a, b, gap])
    expect(children(gap)).toEqual([ref])
    engine.redo()
    verify()
  })

  it('drops selected roots into a closed toggle in document order and undoes the move and expansion together', () => {
    const first = add(page, 'page'), child = add(first), anchor = add(page, 'toggle'), existing = add(anchor), second = add()
    engine.updateBlockFormat(anchor, { toggle_collapsed: true })
    expect(edit([second, first], { type: 'drop', targetId: anchor, placement: 'inside', copy: false })).toEqual([first, second])
    expect(children(anchor)).toEqual([existing, first, second])
    expect(children(first)).toEqual([child])
    expect(block(anchor).format.toggle_collapsed).toBe(false)
    engine.undo()
    expect(children()).toEqual([first, anchor, second])
    expect(children(anchor)).toEqual([existing])
    expect(block(anchor).format.toggle_collapsed).toBe(true)
  })

  it('arranges adjacent images into reversible column rows without moving surrounding content', () => {
    const before = add()
    const images = Array.from({ length: 7 }, () => add(page, 'image'))
    const after = add()
    const event = vi.fn()
    engine.subscribe(event)
    expect(edit([...images].reverse(), { type: 'arrangeMedia' })).toEqual(images)
    const [first, ...lists] = children()
    expect(first).toBe(before)
    expect(lists.pop()).toBe(after)
    expect(lists.map(id => children(id).length)).toEqual([3, 2, 2])
    expect(lists.flatMap(id => children(id).flatMap(children))).toEqual(images)
    expect(lists.every(id => block(id).type === 'column_list' && block(id).format.media_column_layout === 'images')).toBe(true)
    expect(event).toHaveBeenCalledTimes(1)
    engine.undo()
    expect(children()).toEqual([before, ...images, after])
    expect(images.every(id => block(id).parent_id === page)).toBe(true)
    engine.redo()
    expect(children()).toEqual([before, ...lists, after])
  })

  it('groups videos in pairs and leaves intervening content in place', () => {
    const legacy = engine.createBlock({ parentId: page, type: 'file', title: 'clip.mov' }).id
    const video = add(page, 'video')
    const image = add(page, 'image')
    const gap = add()
    const other = add(page, 'video')
    const original = children()
    expect(() => edit([legacy, other], { type: 'arrangeMedia' })).toThrow('adjacent')
    expect(() => edit([image, gap], { type: 'arrangeMedia' })).toThrow('images or videos')
    expect(children()).toEqual(original)
    edit([image, video, legacy], { type: 'arrangeMedia' })
    const list = children()[0]
    expect(block(list).format.media_column_layout).toBe('videos')
    expect(children(list).flatMap(children)).toEqual([legacy, video])
    expect(children()).toEqual([list, image, gap, other])
  })

  it('copies selection references together and creates a single column for the copies', () => {
    const first = add(page, 'synced_block'), target = add(), second = engine.createSyncedReference(first, page).id
    const [newSource, newRef] = edit([second, first], { type: 'drop', targetId: target, placement: 'left', copy: true })
    const columnList = children()[1]
    const [left, right] = children(columnList)
    expect(block(columnList).type).toBe('column_list')
    expect(children(left)).toEqual([newSource, newRef])
    expect(children(right)).toEqual([target])
    expect(block(newRef).format.synced_source_id).toBe(newSource)
    expect(block(second).format.synced_source_id).toBe(first)
    engine.undo()
    expect(children()).toEqual([first, target, second])
    expect(engine.getBlock(newRef)).toBeUndefined()
  })

  it('preserves selection order after a sibling and rejects a target inside a selected subtree', () => {
    const first = add(page, 'toggle'), nested = add(first), second = add(), anchor = add()
    expect(() => edit([second, first], { type: 'drop', targetId: nested, placement: 'before', copy: false })).toThrow(/subtree/)
    expect(children()).toEqual([first, second, anchor])
    expect(edit([second, first], { type: 'drop', targetId: anchor, placement: 'after', copy: false })).toEqual([first, second])
    expect(children()).toEqual([anchor, first, second])
    expect(children(first)).toEqual([nested])
  })

  it('copies selected roots together to the end of another editable page', () => {
    const source = add(page, 'synced_block'), child = add(source), ref = engine.createSyncedReference(source, page).id
    const destination = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' }).id
    const existing = add(destination)
    engine.updateBlockFormat(destination, { page_locked: true })
    expect(() => edit([source, ref], { type: 'copyTo', pageId: destination })).toThrow(/editable/)
    engine.updateBlockFormat(destination, { page_locked: false })
    const [a, b] = edit([ref, child, source], { type: 'copyTo', pageId: destination })
    expect(children()).toEqual([source, ref])
    expect(children(destination)).toEqual([existing, a, b])
    expect(block(a).parent_id).toBe(destination)
    expect(children(a)[0]).not.toBe(child)
    expect(block(b).format.synced_source_id).toBe(a)
    engine.undo()
    expect(children(destination)).toEqual([existing])
    expect(engine.getBlock(a)).toBeUndefined()
    engine.redo()
    expect(children(destination)).toEqual([existing, a, b])
  })

  it.each(['moveUp', 'moveDown'] as const)('moves each run one sibling for %s and returns the new preorder', command => {
    const a = add(), b = add(), p = add(), x = add(p), y = add(p), c = add(), d = add()
    const result = edit([c, y, b, a], command)
    if (command === 'moveUp') {
      expect(children()).toEqual([a, b, c, p, d])
      expect(children(p)).toEqual([y, x])
      expect(result).toEqual([a, b, c, y])
    } else {
      expect(children()).toEqual([p, a, b, d, c])
      expect(children(p)).toEqual([x, y])
      expect(result).toEqual([y, a, b, c])
    }
    engine.undo()
    expect(children()).toEqual([a, b, p, c, d])
    expect(children(p)).toEqual([x, y])
  })

  it('indents consecutive roots after existing children and skips non-nestable predecessors', () => {
    const p = add(), x = add(p), a = add(), b = add(), leaf = add(page, 'divider'), c = add()
    expect(edit([c, b, a], 'indent')).toEqual([a, b, c])
    expect(children()).toEqual([p, leaf, c])
    expect(children(p)).toEqual([x, a, b])
    expect(children(leaf)).toEqual([])
  })

  it('requires every collapsed ancestor to be revealed for this edit', () => {
    const outer = add(page, 'toggle_header_1'), inner = add(outer, 'toggle')
    const first = add(inner), second = add(inner)
    for (const id of [inner, outer]) engine.updateBlockFormat(id, { toggle_collapsed: true })
    const event = vi.fn()
    engine.subscribe(event)
    for (const revealed of [undefined, [], [inner], [outer], [second]]) {
      expect(() => edit([second], 'moveUp', revealed)).toThrow('hidden')
    }
    expect(event).not.toHaveBeenCalled()
    expect(edit([second], 'moveUp', [outer, inner])).toEqual([second])
    expect(children(inner)).toEqual([second, first])
    expect(event).toHaveBeenCalledTimes(1)
    expect(() => edit([second], 'moveDown')).toThrow('hidden')
    engine.undo()
    expect(children(inner)).toEqual([first, second])
    for (const id of [inner, outer]) expect(block(id).format.toggle_collapsed).toBe(true)
  })

  it('indents into a revealed toggle while preserving its persisted disclosure', () => {
    const toggle = add(page, 'toggle'), child = add(toggle), a = add(), b = add()
    engine.updateBlockFormat(toggle, { toggle_collapsed: true })
    expect(edit([b, a], 'indent')).toEqual([a, b])
    expect(children(toggle)).toEqual([child])
    expect(edit([b, a], 'indent', [toggle])).toEqual([a, b])
    expect(children(toggle)).toEqual([child, a, b])
    expect(block(toggle).format.toggle_collapsed).toBe(true)
    engine.undo()
    expect(children()).toEqual([toggle, a, b])
    expect(block(toggle).format.toggle_collapsed).toBe(true)
  })

  it('enforces page boundaries, attachment and locks with revealed toggle IDs', () => {
    const toggle = add(page, 'toggle'), sub = add(toggle, 'page'), foreign = add(sub), detached = add(toggle)
    engine.updateBlockFormat(toggle, { toggle_collapsed: true })
    engine.tx.commit({ operations: [{ table: 'block', id: toggle, path: ['content'], command: 'listRemove', args: { id: detached } }] })
    expect(() => edit([foreign], 'duplicate', [toggle, sub])).toThrow('hidden')
    expect(() => edit([detached], 'duplicate', [toggle])).toThrow('Detached')
    engine.updateBlockFormat(page, { page_locked: true })
    expect(() => edit([sub], 'duplicate', [toggle, page])).toThrow('editable page')
    expect(children(toggle)).toEqual([sub])
  })

  it('outdents separated runs after each parent in order without crossing the page', () => {
    const boundary = add(), p = add(), a = add(p), b = add(p), gap = add(p), c = add(p)
    const q = add(), x = add(q), y = add(q)
    expect(edit([y, c, b, x, a, boundary], 'outdent')).toEqual([boundary, a, b, c, x, y])
    expect(children()).toEqual([boundary, p, a, b, c, q, x, y])
    expect(children(p)).toEqual([gap])
    expect(children(q)).toEqual([])
    expect([a, b, c, x, y].map(id => block(id).parent_id)).toEqual(Array(5).fill(page))
  })

  it('keeps boundary no-ops out of history', () => {
    const a = add(), b = add()
    const event = vi.fn()
    engine.subscribe(event)
    for (const command of ['moveUp', 'moveDown', 'indent', 'outdent'] as const) {
      expect(edit([b, a], command)).toEqual([a, b])
    }
    expect(event).not.toHaveBeenCalled()
  })

  it('moves outer roots across pages in document order in one undo', () => {
    const dest = add(page, 'page'), existing = add(dest), p = add(), a = add(p), b = add(), child = add(b)
    const event = vi.fn()
    engine.subscribe(event)
    expect(edit([child, b, a], { type: 'moveTo', pageId: dest })).toEqual([a, b])
    expect(children(dest)).toEqual([existing, a, b])
    expect(children(b)).toEqual([child])
    expect(children()).toEqual([dest, p])
    expect(event).toHaveBeenCalledTimes(1)
    engine.undo()
    expect(children(dest)).toEqual([existing])
    expect(children(p)).toEqual([a])
    expect(children()).toEqual([dest, p, b])
  })

  it('appends nested pages and full-page databases to the destination sidebar in document order', () => {
    const space = engine.getSpaces()[0]
    const destination = { ...space, id: 'destination-space', pages: [] }
    engine.tx.commit({ operations: [{ table: 'space', id: destination.id, path: [], command: 'set', args: destination }] })
    const existing = engine.createPage({ parentTable: 'space', parentId: destination.id }).id
    const container = add(), a = add(container, 'page'), body = add(a)
    const db = engine.createDatabase({ parentId: page, parentTable: 'block', inline: false, withExamples: false })
    const b = db.block.id
    const row = engine.createDatabaseRow(db.collection.id).id
    const sidebar = () => engine.getPageTree(destination.id).map(node => node.id)
    const verifyMoved = () => {
      expect(sidebar()).toEqual([existing, a, b])
      for (const id of [a, b]) expect(block(id)).toMatchObject({ parent_table: 'space', parent_id: destination.id })
      expect(children()).toEqual([container])
      expect(children(container)).toEqual([])
      expect(children(a)).toEqual([body])
      expect(block(row).parent_id).toBe(db.collection.id)
    }

    const event = vi.fn()
    engine.subscribe(event)
    expect(edit([b, a, a], { type: 'moveToSpace', spaceId: destination.id })).toEqual([a, b])
    verifyMoved()
    expect(event).toHaveBeenCalledTimes(1)
    engine.undo()
    expect(sidebar()).toEqual([existing])
    expect(children(container)).toEqual([a])
    expect(children()).toEqual([container, b])
    expect(block(a)).toMatchObject({ parent_table: 'block', parent_id: container })
    expect(block(b)).toMatchObject({ parent_table: 'block', parent_id: page })
    engine.redo()
    verifyMoved()
  })

  it('rolls back a mixed group and rejects direct moves of text and inline databases to a space', () => {
    const space = engine.getSpaces()[0]
    const a = add(page, 'page'), text = add()
    const db = engine.createDatabase({ parentId: page, parentTable: 'block', inline: true, withExamples: false })
    const previous = engine.getRecentTransactions(1)[0].id
    const event = vi.fn()
    engine.subscribe(event)
    for (const id of [text, db.block.id]) {
      expect(() => engine.moveBlock({ blockId: id, targetParentId: space.id, targetParentTable: 'space' })).toThrow('Only pages')
      expect(() => edit([id, a], { type: 'moveToSpace', spaceId: space.id })).toThrow('Only pages')
    }
    expect(children()).toEqual([a, text, db.block.id])
    for (const id of children()) expect(block(id)).toMatchObject({ parent_table: 'block', parent_id: page })
    expect(engine.getSpaces()[0].pages).toEqual(space.pages)
    expect(engine.getRecentTransactions(1)[0].id).toBe(previous)
    expect(event).not.toHaveBeenCalled()
  })

  it('requires a live destination space', () => {
    const a = add(page, 'page')
    const dead = { ...engine.getSpaces()[0], id: 'trashed-space', pages: [], alive: false }
    engine.tx.commit({ operations: [{ table: 'space', id: dead.id, path: [], command: 'set', args: dead }] })
    for (const spaceId of ['missing', page, dead.id]) {
      expect(() => edit([a], { type: 'moveToSpace', spaceId })).toThrow('Destination workspace')
    }
    expect(children()).toEqual([a])
    expect(block(a).parent_id).toBe(page)
  })

  it('uses current sibling order when appending to the same page', () => {
    const first = add(), second = add(), third = add(), last = add()
    engine.moveBlock({ blockId: third, targetParentId: page, targetParentTable: 'block', beforeId: first })
    expect(edit([second, third], { type: 'moveTo', pageId: page })).toEqual([third, second])
    expect(children()).toEqual([first, last, third, second])
    const event = vi.fn()
    engine.subscribe(event)
    edit([second, third], { type: 'moveTo', pageId: page })
    expect(event).not.toHaveBeenCalled()
  })

  it('accepts a live row page and rejects a move that would cycle through its collection', () => {
    const db = engine.createDatabase({ parentId: page, parentTable: 'block', inline: true, withExamples: false })
    const row = engine.createDatabaseRow(db.collection.id).id
    const a = add(), x = add(row)
    const event = vi.fn()
    engine.subscribe(event)
    expect(() => edit([a, db.block.id], { type: 'moveTo', pageId: row })).toThrow('subtree')
    expect(event).not.toHaveBeenCalled()
    expect(edit([a], { type: 'moveTo', pageId: row })).toEqual([a])
    expect(children(row)).toEqual([x, a])
    expect(engine.editSelectedBlocks(row, [a], 'moveUp')).toEqual([a])
    expect(children(row)).toEqual([a, x])
  })

  it('rejects a detached current page and destinations in the trash', () => {
    const a = add(), dest = add(page, 'page'), detached = add(page, 'page'), x = add(detached)
    engine.trashBlock(dest)
    engine.tx.commit({ operations: [{ table: 'block', id: page, path: ['content'], command: 'listRemove', args: { id: detached } }] })
    const event = vi.fn()
    engine.subscribe(event)
    expect(() => edit([a], { type: 'moveTo', pageId: dest })).toThrow()
    expect(() => engine.editSelectedBlocks(detached, [x], { type: 'color', color: 'red' })).toThrow()
    expect(block(a).parent_id).toBe(page)
    expect(block(x).format.block_color).toBeUndefined()
    expect(event).not.toHaveBeenCalled()
  })

  it('applies and unsets color on every explicit selection and preserves other formatting', () => {
    const a = add(), b = add(a), c = add(a)
    engine.updateBlockFormat(b, { block_color: 'green', page_icon: 'x' })
    expect(edit([b, a, b], { type: 'color', color: 'red' })).toEqual([a])
    expect(block(a).format.block_color).toBe('red')
    expect(block(b).format).toMatchObject({ block_color: 'red', page_icon: 'x' })
    expect(block(c).format).not.toHaveProperty('block_color')
    edit([b, a], { type: 'color' })
    expect(block(b).format).toEqual({ page_icon: 'x' })
    expect(block(a).format).not.toHaveProperty('block_color')
    engine.undo()
    expect(block(a).format.block_color).toBe('red')
    expect(block(b).format.block_color).toBe('red')
    engine.undo()
    expect(block(a).format).not.toHaveProperty('block_color')
    expect(block(b).format.block_color).toBe('green')
  })

  it('rejects mixed stale, hidden and foreign selections, invalid destinations and locked pages atomically', () => {
    const a = add(), sub = add(page, 'page'), inside = add(sub), nested = add(sub, 'page')
    const toggle = add(page, 'toggle'), hidden = add(toggle), locked = add(page, 'page'), detached = add()
    engine.updateBlockFormat(toggle, { toggle_collapsed: true })
    engine.updateBlockFormat(locked, { page_locked: true })
    engine.tx.commit({ operations: [{ table: 'block', id: page, path: ['content'], command: 'listRemove', args: { id: detached } }] })
    const initial = children()
    const event = vi.fn()
    engine.subscribe(event)
    for (const id of [inside, page, 'missing', hidden, detached]) expect(() => edit([a, id], 'duplicate')).toThrow()
    for (const dest of [a, sub, nested, locked, 'missing']) {
      expect(() => edit([a, sub], { type: 'moveTo', pageId: dest })).toThrow()
    }
    expect(() => engine.editSelectedBlocks(locked, [], 'moveDown')).toThrow()
    expect(children()).toEqual(initial)
    expect(event).not.toHaveBeenCalled()
  })

  it('rolls back earlier moves when a later write fails', () => {
    const p = add(), a = add(), b = add()
    const move = engine.moveBlock.bind(engine)
    vi.spyOn(engine, 'moveBlock').mockImplementationOnce(move).mockImplementationOnce(() => { throw new Error('failed move') })
    const event = vi.fn()
    engine.subscribe(event)
    expect(() => edit([a, b], 'indent')).toThrow('failed move')
    expect(children()).toEqual([p, a, b])
    expect(children(p)).toEqual([])
    expect(block(a).parent_id).toBe(page)
    expect(event).not.toHaveBeenCalled()
  })
})
