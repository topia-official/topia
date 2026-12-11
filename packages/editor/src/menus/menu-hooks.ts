import { useLayoutEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import { registerDismissibleLayer } from '@topia/core/overlay'

export type MenuAnchor = () => DOMRect
type Placement = 'below' | 'above' | 'left' | 'right' | 'pointer'
type DismissReason = 'outside' | 'escape'

export function selectionScrollPane(owner?: HTMLElement | null): HTMLElement | undefined {
  for (let pane = owner?.parentElement; pane; pane = pane.parentElement) {
    if (/^(auto|scroll|overlay)$/.test(getComputedStyle(pane).overflowY)) return pane
  }
}

// Fixed menus also occur inside independently scrolling side-peeks. Resolve both
// anchor and panel dimensions again when the selection, viewport or content moves.
export function useMenuPosition<T extends HTMLElement>(anchor: MenuAnchor, placement: Placement, heightLimit?: number, boundary?: HTMLElement) {
  const ref = useRef<T>(null)
  const update = (): void => {
    const panel = ref.current
    if (!panel) return
    const atPointer = placement === 'pointer'
    const gap = atPointer ? 1 : 5
    const margin = atPointer ? 2 : 8
    const pane = boundary?.getBoundingClientRect()
    const left = Math.max(0, pane?.left ?? 0)
    const top = Math.max(0, pane?.top ?? 0)
    const right = Math.min(document.documentElement.clientWidth, pane?.right ?? Infinity)
    const bottom = Math.min(document.documentElement.clientHeight, pane?.bottom ?? Infinity)
    const available = Math.max(1, bottom - top - margin * 2)
    const r = anchor()
    const outside = pane && (r.bottom <= top || r.top >= bottom || r.right <= left || r.left >= right)
    panel.style.visibility = outside && !panel.contains(document.activeElement) ? 'hidden' : ''
    if (panel.style.visibility === 'hidden') return
    panel.style.maxWidth = Math.max(1, right - left - margin * 2) + 'px'
    const anchorTop = pane ? Math.max(top, Math.min(r.top, bottom)) : r.top
    const anchorBottom = pane ? Math.max(top, Math.min(r.bottom, bottom)) : r.bottom
    const preferredHeight = Math.min(heightLimit ?? available, panel.scrollHeight + 2)
    const above = Math.max(0, anchorTop - gap - margin - top)
    const below = Math.max(0, bottom - margin - anchorBottom - gap)
    const vertical = atPointer || placement === 'above' || placement === 'below'
    const openAbove = placement === 'above'
      ? above >= preferredHeight || above > below
      : below < preferredHeight && above > below
    panel.style.maxHeight = Math.min(heightLimit ?? available, available,
      vertical ? Math.max(1, openAbove ? above : below) : available) + 'px'
    const size = panel.getBoundingClientRect()
    const leftSpace = r.left - gap - margin - left
    const rightSpace = right - margin - gap - r.right
    const openLeft = placement === 'left'
      ? leftSpace >= size.width || leftSpace > rightSpace
      : rightSpace < size.width && leftSpace > rightSpace
    const x = atPointer ? (openLeft ? r.left - gap - size.width : r.right + gap) : vertical
      ? placement === 'above' ? r.left + (r.width - size.width) / 2 : r.left
      : openLeft ? r.left - gap - size.width : r.right + gap
    const y = vertical ? openAbove ? anchorTop - gap - size.height : anchorBottom + gap : anchorTop
    panel.style.left = Math.max(left + margin, Math.min(x, right - size.width - margin)) + 'px'
    panel.style.top = Math.max(top + margin, Math.min(y, bottom - size.height - margin)) + 'px'
  }
  const latest = useRef(update)
  latest.current = update
  useLayoutEffect(update)
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return
    const refresh = () => latest.current()
    const observer = new ResizeObserver(refresh)
    observer.observe(panel)
    if (boundary) observer.observe(boundary)
    window.addEventListener('resize', refresh)
    window.addEventListener('scroll', refresh, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', refresh)
      window.removeEventListener('scroll', refresh, true)
    }
  }, [boundary])
  return ref
}

export function useMenuDismiss(
  ref: RefObject<HTMLElement | null>, close: (reason: DismissReason) => void, consumeOutside = false
) {
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    if (!ref.current) return
    return registerDismissibleLayer(ref.current, {
      consumeOutside, onDismiss: reason => latest.current(reason)
    })
  }, [ref, consumeOutside])
}

export function useActiveOption(ref: RefObject<HTMLElement | null>, index: number, query: string, options?: readonly unknown[]) {
  useLayoutEffect(() => {
    const panel = ref.current
    const option = panel?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!panel || !option) return
    option.scrollIntoView({ block: 'nearest', inline: 'nearest', container: 'nearest' } as ScrollIntoViewOptions)
  }, [ref, index, query, options])
}

export function moveMenuFocus(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  if (!buttons.length) return
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : index < 0 ? (event.key === 'ArrowDown' ? 0 : buttons.length - 1)
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
  event.preventDefault()
  event.stopPropagation()
  buttons[next]?.focus()
}
