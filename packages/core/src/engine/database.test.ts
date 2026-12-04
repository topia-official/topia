import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  applyTableOrder,
  computeColumnAggregation,
  getDatabasePeekMode,
  getRecordPropertyLayout,
  TopiaEngine,
  MAX_PINNED_RECORD_PROPERTIES,
  queryDatabaseRows,
  richTextToPlainText,
  type DatabaseButtonConfig,
  type DatabaseColorRule
} from '../index.js'
import { localToday } from './calendar-endpoints.js'
import { readDatabaseForm } from './database-form.js'
import { resolveDatabaseColors } from './database-conditional-color.js'

describe('Database 2.0 Engine & Query Pipeline', () => {
  let tmpDir: string
  let engine: TopiaEngine

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'topia-db-test-'))
    engine = new TopiaEngine({ workspaceDir: tmpDir })
  })

  afterEach(() => {
    engine.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('resolves view-specific colors, preserves rule priority, and tracks schema choices', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, block, view } = engine.createDatabase({ parentId, parentTable: 'block', inline: true })
    engine.addDatabaseProperty(collection.id, { id: 'phase', name: 'Phase', type: 'select', options: [
      { id: 'risk', value: 'Risk', color: 'red' }, { id: 'ready', value: 'Ready', color: 'green' }
    ] })
    engine.addDatabaseProperty(collection.id, { id: 'score', name: 'Score', type: 'number' })
    engine.createDatabaseFormula(collection.id, { id: 'weighted', name: 'Weighted', type: 'formula',
      formula: { expression: 'prop("Score") * 2' } })
    const risk = engine.createDatabaseRow(collection.id, { phase: 'Risk', score: 6 })
    const ready = engine.createDatabaseRow(collection.id, { phase: 'Ready', score: 3 })
    const separate = engine.createDatabaseView(collection.id, block.id, 'Independent', 'list')
    const rules: DatabaseColorRule[] = [
      { id: 'phaseRow', property: 'phase', target: 'record', mode: 'option' },
      { id: 'high', property: 'weighted', target: 'record', mode: 'fixed', operator: 'gte', value: 10, color: 'purple' },
      { id: 'riskCell', property: 'phase', target: 'property', mode: 'fixed', operator: 'is', value: 'Risk', color: 'yellow' }
    ]
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    const stored = (viewId: string) => bundle().views.find(item => item.id === viewId)!.format.conditional_colors
    const resolve = (viewId: string) => {
      const { rows, collection, views } = bundle()
      const { type, format } = views.find(item => item.id === viewId)!
      return resolveDatabaseColors(rows, type, format.conditional_colors ?? [], collection.schema)
    }
    engine.updateDatabaseViewColors(view.id, rules, [])
    expect(resolve(view.id).get(risk.id)).toEqual({ record: 'red', properties: { phase: 'yellow' } })
    expect(resolve(view.id).get(ready.id)).toEqual({ record: 'green' })
    expect(resolve(separate.id).size).toBe(0)
    expect(() => engine.updateDatabaseViewColors(view.id, [], [])).toThrow(/changed/)
    expect(() => engine.updateDatabaseViewColors(separate.id, [rules[2]], [])).toThrow(/entire record/)
    engine.undo()
    expect(stored(view.id)).toBeUndefined()
    engine.redo()
    const duplicate = engine.duplicateDatabaseView(block.id, view.id)
    expect(stored(duplicate.id)).toEqual(rules)
    engine.updateDatabaseViewColors(view.id, [rules[1], rules[0], rules[2]], rules)
    expect(resolve(view.id).get(risk.id)?.record).toBe('purple')
    expect(resolve(duplicate.id).get(risk.id)?.record).toBe('red')

    engine.updateDatabaseOption(collection.id, 'phase', 'risk', { action: 'update', value: 'Needs attention' })
    expect(stored(duplicate.id)?.[2]).toMatchObject({ value: 'Needs attention' })
    expect(resolve(duplicate.id).get(risk.id)?.properties?.phase).toBe('yellow')
    engine.deleteDatabaseProperty(collection.id, 'phase')
    expect(stored(duplicate.id)).toEqual([rules[1]])
    engine.undo()
    expect(resolve(duplicate.id).get(risk.id)).toEqual({ record: 'red', properties: { phase: 'yellow' } })

    engine.updateDatabaseView(duplicate.id, { type: 'board' })
    expect(resolve(duplicate.id).get(risk.id)).toEqual({ record: 'red' })
    const layoutRules = stored(duplicate.id)!
    engine.updateDatabaseViewColors(duplicate.id, layoutRules.filter(rule => rule.id !== 'high'), layoutRules)
    engine.updateDatabaseView(duplicate.id, { type: 'table' })
    expect(resolve(duplicate.id).get(risk.id)).toEqual({ record: 'red', properties: { phase: 'yellow' } })
  })

  it('stores attachment batches atomically, preserves legacy URLs and accepts files with a form response', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, block } = engine.createDatabase({ parentId, parentTable: 'block', inline: true })
    engine.addDatabaseProperty(collection.id, { id: 'uploads', name: 'Evidence', type: 'files' })
    const legacy = 'https://example.test/report%20v1.pdf'
    const row = engine.createDatabaseRow(collection.id, { uploads: legacy }, 'Imported')
    const file = { filename: '示意图.png', mimeType: 'image/png', data: Uint8Array.of(91, 92, 93) }
    const blobs = () => readdirSync(join(tmpDir, 'assets'), { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
    expect(() => engine.setDatabaseAttachments(row.id, 'uploads', [legacy], [
      { file }, { source: 'file:///private/local-file' }
    ])).toThrow(/HTTPS/)
    expect(blobs()).toHaveLength(0)
    expect(engine.getBlock(row.id)?.properties.uploads).toBe(legacy)

    const sources = engine.setDatabaseAttachments(row.id, 'uploads', [legacy], [{ source: legacy }, { file }])
    expect(blobs()).toHaveLength(1)
    expect(engine.getDatabaseBundle(collection.id)?.attachmentsBySource?.[sources[1]])
      .toEqual({ name: file.filename, mimeType: file.mimeType })
    expect(() => engine.setDatabaseAttachments(row.id, 'uploads', [legacy], [])).toThrow(/changed/)
    expect(engine.setDatabaseAttachments(row.id, 'uploads', sources, [
      { source: sources[1] }, { source: legacy }
    ])).toEqual([sources[1], legacy])
    engine.undo()
    expect(engine.getBlock(row.id)?.properties.uploads).toEqual(sources)
    engine.undo()
    expect(engine.getBlock(row.id)?.properties.uploads).toBe(legacy)
    engine.redo()

    const form = engine.createDatabaseView(collection.id, block.id, 'Receive files', 'form')
    const settings = form.format.database_form!
    engine.updateDatabaseForm(form.id, { questions: settings.questions.map(question =>
      question.propertyId === 'uploads' ? { ...question, required: true } : question) }, settings)
    const active = engine.getDatabaseBundle(collection.id)!.views.find(view => view.id === form.id)!.format.database_form!
    expect(() => engine.submitDatabaseForm(form.id, { title: 'Missing evidence' }, active)).toThrow(/Evidence/)
    const response = engine.submitDatabaseForm(form.id, { title: 'Attached evidence' }, active, { uploads: [{ file }] })
    expect(response.properties.uploads).toEqual([sources[1]])
    expect(blobs()).toHaveLength(1)
    engine.undo()
    expect(engine.getDatabaseBundle(collection.id)?.rows.map(item => item.id)).toEqual([row.id])
  })

  it('creates a form and response table and records validated answers in one undoable transaction', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentId, parentTable: 'block', inline: true, initialViewType: 'form' })
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    expect(bundle().views.map(item => item.type)).toEqual(['form', 'table'])
    expect(block.format.view_ids).toHaveLength(2)
    expect(bundle().views[1].name).toBe('Responses')
    const score = randomUUID()
    engine.addDatabaseProperty(collection.id, { id: 'consent', name: 'Confirm', type: 'checkbox' })
    const target = engine.createDatabase({ parentId, parentTable: 'block' }).collection
    const person = engine.createDatabaseRow(target.id, {}, 'Alex')
    const schema = engine.createRelationProperty(collection.id, target.id, 'Reviewer').schema
    const relation = Object.values(schema).find(property => property.type === 'relation')!
    const mirror = relation.relation!.synced_property_id!
    const stored = () => {
      const { collection, views } = bundle()
      return readDatabaseForm(collection.schema, views.find(item => item.id === view.id)?.format.database_form)
    }
    const before = stored()
    expect(before.questions).toEqual([{ propertyId: 'title', required: true }])
    engine.updateDatabaseForm(view.id, { title: '  Intake  ', questions: [
      ...before.questions, { propertyId: score, required: true }, { propertyId: 'consent', required: true }, { propertyId: relation.id }
    ] }, before, [{ id: score, name: 'Score', type: 'number' }])
    const expected = stored()
    expect(expected.title).toBe('Intake')
    expect(bundle().collection.schema[score].type).toBe('number')
    engine.undo()
    expect(bundle().collection.schema[score]).toBeUndefined()
    expect(stored()).toEqual(before)
    engine.redo()
    expect(() => engine.updateDatabaseForm(view.id, expected, before)).toThrow(/changed/)
    expect(() => engine.submitDatabaseForm(view.id, { title: 'New' }, before)).toThrow(/changed/)
    expect(() => engine.submitDatabaseForm(view.id, { title: 'New', [score]: 0, consent: false }, expected)).toThrow(/Confirm/)
    expect(() => engine.submitDatabaseForm(view.id, { title: 'New', [score]: 0, consent: true, [relation.id]: [parentId] }, expected))
      .toThrow(/relation target/)
    expect(bundle().rows).toHaveLength(0)
    const response = engine.submitDatabaseForm(view.id, { title: '提交', [score]: '0', consent: true, [relation.id]: [person.id] }, expected)
    expect(response.properties).toMatchObject({ title: [['提交']], [score]: 0, consent: true, [relation.id]: [person.id] })
    expect(engine.getBlock(person.id)?.properties[mirror]).toEqual([response.id])
    expect(bundle().rows.map(row => row.id)).toEqual([response.id])
    engine.undo()
    expect(bundle().rows).toHaveLength(0)
    expect(engine.getBlock(person.id)?.properties[mirror] ?? []).toEqual([])
    engine.redo()
    expect(engine.getBlock(person.id)?.properties[mirror]).toEqual([response.id])

    engine.deleteDatabaseProperty(collection.id, score)
    expect(stored().questions.some(question => question.propertyId === score)).toBe(false)
    expect(() => engine.submitDatabaseForm(view.id, { title: 'New', [score]: 0, consent: true }, expected)).toThrow(/changed/)
  })

  it('runs ordered database button actions across collections as one undoable edit', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection: source } = engine.createDatabase({ parentId, parentTable: 'block', inline: true })
    const { collection: target } = engine.createDatabase({ parentId, parentTable: 'block' })
    engine.addDatabaseProperty(source.id, { id: 'submit', type: 'button', name: 'Submit' })
    engine.addDatabaseProperty(source.id, { id: 'done', type: 'checkbox', name: 'Done' })
    engine.addDatabaseProperty(source.id, { id: 'day', type: 'date', name: 'Day' })
    engine.addDatabaseProperty(target.id, { id: 'amount', type: 'number', name: 'Amount' })
    const row = engine.createDatabaseRow(source.id, { done: false }, '原始记录')
    const config: DatabaseButtonConfig = {
      label: '  提交  ',
      confirmation: '现在提交？',
      actions: [
        { type: 'edit', values: [{ propertyId: 'done', mode: 'value', value: false }] },
        { type: 'create', collectionId: target.id, open: true, values: [
          { propertyId: 'title', mode: 'value', value: '关联记录' },
          { propertyId: 'amount', mode: 'value', value: '42' }
        ] },
        { type: 'edit', values: [
          { propertyId: 'done', mode: 'value', value: true },
          { propertyId: 'day', mode: 'today' }
        ] }
      ]
    }
    const stored = () => engine.getDatabaseBundle(source.id)!.collection.schema.submit.button!
    const run = (confirmed: boolean) => engine.runDatabaseButton(source.id, row.id, 'submit', stored(), confirmed)
    engine.setDatabaseButton(source.id, 'submit', config)
    expect(stored().label).toBe('提交')
    expect(() => engine.setDatabaseButton(source.id, 'submit', config)).toThrow(/changed/)
    expect(() => engine.runDatabaseButton(source.id, row.id, 'submit', config, true)).toThrow(/changed/)
    expect(() => run(false)).toThrow(/Confirm/)
    expect(engine.getDatabaseBundle(target.id)!.rows).toHaveLength(0)

    const created = run(true)!
    expect(engine.getBlock(row.id)!.properties).toMatchObject({ done: true, day: { start: localToday() } })
    expect(richTextToPlainText(engine.getBlock(created)!.properties.title)).toBe('关联记录')
    expect(engine.getBlock(created)!.properties.amount).toBe(42)
    engine.undo()
    expect(engine.getBlock(row.id)!.properties.done).toBe(false)
    expect(engine.getBlock(row.id)!.properties.day).toBeUndefined()
    expect(engine.getDatabaseBundle(target.id)!.rows).toHaveLength(0)
    engine.redo()
    expect(engine.getBlock(row.id)!.properties.done).toBe(true)
    expect(engine.getDatabaseBundle(target.id)!.rows.map(item => item.id)).toEqual([created])

    engine.deleteDatabaseProperty(target.id, 'amount')
    engine.updateDatabaseRowProperty(row.id, 'done', false)
    expect(() => run(true)).toThrow(/writable property/)
    expect(engine.getBlock(row.id)!.properties.done).toBe(false)
    expect(engine.getDatabaseBundle(target.id)!.rows.map(item => item.id)).toEqual([created])
  })

  it('normalizes stored layout and applies reversible edits against live properties', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ parentId, parentTable: 'block' })
    engine.addDatabaseProperty(collection.id, { id: 'first', type: 'text', name: 'First' })
    const current = engine.addDatabaseProperty(collection.id, { id: 'last', type: 'text', name: 'Last' })
    const defaults = getRecordPropertyLayout(current)
    const last = { propertyId: 'last', visibility: 'hidden' } as const
    expect(getRecordPropertyLayout({ schema: current.schema, format: { record_property_layout: [
      null, { ...last, propertyId: 'deleted' }, { ...last, propertyId: 'title' },
      { propertyId: 'first', visibility: 'invalid' }, last, { ...last, visibility: 'always' }
    ] } })).toEqual([last, ...defaults.filter(entry => entry.propertyId !== 'last')])

    engine.updateRecordPropertyLayout(current.id, { kind: 'visibility', ...last })
    const move = { kind: 'move', propertyId: 'last', targetId: 'first', side: 'before' } as const
    const moved = engine.updateRecordPropertyLayout(current.id, move)
    expect(getRecordPropertyLayout(moved).slice(-2)).toEqual([last, { propertyId: 'first', visibility: 'always' }])
    expect(engine.updateRecordPropertyLayout(current.id, move).version).toBe(moved.version)
    expect(() => engine.updateRecordPropertyLayout(current.id, { ...move, targetId: 'title' })).toThrow()
    const removed = engine.deleteDatabaseProperty(current.id, 'last')
    expect(removed.format.record_property_layout).toEqual(defaults.filter(entry => entry.propertyId !== 'last'))
    engine.undo()
    expect(engine.getDatabaseBundle(current.id)!.collection.format).toEqual(moved.format)
    engine.undo()
    expect(getRecordPropertyLayout(engine.getDatabaseBundle(current.id)!.collection).at(-1)).toEqual(last)
    engine.undo()
    expect(engine.getDatabaseBundle(current.id)!.collection.format).toEqual(current.format)
  })

  it('persists pins per collection and restores a deleted pinned property on undo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const create = () => {
      const { collection } = engine.createDatabase({ parentId, parentTable: 'block' })
      return engine.addDatabaseProperty(collection.id, { id: 'memo', type: 'text', name: 'Memo' })
    }
    const first = create()
    const second = create()
    const pin = { kind: 'pin', propertyId: 'memo', pinned: true } as const
    const read = (id: string) => getRecordPropertyLayout(engine.getDatabaseBundle(id)!.collection)
    engine.updateRecordPropertyLayout(first.id, pin)
    engine.updateRecordPropertyLayout(first.id, { kind: 'visibility', propertyId: 'memo', visibility: 'hidden' })
    engine.close()
    engine = new TopiaEngine({ workspaceDir: tmpDir })
    const pinned = { propertyId: 'memo', visibility: 'hidden', pinned: true }
    expect(read(first.id).at(-1)).toEqual(pinned)
    expect(read(second.id).at(-1)).toEqual({ propertyId: 'memo', visibility: 'always' })
    engine.deleteDatabaseProperty(first.id, 'memo')
    expect(read(first.id)).not.toContainEqual(pinned)
    engine.undo()
    expect(read(first.id).at(-1)).toEqual(pinned)
    engine.updateRecordPropertyLayout(first.id, { ...pin, pinned: false })
    expect(read(first.id).at(-1)).toEqual({ propertyId: 'memo', visibility: 'hidden' })
  })

  it('caps valid pins in stored order and rejects excess or malformed edits atomically', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    let { collection } = engine.createDatabase({ parentId, parentTable: 'block' })
    const ids = Array.from({ length: MAX_PINNED_RECORD_PROPERTIES + 1 }, (_, i) => `p${i}`)
    for (const id of ids) {
      collection = engine.addDatabaseProperty(collection.id, { id, type: 'text', name: id })
    }
    const pin = (propertyId: string, pinned = true) =>
      engine.updateRecordPropertyLayout(collection.id, { kind: 'pin', propertyId, pinned })
    const stored = ids.map(propertyId => ({ propertyId, visibility: 'when_filled', pinned: true }))
    const normalized = getRecordPropertyLayout({ schema: collection.schema, format: { record_property_layout: [
      { ...stored[0], propertyId: 'title' }, { ...stored[0], propertyId: 'deleted' }, ...stored
    ] } })
    expect(normalized.slice(0, ids.length)).toEqual([...stored.slice(0, -1),
      { propertyId: ids.at(-1), visibility: 'when_filled' }])
    for (const id of ids.slice(0, -1)) collection = pin(id)
    const extra = ids[ids.length - 1]
    expect(pin(ids[0]).version).toBe(collection.version)
    expect(pin(extra, false).version).toBe(collection.version)
    expect(() => pin(extra)).toThrow(/15/)
    expect(() => pin(extra, 'true' as unknown as boolean)).toThrow(/Invalid/)
    expect(engine.getDatabaseBundle(collection.id)!.collection).toEqual(collection)
    pin(ids[0], false)
    expect(getRecordPropertyLayout(pin(extra))).toContainEqual({ propertyId: extra, visibility: 'always', pinned: true })
  })

  it('clones an owner view over text in one reversible insertion', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view } = engine.createDatabase({ parentId, parentTable: 'block' })
    const source = engine.updateDatabaseView(view.id, { query: { search_query: 'original' } })
    const target = engine.createBlock({ parentId, type: 'text', format: { color: 'blue' } })
    const placement = engine.getBlock(parentId)!.content
    const linked = engine.insertLinkedDatabaseView({
      parentId, collectionId: collection.id, replaceBlockId: target.id, sourceViewId: view.id
    })
    expect(linked.block.id).toBe(target.id)
    expect(linked.block.type).toBe('collection_view')
    expect(linked.block.format).toEqual({ collection_id: collection.id, view_ids: [linked.view.id], is_linked_view: true })
    expect(linked.view.id).not.toBe(view.id)
    expect(linked.view.query).toEqual(source.query)
    expect(linked.view.format).toEqual(source.format)
    expect(engine.getBlock(parentId)!.content).toEqual(placement)
    expect(engine.listLinkedDatabaseSources().find(item => item.collectionId === collection.id)?.views)
      .toEqual([{ id: view.id, name: view.name, type: view.type }])
    expect(() => engine.insertLinkedDatabaseView({ parentId, collectionId: collection.id, sourceViewId: linked.view.id })).toThrow()
    engine.undo()
    expect(engine.getBlock(target.id)).toMatchObject({ type: 'text', format: target.format })
    expect(engine.getDatabaseBundle(collection.id)!.views.map(item => item.id)).toEqual([view.id])
  })

  it('copies the selected linked tab and undoes an in-place paste in one step', () => {
    const pageId = engine.getSpaces()[0].pages[0]
    const { collection, block } = engine.createDatabase({ parentId: pageId, parentTable: 'block' })
    const linked = engine.createLinkedDatabaseView(collection.id, pageId)
    const tab = engine.createDatabaseView(collection.id, linked.block.id, 'Selected', 'table')
    engine.updateDatabaseView(tab.id, { query: { search_query: 'selected' } })
    const link = engine.getDatabaseViewClipboardLink(linked.block.id, tab.id)
    expect(() => engine.getDatabaseViewClipboardLink(block.id, tab.id)).toThrow()
    const target = engine.createBlock({ parentId: pageId, type: 'text' })
    expect(link).toMatch(/^topia-view:/)
    const pasted = engine.pasteDatabaseViewClipboardLink(
      link.replace('topia-view:', 'localnotion-view:'), pageId, { replaceBlockId: target.id }
    )
    expect(pasted.id).toBe(target.id)
    expect(pasted.format.collection_id).toBe(collection.id)
    const [copy] = engine.getDatabaseBundle(collection.id, undefined, pasted.id)!.views
    expect(copy).toMatchObject({ name: 'Selected', query: { search_query: 'selected' } })
    expect(copy.id).not.toBe(tab.id)
    engine.undo()
    expect(engine.getBlock(target.id)?.type).toBe('text')
    expect(engine.getDatabaseBundle(collection.id)!.views.some(v => v.id === copy.id)).toBe(false)
    engine.deleteDatabaseView(linked.block.id, tab.id)
    expect(() => engine.pasteDatabaseViewClipboardLink(link, pageId)).toThrow()
    engine.undo()
    engine.trashBlock(block.id)
    expect(() => engine.pasteDatabaseViewClipboardLink(link, pageId)).toThrow()
  })

  it('validates clipboard scope, exact tokens and editable page placement', () => {
    const pageId = engine.getSpaces()[0].pages[0]
    const { block, view } = engine.createDatabase({ parentId: pageId, parentTable: 'block' })
    const link = engine.getDatabaseViewClipboardLink(block.id, view.id)
    const clonePath = join(tmpDir, 'clone')
    mkdirSync(clonePath)
    engine.db.run('VACUUM INTO ?', join(clonePath, 'workspace.sqlite'))
    const clone = new TopiaEngine({ workspaceDir: clonePath })
    try {
      expect(() => clone.pasteDatabaseViewClipboardLink(link, pageId)).toThrow(/workspace/)
    } finally {
      clone.close()
    }
    for (const invalid of [link.replace('://', '://wrong'), link + '/', link + '%2F', link + '/extra']) {
      expect(() => engine.pasteDatabaseViewClipboardLink(invalid, pageId)).toThrow()
    }
    const child = engine.createPage({ parentId: pageId, parentTable: 'block' })
    const anchor = engine.createBlock({ parentId: child.id, type: 'text' })
    expect(() => engine.pasteDatabaseViewClipboardLink(link, pageId, { afterId: anchor.id })).toThrow()
    engine.updateBlockFormat(pageId, { page_locked: true })
    expect(() => engine.pasteDatabaseViewClipboardLink(link, child.id, { replaceBlockId: anchor.id })).toThrow()
    expect(engine.getBlock(anchor.id)?.type).toBe('text')
  })

  it('checks placement and ancestor locks before inserting', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { block, collection } = engine.createDatabase({ parentId, parentTable: 'block' })
    const input = { parentId, collectionId: collection.id }
    const target = engine.createBlock({ parentId, type: 'text' })
    engine.createBlock({ parentId: target.id, type: 'text' })
    expect(() => engine.insertLinkedDatabaseView({ ...input, replaceBlockId: target.id })).toThrow()
    const prose = engine.createBlock({ parentId, type: 'text', title: 'Keep this text' })
    expect(() => engine.insertLinkedDatabaseView({ ...input, replaceBlockId: prose.id })).toThrow(/empty text/)
    expect(() => engine.insertLinkedDatabaseView({ ...input, parentId: target.id, afterId: block.id })).toThrow()
    expect(() => engine.insertLinkedDatabaseView({ ...input, beforeId: target.id, afterId: target.id })).toThrow()
    const before = engine.insertLinkedDatabaseView({ ...input, beforeId: target.id })
    const content = engine.getBlock(parentId)!.content
    expect(content[content.indexOf(target.id) - 1]).toBe(before.block.id)
    engine.updateBlockFormat(parentId, { page_locked: true })
    expect(engine.listLinkedDatabaseSources().some(item => item.collectionId === collection.id)).toBe(true)
    expect(() => engine.insertLinkedDatabaseView(input)).toThrow()
    engine.trashBlock(block.id)
    expect(engine.getDatabaseBundle(collection.id, undefined, before.block.id)).toBeUndefined()
    expect(engine.listLinkedDatabaseSources().some(item => item.collectionId === collection.id)).toBe(false)
    engine.undo()
    expect(engine.getDatabaseBundle(collection.id, undefined, before.block.id)?.views).toHaveLength(1)
  })

  it('patches table grouping and restores it through undo and property deletion', () => {
    const { collection, block, view } = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        city: { id: 'city', name: 'City', type: 'text' },
        tags: { id: 'tags', name: 'Tags', type: 'multi_select' }
      }
    })
    const query = { search_query: 'London' }
    engine.updateDatabaseView(view.id, { query })
    const read = () => engine.getDatabaseBundle(collection.id)!.views.find(item => item.id === view.id)!.query
    engine.updateTableGrouping(view.id, { property: 'city', hide_empty: true, sort: 'descending' })
    const collapse = { key: 'London', collapsed: true }
    const grouped = engine.updateTableGrouping(view.id, { collapse }).query
    expect(grouped).toEqual({ ...query, group_by: {
      property: 'city', hide_empty: true, sort: 'descending', collapsed: ['London']
    } })
    engine.updateTableGrouping(view.id, { collapse })
    expect(engine.updateTableGrouping(view.id, { collapse: { ...collapse, collapsed: false } }).query.group_by?.collapsed).toEqual([])
    engine.undo()
    expect(read()).toEqual(grouped)
    expect(engine.updateTableGrouping(view.id, { property: 'title' }).query.group_by).toEqual({ property: 'title' })
    engine.undo()
    expect(() => engine.previewDatabasePropertyConversion(collection.id, 'city', 'multi_select')).toThrow(/view/)
    expect(() => engine.convertDatabaseProperty(collection.id, 'city', 'multi_select')).toThrow(/view/)
    expect(() => engine.previewDatabasePropertyConversion(collection.id, 'city', 'url')).not.toThrow()
    expect(() => engine.updateTableGrouping(view.id, { property: 'tags' })).toThrow()
    expect(engine.updateTableGrouping(view.id, { property: null }).query).toEqual(query)
    engine.undo()
    engine.deleteDatabaseProperty(collection.id, 'city')
    expect(read()).toEqual(query)
    engine.undo()
    expect(read()).toEqual(grouped)
    const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
    expect(() => engine.updateTableGrouping(board.id, { property: 'title' })).toThrow(/live table/)
    engine.deleteDatabaseView(block.id, view.id)
    expect(() => engine.updateTableGrouping(view.id, { property: null })).toThrow(/live table/)
  })

  it.each(['collection', 'owner', 'linked'] as const)('renames collection and view blocks from %s in one undo', entry => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { block, collection, view } = engine.createDatabase({
      parentId, parentTable: 'block', inline: entry !== 'owner', name: '原名'
    })
    const { block: linked } = engine.createLinkedDatabaseView(collection.id, parentId)
    const unrelated = engine.createDatabase({ parentId, parentTable: 'block', name: '独立数据库' })
    const row = engine.createDatabaseRow(collection.id, {}, '记录')
    const titles = () => [
      engine.getDatabaseBundle(collection.id)!.collection.name,
      ...[block, linked].map(item => richTextToPlainText(engine.getBlock(item.id)!.properties.title))
    ]
    let notifications = 0
    engine.subscribe(() => notifications++)
    if (entry === 'collection') {
      engine.updateCollection(collection.id, { name: '改名', description: '同时修改描述' })
    } else {
      engine.updateBlockProperties(entry === 'owner' ? block.id : linked.id, {
        title: [['改名']], caption: [['同时修改说明']]
      })
    }
    expect(notifications).toBe(1)
    expect(titles()).toEqual(['改名', '改名', '改名'])
    expect(engine.getDatabaseBundle(collection.id)!.views.find(item => item.id === view.id)?.name).toBe(view.name)
    expect(richTextToPlainText(engine.getBlock(row.id)!.properties.title)).toBe('记录')
    expect(richTextToPlainText(engine.getBlock(unrelated.block.id)!.properties.title)).toBe('独立数据库')
    engine.undo()
    expect(titles()).toEqual(['原名', '原名', '原名'])
    expect(engine.getDatabaseBundle(collection.id)!.collection.description).toBe(collection.description)
    expect(engine.getBlock(linked.id)!.properties).toEqual(linked.properties)
    expect(engine.getBlock(block.id)!.properties).toEqual(block.properties)
    engine.redo()
    expect(titles()).toEqual(['改名', '改名', '改名'])
  })

  it('includes the inline database in its own breadcrumbs and in the path back from a row', () => {
    const parent = engine.createPage({ parentTable: 'space', parentId: engine.getSpaces()[0].id })
    const { block, collection } = engine.createDatabase({ parentId: parent.id, parentTable: 'block', inline: true })
    const row = engine.createDatabaseRow(collection.id)
    expect(engine.getBreadcrumbs(block.id).map(c => c.id)).toEqual([parent.id, block.id])
    expect(engine.getBreadcrumbs(row.id).map(c => c.id)).toEqual([parent.id, block.id, row.id])
  })

  it('extends a pasted rectangle in row order, with normal defaults and a single undo and redo', () => {
    const { collection } = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        count: { id: 'count', name: 'Count', type: 'number' },
        code: { id: 'code', name: 'ID', type: 'unique_id', unique_id: { prefix: 'ROW' } }
      }
    })
    const existing = engine.createDatabaseRow(collection.id, {}, 'Before')
    const ids = [randomUUID(), randomUUID()]
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    const events: unknown[] = []
    engine.subscribe(event => events.push(event))
    engine.updateDatabaseRowProperties(collection.id, [
      { rowId: existing.id, propertyId: 'title', value: 'After' },
      { rowId: ids[0], propertyId: 'title', value: 'New row' },
      { rowId: ids[0], propertyId: 'count', value: '12' }
    ], ids)
    expect(events).toHaveLength(1)
    const rows = bundle().rows
    expect(rows.map(row => row.id)).toEqual([existing.id, ...ids])
    expect(rows.map(row => row.properties.code)).toEqual(['ROW-1', 'ROW-2', 'ROW-3'])
    expect(rows[1].properties).toMatchObject({ title: [['New row']], count: 12 })
    expect(rows[2].properties.title).toEqual([])
    expect(bundle().collection.format.next_unique_id).toBe(4)

    engine.undo()
    expect(bundle().rows.map(row => row.properties)).toEqual([existing.properties])
    for (const id of ids) expect(engine.getBlock(id)).toBeUndefined()
    expect(bundle().collection.format.next_unique_id).toBe(2)
    engine.redo()
    expect(bundle().rows.map(row => [row.id, row.properties])).toEqual(rows.map(row => [row.id, row.properties]))
    expect(engine.createDatabaseRow(collection.id).properties.code).toBe('ROW-4')
  })

  it('creates pasted choice labels and rows in one change, with rollback on invalid data', () => {
    const initialOptions = [{ id: 'ready', value: 'Ready', color: 'gray' }]
    const { collection } = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        choice: { id: 'choice', name: 'Choice', type: 'select', options: initialOptions },
        tags: { id: 'tags', name: 'Tags', type: 'multi_select', options: initialOptions },
        state: { id: 'state', name: 'State', type: 'status', options: initialOptions }
      }
    })
    const original = engine.createDatabaseRow(collection.id, { choice: 'Ready', tags: ['Ready'] })
    const id = randomUUID()
    const get = () => engine.getDatabaseBundle(collection.id)!
    const initial = get()
    const changes = [
      { rowId: original.id, propertyId: 'choice', value: ' 新标签 ' },
      { rowId: original.id, propertyId: 'tags', value: [' ready ', '跨组, C', '跨组, C'] },
      { rowId: id, propertyId: 'choice', value: '新标签' },
      { rowId: id, propertyId: 'tags', value: ['跨组, c', 'Ready'] }
    ]
    const options = { createMissingSelectOptions: true }
    expect(() => engine.updateDatabaseRowProperties(collection.id, changes, [id])).toThrow(/Invalid select/)
    expect(() => engine.updateDatabaseRowProperties(collection.id, [
      ...changes, { rowId: id, propertyId: 'state', value: 'not a status' }
    ], [id], options)).toThrow(/Invalid status/)
    expect(get()).toEqual(initial)
    expect(engine.getBlock(id)).toBeUndefined()

    engine.updateDatabaseRowProperties(collection.id, changes, [id], options)
    const pasted = get()
    expect(pasted.collection.schema.choice.options?.map(option => option.value)).toEqual(['Ready', '新标签'])
    expect(pasted.collection.schema.tags.options?.map(option => option.value)).toEqual(['Ready', '跨组, C'])
    expect(pasted.rows.map(row => [row.properties.choice, row.properties.tags])).toEqual([
      ['新标签', ['Ready', '跨组, C']], ['新标签', ['跨组, C', 'Ready']]
    ])
    engine.undo()
    expect(get().collection.schema).toEqual(initial.collection.schema)
    expect(get().rows.map(row => row.properties)).toEqual([original.properties])
    engine.redo()
    expect(get().collection.schema).toEqual(pasted.collection.schema)
    expect(get().rows.map(row => [row.id, row.properties])).toEqual(pasted.rows.map(row => [row.id, row.properties]))
  })

  it('checks the expected cell value before committing an inline record edit', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ parentId, parentTable: 'block', inline: true })
    const row = engine.createDatabaseRow(collection.id, {}, 'Original')
    const next = [['Revised', [['b']]]] as const
    const change = { rowId: row.id, propertyId: 'title', expected: row.properties.title, value: next }
    engine.updateDatabaseRowProperties(collection.id, [change])
    expect(engine.getBlock(row.id)?.properties.title).toEqual(next)
    expect(() => engine.updateDatabaseRowProperties(collection.id, [{ ...change, value: 'Stale pane' }])).toThrow(/changed/)
    expect(engine.getBlock(row.id)?.properties.title).toEqual(next)
    engine.undo()
    expect(engine.getBlock(row.id)?.properties.title).toEqual(row.properties.title)
    engine.updateBlockFormat(row.id, { page_locked: true })
    expect(() => engine.updateDatabaseRowProperties(collection.id, [change])).toThrow(/editable page/)
  })

  it('rejects invalid or occupied paste IDs and rolls back new rows on a bad cell', () => {
    const { collection } = engine.createDatabase({
      parentId: engine.getSpaces()[0].pages[0], parentTable: 'block',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        sequence: { id: 'sequence', name: 'ID', type: 'unique_id' }
      }
    })
    const existing = engine.createDatabaseRow(collection.id)
    const trashed = engine.createDatabaseRow(collection.id)
    engine.trashBlock(trashed.id)
    const id = randomUUID()
    const before = engine.tx.getRecentTransactions(1)[0].id
    const count = engine.getDatabaseBundle(collection.id)!.collection.format.next_unique_id
    const events: unknown[] = []
    engine.subscribe(event => events.push(event))
    for (const invalid of ['bad-id', existing.id, trashed.id, collection.id, id]) {
      expect(() => engine.updateDatabaseRowProperties(collection.id, [], [id, invalid])).toThrow()
    }
    for (const change of [
      { rowId: id, propertyId: 'sequence', value: 'unwritable' },
      { rowId: randomUUID(), propertyId: 'title', value: 'unlisted' }
    ]) {
      expect(() => engine.updateDatabaseRowProperties(collection.id, [change], [id])).toThrow()
    }
    expect(engine.getBlock(id)).toBeUndefined()
    expect(engine.getBlock(trashed.id)?.alive).toBe(false)
    expect(engine.getBlock(existing.id)?.properties).toEqual(existing.properties)
    expect(engine.getDatabaseBundle(collection.id)!.collection.format.next_unique_id).toBe(count)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(before)
    expect(events).toHaveLength(0)
  })

  it('inserts a property against the latest view layout and rolls back an unavailable anchor', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, block, view } = engine.createDatabase({ parentId, parentTable: 'block', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      hidden: { id: 'hidden', name: 'Hidden', type: 'text' },
      visible: { id: 'visible', name: 'Visible', type: 'checkbox' }
    } })
    const other = engine.createDatabaseView(collection.id, block.id, 'Other view', 'table')
    const target = engine.createDatabase({ parentId, parentTable: 'block' }).collection
    const latest = engine.updateDatabaseView(view.id, { format: {
      ...view.format,
      properties: [
        { property: 'title', width: 212, visible: true },
        { property: 'hidden', visible: false, wrap: true }
      ]
    } })
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    const currentView = () => bundle().views.find(item => item.id === view.id)!
    const prop = { id: 'inserted', name: 'Inserted', type: 'number' } as const

    const previous = engine.tx.getRecentTransactions(1)[0].id
    expect(() => engine.addDatabaseProperty(collection.id, prop, 'user', {
      viewId: view.id, anchorId: 'hidden', side: 'after'
    })).toThrow(/anchor/i)
    expect(() => engine.createRelationProperty(collection.id, target.id, 'Missing', true, 'user', {
      viewId: view.id, anchorId: 'missing', side: 'before'
    })).toThrow(/anchor/i)
    expect(bundle().collection.schema).toEqual(collection.schema)
    expect(engine.getDatabaseBundle(target.id)!.collection.schema).toEqual(target.schema)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(previous)

    engine.addDatabaseProperty(collection.id, prop, 'user', { viewId: view.id, anchorId: 'visible', side: 'before' })
    expect(bundle().collection.schema[prop.id]).toEqual(prop)
    expect(currentView().format.properties).toEqual([
      ...latest.format.properties!, { property: prop.id, visible: true }, { property: 'visible', visible: true }
    ])
    expect(bundle().views.find(item => item.id === other.id)?.format).toEqual(other.format)
    engine.undo()
    expect(bundle().collection.schema).toEqual(collection.schema)
    expect(currentView().format).toEqual(latest.format)
    engine.redo()
    expect(bundle().collection.schema[prop.id]).toEqual(prop)
  })

  it('duplicates settings and values in an independent column, with a single undo and redo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentId, parentTable: 'block', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      status: { id: 'status', name: 'State', type: 'status',
        options: [{ id: 'ready', value: 'Ready', color: 'green' }],
        groups: [{ id: 'start', name: 'To-do', color: 'gray', optionIds: ['ready'] }] },
      other: { id: 'other', name: 'STATE COPY', type: 'text' }
    } })
    const other = engine.createDatabaseView(collection.id, block.id, 'Other view', 'table')
    engine.updateDatabaseView(view.id, { format: { ...view.format, properties: [
      { property: 'title', visible: true },
      { property: 'status', visible: true, width: 196, wrap: true },
      { property: 'other', visible: false }
    ] } })
    const [live, trashed] = ['Active', 'Archived'].map(name => engine.createDatabaseRow(collection.id, { status: 'Ready' }, name))
    engine.trashBlock(trashed.id)
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    const original = bundle()
    const copy = engine.duplicateDatabaseProperty(collection.id, 'status', view.id)

    expect(copy.name).toBe('State copy 2')
    expect(copy.options?.[0]).toMatchObject({ value: 'Ready', color: 'green' })
    expect(copy.options?.[0].id).not.toBe('ready')
    expect(copy.groups?.[0].id).not.toBe('start')
    expect(copy.groups?.[0].optionIds).toEqual([copy.options![0].id])
    for (const row of [live, trashed]) expect(engine.getBlock(row.id)?.properties[copy.id]).toBe('Ready')
    expect(bundle().views.find(item => item.id === view.id)?.format.properties?.[2]).toEqual({
      property: copy.id, visible: true, width: 196, wrap: true
    })
    expect(bundle().views.find(item => item.id === other.id)?.format).toEqual(other.format)

    engine.undo()
    expect(bundle().collection.schema).toEqual(original.collection.schema)
    expect(bundle().views.find(item => item.id === view.id)?.format).toEqual(original.views.find(item => item.id === view.id)?.format)
    expect(engine.getBlock(live.id)?.properties[copy.id]).toBeUndefined()
    engine.redo()
    expect(bundle().collection.schema[copy.id]).toEqual(copy)
    expect(engine.getBlock(trashed.id)?.properties[copy.id]).toBe('Ready')

    engine.updateDatabaseOption(collection.id, copy.id, copy.options![0].id, { action: 'update', value: 'Started' })
    expect(engine.getBlock(live.id)?.properties).toMatchObject({ status: 'Ready', [copy.id]: 'Started' })
    expect(engine.getBlock(trashed.id)?.properties).toMatchObject({ status: 'Ready', [copy.id]: 'Started' })
    expect(() => engine.duplicateDatabaseProperty(collection.id, 'title', view.id)).toThrow(/cannot be duplicated/)
    expect(() => engine.duplicateDatabaseProperty(collection.id, 'status', randomUUID())).toThrow(/unavailable/)
  })

  it('copies relation targets without sharing the reverse link', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const source = engine.createDatabase({ parentId, parentTable: 'block' })
    const target = engine.createDatabase({ parentId, parentTable: 'block' })
    const sourceRow = engine.createDatabaseRow(source.collection.id)
    const targetRow = engine.createDatabaseRow(target.collection.id)
    const schema = engine.createRelationProperty(source.collection.id, target.collection.id, 'Owner').schema
    const relation = Object.values(schema).find(property => property.type === 'relation')!
    const mirror = relation.relation!.synced_property_id!
    engine.updateDatabaseRowProperty(sourceRow.id, relation.id, [targetRow.id])
    const targetBefore = engine.getDatabaseBundle(target.collection.id)!
    const clone = engine.duplicateDatabaseProperty(source.collection.id, relation.id, source.view.id)
    expect(clone.relation).toEqual({ collection_id: target.collection.id, dual_property: false })
    expect(engine.getBlock(sourceRow.id)?.properties[clone.id]).toEqual([targetRow.id])
    engine.updateDatabaseRowProperty(sourceRow.id, clone.id, [])
    expect(engine.getBlock(sourceRow.id)?.properties[relation.id]).toEqual([targetRow.id])
    expect(engine.getBlock(targetRow.id)?.properties[mirror]).toEqual([sourceRow.id])
    engine.deleteDatabaseProperty(source.collection.id, clone.id)
    expect(engine.getDatabaseBundle(target.collection.id)).toMatchObject({
      collection: targetBefore.collection, rows: targetBefore.rows, views: targetBefore.views
    })
  })

  it('freezes a visible column per table view and restores the boundary with undo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentId, parentTable: 'block', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      owner: { id: 'owner', name: 'Owner', type: 'text' },
      hidden: { id: 'hidden', name: 'Hidden', type: 'text' }
    } })
    const other = engine.createDatabaseView(collection.id, block.id, 'Other table', 'table')
    const layout = [
      { property: 'title', visible: true, width: 163 },
      { property: 'owner', visible: true, width: 115, wrap: true },
      { property: 'hidden', visible: false }
    ]
    engine.updateDatabaseView(view.id, { format: { ...view.format, properties: layout } })
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    const viewFormat = (id: string) => bundle().views.find(item => item.id === id)!.format

    expect(() => engine.setTableFrozenColumn(view.id, 'missing')).toThrow(/column unavailable/i)
    expect(() => engine.setTableFrozenColumn(view.id, 'hidden')).toThrow(/column unavailable/i)
    engine.setTableFrozenColumn(view.id, 'owner')
    expect(viewFormat(view.id)).toMatchObject({ properties: layout, frozen_through: 'owner' })
    expect(viewFormat(other.id)).toEqual(other.format)
    const frozen = engine.tx.getRecentTransactions(1)[0].id
    engine.setTableFrozenColumn(view.id, 'owner')
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(frozen)

    engine.setTableFrozenColumn(view.id, null)
    expect(viewFormat(view.id).frozen_through).toBeUndefined()
    engine.undo()
    expect(viewFormat(view.id).frozen_through).toBe('owner')
    engine.deleteDatabaseProperty(collection.id, 'owner')
    expect(viewFormat(view.id).frozen_through).toBeUndefined()
    engine.undo()
    expect(viewFormat(view.id).frozen_through).toBe('owner')
    expect(bundle().collection.schema.owner).toEqual(collection.schema.owner)
    expect(viewFormat(view.id).properties).toEqual(layout)
  })

  it('duplicates a view next to the source and keeps its settings and owning block independent', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentId, parentTable: 'block' })
    const later = engine.createDatabaseView(collection.id, block.id, 'TABLE COPY', 'list')
    const linked = engine.createLinkedDatabaseView(collection.id, parentId)
    const row = engine.createDatabaseRow(collection.id, {}, 'Shared row')
    const query = {
      sorts: [{ property: 'title', direction: 'descending' as const }],
      filter: { operator: 'and' as const, filters: [{ property: 'title', operator: 'contains', value: 'Shared' }] }
    }
    const format = { ...view.format, frozen_through: 'title', table_order: [row.id] }
    const original = engine.updateDatabaseView(view.id, { query, format })
    const order = () => engine.getBlock(block.id)?.format.view_ids
    const bundle = () => engine.getDatabaseBundle(collection.id, order())!

    expect(() => engine.duplicateDatabaseView(linked.block.id, view.id)).toThrow(/unavailable/)
    expect(() => engine.deleteDatabaseView(block.id, linked.view.id)).toThrow(/unavailable/)
    expect(() => engine.deleteDatabaseView(linked.block.id, linked.view.id)).toThrow(/at least one view/)
    const copy = engine.duplicateDatabaseView(block.id, view.id)
    expect(copy).toMatchObject({ name: 'Table copy 2', collection_id: collection.id, type: view.type, format, query })
    expect(order()).toEqual([view.id, copy.id, later.id])
    expect(engine.getBlock(linked.block.id)?.format.view_ids).toEqual([linked.view.id])
    expect(bundle().rows.map(item => item.id)).toEqual([row.id])

    engine.undo()
    expect(order()).toEqual([view.id, later.id])
    expect(bundle().views.some(item => item.id === copy.id)).toBe(false)
    engine.redo()
    expect(order()).toEqual([view.id, copy.id, later.id])
    engine.updateDatabaseView(copy.id, { name: 'Edited', query: {} })
    expect(bundle().views.find(item => item.id === view.id)).toEqual(original)
    engine.deleteDatabaseView(block.id, copy.id)
    expect(order()).toEqual([view.id, later.id])
    engine.undo()
    expect(order()).toEqual([view.id, copy.id, later.id])
    expect(bundle().views.find(item => item.id === copy.id)?.name).toBe('Edited')
    expect(bundle().rows.map(item => item.id)).toEqual([row.id])
  })

  it('moves tabs using the owning block’s order and leaves linked views independent', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, block, view } = engine.createDatabase({ parentId, parentTable: 'block' })
    const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
    const list = engine.createDatabaseView(collection.id, block.id, 'List', 'list')
    const linked = engine.createLinkedDatabaseView(collection.id, parentId)
    const notes = engine.createDatabaseView(collection.id, linked.block.id, 'Linked notes', 'list')
    const initial = [view.id, board.id, list.id]
    const views = (blockId: string) => engine.getDatabaseBundle(collection.id, initial, blockId)!.views.map(item => item.id)
    const head = () => engine.tx.getRecentTransactions(1)[0].id
    const before = head()
    expect(() => engine.moveDatabaseView(block.id, linked.view.id, view.id, 'before')).toThrow(/unavailable/)
    expect(() => engine.moveDatabaseView(block.id, list.id, notes.id, 'after')).toThrow(/unavailable/)
    engine.moveDatabaseView(block.id, board.id, list.id, 'before')
    expect(head()).toBe(before)

    engine.moveDatabaseView(block.id, list.id, view.id, 'before')
    expect(views(block.id)).toEqual([list.id, view.id, board.id])
    const moved = head()
    engine.moveDatabaseView(block.id, board.id, board.id, 'after')
    expect(head()).toBe(moved)
    engine.moveDatabaseView(block.id, list.id, board.id, 'after')
    expect(views(block.id)).toEqual(initial)
    engine.undo()
    expect(views(block.id)).toEqual([list.id, view.id, board.id])
    engine.redo()
    expect(views(block.id)).toEqual(initial)
    expect(views(linked.block.id)).toEqual([linked.view.id, notes.id])
    expect(engine.getDatabaseBundle(collection.id, undefined, parentId)).toBeUndefined()
  })

  it('stores how records open per view and preserves other layout settings through undo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { block, collection, view } = engine.createDatabase({ parentId, parentTable: 'block' })
    const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
    engine.setTableFrozenColumn(view.id, 'title')
    const current = () => engine.getDatabaseBundle(collection.id, undefined, block.id)!.views
    const before = current()
    engine.setDatabaseViewPeekMode(view.id, 'center')
    expect(current()[0].format).toEqual({ ...before[0].format, peek_mode: 'center' })
    expect(current()[1]).toEqual(before[1])
    const previous = engine.tx.getRecentTransactions(1)[0].id
    engine.setDatabaseViewPeekMode(view.id, 'center')
    expect(() => engine.setDatabaseViewPeekMode(board.id, 'other' as never)).toThrow(/opening mode/)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(previous)
    engine.setDatabaseViewPeekMode(board.id, 'full')
    expect(current().map(item => item.format.peek_mode)).toEqual(['center', 'full'])
    engine.undo()
    expect(current().map(item => item.format.peek_mode ?? 'side')).toEqual(['center', 'side'])
    engine.redo()
    expect(current().map(item => item.format.peek_mode)).toEqual(['center', 'full'])
  })

  it('lists live database views in sidebar order and keeps pins attached to their owning view', () => {
    const space = engine.getSpaces()[0]
    const parentId = space.pages[0]
    const { block, collection, view } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Tasks' })
    const board = engine.createDatabaseView(collection.id, block.id, 'Planning', 'board')
    engine.moveDatabaseView(block.id, board.id, view.id, 'before')
    const sidebar = () => engine.getPageTree().find(page => page.id === block.id)?.databaseViews
    const pins = () => engine.getSnapshot().pinnedDatabaseViews
    expect(sidebar()?.map(item => item.id)).toEqual([board.id, view.id])
    engine.setDatabaseViewSidebarPin(block.id, board.id, true)
    engine.updateDatabaseView(board.id, { name: 'This week' })
    expect(sidebar()?.[0]).toMatchObject({ id: board.id, name: 'This week', pinned: true })
    expect(pins()).toEqual([{ id: board.id, blockId: block.id, databaseTitle: 'Tasks', name: 'This week', type: 'board', pinned: true }])

    const duplicate = engine.duplicateDatabaseView(block.id, board.id)
    const linked = engine.insertLinkedDatabaseView({ collectionId: collection.id, sourceViewId: board.id, parentId })
    const copiedDb = engine.duplicateBlock(block.id)
    expect(duplicate.format.sidebar_pin).toBeUndefined()
    expect(linked.view.format.sidebar_pin).toBeUndefined()
    expect(engine.getDatabaseBundle(copiedDb.format.collection_id!)?.views.every(view => !view.format.sidebar_pin)).toBe(true)
    expect(() => engine.setDatabaseViewSidebarPin(linked.block.id, board.id, true)).toThrow(/unavailable/)
    engine.setDatabaseViewSidebarPin(linked.block.id, linked.view.id, true)
    expect(new Set(pins().map(item => item.id))).toEqual(new Set([board.id, linked.view.id]))

    engine.trashBlock(parentId)
    expect(pins().map(item => item.id)).toEqual([board.id])
    engine.undo()
    expect(pins()).toHaveLength(2)
    engine.deleteDatabaseView(block.id, board.id)
    expect(sidebar()?.some(item => item.id === board.id)).toBe(false)
    expect(pins().map(item => item.id)).toEqual([linked.view.id])
    engine.undo()
    expect(pins()).toHaveLength(2)
    engine.setDatabaseViewSidebarPin(block.id, board.id, false)
    expect(sidebar()?.[0].pinned).toBe(false)
    expect(pins().map(item => item.id)).toEqual([linked.view.id])
  })

  it('changes a view in place and undoes newly provisioned board properties with the layout', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { block, collection, view } = engine.createDatabase({ parentId, parentTable: 'block', name: 'Original' })
    const row = engine.createDatabaseRow(collection.id, {}, 'Keep')
    const grouping = engine.updateTableGrouping(view.id, { property: 'title', sort: 'descending' }).query.group_by
    const query = { group_by: grouping, sorts: [{ property: 'title', direction: 'ascending' as const }],
      filter: { operator: 'and' as const, filters: [{ property: 'title', operator: 'contains', value: 'Keep' }] } }
    const initial = engine.updateDatabaseView(view.id, { query })
    const bundle = () => engine.getDatabaseBundle(collection.id, undefined, block.id)!
    const current = () => bundle().views[0]

    const board = engine.updateDatabaseView(view.id, { type: 'board' })
    const property = board.query.group_by!.property
    expect(bundle().collection.schema[property].type).toBe('status')
    expect(bundle().rows.map(record => record.id)).toEqual([row.id])
    expect(bundle().views.map(view => view.id)).toEqual([initial.id])
    expect(board.name).toBe(initial.name)
    expect(board.query).toMatchObject({ sorts: query.sorts, filter: query.filter })
    engine.undo()
    expect(current().type).toBe('table')
    expect(current().format).toEqual(initial.format)
    expect(current().query).toEqual(query)
    expect(bundle().collection.schema[property]).toBeUndefined()
    engine.redo()
    expect(current().type).toBe('board')
    expect(bundle().collection.schema[property].type).toBe('status')

    const boardGrouping = engine.updateBoardSettings(view.id, { kind: 'hide_empty', propertyId: property, hidden: true }).query.group_by
    expect(boardGrouping?.hide_empty).toBe(true)
    expect(engine.updateDatabaseView(view.id, { type: 'list' }).query.group_by).toBeUndefined()
    expect(engine.updateDatabaseView(view.id, { type: 'table' }).query.group_by).toEqual(grouping)
    engine.updateTableGrouping(view.id, { property: null })
    expect(engine.updateDatabaseView(view.id, { type: 'board' }).query.group_by).toEqual(boardGrouping)
    expect(engine.updateDatabaseView(view.id, { type: 'table' }).query.group_by).toBeUndefined()
  })

  it('resolves opening defaults from the layout and preserves explicit choices', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { block, collection, view } = engine.createDatabase({ parentId, parentTable: 'block', initialViewType: 'gallery' })
    const calendar = engine.createDatabaseView(collection.id, block.id, 'Calendar', 'calendar')
    expect(getDatabasePeekMode(view)).toBe('center')
    expect(getDatabasePeekMode(calendar)).toBe('center')
    const table = engine.updateDatabaseView(view.id, { type: 'table' })
    expect(getDatabasePeekMode(table)).toBe('side')
    engine.setDatabaseViewPeekMode(table.id, 'side')
    const explicit = engine.updateDatabaseView(table.id, { type: 'gallery' })
    expect(getDatabasePeekMode(explicit)).toBe('side')
    expect(explicit.format.peek_mode).toBe('side')
  })

  it('undoes a layout change without reverting later sort and opening edits from another engine', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view } = engine.createDatabase({ parentId, parentTable: 'block' })
    const changed = engine.updateDatabaseView(view.id, { type: 'calendar' })
    const date = changed.format.date_property!
    const sorts = [{ property: 'title', direction: 'descending' as const }]
    const peer = new TopiaEngine({ workspaceDir: tmpDir })
    try {
      peer.updateDatabaseViewSorts(view.id, sorts, [])
      peer.setDatabaseViewPeekMode(view.id, 'full')
      const current = () => engine.getDatabaseBundle(collection.id)!
      engine.undo()
      expect(current().views[0]).toMatchObject({ type: 'table', query: { sorts }, format: { peek_mode: 'full' } })
      expect(current().collection.schema[date]).toBeUndefined()
      engine.redo()
      expect(current().views[0]).toMatchObject({ type: 'calendar', query: { sorts }, format: { peek_mode: 'full', date_property: date } })
      expect(current().collection.schema[date].type).toBe('date')
    } finally {
      peer.close()
    }
  })

  it('copies template properties and nested content into an independent record with one undo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ parentId, parentTable: 'block', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      count: { id: 'count', name: 'Count', type: 'number' },
      serial: { id: 'serial', name: 'ID', type: 'unique_id', unique_id: { prefix: 'TASK' } }
    } })
    const target = engine.createDatabase({ parentId, parentTable: 'block' }).collection
    const targetRow = engine.createDatabaseRow(target.id)
    const schema = engine.createRelationProperty(collection.id, target.id, 'Project').schema
    const relation = Object.values(schema).find(property => property.type === 'relation')!
    const reverse = relation.relation!.synced_property_id!
    const template = engine.createDatabaseTemplate(collection.id)
    engine.updateBlockProperties(template.id, { title: [['任务模板']], count: 8, stale: 'ignore', serial: 'TEMPLATE' })
    engine.updateDatabaseRowProperty(template.id, relation.id, [targetRow.id])
    const note = engine.createBlock({ parentId: template.id, type: 'toggle', title: '步骤' })
    const detail = engine.createBlock({ parentId: note.id, type: 'text', title: '准备材料' })
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    expect(bundle().rows).toEqual([])
    expect(bundle().templates.map(row => row.id)).toEqual([template.id])
    expect(engine.getBlock(targetRow.id)!.properties[reverse]).toBeUndefined()
    expect(() => engine.createDatabaseRowFromTemplate(target.id, template.id)).toThrow(/unavailable/)

    const record = engine.createDatabaseRowFromTemplate(collection.id, template.id)
    expect(bundle().rows.map(item => item.id)).toEqual([record.id])
    expect(record.properties).toMatchObject({
      title: [['任务模板']], count: 8, serial: 'TASK-1', [relation.id]: [targetRow.id]
    })
    expect(record.properties.stale).toBeUndefined()
    const copiedNote = engine.getBlock(record.content[0])!
    const copiedDetail = engine.getBlock(copiedNote.content[0])!
    expect(copiedNote.id).not.toBe(note.id)
    expect(copiedDetail.id).not.toBe(detail.id)
    expect(copiedDetail.parent_id).toBe(copiedNote.id)
    expect(copiedDetail.properties.title).toEqual([['准备材料']])
    expect(engine.getBlock(targetRow.id)?.properties[reverse]).toEqual([record.id])

    engine.undo()
    expect(bundle().rows).toEqual([])
    expect(engine.getBlock(copiedDetail.id)).toBeUndefined()
    expect(engine.getBlock(targetRow.id)!.properties[reverse]).toBeUndefined()
    expect(bundle().templates[0].content).toEqual([note.id])
    engine.redo()
    expect(engine.getBlock(record.id)!.content).toEqual([copiedNote.id])
    engine.updateBlockProperties(copiedDetail.id, { title: [['完成']] })
    expect(engine.getBlock(detail.id)?.properties.title).toEqual([['准备材料']])
    engine.trashBlock(template.id)
    expect(bundle().templates).toEqual([])
    expect(() => engine.createDatabaseRowFromTemplate(collection.id, template.id)).toThrow(/unavailable/)
  })

  it('resolves database and view defaults atomically, with explicit blank and date overrides', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentTable: 'block', parentId, schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      date: { id: 'date', name: 'Date', type: 'date' },
      done: { id: 'done', name: 'Done', type: 'checkbox' }
    } })
    const calendar = engine.createDatabaseView(collection.id, block.id, 'Calendar', 'calendar')
    const first = engine.createDatabaseTemplate(collection.id)
    const second = engine.createDatabaseTemplate(collection.id)
    engine.updateBlockProperties(first.id, { title: [['General']], done: true, date: { start: '2030-01-05' } })
    engine.updateBlockProperties(second.id, { title: [['Calendar']] })
    const foreign = engine.createDatabase({ parentTable: 'block', parentId })
    expect(() => engine.setDatabaseDefaultTemplate(collection.id, foreign.view.id, first.id)).toThrow(/view unavailable/)
    expect(() => engine.setDatabaseDefaultTemplate(foreign.collection.id, null, first.id)).toThrow(/Template unavailable/)

    engine.setDatabaseDefaultTemplate(collection.id, null, first.id)
    const date = { start: '2030-01-10' }
    const make = (id: string) => engine.createDatabaseRowForView(id, { fallbackProperties: { date } })
    expect(make(calendar.id).properties).toMatchObject({ title: [['General']], date: { start: '2030-01-05' }, done: true })
    engine.setDatabaseDefaultTemplate(collection.id, calendar.id, second.id)
    expect(make(calendar.id).properties).toMatchObject({ title: [['Calendar']], date })
    const clicked = engine.createDatabaseRowForView(view.id, { initialProperties: { date, done: false } })
    expect(clicked.properties).toMatchObject({ title: [['General']], date, done: false })
    const blank = engine.createDatabaseRowForView(view.id, { templateId: null })
    expect(blank.properties.title).toEqual([])
    expect(blank.properties.done).toBeUndefined()
    expect(engine.createDatabaseRow(collection.id).properties.title).toEqual([])

    const dupe = engine.duplicateBlock(block.id)
    const dupeDb = engine.getDatabaseBundle(dupe.format.collection_id!, undefined, dupe.id)!
    expect(dupeDb.collection.format.default_template_id).toBe(dupeDb.templates[0].id)
    expect(dupeDb.views.find(item => item.type === 'calendar')?.format.default_template_id).toBe(dupeDb.templates[1].id)
    expect(dupeDb.templates[0].id).not.toBe(first.id)

    engine.setDatabaseDefaultTemplate(collection.id, calendar.id, null)
    const getCalendar = () => engine.getDatabaseBundle(collection.id)!.views.find(item => item.id === calendar.id)!
    expect(getCalendar().format.default_template_id).toBeNull()
    engine.undo()
    expect(getCalendar().format.default_template_id).toBe(second.id)
    engine.redo()
    expect(make(calendar.id).properties.title).toEqual([])
    engine.setDatabaseDefaultTemplate(collection.id, calendar.id, undefined)
    expect(getCalendar().format.default_template_id).toBeUndefined()
    expect(make(calendar.id).properties.title).toEqual([['General']])
    engine.trashBlock(first.id)
    expect(make(view.id).properties).toMatchObject({ title: [], date })
  })

  it('manages only templates and removes their defaults together with an undoable trash operation', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentTable: 'block', parentId })
    const second = engine.createDatabaseView(collection.id, block.id, 'Second view', 'table')
    const foreign = engine.createDatabase({ parentTable: 'block', parentId }).collection
    const template = engine.createDatabaseTemplate(collection.id)
    const body = engine.createBlock({ parentId: template.id, type: 'text', title: '模板正文' })
    const copy = engine.duplicateDatabaseTemplate(collection.id, template.id)
    const bundle = () => engine.getDatabaseBundle(collection.id)!
    expect(bundle().templates.map(item => item.id)).toEqual([template.id, copy.id])
    expect(copy.content[0]).not.toBe(body.id)
    expect(engine.getBlock(copy.content[0])?.properties.title).toEqual(body.properties.title)
    engine.setDatabaseDefaultTemplate(collection.id, null, template.id)
    engine.setDatabaseDefaultTemplate(collection.id, view.id, template.id)
    engine.setDatabaseDefaultTemplate(collection.id, second.id, copy.id)
    const row = engine.createDatabaseRowForView(view.id)
    expect(() => engine.duplicateDatabaseTemplate(foreign.id, template.id)).toThrow(/Template unavailable/)
    expect(() => engine.trashDatabaseTemplate(collection.id, row.id)).toThrow(/Template unavailable/)
    engine.trashDatabaseTemplate(collection.id, template.id)

    expect(bundle().templates.map(item => item.id)).toEqual([copy.id])
    expect(bundle().rows.map(item => item.id)).toEqual([row.id])
    expect(bundle().collection.format.default_template_id).toBeUndefined()
    expect(bundle().views.find(item => item.id === view.id)?.format.default_template_id).toBeUndefined()
    expect(bundle().views.find(item => item.id === second.id)?.format.default_template_id).toBe(copy.id)
    expect(engine.getTrashedPages().some(page => page.id === template.id)).toBe(true)
    engine.undo()
    expect(bundle().templates.map(item => item.id)).toEqual([template.id, copy.id])
    expect(bundle().collection.format.default_template_id).toBe(template.id)
    expect(bundle().views.find(item => item.id === view.id)?.format.default_template_id).toBe(template.id)
    engine.redo()
    expect(engine.getBlock(template.id)?.alive).toBe(false)
    engine.restoreBlock(template.id)
    expect(bundle().templates.map(item => item.id)).toEqual([template.id, copy.id])
    expect(bundle().collection.format.default_template_id).toBeUndefined()
  })

  it('creates due template records with scheduled dates and retains a cursor across restarts and undo', () => {
    const root = engine.getSpaces()[0].pages[0]
    const page = engine.createPage({ parentTable: 'block', parentId: root, title: '打卡' })
    const { collection } = engine.createDatabase({ parentTable: 'block', parentId: page.id, schema: {
      title: { id: 'title', name: 'Day', type: 'title' },
      date: { id: 'date', name: 'Date', type: 'date' },
      done: { id: 'done', name: 'Done', type: 'checkbox' }
    } })
    const template = engine.createDatabaseTemplate(collection.id)
    engine.updateBlockProperties(template.id, { title: [['@Today']], done: false })
    const body = engine.createBlock({ parentId: template.id, type: 'text', title: '每日计划' })
    const schedule = { frequency: 'day', interval: 1, startDay: '2031-01-02', time: '09:00', timeZone: 'Asia/Shanghai', dateProperty: 'date' } as const
    engine.setDatabaseTemplateRepeat(collection.id, template.id, schedule)
    expect(engine.duplicateDatabaseTemplate(collection.id, template.id).format.database_template_repeat).toBeUndefined()
    const run = (time: string) => engine.runDueDatabaseTemplates(new Date(time))
    expect(run('2031-01-02T00:59:00Z')).toEqual({ created: 0, failures: [] })
    expect(run('2031-01-02T01:00:00Z')).toEqual({ created: 1, failures: [] })
    engine.close()
    engine = new TopiaEngine({ workspaceDir: tmpDir })
    expect(run('2031-01-02T10:00:00Z').created).toBe(0)
    expect(run('2031-01-04T01:00:00Z').created).toBe(2)
    const rows = engine.getDatabaseBundle(collection.id)!.rows
    expect(rows.map(row => (row.properties.date as { start: string }).start).sort()).toEqual(['2031-01-02', '2031-01-03', '2031-01-04'])
    for (const row of rows) {
      expect(row.properties.title?.[0]?.[1]?.[0]?.[0]).toBe('d')
      expect(row.properties.done).toBe(false)
      expect(row.format.database_template_repeat).toBeUndefined()
      expect(row.content[0]).not.toBe(body.id)
      expect(engine.getBlock(row.content[0])?.properties.title).toEqual(body.properties.title)
    }
    engine.setDatabaseTemplateRepeat(collection.id, template.id, null)
    expect(run('2031-01-05T01:00:00Z').created).toBe(0)
    engine.undo()
    expect(run('2031-01-04T01:00:00Z').created).toBe(0)
    engine.trashBlock(page.id)
    expect(run('2031-01-05T01:00:00Z').created).toBe(0)
    engine.restoreBlock(page.id)
    expect(run('2031-01-05T01:00:00Z').created).toBe(1)
  })

  it('materializes an imported today template title as a date mention and honors explicit titles', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentTable: 'block', parentId, schema: {
      title: { id: 'title', name: 'Day', type: 'title' },
      date: { id: 'date', name: 'Date', type: 'date' }
    } })
    const template = engine.createDatabaseTemplate(collection.id)
    engine.updateBlockProperties(template.id, { title: [['@Today']] })
    engine.updateBlockFormat(template.id, { database_template_title_date: 'today', database_template_date_property: 'date' })
    engine.setDatabaseDefaultTemplate(collection.id, null, template.id)
    engine.updateDatabaseView(view.id, { query: { filter: { operator: 'and', filters: [
      { property: 'date', operator: 'date_relative', value: 'today' }
    ] } } })
    const row = engine.createDatabaseRowForView(view.id)
    const date = new Date()
    const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-')
    expect(row.properties.title).toEqual([[date.toLocaleDateString(undefined, { dateStyle: 'long' }),
      [['d', { type: 'date', start_date: day, date_format: 'relative' }]]]])
    expect(row.properties.date).toEqual({ start: day })
    expect(row.format.database_template_title_date).toBeUndefined()
    expect(row.format.database_template_date_property).toBeUndefined()
    expect(engine.createDatabaseRowForView(view.id, { initialProperties: { title: [['Specific title']] } }).properties.title)
      .toEqual([['Specific title']])
    expect(engine.createDatabaseRowForView(view.id, { templateId: null }).properties.date).toEqual({ start: day })
    const calendar = engine.createDatabaseView(collection.id, block.id, 'Month', 'calendar')
    const start = '2026-11-30'
    const dated = engine.createDatabaseRowForView(calendar.id, { initialProperties: { date: { start } } })
    expect(dated.properties.date).toEqual({ start })
    expect(dated.properties.title).toMatchObject([[expect.any(String), [['d', { start_date: start, date_format: 'relative' }]]]])
  })

  it('applies a template to an existing empty record while preserving user data and identity', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ parentTable: 'block', parentId, schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      done: { id: 'done', name: 'Done', type: 'checkbox' },
      note: { id: 'note', name: 'Note', type: 'text' },
      count: { id: 'count', name: 'Count', type: 'number' },
      serial: { id: 'serial', name: 'ID', type: 'unique_id', unique_id: { prefix: 'TASK' } }
    } })
    const template = engine.createDatabaseTemplate(collection.id)
    engine.updateBlockProperties(template.id, { title: [['模板标题']], done: true, note: '默认备注', count: 7 })
    const paragraph = engine.createBlock({ parentId: template.id, type: 'text',
      properties: { title: [['回到本记录', [['a', 'topia://' + template.id]]]] } })
    const row = engine.createDatabaseRow(collection.id, { done: false, note: null }, '人工记录')
    const placeholder = engine.createBlock({ parentId: row.id, type: 'text' })
    const other = engine.createDatabaseRow(collection.id, {}, '继续填写')
    engine.createBlock({ parentId: other.id, type: 'divider' })
    const before = engine.getBlock(row.id)!
    expect(() => engine.applyDatabaseTemplateToRow(other.id, template.id)).toThrow(/already has content/)
    expect(() => engine.applyDatabaseTemplateToRow(template.id, template.id)).toThrow(/unavailable/)

    const applied = engine.applyDatabaseTemplateToRow(row.id, template.id)
    expect(applied.id).toBe(row.id)
    expect(applied.properties).toMatchObject({ title: [['人工记录']], done: false, note: null, count: 7, serial: 'TASK-1' })
    expect(applied.content).toHaveLength(2)
    expect(applied.content[1]).toBe(placeholder.id)
    expect(applied.content[0]).not.toBe(paragraph.id)
    expect(engine.getBlock(applied.content[0])?.properties.title).toEqual([
      ['回到本记录', [['a', 'topia://' + row.id]]]
    ])
    expect(() => engine.applyDatabaseTemplateToRow(row.id, template.id)).toThrow(/already has content/)
    engine.undo()
    const restored = engine.getBlock(row.id)!
    expect(restored.properties).toEqual(before.properties)
    expect(restored.content).toEqual(before.content)
    expect(restored.format).toEqual(before.format)
    engine.redo()
    expect(engine.getBlock(row.id)?.content).toEqual(applied.content)
    expect(engine.getBlock(template.id)?.content).toEqual([paragraph.id])
    const locked = engine.createDatabaseRow(collection.id)
    engine.updateBlockFormat(locked.id, { page_locked: true })
    expect(() => engine.applyDatabaseTemplateToRow(locked.id, template.id)).toThrow(/locked/)
    const fieldsOnly = engine.createDatabaseTemplate(collection.id)
    engine.updateBlockProperties(fieldsOnly.id, { count: 9 })
    const empty = engine.createDatabaseRow(collection.id)
    const filled = engine.applyDatabaseTemplateToRow(empty.id, fieldsOnly.id)
    expect(filled.content).toEqual([])
    expect(filled.properties.count).toBe(9)
    expect(() => engine.applyDatabaseTemplateToRow(empty.id, fieldsOnly.id)).toThrow()
  })

  it('duplicates ordered database records with new IDs and consistent relation backlinks', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view } = engine.createDatabase({ parentTable: 'block', parentId, schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      code: { id: 'code', name: 'ID', type: 'unique_id', unique_id: { prefix: 'TASK' } }
    } })
    const target = engine.createDatabase({ parentTable: 'block', parentId }).collection
    const tag = engine.createDatabaseRow(target.id)
    const properties = engine.createRelationProperty(collection.id, target.id, 'Project').schema
    const rel = Object.values(properties).find(prop => prop.type === 'relation')!
    const reverse = rel.relation!.synced_property_id!
    const [a, b, c] = ['A', 'B', 'C'].map(name => engine.createDatabaseRow(collection.id, {}, name))
    engine.updateDatabaseRowProperty(b.id, rel.id, [tag.id])
    const body = engine.createBlock({ parentId: b.id, type: 'text', title: '原正文' })
    engine.updateDatabaseView(view.id, { format: { ...view.format, table_order: [b.id, a.id, c.id] } })
    const template = engine.createDatabaseTemplate(collection.id)
    const db = () => engine.getDatabaseBundle(collection.id)!
    const order = () => db().views.find(item => item.id === view.id)?.format.table_order
    expect(() => engine.duplicateDatabaseRows(collection.id, [b.id, tag.id], view.id)).toThrow(/unavailable/)
    expect(() => engine.duplicateDatabaseRows(collection.id, [template.id])).toThrow(/unavailable/)

    const [copyB, copyC] = engine.duplicateDatabaseRows(collection.id, [c.id, b.id, c.id], view.id)
    expect(copyB.properties).toMatchObject({ title: [['B']], code: 'TASK-4', [rel.id]: [tag.id] })
    expect(copyC.properties).toMatchObject({ title: [['C']], code: 'TASK-5' })
    expect(copyB.content[0]).not.toBe(body.id)
    expect(engine.getBlock(copyB.content[0])?.properties.title).toEqual([['原正文']])
    expect(engine.getBlock(tag.id)?.properties[reverse]).toEqual([b.id, copyB.id])
    expect(order()).toEqual([b.id, copyB.id, a.id, c.id, copyC.id])
    engine.undo()
    expect(db().rows.map(row => row.id)).toEqual([a.id, b.id, c.id])
    expect(engine.getBlock(tag.id)?.properties[reverse]).toEqual([b.id])
    expect(order()).toEqual([b.id, a.id, c.id])
    engine.redo()
    expect(order()).toEqual([b.id, copyB.id, a.id, c.id, copyC.id])
    expect(engine.getBlock(tag.id)?.properties[reverse]).toEqual([b.id, copyB.id])
    expect(engine.duplicateBlock(a.id).properties.code).toBe('TASK-6')
    const templateCopy = engine.duplicateBlock(template.id)
    expect(db().templates.map(row => row.id)).toEqual([template.id, templateCopy.id])
  })

  it('moves one row in the full table order while a filter hides intervening rows', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection, view, block } = engine.createDatabase({ parentId, parentTable: 'block' })
    const other = engine.createDatabaseView(collection.id, block.id, 'Other table', 'table')
    const [a, hidden, b, c] = ['visible A', 'hidden', 'visible B', 'visible C'].map(title =>
      engine.createDatabaseRow(collection.id, {}, title).id)
    const filteredView = engine.updateDatabaseView(view.id, { query: {
      filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: 'visible' }] }
    } })
    const readView = (id: string) => engine.getDatabaseBundle(collection.id, [id])!.views[0]
    let notifications = 0
    engine.subscribe(() => notifications++)
    engine.moveTableRow(view.id, c, a, 'before')
    expect(notifications).toBe(1)
    const order = readView(view.id).format.table_order
    expect(order).toEqual([c, a, hidden, b])
    const rows = engine.getDatabaseBundle(collection.id)!.rows
    expect(queryDatabaseRows(rows, collection, filteredView.query, undefined, order).map(r => r.id)).toEqual([c, a, b])
    expect(readView(other.id).format.table_order).toBeUndefined()
    engine.undo()
    expect(readView(view.id).format).toEqual(filteredView.format)
    engine.redo()
    expect(readView(view.id).format.table_order).toEqual(order)
    engine.moveTableRow(view.id, c, b, 'after')
    expect(readView(view.id).format.table_order).toEqual([a, hidden, b, c])
    engine.undo()
    expect(readView(view.id).format.table_order).toEqual(order)

    const appended = engine.createDatabaseRow(collection.id, {}, 'Later')
    const latest = engine.getDatabaseBundle(collection.id)!.rows
    expect(applyTableOrder(latest, ['missing', c, c, a]).map(r => r.id)).toEqual([c, a, hidden, b, appended.id])
    expect(queryDatabaseRows(rows, collection, {
      ...filteredView.query, sorts: [{ property: 'title', direction: 'ascending' }]
    }, undefined, order).map(r => r.id)).toEqual([a, b, c])
  })

  it('makes no history or notification for self, adjacent, sorted or invalid drops', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const makeTable = () => engine.createDatabase({ parentId, parentTable: 'block' })
    const { collection, view, block } = makeTable()
    const first = engine.createDatabaseRow(collection.id).id
    const second = engine.createDatabaseRow(collection.id).id
    const trashed = engine.createDatabaseRow(collection.id).id
    engine.trashBlock(trashed)
    const foreign = engine.createDatabaseRow(makeTable().collection.id).id
    const board = engine.createDatabaseView(collection.id, block.id, 'Board', 'board')
    const latest = () => engine.tx.getRecentTransactions(1)[0].id
    const before = latest()
    let notifications = 0
    engine.subscribe(() => notifications++)
    engine.moveTableRow(view.id, first, first, 'after')
    engine.moveTableRow(view.id, second, first, 'after')
    engine.moveTableRow(view.id, first, second, 'before')
    for (const invalid of [trashed, foreign, 'missing']) {
      expect(() => engine.moveTableRow(view.id, invalid, first, 'before')).toThrow()
      expect(() => engine.moveTableRow(view.id, first, invalid, 'before')).toThrow()
    }
    expect(() => engine.moveTableRow(board.id, first, second, 'after')).toThrow()
    expect(() => engine.moveTableRow(view.id, first, second, 'left' as 'after')).toThrow()
    expect(latest()).toBe(before)
    expect(notifications).toBe(0)
    engine.updateDatabaseView(view.id, { query: { sorts: [{ property: 'title', direction: 'descending' }] } })
    const sorted = latest()
    engine.moveTableRow(view.id, first, second, 'after')
    expect(latest()).toBe(sorted)
    expect(notifications).toBe(1)
    expect(engine.getDatabaseBundle(collection.id, [view.id])!.views[0].format.table_order).toBeUndefined()
  })

  it('converts the visible cells in place and restores the original simple table with one undo', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const table = engine.createSimpleTable({ parentId })
    const [header, first, second] = table.content
    engine.updateBlockFormat(table.id, {
      table_block_header_row: true, table_block_column_order: ['col_2', 'col_1', 'custom'],
      table_block_column_widths: { col_1: 210, custom: 32 }
    })
    engine.updateBlockProperties(header, { cells: ['重复', '重复', 'hidden'] })
    engine.updateBlockProperties(first, { cells: ['001', 'legacy title'], col_2: [['第一行', [['b']]]], custom: '换\n行' })
    engine.updateBlockProperties(second, { cells: ['2026-10-30', '第二行'], unused: 'hidden' })
    engine.moveBlock({ blockId: second, targetParentId: table.id, targetParentTable: 'block', beforeId: first })
    engine.createBlock({ parentId, type: 'text', afterId: table.id })
    const layout = engine.getBlock(parentId)!.content
    const original = [table.id, header, first, second].map(id => engine.getBlock(id)!)
    let notifications = 0
    engine.subscribe(() => notifications++)
    const block = engine.convertSimpleTableToDatabase(table.id)
    expect(notifications).toBe(1)
    expect(block).toMatchObject({ id: table.id, parent_id: parentId, type: 'collection_view', content: [] })
    expect(engine.getBlock(parentId)!.content).toEqual(layout)
    const id = block.format.collection_id!
    const bundle = engine.getDatabaseBundle(id)!
    const view = bundle.views[0]
    expect(Object.values(bundle.collection.schema).map(prop => [prop.name, prop.type])).toEqual([
      ['重复', 'title'], ['重复 (2)', 'text'], ['Column 3', 'text']
    ])
    expect(view.format.properties?.map(prop => prop.width)).toEqual([160, 210, 64])
    expect(applyTableOrder(bundle.rows, view.format.table_order).map(row => row.id)).toEqual([second, first])
    expect(engine.getBlock(first)?.properties).toEqual({ title: [['第一行', [['b']]]], column_2: '001', column_3: '换\n行' })
    expect(engine.getBlock(second)?.properties).toEqual({ title: [['第二行']], column_2: '2026-10-30', column_3: '' })
    expect(engine.getBlock(header)?.alive).toBe(false)
    engine.undo()
    expect(engine.getDatabaseBundle(id)).toBeUndefined()
    expect(engine.getBlock(parentId)!.content).toEqual(layout)
    for (const row of original) {
      const { version, last_edited_time, ...content } = row
      expect(engine.getBlock(row.id)).toMatchObject(content)
    }
    engine.redo()
    expect(engine.getDatabaseBundle(id)?.views[0].format).toEqual(view.format)
    expect(engine.getBlock(first)?.properties.title).toEqual([['第一行', [['b']]]])
    expect(engine.getBlock(header)?.alive).toBe(false)
  })

  it('uses legacy row width and keeps the first data row when only header column is enabled', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const table = engine.createBlock({ parentId, type: 'table', format: { table_block_header_column: true } })
    const row = engine.createBlock({ parentId: table.id, type: 'table_row', properties: { cells: ['001', 'true', ''] } })
    const block = engine.convertSimpleTableToDatabase(table.id)
    const bundle = engine.getDatabaseBundle(block.format.collection_id!)!
    expect(Object.values(bundle.collection.schema).map(prop => prop.name)).toEqual(['Name', 'Column 2', 'Column 3'])
    expect(bundle.rows.map(r => r.id)).toEqual([row.id])
    expect(bundle.rows[0].properties).toEqual({ title: [['001']], column_2: 'true', column_3: '' })
    expect(() => engine.convertSimpleTableToDatabase(table.id)).toThrow(/unavailable/)
  })

  it('rolls back the collection, view and block conversion on a failed row write', () => {
    const table = engine.createSimpleTable({ parentId: engine.getSpaces()[0].pages[0] })
    const collections = engine.listCollections()
    const latest = engine.tx.getRecentTransactions(1)[0].id
    engine.db.exec(`CREATE TEMP TRIGGER reject_conversion BEFORE UPDATE ON blocks
      WHEN OLD.type = 'table_row' AND NEW.type = 'page' BEGIN SELECT RAISE(ABORT, 'row write failed'); END`)
    expect(() => engine.convertSimpleTableToDatabase(table.id)).toThrow(/row write failed/)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(latest)
    expect(engine.listCollections()).toEqual(collections)
    expect(engine.getBlock(table.id)).toEqual(table)
    for (const id of table.content) expect(engine.getBlock(id)?.type).toBe('table_row')
  })

  it('trashes multiple database records as one undoable edit, including duplicate selections', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ parentId, parentTable: 'block' })
    const [a, b, kept] = ['First', 'Second', 'Keep'].map(title => engine.createDatabaseRow(collection.id, {}, title))
    const body = engine.createBlock({ parentId: b.id, type: 'text', title: 'Unique row body' })
    const ids = () => engine.getDatabaseBundle(collection.id)!.rows.map(row => row.id)
    let notifications = 0
    engine.subscribe(() => notifications++)
    engine.deleteDatabaseRows(collection.id, [b.id, a.id, b.id])
    expect(ids()).toEqual([kept.id])
    expect(notifications).toBe(1)
    expect(engine.getBlock(a.id)?.alive).toBe(false)
    expect(engine.getBlock(b.id)?.alive).toBe(false)
    expect(engine.search('Unique row body')).toHaveLength(0)
    engine.undo()
    expect(ids()).toEqual([a.id, b.id, kept.id])
    expect(engine.getBlock(b.id)?.content).toEqual([body.id])
    expect(engine.search('Unique row body')).not.toHaveLength(0)
    engine.redo()
    expect(ids()).toEqual([kept.id])
  })

  it('rejects the whole deletion if any requested ID is outside the live records of the collection', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const makeDb = () => engine.createDatabase({ parentId, parentTable: 'block' }).collection.id
    const collection = makeDb()
    const other = makeDb()
    const row = engine.createDatabaseRow(collection)
    const foreign = engine.createDatabaseRow(other)
    const deleted = engine.createDatabaseRow(collection)
    const child = engine.createPage({ parentId: row.id, parentTable: 'block' })
    engine.trashBlock(deleted.id)
    const latest = () => engine.tx.getRecentTransactions(1)[0].id
    const before = latest()
    const original = engine.getBlock(row.id)
    let notifications = 0
    engine.subscribe(() => notifications++)
    engine.deleteDatabaseRows(collection, [])
    for (const invalid of [foreign.id, child.id, deleted.id, parentId, 'missing']) {
      expect(() => engine.deleteDatabaseRows(collection, [row.id, invalid])).toThrow()
    }
    expect(() => engine.deleteDatabaseRows('unknown-collection', [row.id])).toThrow()
    expect(engine.getBlock(row.id)).toEqual(original)
    expect(engine.getBlock(foreign.id)?.alive).toBe(true)
    expect(engine.getBlock(deleted.id)?.alive).toBe(false)
    expect(latest()).toBe(before)
    expect(notifications).toBe(0)
  })

  it('rolls back earlier row deletions when SQLite fails on a later record', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ parentId, parentTable: 'block' })
    const a = engine.createDatabaseRow(collection.id, {}, 'First')
    const b = engine.createDatabaseRow(collection.id, {}, 'Second')
    const before = engine.tx.getRecentTransactions(1)[0].id
    engine.db.exec(`CREATE TEMP TRIGGER reject_second_deletion BEFORE UPDATE ON blocks
      WHEN OLD.alive = 1 AND NEW.alive = 0 AND json_extract(OLD.properties, '$.title[0][0]') = 'Second'
      BEGIN SELECT RAISE(ABORT, 'delete failed'); END`)
    let notifications = 0
    engine.subscribe(() => notifications++)
    expect(() => engine.deleteDatabaseRows(collection.id, [a.id, b.id])).toThrow(/delete failed/)
    expect(engine.getBlock(a.id)).toEqual(a)
    expect(engine.getBlock(b.id)).toEqual(b)
    expect(engine.tx.getRecentTransactions(1)[0].id).toBe(before)
    expect(notifications).toBe(0)
  })

  it('starts a user-created table empty with just its title column', () => {
    const { collection } = engine.createDatabase({ parentId: engine.getSpaces()[0].pages[0], parentTable: 'block' })
    const bundle = engine.getDatabaseBundle(collection.id)!
    expect(bundle.rows).toHaveLength(0)
    expect(Object.keys(collection.schema)).toEqual(['title'])
    expect(bundle.views[0].query.aggregations).toEqual({})
  })

  it('creates inline & linked databases, manages rows as full pages, and computes filters/sorts/aggregations', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Project Hub'
    })

    const { block: dbBlock, collection } = engine.createDatabase({ withExamples: true,
      parentId: page.id,
      parentTable: 'block',
      name: 'Tasks',
      inline: true
    })

    expect(dbBlock.type).toBe('collection_view')
    expect(dbBlock.format.collection_id).toBe(collection.id)

    // Add a Unique ID property and a new row
    engine.addDatabaseProperty(collection.id, {
      id: 'task_id',
      name: 'ID',
      type: 'unique_id',
      unique_id: { prefix: 'LN' }
    })

    const row3 = engine.createDatabaseRow(
      collection.id,
      { status: 'Done', priority: 'High', progress: 100, done: true },
      'Ship Database 2.0'
    )
    expect(row3.properties.task_id).toBe('LN-3')

    // Row is itself a full page -> can contain body blocks!
    const bodyBlock = engine.createBlock({
      parentId: row3.id,
      type: 'text',
      title: 'Detailed implementation spec inside database row'
    })
    expect(engine.getBlockSubtree(row3.id)?.blocks[bodyBlock.id]).toBeDefined()

    // Create a second view (Board) on the same database block
    const boardView = engine.createDatabaseView(collection.id, dbBlock.id, 'Kanban', 'board')
    expect(boardView.type).toBe('board')

    // Create a Linked View on another page pointing to the same collection
    const secondPage = engine.createPage({
      parentId: space.id,
      parentTable: 'space',
      title: 'Dashboard'
    })
    const { block: linkedBlock } = engine.createLinkedDatabaseView(collection.id, secondPage.id)
    expect(linkedBlock.format.collection_id).toBe(collection.id)
    expect(linkedBlock.format.is_linked_view).toBe(true)

    // Test Query Engine: Filter + Sort + Aggregation
    const bundle = engine.getDatabaseBundle(collection.id)!
    expect(bundle.rows).toHaveLength(3)

    const highPriority = queryDatabaseRows(bundle.rows, bundle.collection, {
      filter: {
        operator: 'and',
        filters: [{ property: 'priority', operator: 'is', value: 'High' }]
      },
      sorts: [{ property: 'progress', direction: 'descending' }]
    })

    expect(highPriority).toHaveLength(2)
    expect(richTextToPlainText(highPriority[0].properties.title)).toBe('Ship Database 2.0')

    expect(
      computeColumnAggregation(bundle.rows, 'progress', 'sum', bundle.collection.schema)
    ).toBe('195')
    expect(
      computeColumnAggregation(bundle.rows, 'done', 'percent_checked', bundle.collection.schema)
    ).toBe('33%')
  })
})
