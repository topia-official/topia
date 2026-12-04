import { SIMPLE_TABLE_COLORS, type BlockRecord, type SimpleTableColor } from '../types/block.js'
import type { CollectionRecord, DatabaseColorRule, DatabaseRecordColors, FilterGroup, PropertySchema, ViewType } from '../types/collection.js'
import { evaluateFilterGroup, getRowPropertyRawValue } from './database-query.js'
import { supportsFilterOperator } from './filter-operators.js'

export function supportsConditionalColors(type: ViewType): boolean {
  return ['table', 'board', 'list', 'calendar', 'timeline'].includes(type)
}

export function canUseOptionColors(property: PropertySchema): boolean {
  return ['select', 'multi_select', 'status'].includes(property.type)
}

export function isDatabaseColor(value: unknown): value is SimpleTableColor {
  return typeof value === 'string' && SIMPLE_TABLE_COLORS.some(color => color === value)
}

export function readDatabaseColorRules(value: unknown): DatabaseColorRule[] {
  return Array.isArray(value) ? value.filter(rule => rule && typeof rule === 'object' &&
    typeof rule.id === 'string' && typeof rule.property === 'string' &&
    (rule.target === 'record' || rule.target === 'property') &&
    (rule.mode === 'option' || (rule.mode === 'fixed' && typeof rule.operator === 'string' && isDatabaseColor(rule.color)))) : []
}

export function resolveDatabaseColors(
  rows: readonly BlockRecord[], type: ViewType, rules: readonly DatabaseColorRule[], schema: Record<string, PropertySchema>,
  relatedRowsById?: Record<string, BlockRecord>, now = Date.now(), relatedCollectionsById?: Record<string, CollectionRecord>
): Map<string, DatabaseRecordColors> {
  const result = new Map<string, DatabaseRecordColors>()
  if (!supportsConditionalColors(type) || !rules.length) return result
  const matchers = rules.flatMap<{ rule: DatabaseColorRule; match: (row: BlockRecord) => SimpleTableColor | undefined }>(rule => {
    if (!Object.hasOwn(schema, rule.property) || (type !== 'table' && rule.target === 'property')) return []
    const property = schema[rule.property]
    if (rule.mode === 'option') {
      if (!canUseOptionColors(property)) return []
      const options = (property.options ?? []).flatMap(option => {
        const color = option.color
        return isDatabaseColor(color) ? [{ value: option.value, color }] : []
      })
      return [{ rule, match: (row: BlockRecord) => {
        const value = getRowPropertyRawValue(row, rule.property, schema, relatedRowsById, now, relatedCollectionsById)
        return options.find(option => Array.isArray(value) ? value.includes(option.value) : value === option.value)?.color
      } }]
    }
    if (supportsFilterOperator(rule.operator, property.type) !== true) return []
    const filter: FilterGroup = { operator: 'and', filters: [rule] }
    return [{ rule, match: (row: BlockRecord) => evaluateFilterGroup(row, filter, schema, relatedRowsById, now, relatedCollectionsById)
      ? rule.color : undefined }]
  })
  for (const row of rows) {
    const colors: DatabaseRecordColors = {}
    for (const { rule, match } of matchers) {
      if (rule.target === 'record' ? colors.record : colors.properties?.[rule.property]) continue
      const color = match(row)
      if (!color) continue
      if (rule.target === 'record') colors.record = color
      else (colors.properties ??= Object.create(null))[rule.property] = color
    }
    if (colors.record || colors.properties) result.set(row.id, colors)
  }
  return result
}
