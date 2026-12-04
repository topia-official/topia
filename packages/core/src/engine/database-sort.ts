import type { PropertySchema, SortRule } from '../types/collection.js'
import type { BlockRecord } from '../types/block.js'
import { filterNumber } from './filter-operators.js'
import { databaseDateTimestamp, isDatabaseDate } from './formula-dates.js'
import { formatFormulaValue } from './formula-engine.js'

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
type SortKey = number | string | string[] | undefined

function compareOption(a: string, b: string, ranks: Map<string, number>): number {
  const left = ranks.get(a), right = ranks.get(b)
  if (left === undefined && right === undefined) return collator.compare(a, b)
  return (left ?? ranks.size) - (right ?? ranks.size)
}

function sortKey(raw: unknown, prop: PropertySchema, ranks?: Map<string, number>): SortKey {
  if (prop.type === 'checkbox') return Number(raw === true)
  if (raw == null || raw === '' || (Array.isArray(raw) && !raw.length)) return undefined
  // A stored floating clock uses a neutral ordering, independent of the
  // process timezone. Formula dates use the same clock as formula comparisons.
  if (isDatabaseDate(raw)) return databaseDateTimestamp(raw, prop.type === 'formula')
  if (prop.type === 'date') return typeof raw === 'string' ? databaseDateTimestamp(raw, false) : undefined
  if (prop.type === 'number') return filterNumber(raw)
  if (ranks) {
    const labels = Array.isArray(raw) ? [...new Set(raw.filter((v): v is string => typeof v === 'string' && !!v))] : [String(raw)]
    return labels.length ? labels.sort((a, b) => compareOption(a, b, ranks)) : undefined
  }
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined
  if (typeof raw === 'boolean') return Number(raw)
  if (prop.type === 'formula') return formatFormulaValue(raw)
  return String(raw)
}

function compareKeys(a: SortKey, b: SortKey, descending: boolean, ranks?: Map<string, number>): number {
  // Empty keys have a fixed position in both directions. Two empty keys tie
  // so the next sort rule can resolve them.
  if (a === undefined || b === undefined) return Number(a === undefined) - Number(b === undefined)
  let comparison = 0
  if (Array.isArray(a) && Array.isArray(b) && ranks) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      comparison = compareOption(a[i], b[i], ranks)
      if (comparison) break
    }
    if (!comparison) comparison = a.length - b.length
  } else if (typeof a === 'number' && typeof b === 'number') {
    comparison = a - b
  } else if (typeof a === 'number' || typeof b === 'number') {
    // Formulas can return mixed types. Keep the comparison transitive.
    comparison = typeof a === 'number' ? -1 : 1
  } else {
    comparison = collator.compare(String(a), String(b))
  }
  return descending ? -comparison : comparison
}

export function sortDatabaseRows(
  rows: BlockRecord[], schema: Record<string, PropertySchema>, sorts: SortRule[],
  read: (row: BlockRecord, propertyId: string) => unknown
): BlockRecord[] {
  const columns = sorts.flatMap(rule => {
    const prop = rule && Object.hasOwn(schema, rule.property) ? schema[rule.property] : undefined
    if (!prop || !['ascending', 'descending'].includes(rule.direction)) return []
    const ranks = ['select', 'status', 'multi_select'].includes(prop.type)
      ? new Map((prop.options ?? []).map((opt, i) => [opt.value, i])) : undefined
    return [{ prop, ranks, descending: rule.direction === 'descending' }]
  })
  if (!columns.length) return rows
  // Evaluate each property once per row; a comparison can otherwise recompute a
  // formula or traverse a rollup many times. Stable sort preserves the base order.
  const keyed = rows.map(row => ({
    row, keys: columns.map(({ prop, ranks }) => sortKey(read(row, prop.id), prop, ranks))
  }))
  keyed.sort((a, b) => {
    for (let i = 0; i < columns.length; i++) {
      const comparison = compareKeys(a.keys[i], b.keys[i], columns[i].descending, columns[i].ranks)
      if (comparison) return comparison
    }
    return 0
  })
  return keyed.map(entry => entry.row)
}
