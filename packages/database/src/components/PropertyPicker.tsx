import { createContext, useCallback, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, Ellipsis, GripVertical, Plus } from 'lucide-react'
import type { DatabaseOptionEdit, SelectOption } from '@topia/core/shared'
import { OptionEditor } from './OptionEditor.js'
import { registerDismissibleLayer } from '@topia/core/overlay'

export const EndGridPicker = createContext<((restoreFocus: boolean) => void) | undefined>(undefined)

export const DismissOutsideParent = createContext<((target: Node) => void) | undefined>(undefined)

export function PropertyPopover({ kind, label, id, anchorElement, width, onClose, onOutsidePress, children }: {
  kind: string
  width?: number
  anchorElement?: HTMLElement
  label: string
  id: string
  onClose: (restoreFocus: boolean) => void
  onOutsidePress?: (target: Node) => void
  children: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onClose)
  const outsidePress = useRef(onOutsidePress)
  const dismissAncestor = useContext(DismissOutsideParent)
  const dismissIfOutside = useCallback((target: Node) => {
    const root = panel.current?.parentElement
    if (root && !root.contains(target)) {
      dismiss.current(false)
      outsidePress.current?.(target)
      dismissAncestor?.(target)
    }
  }, [dismissAncestor])
  useLayoutEffect(() => { dismiss.current = onClose; outsidePress.current = onOutsidePress }, [onClose, onOutsidePress])
  useLayoutEffect(() => {
    const popup = panel.current!
    const root = popup.parentElement!
    const trigger = root.querySelector<HTMLElement>('[data-layer-trigger]')!
    popup.showPopover()
    const position = () => {
      const anchor = (anchorElement?.isConnected ? anchorElement : trigger).getBoundingClientRect()
      const gap = 4
      const margin = 6
      if (kind === 'optionEditor' || kind === 'columnOptions') {
        const parentPanel = root.closest<HTMLElement>('[data-db-popup]')
        const parent = parentPanel?.getBoundingClientRect()
        if (parent) {
          const right = parent.right + gap
          const left = parent.left - gap - popup.offsetWidth
          if (right + popup.offsetWidth <= innerWidth - margin || left >= margin) {
            popup.style.maxHeight = Math.max(1, innerHeight - 2 * margin) + 'px'
            popup.style.left = (right + popup.offsetWidth <= innerWidth - margin ? right : left) + 'px'
            popup.style.top = Math.max(margin, Math.min(anchor.top, innerHeight - margin - popup.offsetHeight)) + 'px'
            return
          }
        }
      }
      const above = Math.max(0, anchor.top - gap - margin)
      const below = Math.max(0, innerHeight - anchor.bottom - gap - margin)
      const height = popup.scrollHeight + popup.offsetHeight - popup.clientHeight
      const flip = below < height && above > below
      popup.style.maxHeight = Math.max(1, flip ? above : below) + 'px'
      popup.style.left = Math.max(margin, Math.min(anchor.left, innerWidth - margin - popup.offsetWidth)) + 'px'
      popup.style.top = Math.max(margin, Math.min(innerHeight - margin - popup.offsetHeight,
        flip ? anchor.top - gap - popup.offsetHeight : anchor.bottom + gap)) + 'px'
    }
    position()
    popup.querySelector<HTMLElement>('[data-layer-initial-focus],input,textarea,button')?.focus({ preventScroll: true })
    const observer = new ResizeObserver(position)
    observer.observe(trigger)
    if (anchorElement) observer.observe(anchorElement)
    observer.observe(popup)
    window.addEventListener('resize', position)
    const scroll = (event: Event) => {
      if (!(event.target instanceof Node) || !popup.contains(event.target)) position()
    }
    window.addEventListener('scroll', scroll, true)
    // The shared layer stack delivers outside presses only to its top layer.
    // A press on the canvas dismisses the nested editor and its picker together;
    // a press inside the picker or Escape dismisses just the editor.
    const unregister = registerDismissibleLayer(root, {
      onDismiss: (reason, outsideTarget) => {
        if (reason === 'outside' && outsideTarget && anchorElement?.contains(outsideTarget)) return
        dismiss.current(reason === 'escape')
        if (reason === 'outside' && outsideTarget) {
          outsidePress.current?.(outsideTarget)
          dismissAncestor?.(outsideTarget)
        }
      }
    })
    return () => {
      unregister()
      observer.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', scroll, true)
      if (popup.matches(':popover-open')) popup.hidePopover()
    }
  }, [kind, dismissAncestor, anchorElement])

  return <div ref={panel} id={id} popover="manual" role="dialog" aria-label={label}
    data-db-popup={kind}
    onBlur={e => {
      if (e.relatedTarget instanceof Node && !anchorElement?.contains(e.relatedTarget) && !e.currentTarget.parentElement?.contains(e.relatedTarget)) {
        dismiss.current(false)
      }
    }}
    onClick={e => e.stopPropagation()}
    className="fixed inset-auto m-0 max-w-[calc(100vw-12px)] overflow-y-auto overscroll-contain rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-left text-[13px] text-[var(--text-primary)] shadow-xl"
    style={{width: width ?? (kind === 'filter' ? 520 : kind === 'formula' ? 320 : kind === 'date' ? 284 : 244)}}>
    <DismissOutsideParent.Provider value={dismissIfOutside}>{children}</DismissOutsideParent.Provider>
  </div>
}

