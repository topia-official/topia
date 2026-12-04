import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export function PinnedRecordProperties({ children }: { children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null)
  const cards = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  useLayoutEffect(() => {
    const viewport = track.current
    const content = cards.current
    if (!viewport || !content) return
    const update = () => {
      const left = viewport.scrollLeft > 1
      const right = viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1
      setEdges(previous => previous.left === left && previous.right === right ? previous : { left, right })
    }
    const resize = new ResizeObserver(update)
    resize.observe(viewport)
    resize.observe(content)
    viewport.addEventListener('scroll', update, { passive: true })
    update()
    return () => {
      resize.disconnect()
      viewport.removeEventListener('scroll', update)
    }
  }, [])

  function scroll(direction: -1 | 1) {
    const viewport = track.current
    if (!viewport) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    viewport.scrollBy({ left: direction * Math.max(128, viewport.clientWidth - 40), behavior: reduced ? 'instant' : 'smooth' })
  }

  const arrow = 'grid size-6 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] aria-disabled:opacity-30 focus-visible:outline-[var(--accent-blue)]'
  return <div data-record-pinned-properties role="group" aria-label="Pinned properties" className="min-w-0">
    <div className="flex min-h-6 items-center justify-between gap-2">
      <span className="text-[12px] text-[var(--text-muted)]">Pinned properties</span>
      {(edges.left || edges.right) && <div className="flex shrink-0 items-center gap-0.5">
        <button type="button" aria-label="Scroll pinned properties left" aria-disabled={!edges.left} className={arrow}
          onClick={() => { if (edges.left) scroll(-1) }}><ChevronLeft aria-hidden size={15} /></button>
        <button type="button" aria-label="Scroll pinned properties right" aria-disabled={!edges.right} className={arrow}
          onClick={() => { if (edges.right) scroll(1) }}><ChevronRight aria-hidden size={15} /></button>
      </div>}
    </div>
    <div ref={track} data-pinned-properties-track className="topia-scroller min-w-0 overflow-x-auto overscroll-x-contain py-1">
      <div ref={cards} className="flex w-max gap-2">{children}</div>
    </div>
  </div>
}
