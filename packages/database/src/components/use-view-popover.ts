import { useLayoutEffect, useRef } from 'react'
import { registerDismissibleLayer } from '@topia/core/overlay'

export function useViewPopover(anchor: Element, onDismiss: (escape: boolean) => void,
  { point, closeOnAnchor = false }: { point?: { x: number; y: number }; closeOnAnchor?: boolean } = {}) {
  const panel = useRef<HTMLDivElement>(null)
  const dismiss = useRef(onDismiss)
  useLayoutEffect(() => { dismiss.current = onDismiss }, [onDismiss])

  useLayoutEffect(() => {
    const popup = panel.current
    if (!popup) return
    popup.showPopover()
    const position = () => {
      const rect = anchor.getBoundingClientRect()
      const below = (point?.y ?? rect.bottom) + 4
      const top = below + popup.offsetHeight < innerHeight - 6 ? below : (point?.y ?? rect.top) - popup.offsetHeight - 4
      popup.style.left = Math.max(6, Math.min(point?.x ?? rect.left, innerWidth - popup.offsetWidth - 6)) + 'px'
      popup.style.top = Math.max(6, top) + 'px'
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(popup)
    resize.observe(anchor)
    window.addEventListener('scroll', position, true)
    window.addEventListener('resize', position)
    const unregister = registerDismissibleLayer(popup, {
      contains: target => !closeOnAnchor && anchor.contains(target),
      onDismiss: reason => dismiss.current(reason === 'escape')
    })
    return () => {
      unregister()
      resize.disconnect()
      window.removeEventListener('scroll', position, true)
      window.removeEventListener('resize', position)
      if (popup.matches(':popover-open')) popup.hidePopover()
    }
  }, [anchor, closeOnAnchor, point])

  return panel
}
