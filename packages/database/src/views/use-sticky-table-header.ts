import { useLayoutEffect, type RefObject } from 'react'

export function useStickyTableHeader(
  grid: RefObject<HTMLTableElement | null>, toolbarRef: RefObject<HTMLDivElement | null>
) {
  useLayoutEffect(() => {
    const table = grid.current
    const header = table?.tHead
    const body = table?.tBodies[0]
    const toolbar = toolbarRef.current
    if (!table || !header || !body || !toolbar) return

    let offset = 0
    const update = () => {
      const headerBounds = header.getBoundingClientRect()
      const top = headerBounds.top - offset
      const available = body.getBoundingClientRect().bottom - top - headerBounds.height
      const next = Math.max(0, Math.min(available, toolbar.getBoundingClientRect().bottom - top))
      if (Math.abs(next - offset) < 0.01) return
      offset = next
      header.style.setProperty('--table-header-offset', `${offset}px`)
      header.toggleAttribute('data-table-header-pinned', offset > 0)
    }

    const pageScroll = (event: Event) => {
      if (event.target === document || (event.target instanceof Element && event.target.contains(toolbar))) update()
    }

    // The horizontal scroller owns sticky positioning for columns. Translate the original
    // header within the table so it can also follow the outer page's vertical scroll.
    const observer = new ResizeObserver(update)
    observer.observe(table)
    observer.observe(header)
    observer.observe(toolbar)
    window.addEventListener('scroll', pageScroll, { passive: true, capture: true })
    window.addEventListener('resize', update)
    update()
    return () => {
      observer.disconnect()
      window.removeEventListener('scroll', pageScroll, true)
      window.removeEventListener('resize', update)
      header.style.removeProperty('--table-header-offset')
      header.removeAttribute('data-table-header-pinned')
    }
  }, [grid, toolbarRef])
}
