import { useRef, useState, useId } from 'react'
import { Check, ClipboardList, Paperclip, Pencil, Table2, X } from 'lucide-react'
import {
  missingFormAnswer, readDatabaseForm, richTextToPlainText,
  type BlockRecord, type CollectionRecord, type CollectionViewRecord, type DatabaseFormPropertyInput, type DatabaseFormSettings, type PropertySchema
} from '@topia/core/shared'
import { DatabaseFormBuilder, formAction, formControl, formPrimary } from './DatabaseFormBuilder.js'
import type { DatabaseAttachmentDraft } from '../types.js'

interface Props {
  collection: CollectionRecord
  view: CollectionViewRecord
  relatedRowsById?: Record<string, BlockRecord>
  onSave: (settings: DatabaseFormSettings, expected: DatabaseFormSettings, additions: DatabaseFormPropertyInput[]) => Promise<void>
  onSubmit: (answers: Record<string, unknown>, expected: DatabaseFormSettings, attachments: Record<string, DatabaseAttachmentDraft[]>) => Promise<BlockRecord>
  onOpenRow: (rowId: string) => void
  onViewResponses?: () => void
}

export function DatabaseFormView({ collection, view, relatedRowsById, onSave, onSubmit, onOpenRow, onViewResponses }: Props) {
  const settings = readDatabaseForm(collection.schema, view.format.database_form)
  const title = settings.title || collection.name || 'Untitled form'
  const [editing, setEditing] = useState(false)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [attachments, setAttachments] = useState<Record<string, DatabaseAttachmentDraft[]>>({})
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState<string>()
  const pending = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const help = useId()

  function returnToForm() {
    setEditing(false)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }

  async function submit() {
    if (pending.current || !settings.questions.length) return
    setAttempted(true)
    setError('')
    const answer = (id: string) => collection.schema[id].type === 'files' ? attachments[id] : answers[id]
    const first = settings.questions.find(question => question.required &&
      missingFormAnswer(collection.schema[question.propertyId], answer(question.propertyId)))
    if (first) {
      const field = form.current?.querySelector('[data-form-question="' + CSS.escape(first.propertyId) + '"]')
      field?.querySelector<HTMLElement>('input,textarea,select,button')?.focus()
      return
    }

    const values = Object.fromEntries(settings.questions.flatMap(({ propertyId }) =>
      Object.hasOwn(answers, propertyId) ? [[propertyId, answers[propertyId]]] : []))
    const files = Object.fromEntries(settings.questions.flatMap(({ propertyId }) =>
      collection.schema[propertyId].type === 'files' && Object.hasOwn(attachments, propertyId)
        ? [[propertyId, attachments[propertyId]]] : []))
    pending.current = true
    setBusy(true)
    try {
      const row = await onSubmit(values, settings, files)
      setAnswers({})
      setAttachments({})
      setAttempted(false)
      setSubmitted(row.id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  return <section data-database-form="" className="mx-auto max-w-[640px] px-2 pb-10 pt-6">
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <ClipboardList size={21} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
        <h2 className="break-words text-[23px] font-semibold tracking-tight">{editing ? 'Edit form' : title}</h2>
      </div>
      {!editing && <div className="flex shrink-0 items-center gap-1">
        {onViewResponses && <button type="button" className={formAction + ' flex items-center gap-1.5'}
          onClick={onViewResponses}><Table2 size={14} aria-hidden /> Responses</button>}
        <button ref={trigger} type="button" className={formAction + ' flex items-center gap-1.5'} disabled={busy}
          onClick={() => { setSubmitted(undefined); setError(''); setEditing(true) }}>
          <Pencil size={14} aria-hidden /> Edit form
        </button>
      </div>}
    </div>
    {editing ? <DatabaseFormBuilder schema={collection.schema} settings={settings} collectionName={collection.name}
      onSave={onSave} onClose={returnToForm} /> : submitted ? (
      <div role="status" className="rounded-lg border border-[var(--border-subtle)] p-5">
        <div className="flex items-center gap-2 font-medium"><Check size={17} aria-hidden />{settings.confirmation || 'Response saved'}</div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={formAction} onClick={() => onOpenRow(submitted)}>Open record</button>
          <button type="button" className={formPrimary} onClick={() => setSubmitted(undefined)}>Submit another response</button>
        </div>
      </div>
    ) : <form ref={form} data-database-form-response="" onSubmit={event => { event.preventDefault(); void submit() }} className="space-y-5">
      {settings.description && <p className="whitespace-pre-wrap text-sm text-[var(--text-secondary)]">{settings.description}</p>}
      {settings.questions.map((question, index) => {
        const property = collection.schema[question.propertyId]
        const label = question.label || property.name
        const value = property.type === 'files' ? attachments[property.id] : answers[property.id]
        const invalid = Boolean(attempted && question.required && missingFormAnswer(property, value))
        const hint = question.description ? help + '-' + index : undefined
        return <fieldset key={property.id} data-form-question={property.id} disabled={busy} aria-invalid={invalid || undefined}
          className="min-w-0 space-y-1.5">
          <legend className="mb-1 text-[14px] font-medium">{label}{question.required &&
            <span className="ml-1 text-[var(--accent-red)]" aria-label="required">*</span>}</legend>
          {hint && <p id={hint} className="whitespace-pre-wrap text-xs text-[var(--text-secondary)]">{question.description}</p>}
          {property.type === 'files' ? <FormFileAnswer label={label} hint={hint} invalid={invalid}
            attachments={attachments[property.id] ?? []}
            onChange={next => { setAttachments(current => ({ ...current, [property.id]: next })); setError('') }} /> :
          <FormAnswer property={property} label={label} hint={hint} value={value} relatedRowsById={relatedRowsById}
            required={Boolean(question.required)} invalid={invalid} onChange={next => {
              setAnswers(current => ({ ...current, [property.id]: next }))
              setError('')
            }} />}
          {invalid && <p className="text-xs text-[var(--accent-red)]">This question is required.</p>}
        </fieldset>
      })}
      {error && <p role="alert" className="text-sm text-[var(--accent-red)]">{error}</p>}
      {!settings.questions.length && <p role="status" className="text-sm text-[var(--text-secondary)]">Add a question in the form editor to accept responses.</p>}
      <button type="submit" className={formPrimary} disabled={busy || !settings.questions.length}>{settings.submitLabel || 'Submit'}</button>
    </form>}
  </section>
}

function FormFileAnswer({ label, hint, invalid, attachments, onChange }: {
  label: string; hint?: string; invalid: boolean; attachments: DatabaseAttachmentDraft[];
  onChange: (next: DatabaseAttachmentDraft[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  function add(files: FileList | null) {
    if (files?.length) onChange([...attachments, ...Array.from(files, file => ({ file }))])
  }
  return <div data-files-drop-target="" className={'space-y-1.5 rounded-md border border-dashed px-2 py-2 ' +
    (dragging || invalid ? 'border-[var(--accent-blue)]' : 'border-[var(--border-strong)]')}
    onPaste={event => {
      if (!event.clipboardData.files.length) return
      event.preventDefault()
      event.stopPropagation()
      if (!input.current?.matches(':disabled')) add(event.clipboardData.files)
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      setDragging(true)
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
    }}
    onDrop={event => {
      if (!event.dataTransfer.files.length) return
      event.preventDefault()
      event.stopPropagation()
      setDragging(false)
      if (!input.current?.matches(':disabled')) add(event.dataTransfer.files)
    }}>
    <button type="button" aria-label={label} aria-describedby={hint} aria-invalid={invalid || undefined}
      onClick={() => input.current?.click()} className={formAction + ' flex items-center gap-1.5'}>
      <Paperclip size={14} aria-hidden /> Choose files
    </button>
    <input ref={input} hidden type="file" multiple aria-label={'Upload ' + label} onChange={event => {
      add(event.currentTarget.files)
      event.currentTarget.value = ''
    }} />
    {attachments.flatMap((item, index) => 'file' in item ? [
      <div key={index} className="flex items-center gap-1 px-2 text-sm">
        <span className="min-w-0 flex-1 truncate">{item.file.name}</span>
        <button type="button" aria-label={'Remove ' + item.file.name} className={formAction}
          onClick={() => onChange(attachments.filter((_, position) => position !== index))}><X size={13} aria-hidden /></button>
      </div>
    ] : [])}
  </div>
}

function FormAnswer({ property, label, hint, value, required, invalid, relatedRowsById, onChange }: {
  property: PropertySchema
  label: string
  hint?: string
  value: unknown
  required: boolean
  invalid: boolean
  relatedRowsById?: Record<string, BlockRecord>
  onChange: (value: unknown) => void
}) {
  const [search, setSearch] = useState('')
  const [range, setRange] = useState(Boolean(value && typeof value === 'object' && 'end' in value))
  const attributes = { 'aria-label': label, 'aria-describedby': hint, 'aria-required': required || undefined, 'aria-invalid': invalid || undefined }
  const field = formControl + (invalid ? ' border-[var(--accent-red)]' : '')
  const text = typeof value === 'string' ? value : ''

  switch (property.type) {
    case 'checkbox':
      return <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
        <input type="checkbox" {...attributes} checked={value === true} onChange={event => onChange(event.target.checked)}
          className="size-4 accent-[var(--accent-blue)]" /> Check to confirm
      </label>
    case 'select':
    case 'status':
      return <select {...attributes} className={field} value={text} onChange={event => onChange(event.target.value)}>
        <option value="">Choose an option</option>
        {property.options?.map(option => <option key={option.id} value={option.value}>{option.value}</option>)}
      </select>
    case 'multi_select':
    case 'relation': {
      const relation = property.type === 'relation'
      const selected: string[] = Array.isArray(value) ? value : []
      const options = relation ? Object.values(relatedRowsById ?? {}).filter(row =>
        row.alive && row.parent_table === 'collection' && row.parent_id === property.relation?.collection_id)
        .map(row => ({ id: row.id, value: row.id, label: richTextToPlainText(row.properties.title) || 'Untitled' })) :
        (property.options ?? []).map(option => ({ ...option, label: option.value }))
      const query = search.trim().toLocaleLowerCase()
      const filtered = query ? options.filter(option => option.label.toLocaleLowerCase().includes(query) || selected.includes(option.value)) : options
      return <div role="group" {...attributes} className="space-y-1.5">
        {(relation || options.length > 12) && <input className={field} value={search} onChange={event => setSearch(event.target.value)}
          aria-label={'Search options for ' + label} placeholder="Search options…" />}
        <div className="max-h-40 overflow-auto rounded-md border border-[var(--border-subtle)] p-1.5">
          {filtered.map(option => <label key={option.id} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-[var(--bg-hover)]">
            <input type="checkbox" className="accent-[var(--accent-blue)]" checked={selected.includes(option.value)}
              onChange={event => onChange(event.target.checked ? [...selected, option.value] : selected.filter(item => item !== option.value))} />
            {option.label}
          </label>)}
          {!filtered.length && <span className="px-1.5 text-xs text-[var(--text-secondary)]">{options.length ? 'No matching options' : 'No options available'}</span>}
        </div>
      </div>
    }
    case 'date': {
      const start = value && typeof value === 'object' && 'start' in value ? String(value.start) : ''
      const end = value && typeof value === 'object' && 'end' in value ? String(value.end) : ''
      return <div className="space-y-1.5">
        <div className="grid gap-2 sm:grid-cols-2">
          <input type="date" {...attributes} className={field} value={start}
            onChange={event => onChange(event.target.value ? { start: event.target.value, ...(end ? { end } : {}) } : null)} />
          {range && <input type="date" className={field} aria-label={label + ' end date'} disabled={!start} min={start} value={end}
            onChange={event => onChange(event.target.value ? { start, end: event.target.value } : { start })} />}
        </div>
        <button type="button" className="rounded px-1.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
          onClick={() => { if (range && start) onChange({ start }); setRange(!range) }}>
          {range ? 'Remove end date' : 'Add end date'}
        </button>
      </div>
    }
    case 'text':
      return <textarea {...attributes} className={field} rows={3} value={text} onChange={event => onChange(event.target.value)} />
    default:
      return <input {...attributes} className={field} value={text} step={property.type === 'number' ? 'any' : undefined}
        type={property.type === 'number' || property.type === 'email' || property.type === 'url'
          ? property.type : property.type === 'phone_number' ? 'tel' : 'text'}
        onChange={event => onChange(event.target.value)} />
  }
}
