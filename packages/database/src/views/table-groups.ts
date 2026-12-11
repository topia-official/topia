import type { BlockRecord, PropertySchema, TableGroup } from '@topia/core/shared'
import { isCalendarDay, moveDateStart, readDateValue } from '../date-value.js'
export { groupTableRows, type TableGroup } from '@topia/core/shared'

export function tableGroupMoveValue(row: BlockRecord, property: PropertySchema, group: TableGroup): unknown {
  const initial = group.initialProperties?.[property.id]
  if (property.type !== 'date' || !initial || typeof initial !== 'object' || !('start' in initial) || typeof initial.start !== 'string') return initial
  const current = row.properties[property.id]
  return isCalendarDay(readDateValue(current).start.slice(0, 10)) ? moveDateStart(current, initial.start) : initial
}
