import { useLayoutEffect, useRef } from 'react'
import { registerDismissibleLayer } from '@topia/core/overlay'

// The root contains both the trigger and its panel, so a second trigger click still toggles normally.
export function useDatabaseLayer<T extends HTMLElement>(open: boolean, close: () => void, onEscape?: () => boolean) {
  const root = useRef<T>(null)
  const dismiss = useRef(close)
  const escape = useRef(onEscape)
  useLayoutEffect(() => { dismiss.current = close; escape.current = onEscape }, [close, onEscape])
  useLayoutEffect(() => {
    const element = root.current
    if (!open || !element) return
    return registerDismissibleLayer(element, {
      onDismiss(reason) {
        if (reason === 'escape' && escape.current?.()) return
        dismiss.current()
        if (reason === 'escape') {
          element.querySelector<HTMLElement>('[data-layer-trigger]')?.focus({ preventScroll: true })
        }
      }
    })
  }, [open])
  return root
}
