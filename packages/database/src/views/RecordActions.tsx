import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUpRight, ArrowUpToLine, ChevronLeft, ChevronRight, Copy, CornerUpRight, Link2, ListPlus, PanelRightOpen, Pencil, Rows3, Search, Star, Trash2 } from 'lucide-react'
import { createRichTextDraft, type BlockRecord, type DatabaseOptionEdit, type DatabasePeekMode, type PropertySchema, type RichText } from '@topia/core/shared'
import type { PropertyRelationships } from '../types.js'
import { DismissOutsideParent } from '../components/PropertyPicker.js'
import { PropertyCell } from '../components/PropertyCell.js'
import { useViewPopover } from '../components/use-view-popover.js'
import { propertyIcon } from './property-icons.js'

export interface RecordActionTarget {
  rowId: string
  anchor: HTMLElement
  restore?: HTMLElement
  point?: { x: number; y: number }
  onAddSubItem?: () => Promise<void>
}

interface Props {
  target: RecordActionTarget
  row: BlockRecord
  count?: number
  schema: Record<string, PropertySchema>
  relatedRowsById?: Record<string, BlockRecord>
  relationships: PropertyRelationships
  onClose: (restoreFocus: boolean) => void
  onOpen: (mode: DatabasePeekMode, newTab?: boolean) => void
  onRename: (value: RichText, expected: RichText | undefined) => Promise<void>
  onCopy: () => Promise<void>
  onFavorite?: () => Promise<void>
  onDuplicate: () => Promise<void>
  onMove: () => void
  onDelete: () => Promise<void>
  onPromote?: () => Promise<void>
  onChangeProperty: (id: string, value: unknown) => Promise<void>
  onEditOption: (propertyId: string, optionId: string, edit: DatabaseOptionEdit) => Promise<void>
  onCreateOption: (propertyId: string, name: string) => Promise<void>
  onOpenRelated: (rowId: string, newTab?: boolean) => void
}

type Screen = 'actions' | 'rename' | 'open' | 'properties' | 'property'
const editable = new Set(['text', 'number', 'select', 'status', 'multi_select', 'date', 'checkbox', 'url', 'email', 'phone_number', 'relation', 'files'])
const actionClass = 'flex min-h-8 w-full min-w-0 items-center gap-2 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)] disabled:opacity-40'
const fieldClass = 'selectable-text w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 outline-[var(--accent-blue)]'

