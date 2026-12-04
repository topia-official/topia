import { useDatabaseLayer } from '../use-database-layer.js'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, EyeOff, WrapText, Trash2, ListFilter, PanelLeft, PanelRight, Copy, Pin, PinOff, Sigma, SlidersHorizontal, Zap
} from 'lucide-react'
import { canDuplicateDatabaseProperty, isConvertiblePropertyType, type DatabaseOptionEdit, type PropertySchema, type PropertyType, type PropertyConversionResult, type SortRule } from '@topia/core/shared'
import { propertyIcon } from './property-icons.js'
import { CalculateMenu } from './CalculateMenu.js'
import { ColumnTypePicker } from './ColumnTypePicker.js'
import { frozenCellProps, type FrozenColumn } from './table-frozen-columns.js'
import { PickerChoices, PropertyPopover } from '../components/PropertyPicker.js'
import { getOptionColorClass } from '../components/option-colors.js'

export interface ColumnActions {
  previewType: (id: string, type: PropertyType) => Promise<PropertyConversionResult>
  changeType: (id: string, type: PropertyType, allowLoss: boolean, expectedLossToken?: string) => Promise<void>
  rename: (id: string, name: string, expectedName: string) => Promise<void>
  resize: (id: string, width: number) => void
  move: (id: string, target: string) => void
  wrap: (id: string, wrap: boolean) => void
  visibility: (id: string, visible: boolean) => void
  sort: (id: string, direction: SortRule['direction']) => void
  filter: (id: string) => void
  freeze: (id: string | null) => Promise<void>
  duplicate: (id: string) => Promise<void>
  createOption: (id: string, label: string) => Promise<void>
  updateOption: (id: string, optionId: string, edit: DatabaseOptionEdit) => Promise<void>
  remove: (id: string) => void
}

interface Props {
  property: PropertySchema
  width: number
  frozen?: FrozenColumn
  freezeBoundary: boolean
  calculation?: { current: string; onChange: (next: string, expected: string) => Promise<void> }
  propertyEditor?: { kind: 'formula' | 'buttonConfig'; render: (onClose: () => void) => ReactNode }
  wrap?: boolean
  rowSelector?: ReactNode
  previous?: string
  next?: string
  actions: ColumnActions
  insertProperty: (side: 'before' | 'after', anchor: HTMLButtonElement) => void
  previewWidth: (width?: number) => void
}

