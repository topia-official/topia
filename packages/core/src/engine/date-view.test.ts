import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CollectionViewRecord, PropertySchema } from '../types/collection.js'
import { TopiaEngine } from './workspace-service.js'

describe('date properties for calendar and timeline views', () => {
  let dir: string
  let engine: TopiaEngine
  let parentId: string
  const title: PropertySchema = { id: 'title', name: 'Name', type: 'title' }
  const first: PropertySchema = { id: 'first', name: 'Start', type: 'date' }
  const second: PropertySchema = { id: 'second', name: 'Due', type: 'date' }
  const schema = (id: string) => engine.getDatabaseBundle(id)!.collection.schema
  const read = (id: string) => engine.tx.getRecord<CollectionViewRecord>('collection_view', id)!
  const latest = () => engine.tx.getRecentTransactions(1)[0].id
  const create = (properties = { title } as Record<string, PropertySchema>) =>
    engine.createDatabase({ parentId, parentTable: 'block', schema: properties })

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'topia-date-view-'))
    engine = new TopiaEngine({ workspaceDir: dir })
    parentId = engine.getSpaces()[0].pages[0]
  })
  afterEach(() => {
    engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('preserves date metadata in batch editing and validates ranges with the date editor rules', () => {
    const { collection } = create({ title, first })
    const row = engine.createDatabaseRow(collection.id)
    const fold = { start: '2026-11-01T01:45:12.25', end: '2026-11-01T01:20:43.50', time_zone: 'America/New_York' }
    engine.updateDatabaseRowProperties(collection.id, [{ rowId: row.id, propertyId: 'first', value: fold }])
    expect(engine.getBlock(row.id)?.properties.first).toEqual(fold)
    const before = latest()
    for (const value of [
      { start: '2026-03-08T02:30', time_zone: 'America/New_York' },
      { start: '2028-02-30' }, { start: '2028-03-01', end: '2028-02-29' }
    ]) {
      expect(() => engine.updateDatabaseRowProperties(collection.id, [{ rowId: row.id, propertyId: 'first', value }])).toThrow(/Invalid date/)
      expect(engine.getBlock(row.id)?.properties.first).toEqual(fold)
      expect(latest()).toBe(before)
    }
    engine.undo()
    expect(engine.getBlock(row.id)?.properties.first).toBeUndefined()
  })

  it.each(['calendar', 'timeline'] as const)('configures an initial %s even with a custom schema', type => {
    for (const properties of [undefined, { title }, { title, first, second }]) {
      const db = engine.createDatabase({ parentId, parentTable: 'block', initialViewType: type, schema: properties })
      const id = db.view.format.date_property!
      expect(db.collection.schema[id].type).toBe('date')
      expect(db.view.format.properties).toContainEqual(expect.objectContaining({ property: id, visible: true }))
      if (properties && 'first' in properties) expect(id).toBe('first')
      else expect(db.collection.schema[id].name).toBe('Date')
      engine.undo()
      expect(engine.getDatabaseBundle(db.collection.id)).toBeUndefined()
      engine.redo()
      expect(read(db.view.id).format.date_property).toBe(id)
    }
  })

  it('creates a uniquely named field and adds the view together; the next view reuses it', () => {
    const { block, collection } = create({
      title, date: { id: 'date', name: ' DATE ', type: 'text' },
      date2: { id: 'date2', name: 'Date 2', type: 'number' }
    })
    let notifications = 0
    engine.subscribe(() => notifications++)
    const calendar = engine.createDatabaseView(collection.id, block.id, 'Appointments', 'calendar')
    expect(notifications).toBe(1)
    const id = calendar.format.date_property!
    expect(id).not.toBe('date')
    expect(schema(collection.id)[id]).toEqual({ id, type: 'date', name: 'Date 3' })
    engine.undo()
    expect(schema(collection.id)).toEqual(collection.schema)
    expect(engine.getBlock(block.id)?.format.view_ids).toEqual(block.format.view_ids)
    expect(read(calendar.id)).toBeUndefined()
    engine.redo()
    expect(read(calendar.id).format.date_property).toBe(id)
    const timeline = engine.createDatabaseView(collection.id, block.id, '', 'timeline')
    expect(timeline.format.date_property).toBe(id)
    expect(Object.values(schema(collection.id)).filter(p => p.type === 'date')).toHaveLength(1)
  })

  it('provisions only on an explicit layout transition, retaining other format and giving the patch first choice', () => {
    const { view, collection } = create()
    const next = engine.updateDatabaseView(view.id, { type: 'calendar', name: 'Plan' })
    const id = next.format.date_property!
    expect(schema(collection.id)[id]?.type).toBe('date')
    expect(next.format).toEqual({ ...view.format, date_property: id })
    engine.undo()
    expect(schema(collection.id)).toEqual(collection.schema)
    expect(read(view.id)).toMatchObject({ name: view.name, type: 'table', format: view.format })
    engine.redo()
    expect(read(view.id).format.date_property).toBe(id)
    engine.addDatabaseProperty(collection.id, second)
    const switched = engine.updateDatabaseView(view.id, { type: 'timeline', format: { date_property: second.id, card_size: 'large' } })
    expect(switched.format).toEqual({ ...next.format, date_property: second.id, card_size: 'large' })
    engine.updateDatabaseView(view.id, { type: 'list' })
    expect(engine.updateDatabaseView(view.id, { type: 'calendar' }).format.date_property).toBe(second.id)
  })

  it('leaves legacy views alone on ordinary edits and repairs them explicitly in a single undo step', () => {
    const { collection, view } = create()
    // Simulate a pre-provisioning database with a stale binding and a removed column's leftover cell.
    engine.createDatabaseRow(collection.id, { date: 'old text value' })
    engine.commit({ operations: [{ table: 'collection_view', id: view.id, path: [], command: 'update',
      args: { type: 'timeline', format: { ...view.format, date_property: 'date' } } }] })
    engine.updateDatabaseView(view.id, { name: 'Renamed' })
    engine.updateDatabaseView(view.id, { type: 'timeline', query: { search_query: 'x' } })
    expect(schema(collection.id)).toEqual(collection.schema)
    const legacy = read(view.id)
    const configured = engine.ensureDatabaseViewDateProperty(view.id)
    const id = configured.format.date_property!
    expect(id).not.toBe('date')
    expect(configured.format).toEqual({ ...legacy.format, date_property: id })
    const written = latest()
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      expect(peer.ensureDatabaseViewDateProperty(view.id)).toEqual(configured)
    } finally {
      peer.close()
    }
    expect(latest()).toBe(written)
    engine.undo()
    expect(schema(collection.id)).toEqual(collection.schema)
    expect(read(view.id).format).toEqual(legacy.format)
    engine.redo()
    expect(read(view.id).format.date_property).toBe(id)
  })

  it('switches the selected date column without overwriting concurrent format edits; rejects stale choices', () => {
    const { collection, view } = create({ title, first, second })
    engine.updateDatabaseView(view.id, { type: 'calendar' })
    const peer = new TopiaEngine({ workspaceDir: dir })
    try {
      const stale = read(view.id)
      const current = peer.updateDatabaseView(view.id, { format: { ...stale.format, card_size: 'large', peek_mode: 'full' } })
      const switched = engine.ensureDatabaseViewDateProperty(view.id, second.id)
      expect(switched.format).toEqual({ ...current.format, date_property: second.id })
      const after = latest()
      expect(engine.ensureDatabaseViewDateProperty(view.id, second.id)).toEqual(switched)
      expect(latest()).toBe(after)
      const later = peer.updateDatabaseView(view.id, { format: { ...switched.format, peek_mode: 'center' } })
      engine.undo()
      expect(read(view.id).format).toEqual({ ...later.format, date_property: first.id })
      engine.redo()
      expect(read(view.id).format).toEqual(later.format)
      peer.deleteDatabaseProperty(collection.id, second.id)
      const before = latest()
      for (const invalid of ['', second.id, title.id, 'unknown']) {
        expect(() => engine.ensureDatabaseViewDateProperty(view.id, invalid)).toThrow(/selected date property/i)
      }
      expect(latest()).toBe(before)
      expect(engine.ensureDatabaseViewDateProperty(view.id).format.date_property).toBe(first.id)
    } finally {
      peer.close()
    }
  })

  it('updates calendar layout per view and preserves other view settings through undo', () => {
    const { collection, block, view } = create({ title, first, second })
    const calendar = engine.createDatabaseView(collection.id, block.id, 'Calendar', 'calendar')
    const other = engine.createDatabaseView(collection.id, block.id, 'Other', 'calendar')
    expect(() => engine.updateCalendarLayout(view.id, { kind: 'mode', mode: 'week' })).toThrow(/calendar view/i)
    engine.ensureDatabaseViewDateProperty(calendar.id, second.id)
    engine.setDatabaseViewPeekMode(calendar.id, 'center')
    engine.updateCalendarLayout(calendar.id, { kind: 'week_start', day: 1 })
    engine.updateCalendarLayout(calendar.id, { kind: 'mode', mode: 'week' })
    expect(read(calendar.id).format).toMatchObject({
      calendar_mode: 'week', calendar_week_start: 1, date_property: second.id, peek_mode: 'center'
    })
    expect(read(other.id).format.calendar_mode).toBeUndefined()
    engine.undo()
    expect(read(calendar.id).format.calendar_mode).toBeUndefined()
    expect(read(calendar.id).format).toMatchObject({ calendar_week_start: 1, date_property: second.id, peek_mode: 'center' })
    engine.redo()
    expect(read(calendar.id).format.calendar_mode).toBe('week')
    engine.updateCalendarLayout(calendar.id, { kind: 'week_start', day: null })
    expect(read(calendar.id).format.calendar_week_start).toBeUndefined()
    expect(read(calendar.id).format.calendar_mode).toBe('week')
    engine.undo()
    expect(read(calendar.id).format.calendar_week_start).toBe(1)
  })

  it('stores timeline scale and task-list visibility without replacing the date field', () => {
    const { collection, block, view } = create({ title, first, second })
    const timeline = engine.createDatabaseView(collection.id, block.id, 'Timeline', 'timeline')
    const other = engine.createDatabaseView(collection.id, block.id, 'Other', 'timeline')
    expect(() => engine.updateTimelineLayout(view.id, { kind: 'scale', scale: 'year' })).toThrow(/timeline view/i)
    engine.updateTimelineLayout(timeline.id, { kind: 'scale', scale: 'quarter' })
    engine.ensureDatabaseViewDateProperty(timeline.id, second.id)
    engine.updateTimelineLayout(timeline.id, { kind: 'task_list', shown: false })
    expect(read(timeline.id).format).toMatchObject({
      timeline_scale: 'quarter', timeline_show_task_list: false, date_property: second.id
    })
    expect(read(other.id).format.timeline_scale).toBeUndefined()
    engine.undo()
    expect(read(timeline.id).format.timeline_show_task_list).toBeUndefined()
    expect(read(timeline.id).format).toMatchObject({ timeline_scale: 'quarter', date_property: second.id })
    engine.redo()
    expect(read(timeline.id).format.timeline_show_task_list).toBe(false)
  })

  it('rolls back a newly provisioned column if the layout change fails', () => {
    const { view, collection } = create()
    const before = latest()
    engine.db.exec(`CREATE TEMP TRIGGER reject_layout BEFORE UPDATE ON collection_views
      WHEN NEW.type = 'calendar' BEGIN SELECT RAISE(ABORT, 'layout failed'); END`)
    expect(() => engine.updateDatabaseView(view.id, { type: 'calendar' })).toThrow(/layout failed/)
    expect(schema(collection.id)).toEqual(collection.schema)
    expect(read(view.id)).toEqual(view)
    expect(latest()).toBe(before)
  })

  it('uses the original transaction when view creation is part of an import', () => {
    const { block, collection } = create()
    const view = engine.tx.runImport(() => engine.createDatabaseView(collection.id, block.id, 'Imported', 'calendar', 'import'))
    expect(engine.tx.getRecentTransactions(1)[0].author).toBe('import')
    expect(schema(collection.id)[view.format.date_property!].type).toBe('date')
    engine.undo()
    expect(read(view.id)).toBeUndefined()
    expect(schema(collection.id)).toEqual(collection.schema)
  })
})
