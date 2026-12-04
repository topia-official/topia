import { isDeepStrictEqual } from 'node:util'
import {
  computeRollupValue, evaluateFormula, richTextToPlainText, getViewPropertyLayout, queryDatabaseRows,
  supportsViewPropertyLayout, validateViewFilter, type BlockRecord, type CollectionRecord, type DatabaseBundle,
  type FilterGroup, type SortRule, type TopiaEngine
} from '@topia/core'

type Args = Record<string, unknown>
const collectionIdSchema = { type: 'string', description: 'Database collection UUID' }
const operators = [
  'is', 'is_not', 'is_empty', 'is_not_empty', 'contains', 'does_not_contain', 'starts_with', 'ends_with',
  'checked', 'unchecked', 'has', 'has_not', 'gt', 'gte', 'lt', 'lte', 'date_on', 'date_before',
  'date_after', 'date_on_or_before', 'date_on_or_after', 'date_relative'
]
const filterNode = { anyOf: [{ $ref: '#/$defs/condition' }, { $ref: '#/$defs/group' }] }

export const getDatabaseDefinition = {
  name: 'get_database',
  description: 'Read a database property schema, saved view definitions and row count.',
  inputSchema: { type: 'object', properties: { collectionId: collectionIdSchema }, required: ['collectionId'] }
}

export const queryDatabaseDefinition = {
  name: 'query_database',
  description: 'Search, filter and sort database rows. Formula values use their display representation.',
  inputSchema: {
    type: 'object',
    $defs: {
      condition: {
        type: 'object', required: ['property', 'operator'],
        properties: { property: { type: 'string' }, operator: { enum: operators }, value: {} }
      },
      group: { type: 'object', required: ['operator', 'filters'], properties: {
        operator: { enum: ['and', 'or'] }, filters: { type: 'array', items: filterNode }
      } }
    },
    properties: {
      collectionId: collectionIdSchema,
      viewId: { type: 'string', description: 'Apply this view’s filter, sorts, property layout and ordering.' },
      search: { type: 'string', description: 'Search text, overriding saved search.' },
      filter: { $ref: '#/$defs/group', description: 'Additional AND/OR filter group.' },
      filters: { type: 'array', items: filterNode, description: 'Additional rules joined with AND.' },
      sorts: { type: 'array', description: 'Ordered sort rules, overriding saved sorts.', items: {
        type: 'object', required: ['property', 'direction'], additionalProperties: false,
        properties: { property: { type: 'string' }, direction: { enum: ['ascending', 'descending'] } }
      } },
      propertyIds: { type: 'array', items: { type: 'string' }, description: 'Return only these property IDs.' },
      limit: { type: 'integer', minimum: 1, default: 50 },
      cursor: { type: 'string', description: 'Resume after the row identified by the preceding nextCursor.' }
    },
    required: ['collectionId']
  }
}

