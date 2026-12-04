import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import {
  canWriteWithDatabaseButton, richTextToPlainText,
  type CollectionRecord, type DatabaseButtonAction, type DatabaseButtonAssignment, type DatabaseButtonConfig, type PropertySchema
} from '@topia/core/shared'

const field = 'min-w-0 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1 outline-none focus:border-[var(--accent-blue)]'
const control = 'rounded px-2 py-1 hover:bg-[var(--bg-hover)] disabled:opacity-40'

export function DatabaseButtonEditor({ property, collection, available, onSave, onClose }: {
  property: PropertySchema
  collection: CollectionRecord
  available: CollectionRecord[]
  onSave: (config: DatabaseButtonConfig, expected?: DatabaseButtonConfig) => Promise<void>
  onClose: () => void
}) {
  const [expected] = useState(property.button)
  const [label, setLabel] = useState(expected?.label ?? property.name)
  const [confirmation, setConfirmation] = useState(expected?.confirmation ?? '')
  const [actions, setActions] = useState(expected?.actions ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const destinations = [collection, ...available.filter(item => item.id !== collection.id)]

  function update(index: number, action: DatabaseButtonAction) {
    setActions(current => current.map((item, i) => i === index ? action : item))
  }

  function move(index: number, offset: number) {
    setActions(current => {
      const next = [...current]
      next.splice(index + offset, 0, ...next.splice(index, 1))
      return next
    })
  }

  async function save() {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await onSave({ label, confirmation, actions }, expected)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <form className="space-y-3 p-2" onSubmit={event => { event.preventDefault(); void save() }}>
    <label className="grid gap-1">
      Button label
      <input className={field} value={label} required maxLength={120} onChange={event => setLabel(event.target.value)} />
    </label>
    <label className="grid gap-1">
      Confirmation message
      <input className={field} value={confirmation} maxLength={500} placeholder="Optional" onChange={event => setConfirmation(event.target.value)} />
    </label>
    {actions.map((action, index) => {
      const target = action.type === 'edit' ? collection : destinations.find(item => item.id === action.collectionId)
      const fields = Object.values(target?.schema ?? {}).filter(canWriteWithDatabaseButton)
      return <fieldset key={index} className="space-y-2 rounded-md border border-[var(--border-subtle)] p-2" disabled={busy}>
        <legend className="px-1 font-medium">{action.type === 'edit' ? 'Update this record' : 'Create a record'}</legend>
        <div className="flex justify-end gap-1">
          <button type="button" className={control} disabled={index === 0} aria-label={`Move action ${index + 1} up`} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
          <button type="button" className={control} disabled={index === actions.length - 1} aria-label={`Move action ${index + 1} down`} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
          <button type="button" className={control} aria-label={`Remove action ${index + 1}`} onClick={() => setActions(current => current.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
        </div>
        {action.type === 'create' && <>
          <label className="grid gap-1">Destination database
            <select className={field} value={action.collectionId} required
              onChange={event => update(index, { ...action, collectionId: event.target.value, values: [] })}>
              <option value="">Choose a database</option>
              {action.collectionId && !target && <option value={action.collectionId} disabled>Database unavailable</option>}
              {destinations.map(item => <option key={item.id} value={item.id}>{item.name || 'Untitled database'}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={Boolean(action.open)} onChange={event => update(index, { ...action, open: event.target.checked })} />
            Open the new record
          </label>
        </>}
        {action.values.map((assignment, valueIndex) => {
          const selected = fields.find(item => item.id === assignment.propertyId)
          const availableFields = fields.filter(item => item.id === assignment.propertyId || !action.values.some(value => value.propertyId === item.id))
          function changeValue(next: DatabaseButtonAssignment) {
            update(index, { ...action, values: action.values.map((item, i) => i === valueIndex ? next : item) })
          }
          return <div key={valueIndex} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-1.5">
            <select aria-label="Property to set" className={field} value={assignment.propertyId} required
              onChange={event => changeValue({ propertyId: event.target.value, mode: 'value', value: null })}>
              {!selected && <option value={assignment.propertyId} disabled>{assignment.propertyId ? 'Property unavailable' : 'Choose a property'}</option>}
              {availableFields.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            {selected ? <AssignmentValue key={selected.id} property={selected} assignment={assignment} onChange={changeValue} /> : <span />}
            <button type="button" className={control} aria-label="Remove property assignment"
              onClick={() => update(index, { ...action, values: action.values.filter((_, i) => i !== valueIndex) })}><Trash2 size={14} /></button>
          </div>
        })}
        {target && action.values.length < 50 && fields.some(item => !action.values.some(value => value.propertyId === item.id)) &&
          !action.values.some(value => !value.propertyId) &&
          <button type="button" className={control} onClick={() => update(index, { ...action, values: [...action.values, { propertyId: '', mode: 'value', value: null }] })}>
            <Plus size={13} className="mr-1 inline" />Add property
          </button>}
      </fieldset>
    })}
    <div className="flex flex-wrap gap-1">
      <button type="button" className={control} disabled={busy || actions.length >= 20}
        onClick={() => setActions(current => [...current, { type: 'edit', values: [] }])}><Plus size={13} className="mr-1 inline" />Update this record</button>
      <button type="button" className={control} disabled={busy || actions.length >= 20}
        onClick={() => setActions(current => [...current, { type: 'create', collectionId: '', values: [] }])}><Plus size={13} className="mr-1 inline" />Create a record</button>
    </div>
    {error && <div role="alert" className="break-words text-[var(--accent-red)]">{error}</div>}
    <div className="flex justify-end gap-1 border-t border-[var(--border-subtle)] pt-2">
      <button type="button" className={control} onClick={onClose}>Cancel</button>
      <button type="submit" disabled={busy || !actions.length}
        className="rounded bg-[var(--accent-blue)] px-3 py-1 font-medium text-white disabled:opacity-50">Save button</button>
    </div>
  </form>
}

function AssignmentValue({ property, assignment, onChange }: {
  property: PropertySchema
  assignment: DatabaseButtonAssignment
  onChange: (assignment: DatabaseButtonAssignment) => void
}) {
  const today = assignment.mode === 'today'
  const value = assignment.mode === 'value' ? assignment.value : null
  const update = (next: unknown) => onChange({ propertyId: property.id, mode: 'value', value: next })
  const label = property.name + ' value'
  const inputValue = typeof value === 'string' || typeof value === 'number' ? String(value) : ''
  switch (property.type) {
    case 'checkbox':
      return <label className="flex gap-1.5 py-1">
        <input aria-label={label} type="checkbox" checked={value === true} onChange={event => update(event.target.checked)} />
        Checked
      </label>
    case 'select':
    case 'status':
      return <select aria-label={label} className={field} value={inputValue} onChange={event => update(event.target.value || null)}>
        <option value="">Empty</option>
        {inputValue && !property.options?.some(option => option.value === inputValue) && <option value={inputValue} disabled>{inputValue} (unavailable)</option>}
        {property.options?.map(option => <option key={option.id} value={option.value}>{option.value}</option>)}
      </select>
    case 'multi_select': {
      const selected: string[] = Array.isArray(value) ? value : []
      const choices = Array.from(new Set([...(property.options ?? []).map(option => option.value), ...selected]))
      return <div role="group" aria-label={label} className="max-h-24 space-y-1 overflow-auto">
        {!choices.length && <span className="text-[var(--text-secondary)]">No options</span>}
        {choices.map(option => <label key={option} className="flex items-start gap-1.5">
          <input type="checkbox" checked={selected.includes(option)}
            onChange={event => update(event.target.checked ? [...selected, option] : selected.filter(item => item !== option))} />
          <span className="break-all">{option}</span>
        </label>)}
      </div>
    }
    case 'date': {
      const start = value && typeof value === 'object' && 'start' in value ? String(value.start).slice(0, 10) : inputValue
      return <div className="grid min-w-0 gap-1">
        <input type="date" aria-label={label} className={field} value={start} disabled={today}
          onChange={event => update(event.target.value || null)} />
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={today} onChange={event => event.target.checked
            ? onChange({ propertyId: property.id, mode: 'today' })
            : update(null)} />Use today
        </label>
      </div>
    }
    default:
      return <input aria-label={label} className={field} type={property.type === 'number' ? 'number' : 'text'} step="any"
        value={property.type === 'title' && Array.isArray(value) ? richTextToPlainText(value) : inputValue}
        onChange={event => update(event.target.value)} />
  }
}