export function TableColumnHeader({ property, width, frozen, freezeBoundary, calculation, propertyEditor, wrap = false, rowSelector, previous, next, actions, insertProperty, previewWidth }: Props) {
  const { id, type, name } = property
  const Icon = propertyIcon(property)
  const menu = useRef<HTMLDivElement>(null)
  const [dropSide, setDropSide] = useState<'left' | 'right'>()
  const [open, setOpen] = useState(false)
  const [editingProperty, setEditingProperty] = useState(false)
  const propertyEditorId = useId()
  const [choosingType, setChoosingType] = useState(false)
  const [editingOptions, setEditingOptions] = useState(false)
  const optionsPanelId = useId()
  const optionsTrigger = useRef<HTMLButtonElement>(null)
  const columnTrigger = useRef<HTMLButtonElement>(null)
  const typeTrigger = useRef<HTMLButtonElement>(null)
  function closePropertyEditor(restoreFocus: boolean) {
    setEditingProperty(false)
    if (restoreFocus) columnTrigger.current?.focus({ preventScroll: true })
  }
  function returnToColumn() {
    setChoosingType(false)
    requestAnimationFrame(() => typeTrigger.current?.focus({ preventScroll: true }))
  }
  function closeMenu() {
    menu.current?.hidePopover()
    setOpen(false)
    setChoosingType(false)
    setEditingOptions(false)
  }
  function closeOptions(restoreFocus: boolean) {
    setEditingOptions(false)
    if (restoreFocus) optionsTrigger.current?.focus({ preventScroll: true })
  }
  const layer = useDatabaseLayer<HTMLTableCellElement>(open, closeMenu, () => {
    if (!choosingType) return false
    returnToColumn()
    return true
  })
  useLayoutEffect(() => {
    const popup = menu.current
    const trigger = columnTrigger.current
    if (!open || !popup || !trigger) return
    const position = () => {
      const rect = trigger.getBoundingClientRect()
      const below = innerHeight - rect.bottom - 4
      const top = popup.offsetHeight > below && rect.top >= popup.offsetHeight ? rect.top - popup.offsetHeight : rect.bottom
      popup.style.left = Math.max(4, Math.min(rect.left, innerWidth - popup.offsetWidth - 4)) + 'px'
      popup.style.top = Math.max(4, Math.min(top, innerHeight - popup.offsetHeight - 4)) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(popup)
    observer.observe(trigger)
    position()
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
    }
  }, [open])
  const stopResize = useRef<() => void>(undefined)
  useEffect(() => () => stopResize.current?.(), [])
  const [draft, setDraft] = useState(name)
  const renameSession = useRef({ name })
  const [renaming, setRenaming] = useState(false)
  const [renameError, setRenameError] = useState('')
  const [duplicating, setDuplicating] = useState(false)
  const [duplicateError, setDuplicateError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const clamp = (n: number) => Math.round(Math.min(900, Math.max(64, n)))
  const finish = (action: () => void) => {
    closeMenu()
    action()
  }
  async function renameColumn() {
    const nextName = draft.trim()
    if (!nextName || renaming) return
    const session = renameSession.current
    setRenaming(true)
    setRenameError('')
    try {
      await actions.rename(id, nextName, session.name)
      if (renameSession.current === session && menu.current?.matches(':popover-open')) {
        closeMenu()
        columnTrigger.current?.focus({ preventScroll: true })
      }
    } catch (cause) {
      if (renameSession.current === session) setRenameError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setRenaming(false)
    }
  }
  const item = 'flex min-h-7 w-full items-center gap-2.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-35'

  return (
    <th ref={layer} scope="col" {...frozenCellProps(frozen)} data-column-id={id} data-drop-side={dropSide} className="relative border-r border-[var(--border-subtle)] p-0 font-normal data-[drop-side=left]:shadow-[inset_2px_0_var(--accent-blue)] data-[drop-side=right]:shadow-[inset_-2px_0_var(--accent-blue)]"
      onDragOver={e => {
        if (!e.dataTransfer.types.includes('application/x-table-column')) return
        e.preventDefault()
        const source = e.currentTarget.parentElement?.querySelector('[data-drag-source]')
        if (source && source !== e.currentTarget) {
          setDropSide(source.compareDocumentPosition(e.currentTarget) & Node.DOCUMENT_POSITION_FOLLOWING ? 'right' : 'left')
        }
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropSide(undefined) }}
      onDragEnd={() => setDropSide(undefined)}
      onDrop={e => {
        setDropSide(undefined)
        const source = e.dataTransfer.getData('application/x-table-column')
        if (source && source !== id) { e.preventDefault(); actions.move(source, id) }
      }}>
      <button ref={columnTrigger} data-layer-trigger type="button" aria-label={name + ' column options'} aria-haspopup="dialog" aria-expanded={open || editingProperty} draggable
        onDragStart={e => { e.dataTransfer.setData('application/x-table-column', id); e.currentTarget.parentElement?.setAttribute('data-drag-source', ''); e.stopPropagation() }}
        onDragEnd={e => { e.currentTarget.parentElement?.removeAttribute('data-drag-source') }}
        onClick={e => {
          if (editingProperty) { closePropertyEditor(true); return }
          const popup = menu.current
          if (!popup) return
          if (popup.matches(':popover-open')) { closeMenu(); return }
          renameSession.current = { name }
          setDraft(name)
          setRenameError('')
          setConfirmDelete(false)
          setDuplicateError('')
          popup.showPopover()
          setOpen(true)
          popup.querySelector('input')?.select()
        }} className="flex h-8 w-full items-center gap-2 px-2.5 py-1 text-left hover:bg-[var(--bg-hover)]">
        <Icon aria-hidden size={14} className="shrink-0" /><span className="truncate">{name}</span>
        {freezeBoundary && <Pin aria-hidden size={12} className="ml-auto shrink-0 text-[var(--text-muted)]" />}
      </button>
      <div ref={menu} role="dialog" popover="manual" data-db-popup="column"
        onKeyDown={event => {
          if (choosingType || event.defaultPrevented || event.nativeEvent.isComposing ||
              event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
              !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
          const popup = event.currentTarget
          const target = event.target
          if (!(target instanceof HTMLElement) || target.closest('[data-db-popup]') !== popup) return
          if (target instanceof HTMLInputElement && target.type === 'text' && ['Home', 'End'].includes(event.key)) return
          const controls = Array.from(popup.querySelectorAll<HTMLElement>('button:enabled,input:enabled'))
            .filter(control => control.closest('[data-db-popup]') === popup)
          if (!controls.length) return
          const index = controls.indexOf(target)
          let next = event.key === 'Home' ? 0 : controls.length - 1
          if (event.key === 'ArrowDown') next = (index + 1) % controls.length
          if (event.key === 'ArrowUp') next = (index - 1 + controls.length) % controls.length
          event.preventDefault()
          event.stopPropagation()
          controls[next]?.focus()
        }} aria-label={name + ' column settings'}
        className="fixed inset-auto m-0 max-h-[calc(100dvh-8px)] w-56 overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] font-normal text-[var(--text-primary)] shadow-[0_6px_24px_rgba(15,15,15,0.13)]">
        {open && choosingType ? <ColumnTypePicker property={property} actions={actions}
          onBack={returnToColumn}
          onApplied={() => {
            closeMenu()
            columnTrigger.current?.focus({ preventScroll: true })
          }} /> : <>
        <form onSubmit={e => { e.preventDefault(); void renameColumn() }} aria-busy={renaming}
          className="flex gap-1 border-b border-[var(--border-subtle)] p-1">
          <input aria-label="Column name" value={draft} readOnly={renaming}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                e.stopPropagation()
                e.currentTarget.form?.requestSubmit()
              }
            }} onChange={e => { setDraft(e.target.value); setRenameError('') }}
            className="min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-1.5 py-1" />
          <button disabled={!draft.trim()} aria-disabled={renaming || !draft.trim()} type="submit">Rename</button>
        </form>
        {renameError && <p role="alert" className="px-2 py-1 text-xs text-[var(--accent-red)]">{renameError}</p>}
        {['select', 'multi_select', 'status'].includes(type) && <div>
          <button ref={optionsTrigger} type="button" data-layer-trigger aria-haspopup="dialog"
            aria-expanded={editingOptions} aria-controls={editingOptions ? optionsPanelId : undefined}
            onClick={() => setEditingOptions(open => !open)}
            onKeyDown={event => {
              if (event.key === 'ArrowRight') { event.preventDefault(); setEditingOptions(true) }
            }}
            className={item + ' aria-expanded:bg-[var(--bg-hover)]'}>
            <SlidersHorizontal aria-hidden size={15} className="text-[var(--text-secondary)]" />
            Edit property <ChevronRight aria-hidden size={14} className="ml-auto" />
          </button>
          {open && editingOptions && <PropertyPopover kind="columnOptions" id={optionsPanelId} label={'Edit ' + name}
            onClose={closeOptions} onOutsidePress={target => {
              if (!menu.current?.contains(target) && !columnTrigger.current?.contains(target)) closeMenu()
            }}>
            <PickerChoices label={name + ' options'} multiple={false} manageOnly
              choices={(property.options ?? []).map(option => ({
                id: option.id, label: option.value, option, selected: false,
                content: <span className={'block max-w-full truncate rounded px-1.5 ' + getOptionColorClass(option.color)}>{option.value}</span>
              }))}
              create={label => actions.createOption(id, label)}
              onEditOption={(optionId, edit) => actions.updateOption(id, optionId, edit)} />
          </PropertyPopover>}
        </div>}
        {isConvertiblePropertyType(type) && <button ref={typeTrigger} type="button" className={item} aria-label="Change type"
          onKeyDown={e => {
            if (e.key === 'ArrowRight') { e.preventDefault(); setChoosingType(true) }
          }}
          onClick={() => setChoosingType(true)}><Icon aria-hidden size={15} className="text-[var(--text-secondary)]" />
          Change type <ChevronRight aria-hidden size={14} className="ml-auto" /></button>}
        {propertyEditor && <button type="button" className={item} onClick={() => finish(() => setEditingProperty(true))}>
          {propertyEditor.kind === 'formula'
            ? <><Sigma aria-hidden size={15} className="text-[var(--text-secondary)]" />Edit formula</>
            : <><Zap aria-hidden size={15} className="text-[var(--text-secondary)]" />Edit button</>}
        </button>}
        <button className={item} onClick={() => finish(() => actions.sort(id, 'ascending'))}><ArrowUpNarrowWide aria-hidden size={15} className="text-[var(--text-secondary)]" />Sort ascending</button>
        <button className={item} onClick={() => finish(() => actions.sort(id, 'descending'))}><ArrowDownWideNarrow aria-hidden size={15} className="text-[var(--text-secondary)]" />Sort descending</button>
        <button className={item} onClick={() => finish(() => actions.filter(id))}><ListFilter aria-hidden size={15} className="text-[var(--text-secondary)]" />Filter by this property</button>
        {open && calculation && <CalculateMenu variant="header" property={property} current={calculation.current}
          onApply={calculation.onChange} onDismissParent={closeMenu} onDone={() => {
            closeMenu()
            columnTrigger.current?.focus({ preventScroll: true })
          }} />}
        <div className="my-1 border-t border-[var(--border-subtle)]" />
        <label className={item + ' cursor-pointer'}>
          <WrapText aria-hidden size={15} className="text-[var(--text-secondary)]" />
          Wrap text
          <input type="checkbox" checked={wrap} onChange={event => actions.wrap(id, event.currentTarget.checked)}
            className="ml-auto accent-[var(--accent-blue)]" />
        </label>
        <button className={item} disabled={!previous} onClick={() => previous && finish(() => actions.move(id, previous))}><ChevronLeft aria-hidden size={15} className="text-[var(--text-secondary)]" />Move left</button>
        <button className={item} disabled={!next} onClick={() => next && finish(() => actions.move(id, next))}><ChevronRight aria-hidden size={15} className="text-[var(--text-secondary)]" />Move right</button>
        <button type="button" className={item} onClick={() => finish(() => {
          if (columnTrigger.current) insertProperty('before', columnTrigger.current)
        })}><PanelLeft aria-hidden size={15} className="text-[var(--text-secondary)]" />Insert left</button>
        <button type="button" className={item} onClick={() => finish(() => {
          if (columnTrigger.current) insertProperty('after', columnTrigger.current)
        })}><PanelRight aria-hidden size={15} className="text-[var(--text-secondary)]" />Insert right</button>
        <div className="my-1 border-t border-[var(--border-subtle)]" />
        <button type="button" className={item} onClick={() => {
          closeMenu()
          columnTrigger.current?.focus({ preventScroll: true })
          void actions.freeze(freezeBoundary ? null : id)
        }}>
          {freezeBoundary ? <PinOff aria-hidden size={15} className="text-[var(--text-secondary)]" /> :
            <Pin aria-hidden size={15} className="text-[var(--text-secondary)]" />}
          {freezeBoundary ? 'Unfreeze columns' : 'Freeze up to column'}
        </button>
        {canDuplicateDatabaseProperty(property) && <button type="button" className={item} disabled={duplicating}
          onClick={async () => {
            setDuplicating(true)
            setDuplicateError('')
            try {
              await actions.duplicate(id)
              if (menu.current?.matches(':popover-open')) {
                closeMenu()
                columnTrigger.current?.focus({ preventScroll: true })
              }
            } catch (error) {
              setDuplicateError(error instanceof Error ? error.message : String(error))
            } finally {
              setDuplicating(false)
            }
          }}><Copy aria-hidden size={15} className="text-[var(--text-secondary)]" />Duplicate property</button>}
        {duplicateError && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{duplicateError}</p>}
        <button className={item} disabled={type === 'title'} onClick={() => finish(() => actions.visibility(id, false))}><EyeOff aria-hidden size={15} className="text-[var(--text-secondary)]" />Hide column</button>
        <button className={item} disabled={type === 'title' || Boolean(property.relation?.sub_item_role)} onClick={() => confirmDelete
          ? finish(() => actions.remove(id)) : setConfirmDelete(true)}><Trash2 aria-hidden size={15} className="text-[var(--text-secondary)]" />{confirmDelete ? 'Confirm delete property' : 'Delete property'}</button>
        </>}
      </div>
      <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={'Resize ' + name}
        aria-valuenow={width} aria-valuemin={64} aria-valuemax={900}
        className="absolute inset-y-0 right-0 w-1.5 cursor-col-resize touch-none hover:bg-[var(--accent-blue)] focus-visible:bg-[var(--accent-blue)]"
        onKeyDown={e => {
          if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
          e.preventDefault()
          actions.resize(id, clamp(width + (e.key === 'ArrowRight' ? 10 : -10)))
        }}
        onPointerDown={e => {
          if (e.button !== 0) return
          e.preventDefault()
          const startX = e.clientX
          const pointerId = e.pointerId
          const getWidth = (event: PointerEvent) => clamp(width + event.clientX - startX)
          const move = (event: PointerEvent) => {
            if (event.pointerId === pointerId) previewWidth(getWidth(event))
          }
          const end = (event: PointerEvent) => {
            if (event.pointerId !== pointerId) return
            actions.resize(id, getWidth(event))
            cancel()
          }
          const cancel = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', end)
            window.removeEventListener('pointercancel', cancel)
            window.removeEventListener('blur', cancel)
            stopResize.current = undefined
            previewWidth()
          }
          stopResize.current?.()
          stopResize.current = cancel
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', end)
          window.addEventListener('pointercancel', cancel)
          window.addEventListener('blur', cancel)
        }} />
      {editingProperty && propertyEditor && <PropertyPopover kind={propertyEditor.kind} id={propertyEditorId} label={name} width={440} onClose={closePropertyEditor}>
        {propertyEditor.render(() => closePropertyEditor(true))}
      </PropertyPopover>}
      {rowSelector}
    </th>
  )
}
