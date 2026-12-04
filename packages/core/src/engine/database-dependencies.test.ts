import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { getDatabaseDependencies, TopiaEngine, type DependencyScheduling } from '../index.js'

function fixture(run: (engine: TopiaEngine) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'topia-dependencies-'))
  const engine = new TopiaEngine({ workspaceDir: directory })
  try { run(engine) } finally {
    engine.close()
    rmSync(directory, { recursive: true, force: true })
  }
}

it('stores directional links as one undoable edit and keeps them when toggling timeline dependencies', () => fixture(engine => {
  const { collection, view } = engine.createDatabase({ parentId: engine.getSpaces()[0].id, parentTable: 'space', name: 'Tasks' })
  engine.setDatabaseDependencies(collection.id, true)
  const settings = () => getDatabaseDependencies(engine.getDatabaseBundle(collection.id)!.collection)!
  const { predecessor_property: before, successor_property: after } = settings()
  const a = engine.createDatabaseRow(collection.id, {}, 'Draft')
  const b = engine.createDatabaseRow(collection.id, {}, 'Review')
  const prop = (id: string, key: string) => engine.getBlock(id)?.properties[key]

  engine.setDatabaseRelationLink(b.id, before, a.id, true)
  expect(prop(a.id, after)).toEqual([b.id])
  expect(prop(b.id, before)).toEqual([a.id])
  engine.undo()
  expect(prop(a.id, after)).toBeUndefined()
  expect(prop(b.id, before)).toBeUndefined()
  engine.redo()
  expect(prop(b.id, before)).toEqual([a.id])

  engine.setDatabaseDependencies(collection.id, false)
  expect(settings().enabled).toBe(false)
  expect(prop(a.id, after)).toEqual([b.id])
  engine.setDatabaseDependencies(collection.id, true)
  expect(settings()).toEqual({ enabled: true, predecessor_property: before, successor_property: after })
  const [copy] = engine.duplicateDatabaseRows(collection.id, [b.id], view.id)
  expect(prop(copy.id, before)).toBeUndefined()
  expect(prop(a.id, after)).toEqual([b.id])
  const pair = engine.duplicateDatabaseRows(collection.id, [a.id, b.id], view.id)
  const copyA = pair.find(row => row.properties.title?.[0]?.[0] === 'Draft')!
  const copyB = pair.find(row => row.properties.title?.[0]?.[0] === 'Review')!
  expect(prop(copyB.id, before)).toEqual([copyA.id])
  expect(prop(copyA.id, after)).toEqual([copyB.id])
  expect(prop(a.id, after)).toEqual([b.id])
  engine.setDatabaseRelationLink(a.id, after, b.id, false)
  expect(prop(a.id, after)).toEqual([])
  expect(prop(b.id, before)).toEqual([])
}))

it('rejects cycles through either direction, including through a trashed task, without writing history', () => fixture(engine => {
  const parentId = engine.getSpaces()[0].id
  const { collection } = engine.createDatabase({ parentId, parentTable: 'space', name: 'Project' })
  engine.setDatabaseDependencies(collection.id, true)
  const { predecessor_property: before, successor_property: after } =
    getDatabaseDependencies(engine.getDatabaseBundle(collection.id)!.collection)!
  const a = engine.createDatabaseRow(collection.id)
  const b = engine.createDatabaseRow(collection.id)
  const c = engine.createDatabaseRow(collection.id)
  const template = engine.createDatabaseTemplate(collection.id)
  engine.updateDatabaseRowProperty(b.id, before, [a.id])
  engine.updateDatabaseRowProperty(b.id, after, [c.id])
  engine.batchTrashBlocks([b.id])
  const tx = engine.getRecentTransactions(1)[0].id
  expect(() => engine.setDatabaseRelationLink(a.id, before, c.id, true)).toThrow(/circular/)
  expect(() => engine.setDatabaseRelationLink(c.id, after, a.id, true)).toThrow(/circular/)
  expect(() => engine.setDatabaseRelationLink(a.id, before, a.id, true)).toThrow(/circular/)
  expect(() => engine.updateDatabaseRowProperty(a.id, before, [template.id])).toThrow(/live record/)
  expect(() => engine.updateBlockProperties(a.id, { [before]: [c.id] })).toThrow(/dependency relation/)
  expect(() => engine.deleteDatabaseProperty(collection.id, before)).toThrow(/task dependencies/)
  expect(engine.getRecentTransactions(1)[0].id).toBe(tx)
  expect(engine.getBlock(a.id)?.properties[before]).toBeUndefined()
  expect(engine.getBlock(c.id)?.properties[after]).toBeUndefined()
  engine.restoreBlock(b.id)
  expect(engine.getBlock(c.id)?.properties[before]).toEqual([b.id])
}))

function scheduleFixture(engine: TopiaEngine, mode: DependencyScheduling['mode'], avoidWeekends = false) {
  const { collection } = engine.createDatabase({
    parentId: engine.getSpaces()[0].id, parentTable: 'space', name: 'Project schedule',
    schema: { title: { id: 'title', name: 'Name', type: 'title' }, due: { id: 'due', name: 'Due', type: 'date' },
      custom: { id: 'custom', name: 'Other date', type: 'date' } }
  })
  engine.setDatabaseDependencies(collection.id, true)
  const dependencies = getDatabaseDependencies(engine.getDatabaseBundle(collection.id)!.collection)!
  const settings = { mode, date_property: 'due', avoid_weekends: avoidWeekends }
  engine.updateDatabaseDependencyScheduling(collection.id, settings)
  return {
    collection, settings,
    row: (due?: unknown) => engine.createDatabaseRow(collection.id, due === undefined ? {} : { due }).id,
    link: (from: string, to: string) => engine.setDatabaseRelationLink(to, dependencies.predecessor_property, from, true),
    date: (id: string) => engine.getBlock(id)?.properties.due
  }
}

