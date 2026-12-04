import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, Copy, CornerUpRight, Ellipsis, Trash2, X } from 'lucide-react'
import { richTextToPlainText, type BlockRecord, type CollectionRecord, type PropertySchema } from '@topia/core/shared'
import { PropertyCell } from '../components/PropertyCell.js'
import { PropertyPopover } from '../components/PropertyPicker.js'

interface Props {
  collection: CollectionRecord
  rows: BlockRecord[]
  relatedRowsById?: Record<string, BlockRecord>
  onClear: () => void
  onApply: (propertyId: string, value: unknown) => Promise<void>
  onDuplicate: () => Promise<void>
  onMove: (anchor: HTMLButtonElement) => void
  onDelete: () => Promise<void>
}

const scalarTypes = new Set(['title', 'text', 'url', 'email', 'phone_number', 'number'])
const editableTypes = new Set([...scalarTypes, 'checkbox', 'date', 'select', 'status', 'multi_select', 'relation'])
const buttonClass = 'inline-flex h-7 shrink-0 items-center gap-1 rounded px-2 text-[13px] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)] disabled:opacity-40'
const inputClass = 'selectable-text w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[13px]'

function emptyValue(property: PropertySchema): unknown {
  if (property.type === 'checkbox') return false
  if (property.type === 'relation' || property.type === 'multi_select') return []
  if (property.type === 'title' || property.type === 'text') return ''
  return null
}

function rowValue(row: BlockRecord, property: PropertySchema) {
  if (property.type === 'title') return richTextToPlainText(row.properties.title)
  const raw = row.properties[property.id]
  return raw == null || raw === '' ? emptyValue(property) : raw
}

function valueKey(value: unknown) {
  // The order of chosen tags or relation targets doesn't make the selection mixed.
  return JSON.stringify(Array.isArray(value) ? [...value].sort() : value)
}

interface EditorProps extends Pick<Props, 'rows' | 'collection' | 'relatedRowsById'> {
  property: PropertySchema
  pending: boolean
  apply: (value: unknown) => void
}

function BulkValueEditor({ rows, collection, property, relatedRowsById, pending, apply }: EditorProps) {
  const first = rowValue(rows[0], property)
  const firstKey = valueKey(first)
  const mixed = rows.some(row => valueKey(rowValue(row, property)) !== firstKey)
  // A wrapper distinguishes an explicit null/false/empty draft from an untouched editor.
  const [draft, setDraft] = useState<{ value: unknown }>()
  const value = draft ? draft.value : mixed ? emptyValue(property) : first
  const stage = (next: unknown) => setDraft({value: next})
  const numeric = property.type === 'number'
  const scalar = scalarTypes.has(property.type)
  const normalized = numeric && value != null ? (String(value).trim() ? Number(value) : null) : value
  const valid = !numeric || normalized === null || Number.isFinite(normalized)
  const changed = draft !== undefined && valid && (mixed || valueKey(normalized) !== firstKey)
  const checkbox = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    if (checkbox.current) checkbox.current.indeterminate = mixed && !draft
  }, [mixed, draft])

  const textProps = {
    'aria-label': property.name,
    className: inputClass,
    placeholder: mixed && !draft ? 'Mixed values' : undefined,
    value: String(value ?? ''),
    onChange: (event: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => stage(event.currentTarget.value)
  }

  return <fieldset disabled={pending} className="mt-2 min-w-0 space-y-2">
    {mixed && !draft && <span className="text-[12px] text-[var(--text-secondary)]">Mixed values</span>}
    <div data-bulk-value={property.type} role="group" aria-label="Property value">
      {property.type === 'title' || property.type === 'text' ? <textarea {...textProps} rows={2} /> :
        scalar ? <input {...textProps} type="text" inputMode={numeric ? 'decimal' : undefined} aria-invalid={!valid} /> :
        property.type === 'checkbox' ? <label className="inline-flex items-center gap-2">
          <input ref={checkbox} type="checkbox" checked={value === true} onChange={e => stage(e.currentTarget.checked)}
            className="accent-[var(--accent-blue)]" />{property.name}
        </label> :
        <PropertyCell compact row={{ ...rows[0], properties: { ...rows[0].properties, [property.id]: value } }}
          property={property} schema={collection.schema} relatedRowsById={relatedRowsById} onChange={stage} />}
    </div>
    <div className="flex items-center justify-between gap-1 border-t border-[var(--border-subtle)] pt-2">
      <button type="button" className={buttonClass} onClick={() => stage(emptyValue(property))}>Clear value</button>
      <button type="button" disabled={!changed || pending} onClick={() => { if (changed) apply(normalized) }}
        className="rounded bg-[var(--accent-blue)] px-2.5 py-1 text-[13px] font-medium text-white disabled:opacity-40">
        Apply
      </button>
    </div>
  </fieldset>
}

