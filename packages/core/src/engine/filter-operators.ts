import type { PropertyType, RelativeDateFilterValue } from '../types/collection.js'

const numericTypes: PropertyType[] = ['number', 'formula', 'rollup']
const stringTypes: PropertyType[] = ['title', 'text', 'url', 'email', 'phone_number', 'select', 'status', 'unique_id', 'formula', 'rollup']
const dateTypes: PropertyType[] = ['date', 'created_time', 'last_edited_time', 'formula', 'rollup']
const arrayTypes: PropertyType[] = ['multi_select', 'relation', 'files', 'formula', 'rollup']

/** Undefined means this version does not understand the operator. */
export function supportsFilterOperator(operator: string, type: PropertyType): boolean | undefined {
  switch (operator) {
    case 'is_empty': case 'is_not_empty':
    case 'is': case 'is_not': case 'contains': case 'does_not_contain':
      return true
    case 'checked': case 'unchecked': return type === 'checkbox' || type === 'formula' || type === 'rollup'
    case 'gt': case 'gte': case 'lt': case 'lte': return numericTypes.includes(type)
    case 'starts_with': case 'ends_with': return stringTypes.includes(type)
    case 'has': case 'has_not': return arrayTypes.includes(type)
    case 'date_on': case 'date_before': case 'date_after':
    case 'date_on_or_before': case 'date_on_or_after': case 'date_relative': return dateTypes.includes(type)
    default: return undefined
  }
}

const DAY_MS = 86_400_000

// Represent civil days as UTC day numbers solely for calendar arithmetic.
// An ISO endpoint keeps the written day, regardless of the UTC offset in its suffix.
export function civilDay(value: unknown): number | undefined {
  if (value && typeof value === 'object' && 'start' in value) value = value.start
  if (typeof value !== 'string') return undefined
  const day = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}(?:[Tt ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:[Zz]|[+-](?:[01]\d|2[0-3])(?::?[0-5]\d)?)?)?$/.test(value)) return undefined
  const stamp = new Date(day)
  if (!Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== day) return undefined
  return stamp.getTime() / DAY_MS
}

export function localDay(timestamp: number): number | undefined {
  const local = new Date(timestamp)
  if (!Number.isFinite(local.getTime())) return undefined
  const midnight = new Date(0)
  midnight.setUTCFullYear(local.getFullYear(), local.getMonth(), local.getDate())
  return midnight.getTime() / DAY_MS
}

export const relativePeriods: readonly RelativeDateFilterValue[] = ['today', 'yesterday', 'tomorrow', 'past_week', 'next_week']

export function relativeDayMatches(day: number, today: number, period: unknown): boolean {
  const delta = day - today
  switch (period) {
    case 'today': return delta === 0
    case 'yesterday': return delta === -1
    case 'tomorrow': return delta === 1
    case 'past_week': return delta >= -6 && delta <= 0
    case 'next_week': return delta >= 0 && delta <= 6
    default: return false
  }
}

export function filterNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}
