import { useLayoutEffect, type RefObject } from 'react'

export interface DatabaseViewport {
  top?: number
  left?: number
}

export function useDatabaseViewport(
  root: RefObject<HTMLElement | null>,
  pageScroller: RefObject<HTMLElement | null> | undefined,
  positions: Map<string, DatabaseViewport> | undefined,
  key: string | undefined,
  layoutIdentity: string | undefined,
  restoreTop: boolean
) {
  useLayoutEffect(() => {
    if (!positions || !key || !root.current) return
    const horizontal = root.current.querySelector<HTMLElement>('[data-table-scroll], [data-board], [data-timeline-scroll]')
    const vertical = pageScroller?.current
    const saved = positions.get(key)
    const restore = () => {
      if (horizontal && saved?.left !== undefined) horizontal.scrollLeft = saved.left
      if (vertical && restoreTop) vertical.scrollTop = saved?.top ?? 0
    }
    restore()
    // A newly mounted time grid can set its own anchor during layout.
    let ready = !saved
    const frame = saved && requestAnimationFrame(() => {
      restore()
      ready = true
    })

    const rememberLeft = () => {
      if (ready && horizontal) positions.set(key, { ...positions.get(key), left: horizontal.scrollLeft })
    }
    const rememberTop = () => {
      if (ready && vertical) positions.set(key, { ...positions.get(key), top: vertical.scrollTop })
    }
    horizontal?.addEventListener('scroll', rememberLeft, { passive: true })
    vertical?.addEventListener('scroll', rememberTop, { passive: true })
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      horizontal?.removeEventListener('scroll', rememberLeft)
      vertical?.removeEventListener('scroll', rememberTop)
    }
  }, [root, pageScroller, positions, key, layoutIdentity, restoreTop])
}
