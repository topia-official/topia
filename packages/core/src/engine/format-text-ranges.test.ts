import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine, type RichText, type WorkspaceChangeEvent } from '../index.js'
import type { TextFormatMark, TextFormatMode, TextFormatRange } from '../shared.js'

describe('formatTextRanges', () => {
  let dir: string, page: string, engine: TopiaEngine
  const get = (id: string) => engine.getBlock(id)!
  const create = (title: RichText, parentId = page) =>
    engine.createBlock({ parentId, type: 'text', properties: { title } }).id
  const span = (blockId: string, from: number, to: number): TextFormatRange => ({ blockId, from, to })
  const latest = () => engine.getRecentTransactions(1)[0].id
  const watch = () => {
    const events: WorkspaceChangeEvent[] = []
    engine.subscribe(event => events.push(event))
    return events
  }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ln-format-ranges-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    page = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' }).id
  })
  afterEach(() => { engine.close(); rmSync(dir, { recursive: true, force: true }) })

  it('toggles the full selection together, writes only changed titles and undoes both blocks in one step', () => {
    const a = create([['甲乙', [['b'], ['i']]]])
    const empty = create([])
    const b = create([['亮🌙', [['a', 'https://example.org']]], ['尾', [['c']]]])
    const ranges = [span(a, 1, 2), span(empty, 0, 0), span(b, 0, 3)]
    const events = watch()
    const aBefore = get(a), bBefore = get(b), emptyBefore = get(empty)
    engine.formatTextRanges(ranges, ['b'], 'toggle')
    expect(get(a)).toEqual(aBefore)
    expect(get(empty)).toEqual(emptyBefore)
    expect(get(b).properties.title).toEqual([['亮🌙', [['a', 'https://example.org'], ['b']]], ['尾', [['c']]]])
    expect(events).toHaveLength(1)
    expect(events[0].changed.block).toEqual([b])
    expect(engine.getPageHistory(page, 1)[0].operations.map(op => op.path)).toEqual([['properties', 'title']])
    const afterSet = get(b).properties.title
    engine.formatTextRanges(ranges, ['b'], 'toggle')
    expect(get(a).properties.title).toEqual([['甲', [['b'], ['i']]], ['乙', [['i']]]])
    expect(get(b).properties).toEqual(bBefore.properties)
    expect(events).toHaveLength(2)
    expect(events[1].changed.block).toEqual([a, b])
    engine.undo()
    expect(get(a).properties).toEqual(aBefore.properties)
    expect(get(b).properties.title).toEqual(afterSet)
    engine.redo()
    expect(get(a).properties.title?.[1]).toEqual(['乙', [['i']]])
    expect(get(b).properties).toEqual(bBefore.properties)
  })

  it.each(['i', '_', 's', 'c'] as const)('sets and removes %s only inside the requested UTF-16 slice', kind => {
    const id = create([['A🦊B', [['p', page]]]])
    const ranges = [span(id, 1, 3)]
    const mark: TextFormatMark = [kind]
    engine.formatTextRanges(ranges, mark, 'set')
    expect(get(id).properties.title).toEqual([['A', [['p', page]]], ['🦊', [['p', page], mark]], ['B', [['p', page]]]])
    const stamp = latest()
    engine.formatTextRanges(ranges, mark, 'set')
    expect(latest()).toBe(stamp)
    engine.formatTextRanges(ranges, mark, 'unset')
    expect(get(id).properties.title?.[1]).toEqual(['🦊', [['p', page]]])
  })

  it('checks every intersecting run, including a mixed selection within a single paragraph', () => {
    const id = create([['ab', [['b']]], ['', [['s']]], ['cd', [['i']]], ['ef', [['b']]]])
    const range = [span(id, 1, 5)]
    engine.formatTextRanges(range, ['b'], 'toggle')
    expect(get(id).properties.title).toEqual([['ab', [['b']]], ['', [['s']]], ['cd', [['i'], ['b']]], ['ef', [['b']]]])
    engine.formatTextRanges(range, ['b'], 'toggle')
    expect(get(id).properties.title).toEqual([['a', [['b']]], ['b'], ['', [['s']]], ['cd', [['i']]], ['e'], ['f', [['b']]]])
  })

  it('replaces links and colors by kind, toggles by exact value and preserves unrelated marks', () => {
    const url = 'https://example.org/new'
    const a = create([['left', [['i'], ['a', 'https://old.example'], ['h', 'red']]]])
    const b = create([['right', [['a', url], ['h', 'yellow_background']]]])
    const ranges = [span(a, 0, 4), span(b, 0, 5)]
    const unchanged = get(b)
    engine.formatTextRanges(ranges, ['a', url], 'toggle')
    expect(get(a).properties.title).toEqual([['left', [['i'], ['h', 'red'], ['a', url]]]])
    expect(get(b)).toEqual(unchanged)
    engine.formatTextRanges(ranges, ['h', 'blue_background'], 'set')
    expect(get(a).properties.title).toEqual([['left', [['i'], ['a', url], ['h', 'blue_background']]]])
    engine.formatTextRanges(ranges, ['a', ''], 'unset')
    expect(get(b).properties.title).toEqual([['right', [['h', 'blue_background']]]])
    engine.formatTextRanges(ranges, ['h', ''], 'unset')
    expect(get(a).properties.title).toEqual([['left', [['i']]]])
    expect(get(b).properties.title).toEqual([['right']])
  })

  it('leaves a separator-only selection and an already satisfied edit out of history', () => {
    const a = create([['甲']]), b = create([['乙']]), stamp = latest(), events = watch()
    engine.formatTextRanges([span(a, 1, 1), span(b, 0, 0)], ['i'], 'toggle')
    engine.formatTextRanges([span(b, 0, 1)], ['i'], 'unset')
    expect(latest()).toBe(stamp)
    expect(events).toHaveLength(0)
  })

  it('rejects a bad later range, duplicate IDs, unsafe links and stale or non-editable blocks before writing', () => {
    const a = create([['A']]), b = create([['月🌙']])
    const hidden = create([]), child = create([['x']], hidden)
    engine.trashBlock(hidden)
    const divider = engine.createBlock({ parentId: page, type: 'divider' }).id
    const start = span(a, 0, 1), stamp = latest(), snapshot = get(a), events = watch()
    for (const other of [span(b, 1, 2), span(b, -1, 1), span(b, 1, 4), span(b, 1, 0), span(b, NaN, 1),
      span(b, 0, 0.5), span(a, 1, 1), span(child, 0, 1), span(divider, 0, 0), span('unknown', 0, 0)]) {
      expect(() => engine.formatTextRanges([start, other], ['s'], 'set')).toThrow()
    }
    for (const mark of [['a', 'javascript:alert(1)'], ['a', ''], ['a', 1], ['b', 'extra'], ['x'], ['h', 'bad color']]) {
      expect(() => engine.formatTextRanges([start], mark as TextFormatMark, 'set')).toThrow()
    }
    expect(() => engine.formatTextRanges([start], ['c'], 'invalid' as TextFormatMode)).toThrow()
    expect(get(a)).toEqual(snapshot)
    expect(events).toHaveLength(0)
    expect(latest()).toBe(stamp)
  })

  it('rolls back earlier writes, history and events if SQLite rejects a later title', () => {
    const a = create([['left']]), b = create([['right']]), stamp = latest(), events = watch()
    engine.db.exec(`CREATE TEMP TRIGGER fail_format BEFORE UPDATE ON blocks
      WHEN json_extract(OLD.properties, '$.title[0][0]') = 'right'
      BEGIN SELECT RAISE(ABORT, 'format failed'); END`)
    const before = [get(a), get(b)]
    expect(() => engine.formatTextRanges([span(a, 0, 4), span(b, 0, 5)], ['i'], 'set')).toThrow(/format failed/)
    expect([get(a), get(b)]).toEqual(before)
    expect(engine.getPageHistory(page, 1)[0].id).toBe(stamp)
    expect(events).toHaveLength(0)
  })

  it('formats the source child visible through a mirror and a local paragraph in one transaction', () => {
    const source = engine.createBlock({ parentId: page, type: 'synced_block' }).id
    const child = create([['source']], source)
    const host = engine.createPage({ parentId: engine.getSpaces()[0].id, parentTable: 'space' }).id
    const mirror = engine.createBlock({ parentId: host, type: 'synced_reference', format: { synced_source_id: source } }).id
    const local = create([['local']], host), before = get(mirror)
    engine.formatTextRanges([span(local, 0, 5), span(child, 0, 6)], ['_'], 'set')
    const history = engine.getPageHistory(host, 1)[0]
    expect(engine.getPageHistory(page, 1)[0].id).toBe(history.id)
    expect(history.operations.map(op => op.id)).toEqual([local, child])
    expect(get(mirror)).toEqual(before)
    const visible = () => engine.getBlockSubtree(host)!.blocks[child].properties.title
    expect(visible()).toEqual([['source', [['_']]]])
    engine.undo()
    expect(visible()).toEqual([['source']])
    expect(get(local).properties.title).toEqual([['local']])
    engine.redo()
    expect(visible()).toEqual([['source', [['_']]]])
  })
})
