import { calculateColumn } from './column-aggregation.js'
import { sortDatabaseRows } from './database-sort.js'
import { civilDay, filterNumber, localDay, relativeDayMatches } from './filter-operators.js'
import { computeRollupValue, evaluateFormula, formatFormulaValue, getStoredPropertyValue, isFormulaPage } from './formula-engine.js'
import { databaseDateText, isDatabaseDate } from './formula-dates.js'
import { richTextToPlainText, type BlockRecord } from '../types/block.js'
import type {
  CollectionRecord,
  CollectionViewQuery,
  FilterCondition,
  FilterGroup,
  PropertySchema
} from '../types/collection.js'

export function getRowPropertyRawValue(
  row: BlockRecord,
  propertyId: string,
  schema: Record<string, PropertySchema>,
  relatedRowsById?: Record<string, BlockRecord>,
  now?: number,
  relatedCollectionsById?: Record<string, CollectionRecord>
): unknown {
  const prop = schema[propertyId]
  if (!prop) return row.properties[propertyId]
  if (prop.type === 'formula') {
    return evaluateFormula(prop.formula?.expression ?? '', { row, schema, relatedRowsById, relatedCollectionsById, now }).value
  }
  if (prop.type === 'rollup') {
    return computeRollupValue(row, prop, schema, relatedRowsById ?? {})
  }
  return getStoredPropertyValue(row, prop)
}

function isEmptyValue(val: unknown): boolean {
  if (val === null || val === undefined || val === '') return true
  if (Array.isArray(val)) return val.length === 0
  return false
}

function evaluateCondition(
  row: BlockRecord,
  cond: FilterCondition,
  schema: Record<string, PropertySchema>,
  relatedRowsById: Record<string, BlockRecord> | undefined,
  now: number,
  relatedCollectionsById?: Record<string, CollectionRecord>
): boolean {
  const raw = getRowPropertyRawValue(row, cond.property, schema, relatedRowsById, now, relatedCollectionsById)
  const target = cond.value
  const type = schema[cond.property]?.type
  const text = (value: unknown) => isFormulaPage(value) ? value.title : String(value ?? '')
  const dateDay = () => (type === 'created_time' || type === 'last_edited_time') && typeof raw === 'number'
    ? localDay(raw)
    : civilDay(raw)

  switch (cond.operator) {
    case 'is_empty':
      return isEmptyValue(raw)
    case 'is_not_empty':
      return !isEmptyValue(raw)
    case 'checked':
      return raw === true
    case 'unchecked':
      return raw !== true
    case 'is':
    case 'is_not': {
      let equal: boolean
      if ((type === 'date' || isDatabaseDate(raw)) && !isEmptyValue(raw) && !isEmptyValue(target)) {
        const day = dateDay()
        equal = day !== undefined && day === civilDay(target)
      } else {
        equal = Array.isArray(raw) ? raw.some(item => (isFormulaPage(item) ? item.id : item) === target) :
          text(raw).toLowerCase() === text(target).toLowerCase()
      }
      return cond.operator === 'is' ? equal : !equal
    }
    case 'starts_with':
    case 'ends_with':
      if (typeof raw !== 'string' || typeof target !== 'string') return false
      return cond.operator === 'starts_with' ? raw.toLowerCase().startsWith(target.toLowerCase()) :
        raw.toLowerCase().endsWith(target.toLowerCase())
    case 'has': return Array.isArray(raw) && raw.some(item => (isFormulaPage(item) ? item.id : item) === target)
    case 'has_not': return raw == null || (Array.isArray(raw) && !raw.some(item => (isFormulaPage(item) ? item.id : item) === target))
    case 'contains':
      if (Array.isArray(raw)) {
        return raw.some((item) =>
          text(item).toLowerCase().includes(text(target).toLowerCase())
        )
      }
      return (isDatabaseDate(raw) ? databaseDateText(raw) : text(raw))
        .toLowerCase()
        .includes(String(target ?? '').toLowerCase())
    case 'does_not_contain':
      if (Array.isArray(raw)) {
        return !raw.some((item) =>
          text(item).toLowerCase().includes(text(target).toLowerCase())
        )
      }
      return !(isDatabaseDate(raw) ? databaseDateText(raw) : text(raw))
        .toLowerCase()
        .includes(String(target ?? '').toLowerCase())
    case 'gt': case 'gte': case 'lt': case 'lte': {
      const a = filterNumber(raw), b = filterNumber(target)
      if (a === undefined || b === undefined) return false
      switch (cond.operator) {
        case 'gt': return a > b
        case 'gte': return a >= b
        case 'lt': return a < b
        default: return a <= b
      }
    }
    case 'date_on': case 'date_before': case 'date_after':
    case 'date_on_or_before': case 'date_on_or_after': {
      const a = dateDay(), b = civilDay(target)
      if (a === undefined || b === undefined) return false
      switch (cond.operator) {
        case 'date_on': return a === b
        case 'date_before': return a < b
        case 'date_after': return a > b
        case 'date_on_or_before': return a <= b
        default: return a >= b
      }
    }
    case 'date_relative': {
      const day = dateDay(), today = localDay(now)
      return day !== undefined && today !== undefined && relativeDayMatches(day, today, target)
    }
    default:
      return true
  }
}

