import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ListTree } from 'lucide-react'
import { registerDismissibleLayer } from '@topia/core/overlay'
export { headingLevel as outlineHeadingLevel } from '@topia/core/shared'

export interface OutlineHeading {
  id: string
  level: number
  text: string
}

export function findOutlineHeading(root: HTMLElement, id: string): HTMLElement | undefined {
  const rows = root.querySelectorAll<HTMLElement>(`[data-outline-heading][data-block-id="${CSS.escape(id)}"]`)
  const row = Array.from(rows).find(node => ownsOutlineHeading(root, node))
  return row && headingContent(row)
}

function ownsOutlineHeading(root: HTMLElement, row: HTMLElement): boolean {
  return row.closest('[data-block-editor]') === root && !row.closest('[data-synced-mirror]')
}

function headingContent(row: HTMLElement): HTMLElement | undefined {
  return row.querySelector<HTMLElement>(':scope > [tabindex="-1"]') ?? undefined
}

interface PageOutlineProps {
  editor: RefObject<HTMLDivElement | null>
  headings: OutlineHeading[]
  onNavigate: (id: string) => void
}

export function PageOutline({ editor, headings, onNavigate }: PageOutlineProps) {
  const trigger = useRef<HTMLButtonElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLElement>(null)
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [currentId, setCurrentId] = useState<string>()

  useLayoutEffect(() => {
    const root = editor.current
    if (!root || !open) return
    const scroller = root.closest('.topia-scroller')
    const listedIds = new Set(headings.map(heading => heading.id))
    const headingsInPane = Array.from(root.querySelectorAll<HTMLElement>('[data-outline-heading]')).flatMap(row => {
      const id = row.dataset.blockId
      const content = id && listedIds.has(id) && ownsOutlineHeading(root, row) && headingContent(row)
      return id && content ? [{ id, content }] : []
    })
    let positions: { id: string; top: number }[] = []
    const scrollTop = () => scroller?.scrollTop ?? window.scrollY
    function update() {
      const threshold = scrollTop() + (scroller?.clientHeight ?? window.innerHeight) / 2 + 1
      setCurrentId((positions.findLast(position => position.top <= threshold) ?? positions[0])?.id)
    }
    function measure() {
      const origin = (scroller?.getBoundingClientRect().top ?? 0) - scrollTop()
      positions = headingsInPane.map(({ id, content }) => ({ id, top: content.getBoundingClientRect().top - origin }))
        .sort((a, b) => a.top - b.top)
      update()
    }
    let frame = 0
    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; update() })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    if (scroller) observer.observe(scroller)
    const scrollTarget = scroller ?? window
    scrollTarget.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      scrollTarget.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', measure)
    }
  }, [editor, headings, open])

  useLayoutEffect(() => {
    if (!open || !panel.current || !wrapper.current) return
    return registerDismissibleLayer(wrapper.current, {
      onDismiss(reason) {
        setOpen(false)
        if (reason === 'escape') trigger.current?.focus({ preventScroll: true })
      }
    })
  }, [open])

  return <div ref={wrapper} data-editor-menu="" data-page-find-ignore="" className="sticky top-10 z-20 h-0 min-w-0"
    onBlur={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
    <button ref={trigger} type="button" aria-label="Page outline" title="Page outline" data-page-outline=""
      aria-controls={open ? panelId : undefined} aria-expanded={open}
      onClick={() => setOpen(!open)}
      className="absolute -right-3 top-0 grid size-7 place-items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)]">
      <ListTree size={15} aria-hidden />
    </button>
    {open && <nav ref={panel} id={panelId} aria-label="On this page"
      className="topia-scroller absolute -right-3 top-9 max-h-[min(50vh,320px)] w-60 max-w-[calc(100%+12px)] overflow-auto rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 shadow-lg"
      onKeyDown={event => {
        if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
        const buttons = [...event.currentTarget.querySelectorAll('button')]
        const index = buttons.indexOf(event.target as HTMLButtonElement)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
          : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowUp' ? -1 : 1)))
        event.preventDefault()
        buttons[next]?.focus({ preventScroll: true })
        buttons[next]?.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions)
      }}>
      <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">On this page</div>
      {headings.map(heading => <button key={heading.id} type="button" data-outline-link={heading.id}
        aria-current={heading.id === currentId ? 'location' : undefined}
        style={{ paddingInlineStart: 8 + (heading.level - 1) * 12 }}
        onClick={() => { setOpen(false); onNavigate(heading.id) }}
        className="block w-full rounded px-2 py-1 text-start text-[13px] leading-snug wrap-anywhere text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] aria-[current=location]:font-medium aria-[current=location]:text-[var(--accent-blue)]">
        {heading.text || 'Untitled heading'}
      </button>)}
    </nav>}
  </div>
}
