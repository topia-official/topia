import { PageIcon } from '@topia/core/page-icon'
import { EndGridPicker, PickerChoices, PropertyPopover } from './PropertyPicker.js'
import { DatePropertyPicker, formatPropertyDate } from './DatePropertyPicker.js'
import { formatDate, useDatePreferences } from '../date-preferences.js'
import { RelationChoices, relationIds } from './RelationChoices.js'
import { FormulaEditor } from './FormulaFields.js'
import { DatabaseButtonCell } from './DatabaseButtonCell.js'
import { FilePropertyCell } from './FilePropertyCell.js'
import { RollupEditor } from './RollupFields.js'
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react'
import { ExternalLink, FileText, Link2, PanelRightOpen, Plus } from 'lucide-react'
import {
  computeRollupValue,
  createRichTextDraft,
  evaluateFormula,
  isDatabaseDate,
  requestsNewTab,
  richTextToPlainText,
  type BlockRecord,
  type DatabaseOptionEdit,
  type PropertySchema,
  type RichText
} from '@topia/core/shared'

import { getOptionColorClass, getOptionDotClass } from './option-colors.js'
import { recordTitleDisplay } from '../date-value.js'
import type { PropertyRelationships } from '../types.js'
export { getOptionColorClass, getOptionDotClass } from './option-colors.js'

// Standalone property panels keep their inline editors. The grid also renders a
// compact display while retaining a native text input for the first IME event.
export const PropertyGridMode = createContext<'standalone' | 'display' | 'edit'>('standalone')

export const PropertyGridWrap = createContext(false)
const wrappedText = 'whitespace-pre-wrap [overflow-wrap:anywhere]'

function CellInput({ value, label, onSave, className = '', placeholder, display = value, decimal = false, multiline = false, title }: {
  value: string
  label: string
  onSave: (value: string, richTitle?: RichText) => void
  className?: string
  placeholder?: string
  display?: string
  decimal?: boolean
  multiline?: boolean
  title?: RichText
}) {
  const mode = useContext(PropertyGridMode)
  const wrap = useContext(PropertyGridWrap) && !decimal
  const field = useRef<HTMLInputElement | HTMLTextAreaElement>(null)
  const previous = useRef(value)
  const dirty = useRef(false)
  const draftTitle = useRef<ReturnType<typeof createRichTextDraft>>(undefined)
  useLayoutEffect(() => {
    const input = field.current
    if (input && (mode === 'display' || input !== document.activeElement || input.value === previous.current)) {
      if (previous.current !== value) {
        input.value = value
        if (mode === 'display' && input === document.activeElement) input.select()
      }
    }
    previous.current = value
    if (!dirty.current && input === document.activeElement && input?.value === value) {
      draftTitle.current = title && createRichTextDraft(title)
    }
  }, [value, mode, title])
  const editorProps = {
    ref: (element: HTMLInputElement | HTMLTextAreaElement | null) => { field.current = element },
    'aria-label': label,
    'data-cell-editor': multiline ? 'multiline' : 'scalar',
    tabIndex: mode === 'display' ? -1 : undefined,
    defaultValue: value,
    placeholder,
    className: 'selectable-text block w-full bg-transparent placeholder:text-[var(--text-muted)] focus:outline-none ' +
      (wrap || multiline ? 'resize-none ' : '') +
      ((wrap || multiline) && mode !== 'display' ? '[field-sizing:content] ' + wrappedText + ' ' : '') +
      (mode === 'display' ? 'pointer-events-none absolute inset-0 opacity-0' : ''),
    onFocus: () => { draftTitle.current = title && createRichTextDraft(title) },
    onInput: (e: React.FormEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      dirty.current = true
      const { isComposing, inputType } = e.nativeEvent as InputEvent
      if (!isComposing) draftTitle.current?.update(e.currentTarget.value, e.currentTarget.selectionEnd ?? undefined, inputType)
    },
    onCompositionEnd: (e: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      draftTitle.current?.update(e.currentTarget.value, e.currentTarget.selectionEnd ?? undefined)
    },
    onBlur: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const rich = draftTitle.current
      draftTitle.current = undefined
      if (!dirty.current) return
      dirty.current = false
      const draft = e.currentTarget.value
      if (draft === value) return
      if (decimal && draft.trim() && !Number.isFinite(Number(draft))) {
        e.currentTarget.value = value
        return
      }
      if (rich && draft === rich.initialText) {
        e.currentTarget.value = value
        return
      }
      onSave(draft, rich?.update(draft, e.currentTarget.selectionEnd ?? undefined))
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (mode !== 'standalone' || e.nativeEvent.isComposing || e.keyCode === 229) return
      if (multiline && e.key === 'Enter' && e.shiftKey) {
        e.stopPropagation()
        return
      }
      if (e.key === 'Escape' || e.key === 'Enter') {
        if (e.key === 'Escape') e.currentTarget.value = value
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.blur()
      }
    }
  }
  return (
    <div className={'relative min-w-0 flex-1 ' + className}>
      {mode === 'display' && <span data-cell-value="" className={'block min-h-5 ' + (wrap ? wrappedText : 'truncate')} title={display}>
        {display || <span data-page-find-ignore="" className="text-[var(--text-muted)]">{placeholder}</span>}
      </span>}
      {multiline || wrap ? <textarea {...editorProps} rows={1} /> :
        <input {...editorProps} type="text" inputMode={decimal ? 'decimal' : undefined} />}
    </div>
  )
}

