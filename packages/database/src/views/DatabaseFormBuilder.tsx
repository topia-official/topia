import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { canUseFormProperty, FORM_QUESTION_TYPES,
  type CollectionRecord, type DatabaseFormQuestion, type DatabaseFormPropertyInput, type DatabaseFormSettings } from '@topia/core/shared'

export const formControl = 'selectable-text w-full rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 py-2 text-[14px] focus-visible:outline-[var(--accent-blue)]'
export const formAction = 'rounded-md px-3 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45'
export const formPrimary = 'rounded-md bg-[var(--accent-blue)] px-4 py-2 text-[13px] font-medium text-white disabled:opacity-45'
const iconButton = 'grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35'

export function DatabaseFormBuilder({ schema, settings, collectionName, onSave, onClose }: {
  schema: CollectionRecord['schema']
  settings: DatabaseFormSettings
  collectionName: string
  onSave: (settings: DatabaseFormSettings, expected: DatabaseFormSettings, additions: DatabaseFormPropertyInput[]) => Promise<void>
  onClose: () => void
}) {
  const [expected] = useState(settings)
  const [draft, setDraft] = useState(settings)
  const [adding, setAdding] = useState('')
  const [additions, setAdditions] = useState<DatabaseFormPropertyInput[]>([])
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const selected = new Set(draft.questions.map(question => question.propertyId))
  const available = Object.values(schema).filter(property => canUseFormProperty(property) && !selected.has(property.id))

  function updateQuestion(index: number, patch: Partial<DatabaseFormQuestion>) {
    setDraft(current => ({ ...current, questions: current.questions.map((question, i) => i === index ? { ...question, ...patch } : question) }))
  }

  function move(index: number, offset: number) {
    setDraft(current => {
      const questions = [...current.questions]
      questions.splice(index + offset, 0, ...questions.splice(index, 1))
      return { ...current, questions }
    })
  }

  function removeQuestion(propertyId: string) {
    setDraft(current => ({ ...current, questions: current.questions.filter(item => item.propertyId !== propertyId) }))
    setAdditions(current => current.filter(property => property.id !== propertyId))
  }

  async function save() {
    if (submitting.current || creating || !draft.questions.length) return
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      await onSave(draft, expected, additions)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return <form data-database-form-builder="" className="space-y-5"
    onSubmit={event => { event.preventDefault(); void save() }}>
    <fieldset className="space-y-4" disabled={busy}>
      <label className="grid gap-1.5 text-sm font-medium">
        Form title
        <input className={formControl} value={draft.title ?? ''} placeholder={collectionName}
          onChange={event => setDraft({ ...draft, title: event.target.value })} />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Form description
        <textarea className={formControl} rows={2} value={draft.description ?? ''}
          onChange={event => setDraft({ ...draft, description: event.target.value })} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">
          Submit button
          <input className={formControl} value={draft.submitLabel ?? ''} placeholder="Submit"
            onChange={event => setDraft({ ...draft, submitLabel: event.target.value })} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Confirmation message
          <input className={formControl} value={draft.confirmation ?? ''} placeholder="Response saved"
            onChange={event => setDraft({ ...draft, confirmation: event.target.value })} />
        </label>
      </div>
    </fieldset>

    <div className="space-y-3">
      {draft.questions.map((question, index) => {
        const name = schema[question.propertyId]?.name ?? additions.find(property => property.id === question.propertyId)?.name ?? 'Unavailable property'
        return <fieldset key={question.propertyId} data-form-question-editor={question.propertyId} disabled={busy}
          className="space-y-2 rounded-lg border border-[var(--border-subtle)] p-3">
          <div className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
            <button type="button" aria-label={'Move question up: ' + name} className={iconButton}
              disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={15} aria-hidden /></button>
            <button type="button" aria-label={'Move question down: ' + name} className={iconButton}
              disabled={index === draft.questions.length - 1} onClick={() => move(index, 1)}><ArrowDown size={15} aria-hidden /></button>
            <button type="button" aria-label={'Remove question: ' + name} className={iconButton}
              onClick={() => removeQuestion(question.propertyId)}>
              <Trash2 size={15} aria-hidden />
            </button>
          </div>
          <input aria-label={'Question label: ' + name} className={formControl} placeholder={name} value={question.label ?? ''}
            onChange={event => updateQuestion(index, { label: event.target.value })} />
          <input aria-label={'Question description: ' + name} className={formControl} placeholder="Question description" value={question.description ?? ''}
            onChange={event => updateQuestion(index, { description: event.target.value })} />
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" aria-label={'Required: ' + name} checked={Boolean(question.required)}
              onChange={event => updateQuestion(index, { required: event.target.checked })}
              className="accent-[var(--accent-blue)]" />Required
          </label>
        </fieldset>
      })}
      {available.length > 0 && <div className="flex items-center gap-2">
        <select aria-label="Property to add" className={formControl} value={adding}
          onChange={event => setAdding(event.target.value)}>
          <option value="">Choose a property</option>
          {available.map(property => <option key={property.id} value={property.id}>{property.name}</option>)}
        </select>
        <button type="button" className={formAction + ' flex shrink-0 items-center gap-1.5'} disabled={busy || !available.some(property => property.id === adding)}
          onClick={() => {
            setDraft(current => ({ ...current, questions: [...current.questions, { propertyId: adding }] }))
            setAdding('')
          }}><Plus size={15} aria-hidden /> Add question</button>
      </div>}
      {creating ? <NewFormQuestion disabled={busy} onCancel={() => setCreating(false)} onAdd={property => {
        setAdditions(current => [...current, property])
        setDraft(current => ({ ...current, questions: [...current.questions, { propertyId: property.id }] }))
        setCreating(false)
      }} /> : <button type="button" className={formAction + ' flex items-center gap-1.5'} disabled={busy} onClick={() => setCreating(true)}>
        <Plus size={15} aria-hidden /> New question and property
      </button>}
    </div>
    {error && <p role="alert" className="text-sm text-[var(--accent-red)]">{error}</p>}
    <div className="flex justify-end gap-2">
      <button type="button" disabled={busy} className={formAction} onClick={onClose}>Cancel</button>
      <button type="submit" className={formPrimary} disabled={busy || creating || !draft.questions.length}>Save form</button>
    </div>
  </form>
}

const typeNames = {
  text: 'Text', number: 'Number', select: 'Select', multi_select: 'Multi-select',
  date: 'Date', checkbox: 'Checkbox', url: 'URL', email: 'Email', phone_number: 'Phone', files: 'Files & media'
}

function NewFormQuestion({ disabled, onCancel, onAdd }: {
  disabled: boolean
  onCancel: () => void
  onAdd: (property: DatabaseFormPropertyInput) => void
}) {
  const [name, setName] = useState('')
  const [type, setType] = useState<DatabaseFormPropertyInput['type']>('text')
  const [choices, setChoices] = useState('')
  const hasChoices = type === 'select' || type === 'multi_select'
  const options = [...new Set(choices.split('\n').map(option => option.trim()).filter(Boolean))]
  const complete = Boolean(name.trim()) && (!hasChoices || options.length > 0)
  function add() {
    if (complete) onAdd({ id: crypto.randomUUID(), name: name.trim(), type, ...(hasChoices ? { options } : {}) })
  }
  return <fieldset disabled={disabled} className="space-y-2 rounded-lg border border-[var(--border-subtle)] p-3">
    <div className="grid gap-2 sm:grid-cols-[1fr_150px]">
      <input autoFocus aria-label="New question name" placeholder="Question name" className={formControl}
        value={name} onChange={event => setName(event.target.value)} onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          add()
        }} />
      <select aria-label="New question type" className={formControl} value={type} onChange={event => {
        const selected = FORM_QUESTION_TYPES.find(item => item === event.target.value)
        if (selected) setType(selected)
      }}>
        {FORM_QUESTION_TYPES.map(item => <option key={item} value={item}>{typeNames[item]}</option>)}
      </select>
    </div>
    {hasChoices && <textarea aria-label="New question choices" placeholder="One choice per line" rows={3} className={formControl}
      value={choices} onChange={event => setChoices(event.target.value)} />}
    <div className="flex justify-end gap-2">
      <button type="button" className={formAction} onClick={onCancel}>Cancel question</button>
      <button type="button" className={formPrimary} disabled={!complete} onClick={add}>Add new question</button>
    </div>
  </fieldset>
}
