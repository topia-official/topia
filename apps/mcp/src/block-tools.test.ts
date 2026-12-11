import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TopiaEngine } from '@topia/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editBlocks } from './block-tools.js'

describe('edit_blocks', () => {
  let dir: string, engine: TopiaEngine, parentId: string, anchorId: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-edit-blocks-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    parentId = engine.createPage({ parentTable: 'space', parentId: engine.getSpaces()[0].id }).id
    anchorId = engine.createBlock({
      parentId, type: 'text', properties: { title: [['left', [['b']]], [' middle '], ['right', [['i']]]] }
    }).id
  })

  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('applies mixed edits in order and undoes them together', () => {
    const other = engine.createBlock({ parentId, type: 'toggle' })
    const child = engine.createBlock({ parentId: other.id, type: 'text' })
    const notify = vi.fn()
    engine.eventBus.subscribe(notify)
    const { blockIds: [before, after, nested] } = editBlocks(engine, { operations: [
      { op: 'insert', parentId, beforeId: anchorId, text: 'before' },
      { op: 'insert', parentId, afterId: anchorId, type: 'quote', text: 'after' },
      { op: 'insert', parentId: other.id, text: 'last child' },
      { op: 'update', blockId: anchorId, text: 'left new right' },
      { op: 'move', blockId: child.id, parentId, beforeId: anchorId },
      { op: 'move', blockId: other.id, parentId, afterId: anchorId }
    ] })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(engine.getBlock(parentId)?.content).toEqual([before, child.id, anchorId, other.id, after])
    expect(engine.getBlock(child.id)?.parent_id).toBe(parentId)
    expect(engine.getBlock(after)?.type).toBe('quote')
    expect(engine.getBlock(other.id)?.content).toEqual([nested])
    expect(engine.getBlock(anchorId)?.properties.title).toEqual([['left', [['b']]], [' new '], ['right', [['i']]]])

    engine.tx.undo()
    expect(engine.getBlock(parentId)?.content).toEqual([anchorId, other.id])
    expect(engine.getBlock(other.id)?.content).toEqual([child.id])
    expect(engine.getBlock(child.id)?.parent_id).toBe(other.id)
    expect(engine.getBlock(before)).toBeUndefined()
    expect(engine.getBlock(nested)).toBeUndefined()
    expect(engine.getBlock(anchorId)?.properties.title?.[1]).toEqual([' middle '])
  })

  it('stores inline Markdown as rich text on insert, update and repair of existing literal text', () => {
    const source = '**先判断是否需要画图。** 图的价值在于把「关系」从需要推理变成一眼可见。'
    const legacy = engine.createBlock({ parentId, type: 'text', title: source })
    const { blockIds: [paragraph, code] } = editBlocks(engine, { operations: [
      { op: 'insert', parentId, text: source },
      { op: 'insert', parentId, type: 'code', text: '**x**' },
      { op: 'update', blockId: legacy.id, text: source }
    ] })
    const expected = [['先判断是否需要画图。', [['b']]], [' 图的价值在于把「关系」从需要推理变成一眼可见。']]
    for (const id of [legacy.id, paragraph]) expect(engine.getBlock(id)?.properties.title).toEqual(expected)
    expect(engine.getBlock(code)?.properties.title).toEqual([['**x**']])
    editBlocks(engine, { operations: [{ op: 'update', blockId: anchorId, text: 'left **x** right' }] })
    expect(engine.getBlock(anchorId)?.properties.title).toEqual([
      ['left', [['b']]], [' '], ['x', [['b']]], [' '], ['right', [['i']]]
    ])
  })

  it('rejects a stale placement after an earlier move and rolls back data, history and notifications', () => {
    const destination = engine.createBlock({ parentId, type: 'toggle' })
    const original = [parentId, anchorId, destination.id].map(id => engine.getBlock(id))
    const history = engine.tx.getRecentTransactions()
    const notify = vi.fn()
    engine.eventBus.subscribe(notify)
    expect(() => editBlocks(engine, { operations: [
      { op: 'insert', parentId, text: 'temporary' },
      { op: 'update', blockId: anchorId, text: 'temporary' },
      { op: 'move', blockId: anchorId, parentId: destination.id },
      { op: 'insert', parentId, afterId: anchorId }
    ] })).toThrow(/anchor/i)
    expect([parentId, anchorId, destination.id].map(id => engine.getBlock(id))).toEqual(original)
    expect(engine.tx.getRecentTransactions()).toEqual(history)
    expect(notify).not.toHaveBeenCalled()
  })

  it('rejects self anchors, cycles and ambiguous positions', () => {
    for (const move of [
      { blockId: anchorId, parentId, beforeId: anchorId },
      { blockId: parentId, parentId: anchorId },
      { blockId: anchorId, parentId, beforeId: anchorId, afterId: anchorId }
    ]) {
      expect(() => editBlocks(engine, { operations: [{ op: 'move', ...move }] })).toThrow(/anchor|cycle/i)
    }
    expect(engine.getBlock(parentId)?.content).toEqual([anchorId])
  })

  it('serializes writers and rejects a stale retry from another connection', () => {
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      peer.db.exec('PRAGMA busy_timeout = 0')
      const expectedVersion = peer.getBlock(anchorId)!.version
      const update = { op: 'update', blockId: anchorId, expectedVersion }
      const retry = () => editBlocks(peer, { operations: [
        { op: 'insert', parentId, text: 'must roll back' },
        { ...update, text: 'stale' }
      ] })
      engine.tx.runCommand('mcp', 'Concurrent writer', () => {
        editBlocks(engine, { operations: [{ ...update, text: 'winner' }] })
        expect(peer.getBlock(anchorId)?.version).toBe(expectedVersion)
        expect(retry).toThrow(/locked|busy/i)
      })
      expect(retry).toThrow(/version conflict/i)
      expect(peer.getBlock(parentId)?.content).toEqual([anchorId])
      expect(peer.getBlock(anchorId)?.properties.title).toEqual([['winner']])
    } finally {
      peer.close()
    }
  })
})