export function RecordActions({
  target, row, count, schema, relatedRowsById, relationships, onClose, onOpen, onRename, onCopy, onFavorite, onDuplicate,
  onMove, onDelete, onPromote, onChangeProperty, onEditOption, onCreateOption, onOpenRelated
}: Props) {
  const [screen, setScreen] = useState<Screen>('actions')
  const [property, setProperty] = useState<string>()
  const [query, setQuery] = useState('')
  const [title, setTitle] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const working = useRef(false)
  const restoreItem = useRef<string>(undefined)
  const draft = useRef<{ text: ReturnType<typeof createRichTextDraft>; expected?: RichText }>(undefined)
  function back() {
    restoreItem.current = screen === 'property' ? property :
      screen === 'properties' ? 'Edit property' : screen === 'open' ? 'Open in' : 'Rename'
    setError('')
    setScreen(screen === 'property' ? 'properties' : 'actions')
  }
  const panel = useViewPopover(target.anchor, escape => {
    if (escape && screen !== 'actions') { back(); return }
    const focused = document.activeElement
    if (screen === 'property' && panel.current?.contains(focused) &&
        (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement)) focused.blur()
    onClose(escape)
  }, { point: target.point, closeOnAnchor: true })
  useLayoutEffect(() => {
    const popup = panel.current
    const label = restoreItem.current
    restoreItem.current = undefined
    const prior = label ? popup?.querySelector<HTMLElement>(`[data-record-menu-item="${CSS.escape(label)}"]`) : undefined
    const editor = screen === 'property' ? popup?.querySelector<HTMLElement>('[data-record-menu-editor] input:not([hidden]), [data-record-menu-editor] textarea, [data-record-menu-editor] [data-layer-trigger]') : undefined
    const control = prior ?? editor ?? popup?.querySelector<HTMLElement>('[data-record-menu-focus]')
    control?.focus({ preventScroll: true })
  }, [panel, screen, property])

  async function run(write: () => Promise<unknown>, restore = true) {
    if (working.current) return
    working.current = true
    setPending(true)
    setError('')
    try {
      await write()
      onClose(restore)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      working.current = false
      setPending(false)
    }
  }

  function changeScreen(next: Screen) {
    setError('')
    setScreen(next)
  }

  const menuItems: { label: string; icon: ReactNode; activate: () => void; next?: boolean; shortcut?: string }[] = []
  if (!count || count === 1) {
    if (onFavorite) menuItems.push({
      label: row.format.is_favorite ? 'Remove from Favorites' : 'Add to Favorites', icon: <Star size={15} />, activate: () => void run(onFavorite)
    })
    if (!row.format.page_locked) {
      menuItems.push({ label: 'Rename', icon: <Pencil size={15} />, activate: () => {
        const expected = row.properties.title
        const text = createRichTextDraft(expected)
        draft.current = { text, expected }
        setTitle(text.initialText)
        changeScreen('rename')
      } })
      if (Object.values(schema).some(property => editable.has(property.type))) {
        menuItems.push({ label: 'Edit property', icon: <Rows3 size={15} />, activate: () => changeScreen('properties'), next: true })
      }
    }
    menuItems.push(
      { label: 'Open in', icon: <ArrowUpRight size={15} />, activate: () => changeScreen('open'), next: true },
      { label: 'Copy link', icon: <Link2 size={15} />, activate: () => void run(onCopy) }
    )
    if (target.onAddSubItem) menuItems.push({ label: 'Add sub-item', icon: <ListPlus size={15} />, activate: () => void run(target.onAddSubItem!, false) })
    if (onPromote) menuItems.push({ label: 'Move to top level', icon: <ArrowUpToLine size={15} />, activate: () => void run(onPromote) })
  }
  menuItems.push(
    { label: 'Duplicate', icon: <Copy size={15} />, activate: () => void run(onDuplicate, false) },
    { label: 'Move to database', icon: <CornerUpRight size={15} />, activate: () => { onClose(false); onMove() } },
    { label: 'Move to Trash', icon: <Trash2 size={15} />, activate: () => void run(onDelete, false), shortcut: 'Del' }
  )
  const selectedProperty = property ? schema[property] : undefined
  const matches = menuItems.filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase()))
  const screenLabel = screen === 'rename' ? 'Rename record' :
    screen === 'open' ? 'Open in' : screen === 'property' ? selectedProperty?.name : 'Edit property'

  return <div ref={panel} popover="manual" role="dialog" aria-label="Record actions" data-db-popup="recordActions"
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.keyCode === 229 || event.target instanceof HTMLElement &&
          event.target.closest('[data-db-popup]:not([data-db-popup="recordActions"])')) return
      if (screen === 'actions' && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey &&
          (event.key === 'Delete' || event.key === 'Backspace') &&
          (!(event.target instanceof HTMLInputElement) || !query && event.key === 'Delete')) {
        event.preventDefault()
        event.stopPropagation()
        if (!event.repeat) void run(onDelete, false)
        return
      }
      if (screen !== 'actions' && screen !== 'open' && screen !== 'properties') return
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-record-menu-item]:enabled'))
      if (!controls.length) return
      const index = controls.indexOf(document.activeElement as HTMLButtonElement)
      const enterSubmenu = event.key === 'ArrowRight' && index >= 0 && controls[index].dataset.recordMenuNext === 'true'
      const submitSearch = event.key === 'Enter' && document.activeElement instanceof HTMLInputElement
      if (enterSubmenu || submitSearch) {
        event.preventDefault()
        event.stopPropagation()
        controls[Math.max(index, 0)].click()
      } else if (event.key === 'ArrowLeft' && screen !== 'actions') {
        event.preventDefault()
        event.stopPropagation()
        back()
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopPropagation()
        const step = event.key === 'ArrowDown' ? 1 : -1
        controls[index === -1 ? (step > 0 ? 0 : controls.length - 1) : (index + step + controls.length) % controls.length].focus()
      }
    }}
    className="topia-scroller fixed inset-auto m-0 max-h-[calc(100dvh-12px)] w-64 max-w-[calc(100vw-12px)] overflow-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--text-primary)] shadow-xl">
    {screen === 'actions' ? <>
      <label className="mb-1.5 flex items-center gap-1.5 rounded bg-[var(--bg-sidebar)] px-2 text-[var(--text-muted)] focus-within:ring-1 focus-within:ring-[var(--accent-blue)]">
        <Search size={14} aria-hidden />
        <input data-record-menu-focus aria-label="Search record actions" placeholder="Search actions…" value={query}
          onChange={event => setQuery(event.target.value)} className="selectable-text min-w-0 flex-1 bg-transparent py-1.5 text-[var(--text-primary)] outline-none" />
      </label>
      {count !== undefined && count > 1 && <p className="px-2 py-1 text-xs text-[var(--text-secondary)]">{count} records selected</p>}
      {matches.map(item => <button key={item.label} type="button" data-record-menu-item={item.label} data-record-menu-next={item.next}
        disabled={pending} onClick={item.activate} data-shortcut={item.shortcut} aria-keyshortcuts={item.shortcut ? 'Delete' : undefined}
        className={actionClass + ' after:text-xs after:text-[var(--text-muted)] after:content-[attr(data-shortcut)]'}>
        <span className="shrink-0 text-[var(--text-secondary)]" aria-hidden>{item.icon}</span>
        <span className="min-w-0 flex-1">{item.label}</span>
        {item.next && <ChevronRight size={14} aria-hidden />}
      </button>)}
      {!matches.length && <p role="status" className="px-2 py-1.5 text-[var(--text-secondary)]">No matching actions</p>}
    </> : <>
      <button type="button" data-record-menu-focus={screen !== 'rename' || undefined} onClick={back}
        className="mb-1 flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left font-medium hover:bg-[var(--bg-hover)]">
        <ChevronLeft size={15} aria-hidden />{screenLabel}
      </button>
      {screen === 'rename' && <form className="space-y-1.5 p-1" onSubmit={event => {
        event.preventDefault()
        const value = draft.current
        if (!value) return
        if (title === value.text.initialText) { onClose(true); return }
        void run(() => onRename(value.text.update(title), value.expected))
      }}>
        <input type="text" data-record-menu-focus aria-label="Record name" value={title} className={fieldClass}
          onFocus={event => event.currentTarget.select()}
          onChange={event => setTitle(event.target.value)}
          onInput={event => {
            const input = event.currentTarget
            const { isComposing, inputType } = event.nativeEvent as InputEvent
            if (!isComposing) draft.current?.text.update(input.value, input.selectionEnd ?? undefined, inputType)
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault()
          }} />
        <button type="submit" className="rounded bg-[var(--accent-blue)] px-2 py-1 text-white disabled:opacity-40" disabled={pending}>Save name</button>
      </form>}
      {screen === 'open' && ([
        ['Side peek', 'side'], ['Center peek', 'center'], ['Full page', 'full'], ['New tab', 'full', true]
      ] as const).map(([label, mode, newTab]) => <button type="button" key={label} data-record-menu-item="" className={actionClass}
        onClick={() => { onClose(true); onOpen(mode, newTab) }}>
        {mode === 'side' ? <PanelRightOpen size={15} aria-hidden /> : <ArrowUpRight size={15} aria-hidden />}{label}
      </button>)}
      {screen === 'properties' && Object.values(schema).filter(field => editable.has(field.type)).map(field => {
        const Icon = propertyIcon(field)
        return <button key={field.id} type="button" data-record-menu-item={field.id} data-record-menu-next="true" className={actionClass}
          onClick={() => { setProperty(field.id); changeScreen('property') }}>
          <Icon size={15} aria-hidden /><span className="min-w-0 flex-1 truncate">{field.name}</span><ChevronRight size={14} aria-hidden />
        </button>
      })}
      {screen === 'property' && selectedProperty && <DismissOutsideParent.Provider value={outside => {
        if (!panel.current?.contains(outside)) onClose(false)
      }}>
        <div data-record-menu-editor="" className="rounded border border-[var(--border-subtle)] p-1">
          <PropertyCell row={row} property={selectedProperty} schema={schema} relatedRowsById={relatedRowsById} relationships={relationships}
            onChange={value => {
              setError('')
              void onChangeProperty(selectedProperty.id, value).catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
            }}
            onEditOption={(id, edit) => onEditOption(selectedProperty.id, id, edit)}
            onCreateAndSelectOption={name => onCreateOption(selectedProperty.id, name)}
            onOpenRelatedRow={(id, newTab) => { onClose(false); onOpenRelated(id, newTab) }} />
        </div>
      </DismissOutsideParent.Provider>}
    </>}
    {error && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{error}</p>}
  </div>
}
