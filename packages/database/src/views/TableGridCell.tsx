import { useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { PanelRightOpen } from 'lucide-react'
import { requestsNewTab, type PropertySchema, type SimpleTableColor } from '@topia/core/shared'
import { EndGridPicker } from '../components/PropertyPicker.js'
import { PropertyGridMode, PropertyGridWrap } from '../components/PropertyCell.js'
import { frozenCellProps, type FrozenColumn } from './table-frozen-columns.js'
import { revealTableCell } from './table-scroll.js'

interface Props {
  property: PropertySchema
  color?: SimpleTableColor
  value: string
  rowId: string
  frozen?: FrozenColumn
  current: boolean
  selected: boolean
  wrap?: boolean
  autoEdit?: boolean
  onSelect: (extend: boolean) => void
  navigate: (event: KeyboardEvent<HTMLTableCellElement>) => boolean
  onPasteGrid: (data: DataTransfer) => boolean
  onOpen?: (newTab?: boolean) => void
  rowHandle?: ReactNode
  leading?: ReactNode
  fillHandle?: boolean
  fillPreview?: boolean
  children: ReactNode
}

export function TableGridCell({ property, color, value, rowId, frozen, current, selected, wrap = false, autoEdit, onSelect, navigate, onPasteGrid, onOpen,
  rowHandle, leading, fillHandle, fillPreview, children }: Props) {
  const cell = useRef<HTMLTableCellElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const composing = useRef(false)
  const autoEditing = useRef(false)
  const text = ['title', 'text', 'number', 'url', 'phone_number', 'email'].includes(property.type)
  const picker = ['date', 'select', 'status', 'multi_select', 'relation', 'rollup', 'formula', 'files'].includes(property.type)
  const files = property.type === 'files'
  const checkbox = property.type === 'checkbox'
  const button = property.type === 'button'
  const canEdit = text || picker || checkbox
  const input = () => content.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')

  function focusText() {
    const field = input()
    field?.focus({ preventScroll: true })
    field?.select()
  }

  useLayoutEffect(() => {
    if (autoEdit && !autoEditing.current && property.type === 'title') {
      if (cell.current) {
        revealTableCell(cell.current)
        if (value) cell.current.focus({ preventScroll: true })
      }
      onSelect(false)
      if (!value) {
        setEditing(true)
        focusText()
      }
    }
    autoEditing.current = Boolean(autoEdit)
  }, [autoEdit, property.type, onSelect, value])

  useLayoutEffect(() => {
    if (!editing || text) return
    const trigger = content.current?.querySelector<HTMLElement>('[data-layer-trigger], input')
    trigger?.focus({ preventScroll: true })
    if (picker) trigger?.click()
  }, [editing, picker, text])

  function finish(cancel: boolean) {
    const field = input()
    if (text && field) {
      if (cancel) field.value = field.defaultValue
      field.blur()
    }
    setEditing(false)
    cell.current?.focus({ preventScroll: true })
    if (text) focusText()
  }

  // The selected text cell keeps an actual IME target. Route grid clipboard commands
  // to the table, while the editing input retains native character-level clipboard behavior.
  function gridClipboard(event: ClipboardEvent<HTMLTableCellElement>) {
    if (editing || event.target !== input() || !cell.current) return
    const forwarded = new window.ClipboardEvent(event.type, { bubbles: true, cancelable: true, clipboardData: event.clipboardData })
    cell.current.dispatchEvent(forwarded)
    if (forwarded.defaultPrevented) event.preventDefault()
    event.stopPropagation()
  }

  function paste(event: ClipboardEvent<HTMLTableCellElement>) {
    if (files && event.target === cell.current && event.clipboardData.files.length) {
      const field = content.current?.querySelector('[data-file-property]')
      if (field) {
        event.preventDefault()
        event.stopPropagation()
        field.dispatchEvent(new window.ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: event.clipboardData }))
      }
      return
    }
    if (!editing) {
      gridClipboard(event)
      return
    }
    const field = text && input()
    // A newly opened editor selects the whole value. Keep caret-level pastes
    // and drafts in the native input, including during an active composition.
    if (!field || event.target !== field || composing.current || field.value !== field.defaultValue ||
        field.selectionStart !== 0 || field.selectionEnd !== field.value.length || !onPasteGrid(event.clipboardData)) return
    event.preventDefault()
    event.stopPropagation()
    finish(true)
  }

  return (
    <td ref={cell} role="gridcell" {...frozenCellProps(frozen)} aria-label={property.name + ': ' + (property.button?.label || value || 'Empty')} aria-selected={selected}
      data-wrap={wrap} data-editing={editing} data-row-id={rowId} data-property-id={property.id} tabIndex={current ? 0 : -1}
      data-conditional-color={color}
      data-table-fill-preview={fillPreview || undefined}
      className={'group/cell relative h-8 border-r border-[var(--border-subtle)] align-middle text-[14px] leading-5 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-[var(--accent-blue)] focus:outline-none ' +
        (files ? 'p-0 ' : 'px-2 py-1 ') + (selected && !editing ? 'bg-[var(--accent-blue)]/10' : '')}
      onFocus={e => {
        if (e.target !== cell.current) return
        if (!selected || !current) onSelect(false)
        if (text) focusText()
      }}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          composing.current = false
          setEditing(false)
        }
      }}
      onMouseDown={e => {
        if (editing || (onOpen && requestsNewTab(e)) || (e.target as HTMLElement).closest('button,a,[data-db-popup],[data-attachment-preview]')) return
        e.preventDefault()
        cell.current?.focus()
        onSelect(e.shiftKey)
      }}
      onClick={e => {
        if ((e.target as HTMLElement).closest('[data-db-popup],[data-attachment-preview]')) return
        if (!editing && onOpen && requestsNewTab(e) && !(e.target as HTMLElement).closest('button,a')) {
          e.preventDefault()
          onOpen(true)
          return
        }
        if (!editing && picker && !e.shiftKey && !(e.target as HTMLElement).closest('button,a')) setEditing(true)
      }}
      onAuxClick={event => {
        const control = (event.target as Element).closest('button,a,input,textarea')
        if (event.button === 1 && onOpen && (control?.matches('button[aria-label="Open record"]') || (!control && !editing))) {
          event.preventDefault()
          onOpen(true)
        }
      }}
      onDoubleClick={event => {
        if ((event.target as HTMLElement).closest('[data-db-popup],[data-attachment-preview]')) return
        if (canEdit && !editing && !checkbox) {
          setEditing(true)
          if (text) focusText()
        }
      }}
      onCopy={gridClipboard} onPaste={paste}
      onCompositionStart={e => {
        if (text && e.target === input()) {
          composing.current = true
          setEditing(true)
        }
      }}
      onCompositionEnd={() => { composing.current = false }}
      onInput={e => { if (text && e.target === input()) setEditing(true) }}
      onKeyDownCapture={e => {
        if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) return
        if (editing) {
          if ((e.target as HTMLElement).closest('[data-db-popup="optionEditor"], [data-db-popup="date"], [data-db-popup="rollup"], [data-db-popup="formula"], [data-db-popup="files"], [data-attachment-preview]')) return
          if (e.key === 'Enter' && e.shiftKey && e.target instanceof HTMLTextAreaElement &&
              e.target.dataset.cellEditor === 'multiline') {
            e.stopPropagation()
            return
          }
          if (e.key === 'Escape' || e.key === 'Tab' || (e.key === 'Enter' && text)) {
            e.stopPropagation()
            finish(e.key === 'Escape')
            if (e.key === 'Escape' || navigate(e)) e.preventDefault()
          }
          return
        }
        if (e.target !== cell.current && e.target !== input()) return
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && onOpen) {
          e.preventDefault()
          e.stopPropagation()
          onOpen()
        } else if (button && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) content.current?.querySelector<HTMLButtonElement>('[data-database-button]')?.click()
        } else if (e.key === 'Enter' || e.key === 'F2' || (e.key === ' ' && checkbox)) {
          e.preventDefault()
          e.stopPropagation()
          if (checkbox && e.key === ' ') input()?.click()
          else if (canEdit) {
            setEditing(true)
            if (text) focusText()
          }
        } else if (navigate(e)) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}>
      <div className="flex items-center gap-1">
        {leading}
        <div ref={content} inert={!editing && !text && !checkbox && !button && !files} className="relative min-w-0 flex-1">
          <PropertyGridMode.Provider value={editing ? 'edit' : 'display'}>
            <EndGridPicker.Provider value={restoreFocus => {
              setEditing(false)
              if (restoreFocus) cell.current?.focus({preventScroll: true})
            }}>
              <PropertyGridWrap.Provider value={wrap}>{children}</PropertyGridWrap.Provider>
            </EndGridPicker.Provider>
          </PropertyGridMode.Provider>
        </div>
        {onOpen && <button type="button" tabIndex={-1} aria-label="Open record" onClick={event => onOpen(requestsNewTab(event))}
          className="flex shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1 text-[10px] text-[var(--text-secondary)] opacity-0 group-hover/cell:opacity-100 group-focus-within/cell:opacity-100">
          <PanelRightOpen size={11} /> OPEN
        </button>}
      </div>
      {rowHandle}
      {fillHandle && !editing && <button type="button" tabIndex={-1} data-table-fill-handle aria-label="Drag to fill" title="Drag to fill"
        onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
        className="absolute right-0 bottom-0 grid size-3.5 touch-none cursor-crosshair place-items-end">
        <span className="pointer-events-none m-px size-1.5 rounded-[1px] bg-[var(--accent-blue)] ring-1 ring-[var(--bg-canvas)]" />
      </button>}
    </td>
  )
}
