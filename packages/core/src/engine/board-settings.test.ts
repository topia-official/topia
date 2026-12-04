import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { TopiaEngine, getBoardGroupingProperty, getBoardGroups, getBoardRowGroups } from '../index.js'

describe('Board grouping and ordering', () => {
  let directory: string
  let engine: TopiaEngine

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'topia-board-'))
    engine = new TopiaEngine({ workspaceDir: directory })
  })

  afterEach(() => {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  })

  function setup() {
    const option = (id: string, value: string) => ({ id, value, color: 'blue' })
    const { block, collection, view: table } = engine.createDatabase({
      parentId: engine.getSpaces()[0].id, parentTable: 'space',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: { id: 'status', name: 'Status', type: 'status', options: [option('alpha', 'A'), option('beta', 'B')] },
        priority: { id: 'priority', name: 'Priority', type: 'select', options: [option('alpha', '__none__'), option('beta', 'Later')] }
      }
    })
    const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
    const other = engine.createDatabaseView(collection.id, block.id, 'Other board', 'board')
    const view = (id = board.id) => engine.getDatabaseBundle(collection.id)!.views.find(item => item.id === id)!
    return { collection, board, other, table, view }
  }

  it('adds a missing Status field with the new board in one undo step', () => {
    const { collection, block } = engine.createDatabase({
      parentId: engine.getSpaces()[0].id, parentTable: 'space',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: { id: 'status', name: 'Status', type: 'text' }
      }
    })
    const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
    const id = board.query.group_by?.property
    expect(id).toBeDefined()
    expect(id).not.toBe('status')
    expect(board.format.properties?.some(column => column.property === id)).toBe(true)
    const read = () => engine.getDatabaseBundle(collection.id)!
    expect(read().collection.schema[id!]).toMatchObject({ type: 'status', name: 'Status 2' })
    expect(read().collection.schema.status).toMatchObject({ type: 'text', name: 'Status' })
    engine.undo()
    expect(read().collection.schema).toEqual(collection.schema)
    expect(read().views.some(view => view.id === board.id)).toBe(false)
    engine.redo()
    const second = engine.createDatabaseView(collection.id, block.id, 'Another board', 'board')
    expect(second.query.group_by?.property).toBe(id)
    expect(Object.values(read().collection.schema).filter(property => property.type === 'status')).toHaveLength(1)
  })

  it('keeps stable column IDs through option renames and restores per-view settings with Undo', () => {
    const { board, other, table, collection, view } = setup()
    const propertyId = 'status'
    const move = { kind: 'move', propertyId, groupId: 'option:beta', targetId: 'option:alpha', side: 'before' } as const
    expect(() => engine.updateBoardSettings(table.id, move)).toThrow(/board view/)
    const original = view()
    const sorted = engine.updateBoardSettings(board.id, move)
    expect(sorted.format.board_group_order).toEqual(['option:beta', 'option:alpha', 'unassigned'])
    expect(engine.updateBoardSettings(board.id, move).version).toBe(sorted.version)
    expect(view(other.id).format.board_group_order).toBeUndefined()
    engine.undo()
    expect(view().format).toEqual(original.format)
    engine.redo()
    engine.updateBoardSettings(board.id, { kind: 'visibility', propertyId, groupId: 'option:alpha', hidden: true })
    engine.updateDatabaseOption(collection.id, propertyId, 'alpha', { action: 'update', value: 'Renamed' })
    expect(view().format).toMatchObject({ board_group_order: sorted.format.board_group_order, board_hidden_groups: ['option:alpha'] })
    const schema = engine.getDatabaseBundle(collection.id)!.collection.schema
    expect(getBoardGroups(schema.status)[0]).toMatchObject({ id: 'option:alpha', label: 'Renamed' })
  })

  it('resets column-specific settings when switching or deleting a grouping field', () => {
    const { board, collection, view } = setup()
    const search = { search_query: 'records' }
    engine.updateDatabaseView(board.id, { query: { ...board.query, ...search } })
    engine.updateBoardSettings(board.id, { kind: 'hide_empty', propertyId: 'status', hidden: true })
    engine.updateBoardSettings(board.id, { kind: 'size', size: 'large' })
    engine.updateBoardSettings(board.id, { kind: 'color', enabled: false })
    engine.updateBoardSettings(board.id, { kind: 'visibility', propertyId: 'status', groupId: 'option:alpha', hidden: true })
    const previous = view()
    expect(() => engine.updateBoardSettings(board.id, { kind: 'property', propertyId: 'title' })).toThrow(/Unsupported/)
    const changed = engine.updateBoardSettings(board.id, { kind: 'property', propertyId: 'priority' })
    expect(changed.query).toMatchObject({ ...search, group_by: { property: 'priority', hide_empty: true } })
    expect(changed.format).toMatchObject({ card_size: 'large', board_color_columns: false })
    expect(changed.format.board_hidden_groups).toBeUndefined()
    expect(() => engine.updateBoardSettings(board.id, { kind: 'visibility', propertyId: 'status', groupId: 'option:alpha', hidden: true })).toThrow(/changed/)
    expect(getBoardGroups(collection.schema.priority).map(group => [group.id, group.value])).toEqual([
      ['option:alpha', '__none__'], ['option:beta', 'Later'], ['unassigned', null]
    ])
    engine.undo()
    expect(view().format).toEqual(previous.format)
    expect(view().query).toEqual(previous.query)
    engine.deleteDatabaseProperty(collection.id, 'status')
    expect(view().query.group_by).toBeUndefined()
    expect(view().format.board_hidden_groups).toBeUndefined()
    const schema = engine.getDatabaseBundle(collection.id)!.collection.schema
    expect(getBoardGroupingProperty(schema, 'status')?.id).toBe('priority')
    engine.undo()
    expect(view().format).toEqual(previous.format)
  })

  it('moves a card across columns atomically and respects the configured sort', () => {
    const { collection, board, view } = setup()
    const first = engine.createDatabaseRow(collection.id, { status: 'A' }, 'First')
    const second = engine.createDatabaseRow(collection.id, { status: 'A' }, 'Second')
    const last = engine.createDatabaseRow(collection.id, { status: 'B' }, 'Last')
    engine.moveBoardRow(board.id, first.id, 'B', last.id, 'status')
    expect(engine.getBlock(first.id)?.properties.status).toBe('B')
    expect(view().format.board_order).toEqual([second.id, first.id, last.id])
    engine.undo()
    expect(engine.getBlock(first.id)?.properties.status).toBe('A')
    expect(view().format.board_order).toBeUndefined()

    const sorts = [{ property: 'title', direction: 'descending' }] as const
    engine.updateDatabaseView(board.id, { query: { ...view().query, sorts: [...sorts] } })
    engine.moveBoardRow(board.id, first.id, 'B', null, 'status')
    expect(engine.getBlock(first.id)?.properties.status).toBe('B')
    expect(view().format.board_order).toBeUndefined()
    expect(view().query.sorts).toEqual(sorts)
    expect(() => engine.moveBoardRow(board.id, first.id, 'A', null, 'priority')).toThrow(/changed/)
    const template = engine.createDatabaseTemplate(collection.id)
    expect(() => engine.moveBoardRow(board.id, template.id, 'B', null, 'status')).toThrow(/row unavailable/)
  })

  it('moves a card between two grouping dimensions in one history entry', () => {
    const { board, other, collection, view } = setup()
    const start = engine.createDatabaseRow(collection.id, { status: 'A', priority: '__none__' }, 'Start')
    const wrong = engine.createDatabaseRow(collection.id, { status: 'B', priority: '__none__' }, 'Other lane')
    const target = engine.createDatabaseRow(collection.id, { status: 'B', priority: 'Later' }, 'Target')
    expect(() => engine.updateBoardSettings(board.id, { kind: 'subgroup', propertyId: 'status' })).toThrow(/Unsupported/)
    engine.updateBoardSettings(board.id, { kind: 'subgroup', propertyId: 'priority' })
    engine.updateBoardSettings(board.id, { kind: 'subgroup_hide_empty', propertyId: 'priority', hidden: true })
    expect(view(other.id).query.sub_group_by).toBeUndefined()
    const lane = { propertyId: 'priority', source: '__none__', target: 'Later' }
    expect(() => engine.moveBoardRow(board.id, start.id, 'B', wrong.id, 'status', 'A', lane)).toThrow(/destination changed/)
    expect(engine.getBlock(start.id)?.properties).toEqual(start.properties)
    engine.moveBoardRow(board.id, start.id, 'B', target.id, 'status', 'A', lane)
    expect(engine.getBlock(start.id)?.properties).toMatchObject({ status: 'B', priority: 'Later' })
    expect(view().format.board_order).toEqual([wrong.id, start.id, target.id])
    expect(() => engine.moveBoardRow(board.id, start.id, 'B', null, 'status', 'B', lane)).toThrow(/group changed/)
    engine.undo()
    expect(engine.getBlock(start.id)?.properties).toEqual(start.properties)
    expect(view().format.board_order).toBeUndefined()
    engine.redo()
    expect(engine.getBlock(start.id)?.properties).toMatchObject({ status: 'B', priority: 'Later' })

    engine.updateBoardSettings(board.id, { kind: 'subgroup_collapse', propertyId: 'priority', groupId: 'option:beta', collapsed: true })
    expect(view().query.sub_group_by).toEqual({ property: 'priority', hide_empty: true, collapsed: ['option:beta'] })
    engine.deleteDatabaseProperty(collection.id, 'priority')
    expect(view().query.sub_group_by).toBeUndefined()
    engine.undo()
    expect(view().query.sub_group_by?.collapsed).toEqual(['option:beta'])
    engine.updateBoardSettings(board.id, { kind: 'property', propertyId: 'priority' })
    expect(view().query.sub_group_by).toBeUndefined()
  })

  it('retains unrelated tags when moving a card to a different subgroup', () => {
    const { collection, board } = setup()
    engine.addDatabaseProperty(collection.id, { id: 'team', name: 'Team', type: 'multi_select',
      options: ['Design', 'Research', 'Product'].map(value => ({ id: value, value, color: 'blue' })) })
    engine.updateBoardSettings(board.id, { kind: 'subgroup', propertyId: 'team' })
    const record = engine.createDatabaseRow(collection.id, { status: 'A', team: ['Design', 'Research'] }, 'Shared work')
    engine.moveBoardRow(board.id, record.id, 'B', null, 'status', 'A',
      { propertyId: 'team', source: 'Design', target: 'Product' })
    expect(engine.getBlock(record.id)?.properties.team).toEqual(['Research', 'Product'])
    engine.undo()
    expect(engine.getBlock(record.id)?.properties).toEqual(record.properties)
  })

  it('moves only the dragged label and retains other memberships in a multi-select board', () => {
    const { collection, board, view } = setup()
    engine.addDatabaseProperty(collection.id, {
      id: 'tags', name: 'Tags', type: 'multi_select',
      options: ['A', 'B', 'C'].map(value => ({ id: value, value, color: 'blue' }))
    })
    engine.updateBoardSettings(board.id, { kind: 'property', propertyId: 'tags' })
    const first = engine.createDatabaseRow(collection.id, { tags: ['A', 'B'] }, 'First')
    const target = engine.createDatabaseRow(collection.id, { tags: ['A', 'C'] }, 'Target')
    expect(getBoardRowGroups(['A', 'B', 'A'], new Set(['A', 'B', 'C']), true)).toEqual(['A', 'B'])
    expect(getBoardRowGroups([], new Set(['A']), true)).toEqual([null])
    engine.moveBoardRow(board.id, first.id, 'C', target.id, 'tags', 'A')
    expect(engine.getBlock(first.id)?.properties.tags).toEqual(['B', 'C'])
    expect(() => engine.moveBoardRow(board.id, first.id, 'B', null, 'tags', 'A')).toThrow(/group changed/)
    engine.undo()
    expect(engine.getBlock(first.id)?.properties.tags).toEqual(['A', 'B'])
    expect(view().format.board_order).toBeUndefined()
    engine.moveBoardRow(board.id, first.id, 'B', null, 'tags', 'A')
    expect(engine.getBlock(first.id)?.properties.tags).toEqual(['B'])
    engine.moveBoardRow(board.id, first.id, null, null, 'tags', 'B')
    expect(engine.getBlock(first.id)?.properties.tags).toEqual([])
  })

  it('persists collapsible list grouping through Undo', () => {
    const { collection, view } = setup()
    const list = engine.createDatabaseView(collection.id, collection.parent_id, 'Grouped list', 'list')
    engine.updateTableGrouping(list.id, { property: 'priority', hide_empty: true })
    engine.updateTableGrouping(list.id, { collapse: { key: 'option:alpha', collapsed: true } })
    expect(view(list.id).query.group_by).toEqual({ property: 'priority', hide_empty: true, collapsed: ['option:alpha'] })
    engine.undo()
    expect(view(list.id).query.group_by).toEqual({ property: 'priority', hide_empty: true })
    engine.updateDatabaseView(list.id, { type: 'table' })
    expect(view(list.id).query.group_by).toBeUndefined()
    engine.updateDatabaseView(list.id, { type: 'list' })
    expect(view(list.id).query.group_by).toEqual({ property: 'priority', hide_empty: true })
  })
})
