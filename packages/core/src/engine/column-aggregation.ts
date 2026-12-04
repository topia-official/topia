import type { BlockRecord } from '../types/block.js'
import type { PropertyType } from '../types/collection.js'
import { civilDay, filterNumber, localDay } from './filter-operators.js'

interface AggregationOption {
  id: string
  label: string
  group: string
}

function options(group: string, labels: string[]): readonly AggregationOption[] {
  return labels.map(label => ({ id: label.toLowerCase().replaceAll(' ', '_'), label, group }))
}

const common = [
  ...options('General', ['None']),
  ...options('Count', ['Count all', 'Count values', 'Count unique values', 'Count empty', 'Count not empty']),
  ...options('Percent', ['Percent empty', 'Percent not empty'])
]
const checks = options('Checkbox', ['Count checked', 'Count unchecked', 'Percent checked', 'Percent unchecked'])
const numbers = options('Number', ['Sum', 'Average', 'Median', 'Min', 'Max', 'Range'])
const dates = options('Date', ['Earliest date', 'Latest date', 'Date range'])
const computed = [...common, ...checks, ...numbers, ...dates]
const byType: Partial<Record<PropertyType, readonly AggregationOption[]>> = {
  number: [...common, ...numbers], checkbox: [...common, ...checks],
  date: [...common, ...dates], formula: computed, rollup: computed
}
byType.created_time = byType.last_edited_time = byType.date

export function getColumnAggregationOptions(type: PropertyType): readonly AggregationOption[] {
  return byType[type] ?? common
}

const rollupTargets = new Set<PropertyType>(['title', 'text', 'number', 'date', 'checkbox', 'select', 'multi_select', 'status', 'url', 'email', 'phone_number'])
const rollupBase = [...options('Values', ['Show original', 'Show unique values']), ...common.filter(option => option.id !== 'none')]
const rollupByType: Partial<Record<PropertyType, readonly AggregationOption[]>> = {
  number: numbers,
  checkbox: checks,
  date: dates
}

export function canRollupTarget(type: PropertyType): boolean {
  return rollupTargets.has(type)
}

export function getRollupAggregationOptions(type: PropertyType): readonly AggregationOption[] {
  return [...rollupBase, ...(rollupByType[type] ?? [])]
}

function percent(count: number, total: number): string {
  return (total ? Math.round(count / total * 100) : 0) + '%'
}

function summarizeNumbers(rows: readonly BlockRecord[], read: ReadCell, id: string): string {
  let count = 0, sum = 0, min = Infinity, max = -Infinity
  const samples: number[] | undefined = id === 'median' ? [] : undefined
  for (const row of rows) {
    const n = filterNumber(read(row))
    if (n === undefined) continue
    count++
    sum += n
    min = Math.min(min, n)
    max = Math.max(max, n)
    samples?.push(n)
  }
  if (!count) return id === 'sum' || id === 'average' ? '0' : ''
  if (samples) {
    samples.sort((a, b) => a - b)
    const mid = Math.floor(count / 2)
    if (count % 2) return String(samples[mid])
    const lo = samples[mid - 1], hi = samples[mid]
    return String(Math.sign(lo) === Math.sign(hi) ? lo + (hi - lo) / 2 : (lo + hi) / 2)
  }
  switch (id) {
    case 'sum': return Number.isInteger(sum) ? String(sum) : sum.toFixed(2)
    case 'average': return (sum / count).toFixed(2)
    case 'min': return String(min)
    case 'max': return String(max)
    default: return String(max - min)
  }
}

function summarizeDates(rows: readonly BlockRecord[], read: ReadCell, id: string, type: PropertyType): string {
  let earliest = Infinity, latest = -Infinity
  for (const row of rows) {
    const raw = read(row)
    const day = (type === 'created_time' || type === 'last_edited_time') && typeof raw === 'number'
      ? localDay(raw) : civilDay(raw)
    if (day === undefined) continue
    earliest = Math.min(earliest, day)
    latest = Math.max(latest, day)
  }
  if (earliest === Infinity) return ''
  if (id === 'date_range') {
    const days = latest - earliest
    return days + (days === 1 ? ' day' : ' days')
  }
  return new Date((id === 'earliest_date' ? earliest : latest) * 86400000).toISOString().slice(0, 10)
}

// Persisted file values and other structured values may have different JSON key order.
export function aggregationValueKey(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item)
}

type ReadCell = (row: BlockRecord) => unknown

export function calculateColumn(rows: readonly BlockRecord[], type: PropertyType, id: string, read: ReadCell): string {
  if (id === 'count_all') return String(rows.length)
  if (!id || id === 'none') return ''
  const option = getColumnAggregationOptions(type).find(o => o.id === id)
  if (!option) return ''
  if (option.group === 'Number') return summarizeNumbers(rows, read, id)
  if (option.group === 'Date') return summarizeDates(rows, read, id, type)
  if (option.group === 'Checkbox') {
    let checked = 0, unchecked = 0
    for (const row of rows) {
      const value = read(row)
      if (value === true) checked++
      else if (value === false || (type === 'checkbox' && value == null)) unchecked++
    }
    const count = id.endsWith('_checked') ? checked : unchecked
    return id.startsWith('percent_') ? percent(count, rows.length) : String(count)
  }

  let filled = 0, count = 0
  const unique = id === 'count_unique_values' ? new Set<string>() : undefined
  const addValue = (value: unknown) => {
    if (value == null || value === '') return
    if (type === 'number') {
      value = filterNumber(value)
      if (value === undefined) return
    }
    if (type === 'date') {
      if (civilDay(value) === undefined) return
      // A historical day string and an equivalent start-only date are one value.
      if (typeof value === 'string') value = { start: value }
    }
    count++
    if (unique) unique.add(aggregationValueKey(value))
  }
  for (const row of rows) {
    const value = read(row)
    const previous = count
    if (Array.isArray(value)) {
      for (const item of value) addValue(item)
    } else addValue(value)
    if (count !== previous) filled++
  }
  switch (id) {
    case 'count_values': return String(count)
    case 'count_unique_values': return String(unique!.size)
    case 'count_empty': return String(rows.length - filled)
    case 'count_not_empty': return String(filled)
    case 'percent_empty': return percent(rows.length - filled, rows.length)
    case 'percent_not_empty': return percent(filled, rows.length)
    default: return ''
  }
}
