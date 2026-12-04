import type { ReactNode } from 'react'
import { richTextToPlainText, type BlockRecord, type FilterCondition, type FilterGroup, type PropertySchema } from '@topia/core/shared'
import { operatorLabels, relativeDays } from './FilterRuleEditor.js'

interface Props {
  filter: FilterGroup | null | undefined
  properties: PropertySchema[]
  relatedRowsById?: Record<string, BlockRecord>
  activePath?: number[]
  onEdit: (path: number[], trigger: HTMLButtonElement) => void
}

const comparisons: Record<string, string> = { gt: '>', gte: '≥', lt: '<', lte: '≤' }

function valueLabel(value: unknown, property: PropertySchema | undefined, rows: Props['relatedRowsById']): string {
  if (typeof value === 'string') {
    if (property?.type === 'relation' && rows && Object.hasOwn(rows, value)) {
      return richTextToPlainText(rows[value].properties.title) || 'Untitled'
    }
    if (property?.options) {
      // Current filters store labels. An imported filter may carry an option ID.
      const choice = property.options.find(option => option.value === value) ?? property.options.find(option => option.id === value)
      if (choice) return choice.value
    }
    return value || '“”'
  }
  if (value === undefined) return ''
  if (value === null) return 'null'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function ruleLabel(rule: FilterCondition, property: PropertySchema | undefined, rows: Props['relatedRowsById']): string {
  const name = property?.name || rule.property || 'Unavailable property'
  const op = rule.operator
  if (op === 'date_relative' && typeof rule.value === 'string' && Object.hasOwn(relativeDays, rule.value)) {
    return name + ' · ' + relativeDays[rule.value]
  }
  const operator = Object.hasOwn(comparisons, op) ? comparisons[op]
    : Object.hasOwn(operatorLabels, op) ? operatorLabels[op].toLowerCase() : op
  const unary = op === 'checked' || op === 'unchecked' || op === 'is_empty' || op === 'is_not_empty'
  return [name, operator, unary ? '' : valueLabel(rule.value, property, rows)].filter(Boolean).join(' ')
}

function hasRule(group: FilterGroup): boolean {
  return group.filters.some(item => !('filters' in item) || hasRule(item))
}

export function FilterSummary({ filter, properties, relatedRowsById, activePath, onEdit }: Props) {
  if (!filter || !hasRule(filter)) return null
  const schema = new Map(properties.map(property => [property.id, property]))

  // Bind punctuation and each junction to its neighboring chip so line breaks
  // in a narrow drawer never leave a dangling OR or an isolated parenthesis.
  function render(item: FilterGroup | FilterCondition, path: number[], junction: string, open: string, close: string): ReactNode {
    const isGroup = 'filters' in item
    if (isGroup && item.filters.length) {
      return item.filters.map((child, index) => render(child, [...path, index],
        index === 0 ? junction : item.operator.toUpperCase(),
        index === 0 ? open + '(' : '', index === item.filters.length - 1 ? ')' + close : ''))
    }

    const key = path.join('.')
    const label = isGroup ? 'All rows' : ruleLabel(item, schema.get(item.property), relatedRowsById)
    return <span key={key} className="inline-flex min-w-0 max-w-full items-baseline gap-1">
      {junction && <span className="shrink-0 text-[10px] font-medium text-[var(--text-muted)]">{junction}</span>}
      {open && <span>{open}</span>}
      {isGroup ? <span>{label}</span> :
        <button type="button" data-filter-chip={key} title={label} aria-haspopup="dialog" aria-expanded={activePath?.join('.') === key}
          onClick={event => onEdit(path, event.currentTarget)}
          className="min-w-0 truncate rounded-full border border-[var(--border-subtle)] px-2 py-0.5 text-[var(--text-secondary)] aria-expanded:border-[var(--accent-blue)] aria-expanded:text-[var(--accent-blue)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-blue)]">
          {label}
        </button>}
      {close && <span>{close}</span>}
    </span>
  }

  return <div role="group" aria-label="Active filters" className="flex min-w-0 max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 py-1.5 text-xs leading-5 text-[var(--text-muted)]">
    {filter.filters.map((item, index) => render(item, [index], index ? filter.operator.toUpperCase() : '', '', ''))}
  </div>
}