it('keeps available gaps, shifts a chain past both weekend endpoints, and undoes the whole edit', () => fixture(engine => {
  const { row, link, date } = scheduleFixture(engine, 'overlap', true)
  const a = row({ start: '2025-01-06', end: '2025-01-07' })
  const b = row({ start: '2025-01-09', end: '2025-01-10', time_zone: 'Asia/Shanghai' })
  const c = row({ start: '2025-01-13', end: '2025-01-14' })
  const unscheduled = row()
  const d = row('2025-01-14')
  link(a, b)
  link(b, c)
  link(a, unscheduled)
  link(unscheduled, d)
  const snapshot = () => [a, b, c, unscheduled, d].map(date)

  engine.updateDatabaseRowProperty(a, 'due', { start: '2025-01-06', end: '2025-01-08' })
  expect(date(b)).toMatchObject({ start: '2025-01-09' })
  const before = snapshot()
  const earlier = engine.getRecentTransactions(1)[0].id
  engine.updateDatabaseRowProperty(a, 'due', { start: '2025-01-06', end: '2025-01-09' })
  expect(date(b)).toEqual({ start: '2025-01-13', end: '2025-01-14', time_zone: 'Asia/Shanghai' })
  expect(date(c)).toEqual({ start: '2025-01-15', end: '2025-01-16' })
  expect(date(unscheduled)).toBeUndefined()
  expect(date(d)).toBe('2025-01-14')
  expect(engine.getRecentTransactions(2)[1].id).toBe(earlier)
  const after = snapshot()
  engine.undo()
  expect(snapshot()).toEqual(before)
  engine.redo()
  expect(snapshot()).toEqual(after)
}))

it('preserves gaps once at converging branches and keeps explicitly pasted dates', () => fixture(engine => {
  const { collection, row, link, date } = scheduleFixture(engine, 'keep_gap')
  const a = row('2025-01-01')
  const b = row('2025-01-03')
  const c = row('2025-01-05')
  const d = row('2025-01-12')
  link(a, c)
  link(b, c)
  link(c, d)
  engine.updateDatabaseRowProperties(collection.id, [
    { rowId: a, propertyId: 'due', value: '2025-01-03' }, { rowId: b, propertyId: 'due', value: '2025-01-07' }
  ])
  expect(date(c)).toBe('2025-01-09')
  expect(date(d)).toBe('2025-01-16')
  engine.undo()
  expect(date(c)).toBe('2025-01-05')
  engine.updateDatabaseRowProperties(collection.id, [
    { rowId: a, propertyId: 'due', value: '2025-01-03' }, { rowId: b, propertyId: 'due', value: '2025-01-07' },
    { rowId: c, propertyId: 'due', value: '2025-01-08' }
  ])
  expect(date(c)).toEqual({ start: '2025-01-08' })
  expect(date(d)).toBe('2025-01-15')
  engine.updateDatabaseRowProperty(b, 'due', '2025-01-06')
  expect(date(c)).toEqual({ start: '2025-01-07' })
  expect(date(d)).toBe('2025-01-14')
}))

it('honors time-of-day gaps and limits automation to the selected date property and mode', () => fixture(engine => {
  const { collection, settings, row, link, date } = scheduleFixture(engine, 'overlap')
  const a = row('2025-07-11T11:00+08:00')
  const b = row({ start: '2025-07-11T13:00+08:00', end: '2025-07-11T15:00+08:00', time_zone: 'Asia/Shanghai' })
  link(a, b)
  engine.updateBlockProperties(a, { due: '2025-07-11T12:00+08:00', custom: '2027-01-01' })
  expect(date(b)).toMatchObject({ start: '2025-07-11T13:00+08:00' })
  engine.updateBlockProperties(a, { due: '2025-07-11T14:00+08:00' })
  expect(date(b)).toEqual({ start: '2025-07-12T13:00+08:00', end: '2025-07-12T15:00+08:00', time_zone: 'Asia/Shanghai' })
  engine.updateDatabaseRowProperty(a, 'custom', '2028-01-01')
  expect(date(b)).toMatchObject({ start: '2025-07-12T13:00+08:00' })
  engine.updateDatabaseDependencyScheduling(collection.id, { ...settings, mode: 'manual' })
  engine.updateDatabaseRowProperty(a, 'due', '2026-01-01')
  expect(date(b)).toMatchObject({ start: '2025-07-12T13:00+08:00' })
  expect(() => engine.updateDatabaseDependencyScheduling(collection.id, { ...settings, date_property: 'title' })).toThrow(/date property/)
}))

it('does not commit a partial schedule when a downstream date exceeds the supported range', () => fixture(engine => {
  const { row, link, date } = scheduleFixture(engine, 'overlap')
  const a = row('9999-12-28')
  const b = row({ start: '9999-12-29', end: '9999-12-31' })
  link(a, b)
  const before = engine.getRecentTransactions(1)[0].id
  expect(() => engine.updateDatabaseRowProperty(a, 'due', '9999-12-29')).toThrow(/Day outside/)
  expect(date(a)).toBe('9999-12-28')
  expect(date(b)).toEqual({ start: '9999-12-29', end: '9999-12-31' })
  expect(engine.getRecentTransactions(1)[0].id).toBe(before)
}))