function isFilterGroup(node: FilterCondition | FilterGroup): node is FilterGroup {
  return 'filters' in node && Array.isArray(node.filters)
}

export function evaluateFilterGroup(
  row: BlockRecord,
  group: FilterGroup,
  schema: Record<string, PropertySchema>,
  relatedRowsById?: Record<string, BlockRecord>,
  now = Date.now(),
  relatedCollectionsById?: Record<string, CollectionRecord>
): boolean {
  if (!group.filters || group.filters.length === 0) return true
  if (group.operator === 'or') {
    return group.filters.some((f) =>
      isFilterGroup(f) ? evaluateFilterGroup(row, f, schema, relatedRowsById, now, relatedCollectionsById) :
        evaluateCondition(row, f, schema, relatedRowsById, now, relatedCollectionsById)
    )
  }
  return group.filters.every((f) =>
    isFilterGroup(f) ? evaluateFilterGroup(row, f, schema, relatedRowsById, now, relatedCollectionsById) :
      evaluateCondition(row, f, schema, relatedRowsById, now, relatedCollectionsById)
  )
}

/** Order the supplied rows by this view's saved IDs, then append unranked rows in input order. */
export function applyTableOrder<T extends { id: string }>(rows: readonly T[], order?: readonly string[]): T[] {
  if (!Array.isArray(order) || !order.length) return [...rows]
  const remaining = new Map(rows.map(row => [row.id, row]))
  const ordered: T[] = []
  for (const id of order) {
    const row = remaining.get(id)
    if (row) {
      ordered.push(row)
      remaining.delete(id)
    }
  }
  return ordered.concat(Array.from(remaining.values()))
}

export function queryDatabaseRows(
  rows: BlockRecord[],
  collection: CollectionRecord,
  query: CollectionViewQuery,
  relatedRowsById?: Record<string, BlockRecord>,
  manualOrder?: readonly string[],
  relatedCollectionsById?: Record<string, CollectionRecord>
): BlockRecord[] {
  let result = rows.filter((r) => r.alive)
  const now = Date.now()

  // Match values a reader can identify in the table.
  const q = query.search_query?.trim().toLowerCase()
  if (q) {
    result = result.filter((row) => {
      const title = richTextToPlainText(row.properties.title).toLowerCase()
      if (title.includes(q)) return true
      for (const prop of Object.values(collection.schema)) {
        if (prop.type === 'title') continue
        const value = getRowPropertyRawValue(row, prop.id, collection.schema, relatedRowsById, now, relatedCollectionsById)
        if (prop.type === 'relation' && Array.isArray(value)) {
          if (value.some(id => {
            const target = relatedRowsById?.[id]
            return target?.alive && richTextToPlainText(target.properties.title).toLowerCase().includes(q)
          })) return true
          continue
        }
        if (isDatabaseDate(value)) {
          if (databaseDateText(value).toLowerCase().includes(q)) return true
          continue
        }
        const text = prop.type === 'formula' ? formatFormulaValue(value) : String(value ?? '')
        if (text.toLowerCase().includes(q)) return true
      }
      return false
    })
  }

  // Filter group
  if (query.filter) {
    result = result.filter((row) => evaluateFilterGroup(row, query.filter!, collection.schema, relatedRowsById, now, relatedCollectionsById))
  }

  if (manualOrder?.length) result = applyTableOrder(result, manualOrder)
  if (!query.sorts?.length) return result
  return sortDatabaseRows(result, collection.schema, query.sorts, (row, id) =>
    getRowPropertyRawValue(row, id, collection.schema, relatedRowsById, now, relatedCollectionsById))
}

export function computeColumnAggregation(
  rows: BlockRecord[],
  propertyId: string,
  aggregation: string,
  schema: Record<string, PropertySchema>,
  relatedRowsById?: Record<string, BlockRecord>,
  relatedCollectionsById?: Record<string, CollectionRecord>
): string {
  const property = schema[propertyId]
  if (!property) return ''
  const now = Date.now()
  return calculateColumn(rows, property.type, aggregation, row =>
    getRowPropertyRawValue(row, propertyId, schema, relatedRowsById, now, relatedCollectionsById))
}
