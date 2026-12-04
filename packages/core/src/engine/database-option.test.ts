import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine } from './workspace-service.js'
import type { DatabaseOptionEdit, FilterGroup, PropertySchema } from '../types/collection.js'

describe('database option transactions', () => {
  let dir: string
  let engine: TopiaEngine
  let db: string
  let viewId: string
  const options = [
    { id: 'a', value: 'Alpha', color: 'blue' },
    { id: 'b', value: 'Beta', color: 'gray' }
  ]
  const add = (type: PropertySchema['type'], groups?: PropertySchema['groups']) =>
    engine.addDatabaseProperty(db, { id: 'choice', name: 'Choice', type, options, groups })
  const schema = () => engine.getDatabaseBundle(db)!.collection.schema.choice
  const view = () => engine.getDatabaseBundle(db, [viewId])!.views[0]
  const row = (choice: unknown) => engine.createDatabaseRow(db, { choice }).id
  const value = (id: string) => engine.getBlock(id)!.properties.choice
  const latest = () => engine.tx.getRecentTransactions(1)[0].id
  const edit = (id: string, action: DatabaseOptionEdit) => engine.updateDatabaseOption(db, 'choice', id, action)
  const select = (id: string, name: string) => engine.createAndSelectDatabaseOption(db, 'choice', id, name)

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-option-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    const database = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' })
    db = database.collection.id
    viewId = database.view.id
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('renames and deletes selected labels on live and trashed rows and in nested filters', () => {
    add('multi_select')
    const a = row(['Alpha', 'Merged', 'Beta', 'Alpha'])
    const b = row(['Alpha'])
    engine.trashBlock(b)
    const filter: FilterGroup = { operator: 'or', filters: [
      { operator: 'and', filters: [{ property: 'choice', operator: 'is', value: 'Alpha' }] },
      { property: 'choice', operator: 'is', value: ['Beta', 'Alpha', 'Merged'] },
      { property: 'title', operator: 'contains', value: 'Alpha' }
    ] }
    engine.updateDatabaseView(viewId, {
      type: 'board', query: { filter, group_by: { property: 'choice' } }, format: { board_order: [b, a] }
    })
    let notifications = 0
    engine.subscribe(() => notifications++)
    edit('a', { action: 'update', value: 'Merged', color: 'pink' })
    expect(notifications).toBe(1)
    expect(schema().options?.[0]).toEqual({ id: 'a', value: 'Merged', color: 'pink' })
    expect(value(a)).toEqual(['Merged', 'Beta'])
    expect(engine.getBlock(b)).toMatchObject({ alive: false, properties: { choice: ['Merged'] } })
    const renamedFilter = view().query.filter!
    expect(renamedFilter.filters).toEqual([
      { operator: 'and', filters: [{ property: 'choice', operator: 'is', value: 'Merged' }] },
      { property: 'choice', operator: 'is', value: ['Beta', 'Merged'] }, filter.filters[2]
    ])
    edit('a', { action: 'delete' })
    expect(value(a)).toEqual(['Beta'])
    expect(value(b)).toEqual([])
    expect(view().query.filter?.filters).toEqual([
      { property: 'choice', operator: 'is', value: ['Beta'] }, filter.filters[2]
    ])
    expect(view().format.board_order).toEqual([b, a])
    engine.undo()
    expect(view().query.filter).toEqual(renamedFilter)
    expect(value(a)).toEqual(['Merged', 'Beta'])
    engine.undo()
    expect(view().query.filter).toEqual(filter)
    expect(schema().options).toEqual(options)
    expect(value(a)).toEqual(['Alpha', 'Merged', 'Beta', 'Alpha'])
    expect(value(b)).toEqual(['Alpha'])
    engine.redo()
    engine.redo()
    expect(schema().options).toEqual([options[1]])
    expect(value(b)).toEqual([])
  })

  it('updates status group references on move/delete, retaining stable IDs across undo', () => {
    const groups = [{ id: 'todo', name: 'To-do', color: 'gray', optionIds: ['a', 'b'] }]
    add('status', groups)
    const id = row('Alpha')
    edit('a', { action: 'move', targetId: 'b', side: 'after' })
    expect(schema().options).toEqual([options[1], options[0]])
    expect(schema().groups?.[0].optionIds).toEqual(['b', 'a'])
    expect(value(id)).toBe('Alpha')
    const before = latest()
    edit('a', { action: 'move', targetId: 'b', side: 'after' })
    expect(latest()).toBe(before)
    edit('a', { action: 'delete' })
    expect(schema().groups?.[0].optionIds).toEqual(['b'])
    expect(value(id)).toBeNull()
    engine.undo()
    expect(value(id)).toBe('Alpha')
    engine.undo()
    expect(schema().groups).toEqual(groups)
    expect(schema().options).toEqual(options)
  })

  it('rejects duplicate or blank labels, blank colors, unknown IDs and invalid placements', () => {
    add('select')
    const original = latest()
    const invalid: DatabaseOptionEdit[] = [
      { action: 'update', value: ' beta ' }, { action: 'update', value: '  ' }, { action: 'update', color: ' ' },
      { action: 'move', targetId: 'missing', side: 'before' }, { action: 'move', targetId: 'a', side: 'before' },
      { action: 'move', targetId: 'b', side: 'invalid' as 'after' }
    ]
    for (const change of invalid) expect(() => edit('a', change)).toThrow()
    expect(() => edit('missing', { action: 'delete' })).toThrow()
    expect(() => engine.updateDatabaseOption(db, 'title', 'a', { action: 'delete' })).toThrow()
    edit('a', { action: 'update', value: 'Alpha', color: 'blue' })
    expect(latest()).toBe(original)
    expect(schema().options).toEqual(options)
  })

  it.each(['select', 'multi_select'] as const)('creates and selects one %s choice; retry and reuse do not duplicate it', type => {
    add(type)
    const a = row(type === 'select' ? 'Alpha' : ['Alpha'])
    const b = row(type === 'select' ? null : [])
    let notifications = 0
    engine.subscribe(() => notifications++)
    select(a, '  Gamma  ')
    const option = schema().options!.at(-1)!
    expect(option).toMatchObject({ value: 'Gamma', color: 'green' })
    expect(option.id).toMatch(/^[a-f0-9-]{36}$/)
    expect(value(a)).toEqual(type === 'select' ? 'Gamma' : ['Alpha', 'Gamma'])
    const committed = latest()
    select(a, 'gAmMa')
    expect(latest()).toBe(committed)
    expect(notifications).toBe(1)
    engine.undo()
    expect(schema().options).toEqual(options)
    expect(value(a)).toEqual(type === 'select' ? 'Alpha' : ['Alpha'])
    engine.redo()
    expect(schema().options!.at(-1)).toEqual(option)
    select(b, 'GAMMA')
    expect(schema().options).toHaveLength(3)
    expect(value(b)).toEqual(type === 'select' ? 'Gamma' : ['Gamma'])
    engine.undo()
    expect(schema().options!.at(-1)).toEqual(option)
  })

  it('uses the latest choices and multi-selection from another connection', () => {
    add('multi_select')
    const id = row(['Alpha'])
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      peer.createAndSelectDatabaseOption(db, 'choice', id, 'From peer')
      select(id, 'New')
      expect(value(id)).toEqual(['Alpha', 'From peer', 'New'])
      expect(schema().options!.map(option => option.value)).toEqual(['Alpha', 'Beta', 'From peer', 'New'])
      const before = latest()
      peer.createAndSelectDatabaseOption(db, 'choice', id, 'NEW')
      expect(latest()).toBe(before)
      engine.undo()
      expect(value(id)).toEqual(['Alpha', 'From peer'])
      expect(schema().options!.at(-1)?.value).toBe('From peer')
    } finally {
      peer.close()
    }
  })

  it('assigns new statuses to the existing To-do group and preserves groupless legacy definitions', () => {
    const groups = [
      { id: 'done', name: 'Complete', color: 'green', optionIds: ['a'] },
      { id: 'todo', name: 'To-do', color: 'gray', optionIds: ['b'] }
    ]
    add('status', groups)
    const id = row('Alpha')
    select(id, 'New')
    expect(schema().groups).toEqual([groups[0], { ...groups[1], optionIds: ['b', schema().options![2].id] }])
    expect(value(id)).toBe('New')
    engine.undo()
    expect(schema().groups).toEqual(groups)
    expect(value(id)).toBe('Alpha')
    add('status')
    select(id, 'Legacy')
    expect(schema().groups).toBeUndefined()
    expect(schema().options!.map(o => o.value)).toEqual(['Alpha', 'Beta', 'Legacy'])
    add('status', [])
    select(id, 'Also legacy')
    expect(schema().groups).toEqual([])
  })

  it('rechecks ownership and rolls back the new option if writing the row fails', () => {
    add('select')
    const id = row('Alpha')
    const other = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' }).collection
    const foreign = engine.createDatabaseRow(other.id)
    const deleted = row(null)
    engine.trashBlock(deleted)
    const before = latest()
    for (const invalid of [foreign.id, deleted, 'missing']) expect(() => select(invalid, 'New')).toThrow()
    expect(() => select(id, ' ')).toThrow()
    engine.db.exec(`CREATE TEMP TRIGGER reject_choice BEFORE UPDATE ON blocks
      WHEN json_extract(NEW.properties, '$.choice') = 'New' BEGIN SELECT RAISE(ABORT, 'choice write failed'); END`)
    expect(() => select(id, 'New')).toThrow(/choice write failed/)
    expect(() => edit('a', { action: 'update', value: 'New' })).toThrow(/choice write failed/)
    expect(schema().options).toEqual(options)
    expect(value(id)).toBe('Alpha')
    expect(latest()).toBe(before)
  })
})