interface PropertyCellProps {
  row: BlockRecord
  property: PropertySchema
  schema?: Record<string, PropertySchema>
  relatedRowsById?: Record<string, BlockRecord>
  relationships?: PropertyRelationships
  compact?: boolean
  showPageIcon?: boolean
  onChange: (value: unknown) => void
  onOpenRow?: (newTab?: boolean) => void
  onOpenRelatedRow?: (rowId: string, newTab?: boolean) => void
  onAddOption?: (optionValue: string) => void
  onEditOption?: (optionId: string, edit: DatabaseOptionEdit) => Promise<void>
  onCreateAndSelectOption?: (name: string) => Promise<void>
  onUpdateFormula?: (expression: string, expected: string) => Promise<void>
}

export function PropertyCell({
  row,
  property,
  schema,
  relatedRowsById,
  relationships,
  compact,
  showPageIcon = true,
  onChange,
  onOpenRow,
  onOpenRelatedRow,
  onAddOption,
  onEditOption,
  onCreateAndSelectOption,
  onUpdateFormula
}: PropertyCellProps) {
  const datePreferences = useDatePreferences()
  const gridMode = useContext(PropertyGridMode)
  const gridDisplay = gridMode === 'display'
  const wrap = useContext(PropertyGridWrap)
  const valueClass = wrap ? wrappedText : 'truncate'
  const chipLayout = gridDisplay && !wrap ? 'flex-nowrap overflow-hidden' : 'flex-wrap'
  const [pickerOpen, setPickerOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const endGridPicker = useContext(EndGridPicker)
  function closePicker(restoreFocus = true) {
    setPickerOpen(false)
    if (endGridPicker) endGridPicker(restoreFocus)
    else if (restoreFocus) root.current?.querySelector<HTMLElement>('[data-layer-trigger]')?.focus({preventScroll: true})
  }
  useLayoutEffect(() => {
    if (gridDisplay) setPickerOpen(false)
  }, [gridDisplay])
  const triggerProps = {
    'data-layer-trigger': '',
    'aria-label': property.name,
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': pickerOpen,
    'aria-controls': pickerOpen ? panelId : undefined
  }

  const raw = property.type === 'title' ? richTextToPlainText(row.properties.title) : row.properties[property.id]

  switch (property.type) {
    case 'files':
      return <FilePropertyCell row={row} property={property} actions={relationships?.attachments} inGrid={gridMode !== 'standalone'} />
    case 'button':
      return <DatabaseButtonCell row={row} property={property} run={relationships?.runButton} inGrid={gridMode !== 'standalone'} />
    case 'title': {
      const title = String(raw ?? '')
      return (
        <div className="group/title flex min-w-0 items-center gap-1.5">
          {showPageIcon && <span className="shrink-0 text-[14px]">
            {<PageIcon value={row.format.page_icon} fallback={<FileText size={13} className="text-[var(--text-muted)]" />} />}
          </span>}
          <CellInput multiline label={property.name} value={title} title={row.properties.title}
            display={recordTitleDisplay(row.properties.title)}
            onSave={(draft, rich) => onChange(rich ?? draft)} placeholder="Untitled"
            className="font-medium text-[var(--text-primary)]" />
          {onOpenRow && !compact && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpenRow(requestsNewTab(e))
              }}
              className="flex shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] opacity-0 shadow-xs transition-opacity hover:text-[var(--text-primary)] group-hover/title:opacity-100"
            >
              <PanelRightOpen size={11} />
              OPEN
            </button>
          )}
        </div>
      )
    }

    case 'checkbox': {
      const checked = raw === true
      return (
        <div className="flex items-center">
          <input
            type="checkbox"
            aria-label={property.name} tabIndex={gridDisplay ? -1 : undefined}
            checked={checked}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4 cursor-pointer accent-[var(--accent-blue)]"
          />
        </div>
      )
    }

    case 'number': {
      const numVal = raw === undefined || raw === null || raw === '' ? '' : Number(raw)
      const isBar = property.number_format === 'bar'
      return (
        <div className="flex items-center gap-2">
          <CellInput decimal label={property.name} value={String(numVal)}
            display={typeof numVal === 'number' ? numVal.toLocaleString(undefined, { maximumFractionDigits: 20 }) : ''}
            onSave={draft => {
              const next = draft.trim() ? Number(draft) : null
              if (next !== raw) onChange(next)
            }}
            className="text-right tabular-nums" />
          {isBar && typeof numVal === 'number' && !Number.isNaN(numVal) && (
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-badge)]">
              <div
                style={{ width: `${Math.min(100, Math.max(0, numVal))}%` }}
                className="h-full rounded-full bg-[var(--accent-blue)] transition-all"
              />
            </div>
          )}
        </div>
      )
    }

    case 'date': {
      const display = formatPropertyDate(raw, datePreferences)
      return <div ref={root}>
        <button {...triggerProps} type="button" title={display || undefined}
          className="flex min-h-[22px] w-full items-center text-left"
          onClick={e => {
            e.stopPropagation()
            if (pickerOpen) closePicker()
            else setPickerOpen(true)
          }}>
          {display ? <span className={valueClass}>{display}</span> :
            !gridDisplay && <span className="text-[var(--text-muted)]">Empty</span>}
        </button>
        {pickerOpen && !gridDisplay && <DatePropertyPicker id={panelId} label={property.name}
          raw={raw} onChange={onChange} onClose={closePicker} />}
      </div>
    }

    case 'status':
    case 'select':
    case 'multi_select': {
      const multiple = property.type === 'multi_select'
      const selected = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' && raw ? [raw] : []
      const options = property.options ?? []
      const badge = (value: string, color?: string) => (
        <span key={value} className={`inline-flex max-w-full items-center gap-1.5 rounded px-1.5 py-0.5 text-[12px] font-medium ${getOptionColorClass(color)}`}>
          {property.type === 'status' && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${getOptionDotClass(color)}`} />}
          <span className={valueClass}>{value}</span>
        </span>
      )
      function select(value: string) {
        if (multiple) onChange(selected.includes(value) ? selected.filter(v => v !== value) : [...selected, value])
        else { onChange(value); closePicker() }
      }
      return <div ref={root}>
        <button {...triggerProps} type="button" onClick={e => {
          e.stopPropagation()
          if (pickerOpen) closePicker()
          else setPickerOpen(true)
        }} className={'flex min-h-[22px] w-full items-center gap-1 text-left ' + chipLayout}>
          {selected.map(value => badge(value, options.find(option => option.value === value)?.color))}
          {!selected.length && !gridDisplay && <span className="text-[var(--text-muted)]">—</span>}
        </button>
        {pickerOpen && !gridDisplay && <PropertyPopover kind={property.type} id={panelId} label={property.name} onClose={closePicker}>
          <PickerChoices label={property.name} multiple={multiple}
            choices={options.map(option => ({id: option.id, option, label: option.value, content: badge(option.value, option.color),
              selected: selected.includes(option.value)}))}
            choose={select}
            onEditOption={onEditOption}
            create={onCreateAndSelectOption ?? (onAddOption && (name => { onAddOption(name); select(name) }))}
            onCreated={onCreateAndSelectOption && !multiple ? () => closePicker() : undefined}
            clear={!multiple && selected.length ? () => { onChange(null); closePicker() } : undefined}
            done={multiple ? () => closePicker() : undefined} />
        </PropertyPopover>}
      </div>
    }

    case 'url': {
      const urlVal = String(raw ?? '')
      return (
        <div className="flex items-center gap-1">
          <CellInput value={urlVal} label={property.name} onSave={onChange}
            className="underline decoration-[var(--border-strong)] underline-offset-2" />
          {/^https?:\/\//i.test(urlVal) && (
            <a
              href={urlVal} aria-label={'Open ' + property.name} tabIndex={gridDisplay ? -1 : undefined}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <ExternalLink size={12} />
            </a>
          )}
        </div>
      )
    }

    case 'relation': {
      const selectedIds = relationIds(raw)
      const relationLayout = gridMode !== 'standalone' && !wrap ? 'flex-nowrap overflow-hidden' : 'flex-wrap'

      return (
        <div ref={root} className="relative">
          <button {...triggerProps} type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (pickerOpen) closePicker()
              else setPickerOpen(true)
            }}
            className={'flex min-h-[22px] w-full cursor-pointer items-center gap-1 text-left ' + relationLayout}
          >
            {selectedIds.length > 0 ? (
              selectedIds.map((id) => {
                const target = relatedRowsById?.[id]
                const label = target?.alive ? richTextToPlainText(target.properties.title) || 'Untitled' : 'Unavailable page'
                return (
                  <span
                    key={id}
                    onClick={(e) => {
                      if (onOpenRelatedRow && target?.alive && (!gridDisplay || requestsNewTab(e))) {
                        e.stopPropagation()
                        closePicker(false)
                        onOpenRelatedRow(id, requestsNewTab(e))
                      }
                    }}
                    className="inline-flex max-w-full min-w-0 items-center gap-1 rounded bg-[var(--bg-badge)] px-1.5 py-0.5 text-[11.5px] font-medium text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-2 hover:bg-[var(--bg-active)]"
                  >
                    <Link2 size={10} className="opacity-65" />
                    <span className={valueClass}>{label}</span>
                  </span>
                )
              })
            ) : (
              <span className="text-[12px] text-[var(--text-muted)]">{gridDisplay ? '' : '+ Link'}</span>
            )}
            {selectedIds.length > 0 && !gridDisplay && <Plus size={12} className="shrink-0 text-[var(--text-muted)]" aria-hidden />}
          </button>

          {pickerOpen && !gridDisplay && <PropertyPopover kind="relation" label={property.name} id={panelId} onClose={closePicker} width={280}>
            <RelationChoices row={row} propertyId={property.id} label={property.name}
              targetCollection={property.relation?.collection_id} relatedRows={relatedRowsById ?? {}}
              onSetLink={relationships ? (id, linked) => relationships.setLink(row.id, property.id, id, linked) : undefined}
              onChange={onChange} onOpenRow={onOpenRelatedRow} onClose={closePicker} />
          </PropertyPopover>}
        </div>
      )
    }

    case 'rollup': {
      const val = computeRollupValue(row, property, schema ?? {}, relatedRowsById ?? {})
      const display = val == null || val === '' ? '' : Array.isArray(val) ? val.join(', ') : String(val)
      const style = valueClass + ' inline-block max-w-full rounded px-1.5 py-0.5 font-mono text-[12px] text-[var(--text-secondary)]'
      if (!relationships || !schema) return <span className={style}>{display || (gridDisplay ? '' : '—')}</span>
      return <div ref={root} className="relative">
        <button {...triggerProps} type="button" title="Configure rollup"
          onClick={event => {
            event.stopPropagation()
            if (pickerOpen) closePicker()
            else setPickerOpen(true)
          }}
          className={style + ' block min-h-[22px] w-full text-left hover:bg-[var(--bg-hover)]'}>
          {display || (gridDisplay ? '' : '—')}
        </button>
        {pickerOpen && !gridDisplay && <PropertyPopover kind="rollup" label={property.name + ' rollup settings'} id={panelId} onClose={closePicker} width={285}>
          <RollupEditor schema={schema} collections={relationships.collections} configuration={property.rollup}
            onSave={(next, expected) => relationships.updateRollup(property.id, next, expected)} onClose={() => closePicker()} />
        </PropertyPopover>}
      </div>
    }

    case 'formula': {
      const expr = property.formula?.expression ?? ''
      const res = evaluateFormula(expr, {
        row,
        schema: schema ?? {},
        relatedRowsById,
        relatedCollectionsById: relationships?.collections
      })
      const numericValue = typeof res.value === 'number' && Number.isFinite(res.value) ? res.value : undefined
      const precision = property.number_precision
      const digits = typeof precision === 'number' && Number.isInteger(precision) && precision >= 0 && precision <= 10
        ? { minimumFractionDigits: precision, maximumFractionDigits: precision } : { maximumFractionDigits: 1 }
      const display = isDatabaseDate(res.value) ? formatPropertyDate(res.value, datePreferences) :
        numericValue !== undefined && property.number_format === 'percent'
          ? new Intl.NumberFormat(undefined, { style: 'percent', ...digits }).format(numericValue)
          : res.display
      const ring = property.number_display
      const fill = ring?.type === 'ring' && Number.isFinite(ring.maxValue) && ring.maxValue > 0 && numericValue !== undefined
        ? Math.min(1, Math.max(0, numericValue / ring.maxValue)) : undefined
      return (
        <div ref={root} className="relative">
          <button {...triggerProps} disabled={!onUpdateFormula}
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (pickerOpen) closePicker()
              else setPickerOpen(true)
            }}
            title={res.error ? `Formula error: ${res.error}` : `Formula: ${expr}`}
            className="flex min-h-[22px] w-full items-center gap-1 text-left text-[12.5px]"
          >
            {res.error ? (
              <span className={valueClass + ' text-[11.5px] text-[var(--accent-red)]'}>
                Error: {res.error}
              </span>
            ) : (
              <span className={fill !== undefined && ring?.showValue === false ? 'sr-only' : valueClass + ' font-medium text-[var(--text-primary)]'}>
                {display || '—'}
              </span>
            )}
            {fill !== undefined && <span data-formula-ring="" aria-hidden className={'size-3.5 shrink-0 rounded-full ' + getOptionDotClass(ring?.color)}
              style={{ maskImage: 'radial-gradient(transparent 48%, black 53%), conic-gradient(black ' + (fill * 360) + 'deg, #0004 0)',
                maskComposite: 'intersect' }} />}
          </button>

          {pickerOpen && !gridDisplay && onUpdateFormula && (
            <PropertyPopover kind="formula" label={property.name} id={panelId} width={440} onClose={closePicker}>
              <FormulaEditor expression={expr} schema={schema ?? {}} propertyId={property.id}
                row={row} relatedRowsById={relatedRowsById} relatedCollectionsById={relationships?.collections} onSave={onUpdateFormula} onClose={closePicker} />
            </PropertyPopover>
          )}
        </div>
      )
    }

    case 'unique_id':
      return (
        <span className="rounded bg-[var(--bg-badge)] px-1.5 py-0.5 font-mono text-[11.5px] text-[var(--text-secondary)]">
          {String(raw ?? '')}
        </span>
      )

    case 'created_time':
      return (
        <span className="text-[12px] text-[var(--text-muted)]">
          {formatDate(new Date(row.created_time), datePreferences.dateFormat)}
        </span>
      )

    case 'last_edited_time':
      return (
        <span className="text-[12px] text-[var(--text-muted)]">
          {formatDate(new Date(row.last_edited_time), datePreferences.dateFormat)}
        </span>
      )

    default: {
      const textVal = String(raw ?? '')
      return <CellInput multiline={property.type === 'text'} label={property.name} value={textVal} onSave={onChange} />
    }
  }
}
