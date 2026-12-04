import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { canUseOptionColors, SIMPLE_TABLE_COLORS, type BlockRecord, type DatabaseColorRule, type PropertySchema } from '@topia/core/shared'
import { defaultFilterCondition, FilterRuleEditor, isCompleteFilterCondition } from './FilterRuleEditor.js'

export interface ConditionalColorSettingsProps {
  isTable: boolean
  rules: DatabaseColorRule[]
  properties: PropertySchema[]
  relatedRowsById?: Record<string, BlockRecord>
  onSave: (draft: DatabaseColorRule[], expected: DatabaseColorRule[]) => Promise<void>
  onClose: () => void
}

const field = 'h-7 min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 text-xs focus-visible:outline-[var(--accent-blue)]'
const iconButton = 'grid size-6 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-30'

function defaultRule(property: PropertySchema, id: string, target: DatabaseColorRule['target'] = 'record'): DatabaseColorRule {
  return canUseOptionColors(property) ? { id, target, property: property.id, mode: 'option' }
    : { id, target, ...defaultFilterCondition(property), mode: 'fixed', color: 'blue' }
}

export function ConditionalColorSettings({ isTable, rules, properties, relatedRowsById, onSave, onClose }: ConditionalColorSettingsProps) {
  const [original] = useState(rules)
  const [draft, setDraft] = useState(rules)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const defaultProperty = properties.find(canUseOptionColors) ?? properties[0]
  const invalid = draft.some(rule => rule.mode === 'fixed' && !isCompleteFilterCondition(rule, properties))

  function change(next: DatabaseColorRule) {
    setDraft(current => current.map(rule => rule.id === next.id ? next : rule))
  }
  function move(index: number, offset: number) {
    setDraft(current => {
      const next = [...current]
      next.splice(index + offset, 0, ...next.splice(index, 1))
      return next
    })
  }
  async function save() {
    if (invalid || pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await onSave(draft, original)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <form data-conditional-color-editor="" onSubmit={event => { event.preventDefault(); void save() }} className="space-y-3 p-2">
    {draft.map((rule, index) => {
      const property = properties.find(item => item.id === rule.property)
      const optionMode = property && canUseOptionColors(property)
      return <fieldset key={rule.id} disabled={busy} data-color-rule={rule.id}
        className="space-y-2 rounded-md border border-[var(--border-subtle)] p-2">
        <div className="flex items-center gap-1.5">
          <select aria-label="Color property" value={rule.property} className={field + ' grow'} onChange={event => {
            const next = properties.find(item => item.id === event.currentTarget.value)
            if (next) change(defaultRule(next, rule.id, rule.target))
          }}>
            {!property && <option value={rule.property}>Unavailable property</option>}
            {properties.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <button type="button" className={iconButton} disabled={index === 0} aria-label="Move color rule up" onClick={() => move(index, -1)}>
            <ArrowUp size={14} aria-hidden />
          </button>
          <button type="button" className={iconButton} disabled={index === draft.length - 1} aria-label="Move color rule down" onClick={() => move(index, 1)}>
            <ArrowDown size={14} aria-hidden />
          </button>
          <button type="button" className={iconButton} aria-label="Remove color rule" onClick={() => setDraft(current => current.filter(item => item.id !== rule.id))}>
            <Trash2 size={14} aria-hidden />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {optionMode && <select aria-label="Color mode" className={field} value={rule.mode} onChange={event => {
            const { id, target } = rule
            change(event.target.value === 'option' ? { id, target, property: property.id, mode: 'option' } :
              { id, target, ...defaultFilterCondition(property), mode: 'fixed', color: 'blue' })
          }}>
            <option value="option">Match option colors</option>
            <option value="fixed">Set a condition</option>
          </select>}
          {rule.mode === 'fixed' && <>
            <FilterRuleEditor hideProperty condition={rule} properties={properties} relatedRowsById={relatedRowsById}
              onChange={condition => change({ ...condition, id: rule.id, target: rule.target, mode: 'fixed', color: rule.color })} />
            <label className="flex items-center gap-1">
              <span className="size-3.5 rounded-full border border-[var(--border-subtle)]" data-conditional-color={rule.color} aria-hidden />
              <select className={field} aria-label="Background color" value={rule.color} onChange={event => {
                const color = SIMPLE_TABLE_COLORS.find(item => item === event.currentTarget.value)
                if (color) change({ ...rule, color })
              }}>
                {SIMPLE_TABLE_COLORS.map(color => <option key={color} value={color}>{color[0].toUpperCase() + color.slice(1)}</option>)}
              </select>
            </label>
          </>}
          {(isTable || rule.target === 'property') && <select aria-label="Apply color to" className={field} value={rule.target}
            onChange={event => change({ ...rule, target: event.target.value === 'property' ? 'property' : 'record' })}>
            <option value="record">{isTable ? 'Entire row' : 'Entire record'}</option>
            <option value="property" disabled={!isTable}>{isTable ? 'This property' : 'Table views only'}</option>
          </select>}
        </div>
      </fieldset>
    })}
    {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
    <div className="flex items-center justify-between gap-2">
      <button type="button" disabled={busy || !defaultProperty}
        onClick={() => { if (defaultProperty) setDraft(current => [...current, defaultRule(defaultProperty, crypto.randomUUID())]) }}
        className="flex items-center gap-1.5 rounded px-2 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-40">
        <Plus size={15} aria-hidden /> New color rule
      </button>
      <button type="submit" disabled={busy || invalid || JSON.stringify(draft) === JSON.stringify(original)}
        className="rounded bg-[var(--accent-blue)] px-2.5 py-1.5 text-white disabled:opacity-45">Save rules</button>
    </div>
  </form>
}
