import { getRowPropertyRawValue, plainTextToRichText, type BlockProperties, type BlockRecord, type CollectionRecord,
  type PropertySchema, type TableGrouping } from '@topia/core/shared'
import { isCalendarDay, moveDateStart, readDateValue } from '../date-value.js'

export interface TableGroup {
  key: string
  label: string
  color?: string
  initialProperties?: BlockProperties
  collapsed: boolean
  rows: BlockRecord[]
}

const NO_VALUE = 'empty'
const labelOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function groupTableRows(
  config: TableGrouping, property: PropertySchema, allRows: BlockRecord[], filteredRows: BlockRecord[],
  schema: CollectionRecord['schema']
): TableGroup[] {
  const groups = new Map<string, TableGroup>()
  const collapsed = new Set(config.collapsed)
  const groupByRowId = new Map<string, TableGroup>()
  const isChoice = property.type === 'select' || property.type === 'status'
  const choices = new Map((property.options ?? []).map(option => [option.value, option]))
  function ensure(key: string, label: string, initialValue: unknown, color?: string) {
    const existing = groups.get(key)
    if (existing) return existing
    const value = property.type === 'title' && initialValue !== undefined ? plainTextToRichText(String(initialValue)) : initialValue
    const group: TableGroup = { key, label, color, collapsed: collapsed.has(key), rows: [],
      initialProperties: value === undefined ? undefined : { [property.id]: value } }
    groups.set(key, group)
    return group
  }

  const unassignedGroup = () => ensure(NO_VALUE, `No ${property.name}`, property.type === 'title' ? '' : null)

  if (isChoice) {
    for (const option of choices.values()) ensure(`option:${option.id}`, option.value, option.value, option.color)
    unassignedGroup()
  } else if (property.type === 'checkbox') {
    ensure('checked', 'Checked', true)
    ensure('unchecked', 'Unchecked', false)
  }

  function groupFor(row: BlockRecord) {
    const value = getRowPropertyRawValue(row, property.id, schema)
    if (property.type === 'checkbox') return groups.get(value === true ? 'checked' : 'unchecked')!
    if (property.type === 'date') {
      const day = readDateValue(value).start.slice(0, 10)
      return isCalendarDay(day) ? ensure(`date:${day}`, day, { start: day }) : unassignedGroup()
    }
    if (property.type === 'number') {
      const number = typeof value === 'string' && value.trim() ? Number(value) : value
      return typeof number === 'number' && Number.isFinite(number)
        ? ensure(`value:${number}`, String(number), number) : unassignedGroup()
    }
    if (typeof value === 'string' && value !== '') {
      const label = String(value)
      const option = isChoice ? choices.get(label) : undefined
      return option ? groups.get(`option:${option.id}`)! : ensure(`value:${label}`, label, isChoice ? undefined : value)
    }
    return unassignedGroup()
  }

  for (const row of allRows) groupByRowId.set(row.id, groupFor(row))
  for (const row of filteredRows) (groupByRowId.get(row.id) ?? groupFor(row)).rows.push(row)

  const unassigned = groups.get(NO_VALUE)
  groups.delete(NO_VALUE)
  const ordered = [...groups.values()]
  if (config.sort === 'ascending' || config.sort === 'descending' || (!config.order && !isChoice && property.type !== 'checkbox')) {
    const direction = config.sort === 'descending' ? -1 : 1
    ordered.sort((a, b) => direction * (property.type === 'number'
      ? Number(a.label) - Number(b.label) : labelOrder.compare(a.label, b.label)))
  } else if (config.order) {
    const index = new Map(config.order.map((key, position) => [key, position]))
    ordered.sort((a, b) => (index.get(a.key) ?? Infinity) - (index.get(b.key) ?? Infinity))
  }
  if (unassigned) ordered.push(unassigned)
  return config.hide_empty ? ordered.filter(group => group.rows.length > 0) : ordered
}

export function tableGroupMoveValue(row: BlockRecord, property: PropertySchema, group: TableGroup): unknown {
  const initial = group.initialProperties?.[property.id]
  if (property.type !== 'date' || !initial || typeof initial !== 'object' || !('start' in initial) || typeof initial.start !== 'string') return initial
  const current = row.properties[property.id]
  return isCalendarDay(readDateValue(current).start.slice(0, 10)) ? moveDateStart(current, initial.start) : initial
}
