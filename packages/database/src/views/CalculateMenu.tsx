import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight, Sigma } from 'lucide-react'
import { getColumnAggregationOptions, type PropertySchema } from '@topia/core/shared'
import { registerDismissibleLayer } from '@topia/core/overlay'

interface CalculateMenuProps {
  property: PropertySchema
  variant: 'footer' | 'header'
  current: string
  result?: ReactNode
  onApply: (next: string, expected: string) => Promise<void>
  onDone?: () => void
  onDismissParent?: () => void
}

// The submenu remains a DOM descendant of the column panel when promoted to
// the native top layer. Both panels can therefore distinguish the same gesture.
function placeMenu(panel: HTMLElement, button: HTMLElement, header: boolean) {
  const rect = button.getBoundingClientRect()
  const parent = header ? button.closest('[data-db-popup="column"]')?.getBoundingClientRect() : undefined
  const margin = 6
  const gap = 2
  const maxY = innerHeight - margin
  const width = panel.offsetWidth
  const left = parent ? parent.left - gap - width : 0
  const right = parent ? parent.right + gap : 0
  const beside = parent && (right + width <= innerWidth - margin || left >= margin)
  const x = beside ? (right + width <= innerWidth - margin ? right : left) : rect.left
  const above = Math.max(0, rect.top - margin - gap)
  const below = Math.max(0, maxY - rect.bottom - gap)
  const flip = !beside && below < panel.scrollHeight + 2 && above > below
  panel.style.maxHeight = Math.max(1, beside ? innerHeight - 2 * margin : flip ? above : below) + 'px'
  const y = beside ? rect.top : flip ? rect.top - gap - panel.offsetHeight : rect.bottom + gap
  panel.style.left = Math.max(margin, Math.min(x, innerWidth - margin - width)) + 'px'
  panel.style.top = Math.max(margin, Math.min(y, maxY - panel.offsetHeight)) + 'px'
}