export function TableSelectionActions({ collection, rows, relatedRowsById, onClear, onApply, onDuplicate, onMove, onDelete }: Props) {
  const [open, setOpen] = useState(false)
  const [propertyId, setPropertyId] = useState('')
  const [pending, setPending] = useState(false)
  const inFlight = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const selector = useRef<HTMLSelectElement>(null)
  const panelId = useId()
  const moreTrigger = useRef<HTMLButtonElement>(null)
  const moreId = useId()
  const [moreOpen, setMoreOpen] = useState(false)
  const properties = Object.values(collection.schema).filter(p => editableTypes.has(p.type))
  const property = properties.find(p => p.id === propertyId) ?? properties[0]
  useLayoutEffect(() => {
    if (open) selector.current?.focus({preventScroll: true})
  }, [open])
  if (!rows.length) return null

  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({preventScroll: true})
  }

  async function write(action: () => Promise<void>, restoreFocus: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setPending(true)
    try {
      await action()
      close(restoreFocus && Boolean(trigger.current?.parentElement?.contains(document.activeElement)))
    } catch {
      // DatabaseContainer reports write errors; keep the draft available for retry.
    } finally {
      inFlight.current = false
      setPending(false)
    }
  }

  return <div role="toolbar" aria-label="Selected rows" aria-busy={pending}
    className="inline-flex max-w-full flex-wrap items-center gap-0.5 text-[var(--text-primary)]">
    <span role="status" className="pl-1 text-[13px] font-medium text-[var(--accent-blue)]">{rows.length} selected</span>
    <button type="button" aria-label="Clear selection" title="Clear selection" disabled={pending}
      className={buttonClass} onClick={onClear}><X aria-hidden size={14} /></button>
    <div className="relative border-l border-[var(--border-subtle)] pl-1">
      <button ref={trigger} type="button" data-layer-trigger aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? panelId : undefined} aria-disabled={pending || !property} className={buttonClass}
        onClick={() => {
          if (inFlight.current || !property) return
          setOpen(!open)
        }}>Edit property <ChevronDown aria-hidden size={13} /></button>
      {open && property && <PropertyPopover kind="bulkEdit" label="Edit property" id={panelId} onClose={close}>
        <div className="p-1">
          <select ref={selector} aria-label="Property" value={property.id} disabled={pending} className={inputClass}
            onChange={e => setPropertyId(e.currentTarget.value)}>
            {properties.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <BulkValueEditor key={JSON.stringify([property.id, property.type, ...rows.map(r => r.id).sort()])}
            collection={collection} property={property} rows={rows} relatedRowsById={relatedRowsById} pending={pending}
            apply={value => { void write(() => onApply(property.id, value), true) }} />
        </div>
      </PropertyPopover>}
    </div>
    <div className="relative flex h-7 shrink-0">
      <button ref={moreTrigger} type="button" data-layer-trigger aria-label="More row actions" title="More row actions"
        aria-haspopup="dialog" aria-expanded={moreOpen} aria-controls={moreOpen ? moreId : undefined}
        disabled={pending} className={buttonClass} onClick={() => setMoreOpen(current => !current)}><Ellipsis aria-hidden size={14} /></button>
      {moreOpen && <PropertyPopover kind="bulkActions" label="More row actions" id={moreId} width={180}
        onClose={restoreFocus => { setMoreOpen(false); if (restoreFocus) moreTrigger.current?.focus({ preventScroll: true }) }}>
        <button type="button" className={buttonClass + ' w-full'} onClick={() => { setMoreOpen(false); void write(onDuplicate, false) }}>
          <Copy aria-hidden size={14} />Duplicate rows
        </button>
        <button type="button" className={buttonClass + ' w-full'} onClick={() => {
          setMoreOpen(false)
          if (moreTrigger.current) onMove(moreTrigger.current)
        }}><CornerUpRight aria-hidden size={14} />Move rows to database</button>
      </PropertyPopover>}
    </div>
    <button type="button" disabled={pending} className={buttonClass + ' hover:text-[var(--accent-red)]'}
      onClick={() => { void write(onDelete, false) }}><Trash2 aria-hidden size={14} />Delete rows</button>
  </div>
}
