import type { BlockRecord } from '../types/block.js'
import type { DatabaseCellChange, PropertySchema, PropertyType } from '../types/collection.js'

export const CONVERTIBLE_PROPERTY_TYPES = [
  'text', 'number', 'select', 'multi_select', 'status', 'date', 'checkbox', 'url', 'email', 'phone_number'
] as const satisfies readonly PropertyType[]

export type ConvertiblePropertyType = typeof CONVERTIBLE_PROPERTY_TYPES[number]

export function isConvertiblePropertyType(type: PropertyType): type is ConvertiblePropertyType {
  return CONVERTIBLE_PROPERTY_TYPES.some(candidate => candidate === type)
}

export interface PropertyConversionResult {
  rowsAffected: number
  /** Nonempty cells that cannot be represented and would be cleared on commit. */
  valuesCleared: number
  /** Opaque approval token issued by the engine for this preview's loss set. */
  lossToken?: string
}

export interface PropertyConversionPlan extends PropertyConversionResult {
  property: PropertySchema
  changes: DatabaseCellChange[]
  /** Internal fingerprint input. Keep original values out of preview and commit responses. */
  atRisk: Array<{id: string; raw: unknown}>
}

const optionTypes = new Set<PropertyType>(['select', 'multi_select', 'status'])
const palette = ['gray', 'blue', 'green', 'yellow', 'orange', 'red', 'purple', 'pink', 'brown']
const decimal = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i

// Compare normalized decimal digits so Number() cannot silently round identifiers,
// high-precision fractions or tiny nonzero values to a different stored value.
function decimalKey(text: string): string | undefined {
  const match = decimal.exec(text)
  if (!match || !(match[2] || match[3])) return
  const fraction = match[3] ?? ''
  const digits = (match[2] + fraction).replace(/^0+/, '')
  if (!digits) return '0'
  const significant = digits.replace(/0+$/, '')
  const exponent = Number(match[4] ?? 0) - fraction.length + digits.length - significant.length
  return (match[1] === '-' ? '-' : '') + significant + 'e' + exponent
}

function parseNumber(text: string): number | undefined {
  const trimmed = text.trim()
  const number = Number(trimmed)
  if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) return
  return decimalKey(trimmed) === decimalKey(String(number)) ? number : undefined
}

function parseCheckbox(text: string): boolean | undefined {
  const token = text.trim().toLowerCase()
  if (['1', 'true', 'yes', 'checked', '☑', '是', '已勾选'].includes(token)) return true
  if (['0', 'false', 'no', 'unchecked', '☐', '否', '未勾选'].includes(token)) return false
}

interface DateValue { start: string; end?: string; time_zone?: string }

function timestamp(value: string): number {
  const match = /^(\d{4}-\d{2}-\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.exec(value)
  if (!match) return NaN
  const day = new Date(match[1])
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== match[1]) return NaN
  return Date.parse(value.includes('T') && !match[2] ? value + 'Z' : value)
}

function parseDate(text: string): DateValue | undefined {
  const match = /^(\S+)(?:\s+→\s+(\S+))?(?: \[([^\[\]\r\n]+)\])?$/.exec(text.trim())
  if (!match) return
  const [, start, end, zone] = match
  const first = timestamp(start)
  if (!Number.isFinite(first) || (end !== undefined && !(timestamp(end) >= first))) return
  return {start, ...(end && {end}), ...(zone && {time_zone: zone})}
}

function dateText(raw: unknown): string | undefined {
  if (typeof raw === 'string') return parseDate(raw) ? raw : undefined
  if (!raw || typeof raw !== 'object' || !('start' in raw) || typeof raw.start !== 'string') return
  // Unknown metadata must go through the loss preview instead of disappearing.
  if (Object.keys(raw).some(key => !['start', 'end', 'time_zone'].includes(key))) return
  const {start, end, time_zone} = raw as Partial<DateValue>
  if (end != null && typeof end !== 'string' || time_zone != null && typeof time_zone !== 'string') return
  if (typeof start !== 'string' || !Number.isFinite(timestamp(start)) || (end && !Number.isFinite(timestamp(end)))) return
  const text = start + (end ? ' → ' + end : '') + (time_zone ? ' [' + time_zone + ']' : '')
  return parseDate(text) ? text : undefined
}

