import {
  richTextToPlainText,
  type BlockRecord, type FilterCondition, type PropertySchema
} from '@topia/core/shared'
import { isCalendarDay } from '../date-value.js'

export const operatorLabels: Record<string, string> = {
  contains: 'Contains', does_not_contain: 'Does not contain', starts_with: 'Starts with', ends_with: 'Ends with',
  is: 'Is', is_not: 'Is not', has: 'Contains', has_not: 'Does not contain',
  checked: 'Is checked', unchecked: 'Is unchecked', is_empty: 'Is empty', is_not_empty: 'Is not empty',
  gt: 'Greater than', gte: 'Greater than or equal to', lt: 'Less than', lte: 'Less than or equal to',
  date_on: 'Is on', date_before: 'Is before', date_after: 'Is after',
  date_on_or_before: 'Is on or before', date_on_or_after: 'Is on or after', date_relative: 'Is relative to today'
}

const textOperators = ['contains', 'does_not_contain', 'is', 'is_not', 'starts_with', 'ends_with']
const comparisons = ['gt', 'gte', 'lt', 'lte']
const dates = ['date_on', 'date_before', 'date_after', 'date_on_or_before', 'date_on_or_after', 'date_relative']
const empty = ['is_empty', 'is_not_empty']
const noOperand = [...empty, 'checked', 'unchecked']
export const relativeDays: Record<string, string> = {
  today: 'Today', yesterday: 'Yesterday', tomorrow: 'Tomorrow', past_week: 'Past 7 days', next_week: 'Next 7 days'
}

function operators(property: PropertySchema): string[] {
  switch (property.type) {
    case 'checkbox': return ['checked', 'unchecked']
    case 'number': return ['is', 'is_not', ...comparisons, ...empty]
    case 'relation': case 'multi_select': return ['has', 'has_not', ...empty]
    case 'select': case 'status': return ['is', 'is_not', ...empty]
    case 'date': case 'created_time': case 'last_edited_time': return [...dates, ...empty]
    case 'formula': case 'rollup': return [...textOperators, ...comparisons, ...dates, 'checked', 'unchecked', ...empty]
    case 'files': case 'button': return empty
    default: return [...textOperators, ...empty]
  }
}

function operand(property: PropertySchema, operator: string) {
  if (noOperand.includes(operator)) return 'none'
  if (operator === 'date_relative') return 'relative'
  if (dates.includes(operator)) return 'date'
  if (comparisons.includes(operator) || property.type === 'number') return 'number'
  if (['select', 'status', 'multi_select', 'relation'].includes(property.type)) return 'choice'
  return 'text'
}

function initialCondition(property: PropertySchema, operator: string): FilterCondition {
  const condition = { property: property.id, operator }
  return operand(property, operator) === 'relative' ? { ...condition, value: 'today' } : condition
}

export function defaultFilterCondition(property: PropertySchema): FilterCondition {
  return initialCondition(property, operators(property)[0]!)
}

export function isCompleteFilterCondition(condition: FilterCondition, properties: PropertySchema[]): boolean {
  const property = properties.find(item => item.id === condition.property)
  // Imported filters can have newer operators or structured values. Keep them intact.
  if (!property || !operators(property).includes(condition.operator)) return true
  const value = condition.value
  if (value !== null && typeof value === 'object') return true
  switch (operand(property, condition.operator)) {
    case 'none': return true
    case 'number': return (typeof value === 'number' || (typeof value === 'string' && !!value.trim())) && Number.isFinite(Number(value))
    case 'date': return typeof value === 'string' && isCalendarDay(value)
    case 'relative': return typeof value === 'string' && Object.hasOwn(relativeDays, value)
    default: return typeof value === 'string' && value.length > 0
  }
}

const control = 'h-7 min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 text-xs text-[var(--text-primary)] focus-visible:outline-blue-500'
type Choice = { id: string; value: string; label: string }
type FilterRuleProps = {
  condition: FilterCondition
  properties: PropertySchema[]
  relatedRowsById?: Record<string, BlockRecord>
  hideProperty?: boolean
  onChange: (condition: FilterCondition) => void
}

export function FilterRuleEditor({ condition, properties, relatedRowsById, hideProperty, onChange }: FilterRuleProps) {
  const property = properties.find(item => item.id === condition.property)
  const allowed = property ? operators(property) : []
  const known = !!property && allowed.includes(condition.operator)
  const kind = property && known ? operand(property, condition.operator) : 'unknown'
  const current = condition.value
  const scalar = typeof current === 'string' || typeof current === 'number' ? String(current) : ''
  const changeValue = (value: unknown) => onChange({ ...condition, value })
  const choices: Choice[] = []
  if (kind === 'relative') {
    for (const [id, label] of Object.entries(relativeDays)) choices.push({ id, value: id, label })
  } else if (kind === 'choice' && property?.type === 'relation') {
    for (const row of Object.values(relatedRowsById ?? {})) {
      if (!row.alive || row.parent_table !== 'collection' || row.parent_id !== property.relation?.collection_id) continue
      choices.push({ id: row.id, value: row.id, label: richTextToPlainText(row.properties.title) || 'Untitled' })
    }
  } else if (kind === 'choice') {
    for (const option of property?.options ?? []) choices.push({ id: option.id, value: option.value, label: option.value })
  }

  return <>
    {!hideProperty && <select aria-label="Filter property" className={control + ' max-w-40'} value={condition.property}
      onChange={event => {
        const next = properties.find(item => item.id === event.target.value)
        if (next) onChange(defaultFilterCondition(next))
      }}>
      {!property && <option value={condition.property}>Unavailable property</option>}
      {properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>}
    <select aria-label="Filter operator" className={control + ' max-w-40'} value={condition.operator}
      disabled={!property} onChange={event => {
        if (!property) return
        const operator = event.target.value
        const keepValue = known && kind !== 'none' && kind === operand(property, operator) && (current == null || typeof current !== 'object')
        onChange(keepValue ? { ...condition, operator } : initialCondition(property, operator))
      }}>
      {!known && <option value={condition.operator}>{operatorLabels[condition.operator] ?? condition.operator}</option>}
      {allowed.map(id => <option key={id} value={id}>{operatorLabels[id]}</option>)}
    </select>
    {kind === 'unknown' || (current !== null && typeof current === 'object') ? (
      current != null && <span className="max-w-40 truncate text-xs text-[var(--text-muted)]" title={JSON.stringify(current)}>{typeof current === 'object' ? JSON.stringify(current) : String(current)}</span>
    ) : kind === 'relative' || kind === 'choice' ? (
      <select aria-label="Filter value" className={control + ' max-w-44'} value={scalar}
        onChange={event => changeValue(event.target.value)}>
        <option value="" disabled>Choose…</option>
        {scalar && !choices.some(item => item.value === scalar) && <option value={scalar}>{scalar}</option>}
        {choices.map(item => <option key={item.id} value={item.value}>{item.label}</option>)}
      </select>
    ) : kind !== 'none' && (
      <input aria-label="Filter value" className={control + ' w-28 grow'} value={scalar}
        type={kind === 'date' || kind === 'number' ? kind : 'text'}
        step={kind === 'number' ? 'any' : undefined} placeholder="Value"
        onChange={event => changeValue(kind === 'number' && Number.isFinite(event.target.valueAsNumber)
          ? event.target.valueAsNumber : event.target.value)} />
    )}
  </>
}
