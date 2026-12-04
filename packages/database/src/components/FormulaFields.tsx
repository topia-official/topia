import { useRef, useState } from 'react'
import {
  evaluateFormula, FORMULA_FUNCTIONS, formulaPropertyReference, isDatabaseDate, richTextToPlainText, validateFormula,
  type BlockRecord, type CollectionRecord, type FormulaDiagnostic, type PropertySchema
} from '@topia/core/shared'
import { formatPropertyDate } from './DatePropertyPicker.js'
import { useDatePreferences } from '../date-preferences.js'

interface FormulaFieldsProps {
  expression: string
  schema: Record<string, PropertySchema>
  propertyId?: string
  row?: BlockRecord
  relatedRowsById?: Record<string, BlockRecord>
  relatedCollectionsById?: Record<string, CollectionRecord>
  diagnostic?: FormulaDiagnostic
  readOnly?: boolean
  onChange: (expression: string) => void
}

const fieldStyle = 'selectable-text block w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-[12px] focus:border-[var(--accent-blue)] focus:outline-none'
const choiceStyle = 'block w-full rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]'

export function FormulaFields({
  expression, schema, propertyId, row, relatedRowsById, relatedCollectionsById, diagnostic, readOnly, onChange
}: FormulaFieldsProps) {
  const datePreferences = useDatePreferences()
  const field = useRef<HTMLTextAreaElement>(null)
  const [query, setQuery] = useState('')
  const search = query.trim().toLowerCase()
  const properties = Object.values(schema).filter(item => item.id !== propertyId && item.name.toLowerCase().includes(search))
  const functions = FORMULA_FUNCTIONS.filter(item => item.signature.toLowerCase().includes(search))
  const preview = row && !diagnostic && expression.trim()
    ? evaluateFormula(expression, { row, schema, relatedRowsById, relatedCollectionsById, visitedFormulas: propertyId ? new Set([propertyId]) : undefined })
    : undefined
  const errorLines = diagnostic && expression.slice(0, diagnostic.offset).split('\n')

  function insert(text: string, caret = text.length) {
    const input = field.current
    if (!input || readOnly) return
    const { selectionStart: start, selectionEnd: end } = input
    onChange(expression.slice(0, start) + text + expression.slice(end))
    requestAnimationFrame(() => {
      if (!input.isConnected) return
      input.focus({ preventScroll: true })
      input.setSelectionRange(start + caret, start + caret)
    })
  }

  return <div className="space-y-2">
    <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
      <span>Formula expression</span>
      <textarea ref={field} data-layer-initial-focus="" rows={3} aria-label="Formula expression"
        aria-invalid={Boolean(diagnostic)} readOnly={readOnly} spellCheck={false}
        className={fieldStyle + ' resize-y font-mono font-normal'} value={expression}
        onChange={event => onChange(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            event.stopPropagation()
            event.currentTarget.form?.requestSubmit()
          }
        }} />
    </label>
    {diagnostic && errorLines && <p role="status" data-formula-diagnostic className="break-words text-xs text-[var(--accent-red)]">
      Line {errorLines.length}, column {errorLines.at(-1)!.length + 1} · {diagnostic.message}
    </p>}
    {preview && row && <div data-formula-preview className="break-words rounded-md bg-[var(--bg-sidebar)] px-2 py-1.5 text-xs">
      <span className="text-[var(--text-secondary)]">Preview · {richTextToPlainText(row.properties.title) || 'Untitled'}</span>
      <output className={preview.error ? 'block text-[var(--accent-red)]' : 'block font-medium'}>
        {preview.error || (isDatabaseDate(preview.value) ? formatPropertyDate(preview.value, datePreferences) : preview.display) || 'Empty'}
      </output>
    </div>}
    <input type="search" aria-label="Find formula properties and functions" placeholder="Find a property or function…"
      value={query} onChange={event => setQuery(event.currentTarget.value)} className={fieldStyle}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault()
      }} />
    <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border border-[var(--border-subtle)] p-1"
      aria-label="Formula references">
      {properties.length > 0 && <section aria-label="Properties">
        <h3 className="px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)]">Properties</h3>
        {properties.map(item => <button key={item.id} type="button" data-formula-insert-property={item.id}
          disabled={readOnly} className={choiceStyle} onClick={() => insert(formulaPropertyReference(item, schema))}>
          <span className="block break-words text-xs">{item.name}</span>
        </button>)}
      </section>}
      {functions.length > 0 && <section aria-label="Functions">
        <h3 className="px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)]">Functions</h3>
        {functions.map(item => <button key={item.name} type="button" data-formula-insert-function={item.name}
          disabled={readOnly} className={choiceStyle + ' space-y-0.5'}
          onClick={() => insert(item.name + '()', item.name.length + (item.max === 0 ? 2 : 1))}>
          <code className="block break-words text-[11.5px]">{item.signature}</code>
          <span className="block text-[11px] text-[var(--text-secondary)]">{item.description}</span>
        </button>)}
      </section>}
      {!properties.length && !functions.length && <p className="px-2 py-1 text-xs text-[var(--text-secondary)]">No matches</p>}
    </div>
  </div>
}

export function FormulaEditor({ onSave, onClose, ...props }: Pick<FormulaFieldsProps, 'schema' | 'row' | 'propertyId' | 'relatedRowsById' | 'relatedCollectionsById' | 'expression'> & {
  onSave: (expression: string, expected: string) => Promise<void>
  onClose: () => void
}) {
  const [expected] = useState(props.expression)
  const [draft, setDraft] = useState(expected)
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const diagnostic = validateFormula(draft, props.schema, props.propertyId, props.relatedCollectionsById)

  async function save() {
    if (diagnostic || pending.current) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await onSave(draft, expected)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <form aria-busy={saving} className="space-y-2 p-2" onSubmit={event => { event.preventDefault(); void save() }}>
    <FormulaFields {...props} expression={draft} diagnostic={diagnostic} readOnly={saving} onChange={value => {
      setDraft(value)
      setError('')
    }} />
    {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onClose} className="rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]">Cancel</button>
      <button type="submit" disabled={Boolean(diagnostic)} aria-disabled={Boolean(diagnostic) || saving}
        className="rounded bg-[var(--accent-blue)] px-2.5 py-1 text-xs font-medium text-white aria-disabled:opacity-45">Save formula</button>
    </div>
  </form>
}