export function CalculateMenu({ property, variant, current, result, onApply, onDone, onDismissParent }: CalculateMenuProps) {
  const options = getColumnAggregationOptions(property.type)
  const groups = new Map<string, typeof options[number][]>()
  for (const option of options) {
    const group = groups.get(option.group)
    if (group) group.push(option)
    else groups.set(option.group, [option])
  }
  const header = variant === 'header'
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const parentDismiss = useRef(onDismissParent)
  const hover = useRef<ReturnType<typeof setTimeout>>(undefined)
  const focusOnOpen = useRef(false)
  const typed = useRef({ prefix: '', time: 0 })
  const session = useRef(0)
  const busy = useRef(false)
  const [expected, setExpected] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(current)
  const open = expected !== null
  const selected = error ? current : expected ?? current
  const selectedLabel = options.find(option => option.id === current)?.label ?? current
  const activeId = options.some(option => option.id === active) ? active : options[0]?.id
  const label = 'Calculate ' + property.name

  function stopHover() { clearTimeout(hover.current) }
  function begin(focus: boolean) {
    stopHover()
    if (open) return
    session.current++
    typed.current.prefix = ''
    focusOnOpen.current = focus
    setActive(current)
    setError('')
    setExpected(current)
  }
  function close(restore: boolean) {
    stopHover()
    session.current++
    busy.current = false
    setPending(false)
    setExpected(null)
    if (restore) trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => { parentDismiss.current = onDismissParent }, [onDismissParent])
  useLayoutEffect(() => () => { stopHover(); session.current++ }, [])

  useLayoutEffect(() => {
    const popup = panel.current
    const button = trigger.current
    const wrapper = root.current
    if (!open || !popup || !button || !wrapper) return
    popup.showPopover()
    const position = () => placeMenu(popup, button, header)
    position()
    const initial = popup.querySelector<HTMLElement>('[tabindex="0"]')
    if (focusOnOpen.current) initial?.focus({ preventScroll: true })
    initial?.scrollIntoView({ block: 'nearest' })
    const observer = new ResizeObserver(position)
    observer.observe(button)
    observer.observe(popup)
    window.addEventListener('resize', position)
    function scroll(event: Event) {
      if (!(event.target instanceof Node) || !popup!.contains(event.target)) position()
    }
    window.addEventListener('scroll', scroll, true)
    // Hover can open the panel while focus is still on the column's name input.
    // A keyboard move between two siblings never fires blur on this wrapper.
    function focusOutside(event: FocusEvent) {
      if (event.target instanceof Node && !wrapper!.contains(event.target)) close(false)
    }
    if (header) document.addEventListener('focusin', focusOutside)
    const unregister = registerDismissibleLayer(wrapper, {
      onDismiss(reason, target) {
        close(reason === 'escape')
        if (reason === 'outside' && header && target) {
          const parent = button.closest('[data-db-popup="column"]')
          const opener = button.closest('th')?.querySelector('[data-layer-trigger]')
          if (!parent?.contains(target) && !opener?.contains(target)) parentDismiss.current?.()
        }
      }
    })
    return () => {
      unregister()
      observer.disconnect()
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', scroll, true)
      if (header) document.removeEventListener('focusin', focusOutside)
      if (popup.matches(':popover-open')) popup.hidePopover()
    }
  }, [open, header])

  function finishSelection() {
    const done = header ? onDone : undefined
    close(!done)
    done?.()
  }

  function enterFromTrigger() {
    stopHover()
    if (!open) { begin(true); return }
    focusOnOpen.current = true
    panel.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
  }

  async function choose(next: string) {
    if (!open || busy.current) return
    if (next === selected) { finishSelection(); return }
    const started = session.current
    busy.current = true
    setPending(true)
    try {
      await onApply(next, selected)
      if (session.current === started) finishSelection()
    } catch (cause) {
      if (session.current === started) setError(cause instanceof Error ? cause.message || 'Calculation could not be saved.' : String(cause))
    } finally {
      if (session.current === started) {
        busy.current = false
        setPending(false)
      }
    }
  }

  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return
    if (header && event.key === 'ArrowLeft') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    const buttons = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])
    if (!buttons.length) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) typed.current.prefix = ''
    let next: number
    switch (event.key) {
      case 'Home': next = 0; break
      case 'End': next = buttons.length - 1; break
      case 'ArrowDown': next = (index + 1) % buttons.length; break
      case 'ArrowUp': next = index <= 0 ? buttons.length - 1 : index - 1; break
      default: {
        if (event.shiftKey || event.key === ' ' || Array.from(event.key).length !== 1) return
        const letter = event.key.toLocaleLowerCase()
        const now = performance.now()
        const prefix = (now - typed.current.time < 700 ? typed.current.prefix : '') + letter
        const cycle = Array.from(prefix).every(character => character === letter)
        const search = cycle ? letter : prefix
        typed.current = { prefix: search, time: now }
        const start = Math.max(0, cycle ? index + 1 : index)
        next = -1
        for (let offset = 0; offset < buttons.length; offset++) {
          const candidate = (start + offset) % buttons.length
          if (buttons[candidate].textContent.trim().toLocaleLowerCase().startsWith(search)) {
            next = candidate
            break
          }
        }
        if (next < 0) return
      }
    }
    event.preventDefault()
    event.stopPropagation()
    buttons[next].focus({ preventScroll: true })
    buttons[next].scrollIntoView({ block: 'nearest' })
  }

  return <div ref={root} className="min-w-0"
    onBlur={event => {
      if (open && event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close(false)
    }}
    onPointerEnter={event => {
      stopHover()
      if (header && !open && event.pointerType === 'mouse') hover.current = setTimeout(() => begin(false), 140)
    }}
    onPointerLeave={event => {
      stopHover()
      if (header && open && !focusOnOpen.current && event.pointerType === 'mouse' && !busy.current && !error) {
        // Allow a diagonal trip across sibling rows and the gap to the submenu.
        hover.current = setTimeout(() => close(false), 360)
      }
    }}>
    <button ref={trigger} type="button" aria-label={label} data-calculate-trigger={variant} aria-controls={open ? id : undefined}
      aria-expanded={open} aria-haspopup="menu" data-inactive={(!header && current === 'none') || undefined}
      onClick={event => {
        if (header && open && !focusOnOpen.current && event.detail === 0) enterFromTrigger()
        else if (open) close(true)
        else begin(true)
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (header && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
          stopHover()
          if (open) close(false)
          return
        }
        const enter = header ? event.key === 'ArrowRight' : ['ArrowUp', 'ArrowDown'].includes(event.key)
        if (!enter) return
        event.preventDefault()
        event.stopPropagation()
        enterFromTrigger()
      }}
      className={header
        ? 'flex min-h-7 w-full items-center gap-2.5 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] aria-expanded:bg-[var(--bg-hover)]'
        : 'flex min-w-0 max-w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11.5px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]' + (current === 'none' && !open ? ' opacity-0 group-hover/calc:opacity-100 group-focus-within/calc:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100' : '')}>
      {header && <Sigma aria-hidden size={15} className="shrink-0 text-[var(--text-secondary)]" />}
      <span className="min-w-0 truncate">{header || current === 'none' ? 'Calculate' : selectedLabel}</span>
      {!header && current !== 'none' && result != null && <span data-calculate-result="" className="max-w-full shrink-0 truncate font-medium tabular-nums text-[var(--text-primary)]">{result}</span>}
      {header ? <ChevronRight aria-hidden size={14} className="ml-auto shrink-0" /> : current === 'none' && <ChevronDown aria-hidden size={12} className="shrink-0" />}
    </button>
    {open && <div ref={panel} id={id} popover="manual" role="menu" aria-label={label} aria-busy={pending}
      data-db-popup="calculate" onKeyDown={navigate}
      className="fixed inset-auto m-0 w-52 max-w-[calc(100vw-12px)] overflow-y-auto overscroll-contain rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-left text-[13px] font-normal text-[var(--text-primary)] shadow-xl">
      {[...groups].map(([name, items]) => <div key={name} role="group" aria-label={name}
        className="border-t border-[var(--border-subtle)] py-1 first:border-t-0">
        <div aria-hidden className="px-2 pb-0.5 text-[11px] font-medium capitalize text-[var(--text-muted)]">{name}</div>
        {items.map(option => <button type="button" key={option.id} role="menuitemradio" aria-checked={option.id === selected}
          aria-disabled={pending} data-aggregation-id={option.id} tabIndex={option.id === activeId ? 0 : -1}
          onFocus={() => setActive(option.id)} onClick={() => void choose(option.id)}
          className="flex min-h-7 w-full items-center justify-between gap-2 rounded px-2 text-left hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]">
          {option.label}{option.id === selected && <Check aria-hidden size={14} />}
        </button>)}
      </div>)}
      {error && <p role="alert" className="break-words border-t border-[var(--border-subtle)] px-2 py-1 text-xs">{error}</p>}
    </div>}
  </div>
}