// Emit a readable list normally. JSON preserves labels with commas, brackets,
// quotes or whitespace that a comma-delimited list could not round-trip.
function labelsText(labels: string[]): string {
  if (labels.some(label => /[,\[\]"\r\n]/.test(label) || label.trim() !== label)) return JSON.stringify(labels)
  return labels.join(', ')
}

function parseLabels(text: string): string[] {
  if (text.startsWith('[')) {
    try {
      const values: unknown = JSON.parse(text)
      if (Array.isArray(values) && values.length && values.every(v => typeof v === 'string' && v.length)) return values
    } catch { /* A literal label can also start with a bracket. */ }
  }
  if (!text.includes(',')) return [text]
  const labels = text.split(',').map(label => label.trim())
  return labels.every(Boolean) ? labels : [text]
}

// Undefined means unrepresentable. Null/absent cells are handled by the planner
// before reaching here, so a valid false or zero never counts as a cleared cell.
function convert(raw: unknown, source: ConvertiblePropertyType, target: ConvertiblePropertyType): unknown {
  let text: string
  if (source === 'multi_select') {
    if (!Array.isArray(raw) || !raw.every(v => typeof v === 'string' && v.length)) return
    if (target === 'text') return labelsText(raw)
    if (raw.length !== 1) return
    text = raw[0]
  } else if (source === 'date') {
    const formatted = dateText(raw)
    if (formatted === undefined) return
    text = formatted
  } else if (source === 'checkbox' && typeof raw === 'boolean') {
    if (target === 'number') return Number(raw)
    text = String(raw)
  } else if (typeof raw === 'string' || (typeof raw === 'number' && Number.isFinite(raw))) {
    text = String(raw)
  } else return

  switch (target) {
    case 'number': return parseNumber(text)
    case 'checkbox': return parseCheckbox(text)
    case 'date': return parseDate(text)
    case 'multi_select': {
      const labels = source === 'text' ? parseLabels(text) : [text]
      // A multi-select cannot store repetitions. Preserve ambiguous input as
      // one literal option instead of dropping the repeated portion.
      return new Set(labels).size === labels.length ? labels : [text]
    }
    default: return text
  }
}

function withOptions(property: PropertySchema, labels: Set<string>): PropertySchema {
  const options = [...(property.options ?? [])]
  const known = new Set(options.map(option => option.value))
  const ids = new Set(options.map(option => option.id))
  let sequence = options.length
  for (const value of [...labels].sort()) {
    if (known.has(value)) continue
    let id: string
    do { id = property.id + '_option_' + sequence++ } while (ids.has(id))
    ids.add(id)
    options.push({id, value, color: palette[options.length % palette.length]})
  }
  if (property.type === 'status' && property.groups?.length) {
    const assigned = new Set(property.groups.flatMap(group => group.optionIds))
    const unassigned = options.filter(option => !assigned.has(option.id)).map(option => option.id)
    if (unassigned.length) {
      const [first, ...rest] = property.groups
      return {...property, options, groups: [{...first, optionIds: [...first.optionIds, ...unassigned]}, ...rest]}
    }
  }
  return {...property, options}
}

export function planPropertyConversion(
  source: PropertySchema, targetType: PropertyType, rows: readonly BlockRecord[]
): PropertyConversionPlan {
  if (!isConvertiblePropertyType(source.type) || !isConvertiblePropertyType(targetType)) {
    throw new Error('Unsupported property conversion: ' + source.type + ' → ' + targetType)
  }
  if (source.type === targetType) return {property: source, changes: [], atRisk: [], rowsAffected: 0, valuesCleared: 0}

  // Retain dormant option and group metadata so a later conversion back to a
  // choice type restores unused choices, colors, and stable IDs too.
  let property: PropertySchema = {...source, type: targetType}
  const choices = optionTypes.has(targetType)
  const labels = new Set<string>()
  const changes: DatabaseCellChange[] = []
  let rowsAffected = 0
  const atRisk: PropertyConversionPlan['atRisk'] = []
  for (const row of rows) {
    if (!Object.hasOwn(row.properties, source.id)) continue
    const raw = row.properties[source.id]
    if (raw == null) continue
    const empty = raw === '' || (Array.isArray(raw) && !raw.length)
    let value = empty ? undefined : convert(raw, source.type, targetType)
    if (value === undefined) {
      if (!empty) atRisk.push({id: row.id, raw})
      value = targetType === 'multi_select' ? [] : null
    }
    if (choices && typeof value === 'string') labels.add(value)
    if (choices && Array.isArray(value)) for (const label of value) labels.add(label)
    const changed = raw !== value && !(Array.isArray(raw) && Array.isArray(value) && !raw.length && !value.length)
    if (changed) changes.push({rowId: row.id, propertyId: source.id, value})
    if (changed || !empty) rowsAffected++
  }
  if (choices) property = withOptions(property, labels)
  return {property, changes, atRisk, rowsAffected, valuesCleared: atRisk.length}
}