function record(value: unknown): value is Args {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function requiredId(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Expected a non-empty ${name}`)
  return value
}

function readBundle(engine: TopiaEngine, args: Args) {
  const id = requiredId(args.collectionId, 'collectionId')
  const bundle = engine.getDatabaseBundle(id)
  if (!bundle) throw new Error(`Database not found: ${id}`)
  return bundle
}

export function getDatabase(engine: TopiaEngine, args: Args) {
  const { collection, views, rows } = readBundle(engine, args)
  return {
    collectionId: collection.id, name: collection.name, icon: collection.icon, description: collection.description,
    schema: collection.schema, views, rowCount: rows.length
  }
}

function readSorts(value: unknown, schema: CollectionRecord['schema']): SortRule[] {
  if (!Array.isArray(value)) throw new Error('Expected an array of sorts')
  const seen = new Set<string>()
  return value.map(rule => {
    if (!record(rule) || typeof rule.property !== 'string' || !Object.hasOwn(schema, rule.property) ||
        (rule.direction !== 'ascending' && rule.direction !== 'descending') ||
        Object.keys(rule).some(key => key !== 'direction' && key !== 'property')) throw new Error('Invalid database sort rule')
    if (seen.has(rule.property)) throw new Error('Duplicate sort property')
    seen.add(rule.property)
    return { property: rule.property, direction: rule.direction }
  })
}

function readFilter(args: Args, bundle: DatabaseBundle, saved?: FilterGroup): FilterGroup | undefined {
  const groups: FilterGroup[] = saved ? [saved] : []
  for (const input of [args.filter, args.filters === undefined ? undefined : { operator: 'and', filters: args.filters }]) {
    if (input === undefined) continue
    const group = input as FilterGroup
    validateViewFilter(group, null, bundle.collection.schema, (collectionId, rowId) =>
      bundle.relatedRowsById?.[rowId]?.parent_id === collectionId)
    groups.push(group)
  }
  return groups.length > 1 ? { operator: 'and', filters: groups } : groups[0]
}

function projectRow(row: BlockRecord, ids: string[], bundle: DatabaseBundle) {
  const { collection: { schema }, relatedRowsById, relatedCollectionsById } = bundle
  const properties = Object.fromEntries(ids.map(id => {
    const property = schema[id]
    let value = row.properties[id]
    if (property.type === 'title') {
      value = richTextToPlainText(row.properties.title)
    } else if (property.type === 'formula' && property.formula?.expression) {
      value = evaluateFormula(property.formula.expression, { row, schema, relatedRowsById, relatedCollectionsById }).display
    } else if (property.type === 'rollup') {
      value = computeRollupValue(row, property, schema, relatedRowsById ?? {})
    }
    return [id, value]
  }))
  return { rowId: row.id, properties }
}

export function queryDatabase(engine: TopiaEngine, args: Args) {
  const bundle = readBundle(engine, args)
  const { collection, views } = bundle
  const view = args.viewId === undefined ? undefined : views.find(v => v.id === args.viewId)
  if (args.viewId !== undefined && !view) throw new Error('View not found in this database')
  if (args.search !== undefined && typeof args.search !== 'string') throw new Error('Expected search text')
  const limit = args.limit === undefined ? 50 : args.limit
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1) throw new Error('Expected a positive integer limit')
  const ids = args.propertyIds === undefined
    ? view && supportsViewPropertyLayout(view.type)
      ? getViewPropertyLayout(collection.schema, view).filter(p => p.visible).map(p => p.property)
      : Object.keys(collection.schema)
    : args.propertyIds
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !Object.hasOwn(collection.schema, id))) {
    throw new Error('Expected propertyIds containing known property IDs')
  }
  // Core supplies a deterministic creation order (created_time, SQLite rowid) as the base
  // for manual ordering and stable sorting, including ties across page boundaries.
  const matched = queryDatabaseRows(bundle.rows, collection, {
    search_query: args.search ?? view?.query.search_query,
    filter: readFilter(args, bundle, view?.query.filter),
    sorts: args.sorts === undefined ? view?.query.sorts : readSorts(args.sorts, collection.schema)
  }, bundle.relatedRowsById, view?.type === 'gallery' ? view.format.gallery_order :
    view?.type === 'board' ? view.format.board_order : view?.format.table_order, bundle.relatedCollectionsById)

  let start = 0
  if (args.cursor !== undefined) {
    const index = matched.findIndex(row => row.id === args.cursor)
    if (index < 0) throw new Error('Cursor row is no longer in the query results')
    start = index + 1
  }
  const rows = matched.slice(start, start + limit).map(row => projectRow(row, ids, bundle))
  const hasMore = start + rows.length < matched.length
  return {
    collectionId: collection.id, name: collection.name, total: rows.length, matchedTotal: matched.length,
    hasMore, nextCursor: hasMore ? rows[rows.length - 1].rowId : null, rows
  }
}

export function updateDatabaseRow(engine: TopiaEngine, args: Args) {
  const rowId = requiredId(args.rowId, 'rowId')
  const properties = args.properties
  if (!record(properties)) throw new Error('Expected a properties object')
  return engine.tx.runCommand('mcp', 'Update database row', () => {
    const row = engine.getBlock(rowId)
    const collection = row?.parent_table === 'collection' && engine.tx.getRecord<CollectionRecord>('collection', row.parent_id)
    if (!row?.alive || row.type !== 'page' || !collection || !collection.alive || collection.template_pages.includes(rowId)) {
      throw new Error(`Invalid database row: ${rowId}`)
    }
    const changes = Object.entries(properties).map(([propertyId, value]) => ({ rowId, propertyId, value }))
    engine.updateDatabaseRowProperties(collection.id, changes, [], undefined, 'mcp')
    const after = engine.getBlock(rowId)!
    const changedPropertyIds = Object.keys(properties).filter(id => !isDeepStrictEqual(row.properties[id], after.properties[id]))
    return { rowId, updated: changedPropertyIds.length > 0, changedPropertyIds }
  })
}