interface Choice {
  id: string
  label: string
  content?: ReactNode
  selected: boolean
  option?: SelectOption
}

type EditOption = (optionId: string, edit: DatabaseOptionEdit) => Promise<void>
type DropTarget = { id: string; side: 'before' | 'after' }
const dragType = 'application/x-topia-option'

export function PickerChoices({ choices, multiple, label, choose, create, onCreated, clear, done, onEditOption, resetSearchOnChoose, afterSearch, manageOnly }: {
  choices: Choice[]
  multiple: boolean
  label: string
  choose?: (value: string) => void
  create?: (name: string) => void | Promise<void>
  onCreated?: () => void
  clear?: () => void
  done?: () => void
  onEditOption?: EditOption
  resetSearchOnChoose?: boolean
  afterSearch?: ReactNode
  manageOnly?: boolean
}) {
  const [query, setQuery] = useState('')
  const [activeKey, setActiveKey] = useState('')
  const [managed, setManaged] = useState<Choice | null>(null)
  const [drop, setDrop] = useState<DropTarget | null>(null)
  const [pending, setPending] = useState<'create' | 'move' | null>(null)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const mounted = useRef(false)
  const source = useRef<string | null>(null)
  const wasDragged = useRef(false)
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const term = query.trim()
  const normalized = term.toLocaleLowerCase()
  const visible = choices.filter(choice => choice.label.toLocaleLowerCase().includes(normalized))
  // A successful delete or filtered rename can refresh the parent before its
  // promise resolves. Keep the editor's DOM and anchor alive until focus returns.
  const displayed = managed && !visible.some(choice => choice.id === managed.id) ? [...visible, managed] : visible
  const items = displayed.map(choice => ({...choice, key: 'option:' + choice.id, run: () => {
    if (manageOnly) openEditor(choice)
    else choose?.(choice.option?.value ?? choice.id)
    if (resetSearchOnChoose) {
      setQuery('')
      setActiveKey('')
    }
  }}))

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function write(kind: 'create' | 'move', action: () => void | Promise<void>, success: () => void) {
    if (busy.current) return
    busy.current = true
    setPending(kind)
    setError('')
    try {
      await action()
      if (mounted.current) success()
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      busy.current = false
      if (mounted.current) setPending(null)
    }
  }

  if (create && term && !choices.some(option => option.label.toLocaleLowerCase() === normalized)) {
    items.push({key: 'create', id: 'create', label: 'Create “' + term + '”', selected: false, run: () => {
      void write('create', () => create(term), () => {
        setQuery('')
        setActiveKey('')
        search.current?.focus({preventScroll: true})
        onCreated?.()
      })
    }})
  }
  if (clear && !term) items.push({key: 'clear', id: 'clear', label: 'Clear', selected: false, run: clear})
  const index = items.length ? Math.max(0, items.findIndex(item => item.key === activeKey)) : -1
  useLayoutEffect(() => {
    const pane = list.current
    const row = pane?.children[index]
    if (!pane || !row || managed) return
    const viewport = pane.getBoundingClientRect()
    const bounds = row.getBoundingClientRect()
    if (bounds.top < viewport.top) pane.scrollTop += bounds.top - viewport.top
    else if (bounds.bottom > viewport.bottom) pane.scrollTop += bounds.bottom - viewport.bottom
  }, [index, query, managed])

  function openEditor(choice: Choice) {
    if (!choice.option || !onEditOption || busy.current) return
    setError('')
    setActiveKey('option:' + choice.id)
    setManaged(choice)
  }

  function closeEditor(restoreFocus: boolean) {
    if (restoreFocus) search.current?.focus({preventScroll: true})
    setManaged(null)
  }

  function resetDrag() {
    source.current = null
    setDrop(null)
  }

  function dropSide(event: React.DragEvent<HTMLElement>): DropTarget['side'] {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  }

  return <>
    <input ref={search} role="combobox" aria-label={'Search ' + label} aria-expanded="true" aria-autocomplete="list"
      aria-controls={listId} aria-activedescendant={index >= 0 ? listId + '-' + index : undefined}
      placeholder={manageOnly && create ? 'Search or add an option…' : 'Search…'} value={query} readOnly={Boolean(pending)}
      onChange={e => { setQuery(e.target.value); setActiveKey(''); setError('') }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        const item = items[index]
        const input = e.currentTarget
        if (e.key === 'ArrowRight' && item?.option && onEditOption && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey &&
            input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
          e.preventDefault()
          e.stopPropagation()
          openEditor(item)
          return
        }
        if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        if (busy.current || !item) return
        if (e.key === 'Enter') item.run()
        else setActiveKey(items[Math.max(0, Math.min(items.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))].key)
      }}
      className="selectable-text mb-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 outline-none focus:border-[var(--accent-blue)]" />
    {afterSearch}
    {manageOnly && <div className="flex items-center justify-between px-2 pb-1 text-xs font-medium text-[var(--text-secondary)]">
      Options
      {create && <button type="button" aria-label="Add option" title="Add option" disabled={Boolean(pending)}
        onClick={() => { search.current?.focus(); search.current?.select() }}
        className="grid size-6 place-items-center rounded hover:bg-[var(--bg-hover)]"><Plus size={15} aria-hidden /></button>}
    </div>}
    <div ref={list} id={listId} role="listbox" aria-label={label} aria-multiselectable={multiple} aria-busy={Boolean(pending)}
      className="max-h-56 overflow-y-auto overscroll-contain">
      {items.map((item, i) => {
        const option = item.option
        const editable = Boolean(option && onEditOption)
        const isManaged = editable && managed?.id === item.id
        return <div key={item.key} role="presentation" data-option-row={option?.id}
          data-drop-side={drop?.id === item.id ? drop.side : undefined}
          className="group/choice flex min-h-7 items-center rounded hover:bg-[var(--bg-hover)] data-[drop-side=before]:shadow-[inset_0_2px_var(--accent-blue)] data-[drop-side=after]:shadow-[inset_0_-2px_var(--accent-blue)]"
          onDragOver={e => {
            if (!editable || !source.current || source.current === item.id || busy.current) return
            e.preventDefault()
            e.stopPropagation()
            e.dataTransfer.dropEffect = 'move'
            const side = dropSide(e)
            if (drop?.id !== item.id || drop.side !== side) setDrop({id: item.id, side})
          }}
          onDragLeave={e => {
            if (drop?.id === item.id && !(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setDrop(null)
          }}
          onDrop={e => {
            const id = source.current
            if (!editable || !onEditOption || !id || e.dataTransfer.getData(dragType) !== id) return
            e.preventDefault()
            e.stopPropagation()
            const side = dropSide(e)
            resetDrag()
            if (id === item.id) return
            setActiveKey('option:' + id)
            search.current?.focus({preventScroll: true})
            void write('move', () => onEditOption(id, {action: 'move', targetId: item.id, side}), () => {})
          }}>
          <button type="button" role="option" tabIndex={-1} draggable={editable && !managed && !pending}
            id={listId + '-' + i} aria-selected={item.selected} data-active={index === i} data-choice={item.key}
            onDragStart={e => {
              if (!editable || managed || busy.current) { e.preventDefault(); return }
              e.stopPropagation()
              source.current = item.id
              wasDragged.current = true
              e.dataTransfer.setData(dragType, item.id)
              e.dataTransfer.effectAllowed = 'move'
              setActiveKey(item.key)
            }}
            onDragEnd={e => {
              e.stopPropagation()
              resetDrag()
              search.current?.focus({preventScroll: true})
            }}
            onMouseDown={e => {
              wasDragged.current = false
              if (!editable) e.preventDefault()
            }}
            onMouseMove={() => { if (!source.current && !managed) setActiveKey(item.key) }}
            onClick={e => {
              if (busy.current || (wasDragged.current && e.detail > 0)) return
              search.current?.focus({preventScroll: true})
              item.run()
            }}
            className="flex min-h-7 min-w-0 flex-1 items-center justify-between gap-2 rounded px-2 py-1 text-left data-[active=true]:bg-[var(--bg-hover)]">
            <span className="flex min-w-0 items-center gap-2">
              {manageOnly && option && <GripVertical size={15} aria-hidden className="shrink-0 cursor-grab text-[var(--text-muted)]" />}
              <span className="min-w-0 truncate">{item.content ?? item.label}</span>
            </span>
            {item.selected && <span aria-hidden="true">✓</span>}
          </button>
          {option && onEditOption && <div data-option-tools="" className="relative shrink-0">
            <button type="button" data-layer-trigger aria-label={'Edit option ' + item.label} aria-haspopup="dialog"
              aria-expanded={isManaged} disabled={Boolean(pending)}
              className={'mr-1 grid size-6 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-active)] ' +
                (manageOnly ? '' : 'opacity-0 group-hover/choice:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100')}
              onMouseDown={e => e.preventDefault()} onClick={() => isManaged ? closeEditor(true) : openEditor(item)}>
              {manageOnly ? <ChevronRight size={15} aria-hidden /> : <Ellipsis size={15} aria-hidden />}
            </button>
            {isManaged && <OptionEditor option={option} previousId={visible[i - 1]?.id} nextId={visible[i + 1]?.id}
              onCommit={edit => onEditOption(option.id, edit)} onClose={closeEditor} />}
          </div>}
        </div>
      })}
    </div>
    {pending && <div role="status" className="px-2 py-1 text-[12px] text-[var(--text-muted)]">{pending === 'create' ? 'Creating option…' : 'Moving option…'}</div>}
    {error && <div role="alert" className="px-2 py-1 text-[12px] text-[var(--accent-red)]">{error}</div>}
    {!items.length && <div role="status" className="px-2 py-2 text-[var(--text-muted)]">No results</div>}
    {done && <button type="button" disabled={Boolean(pending)} onClick={done} className="mt-1 w-full rounded py-1 text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">Done</button>}
  </>
}
