export type DismissReason = 'outside' | 'escape'

interface DismissOptions {
  onDismiss: (reason: DismissReason, outsideTarget?: Node) => void
  contains?: (target: Node) => boolean
  consumeOutside?: boolean
}

interface Layer {
  root: HTMLElement
  options: DismissOptions
}
const layers: Layer[] = []

// Only the foremost connected layer owns a gesture, including when its parent
// stays mounted (a property picker in a record drawer, for example).
function topLayer(): Layer | undefined {
  const modal = Array.from(document.querySelectorAll('dialog:modal')).at(-1)
  return layers.findLast(layer => layer.root.isConnected && (!modal || modal.contains(layer.root)))
}

function onKey(event: KeyboardEvent): void {
  const layer = topLayer()
  if (!layer || event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  event.stopImmediatePropagation()
  layer.options.onDismiss('escape')
}

function onOutside(event: PointerEvent): void {
  const layer = topLayer()
  const target = event.target
  if (!layer || !(target instanceof Node) || layer.root.contains(target) || layer.options.contains?.(target)) return
  if (layer.options.consumeOutside) {
    event.preventDefault()
    event.stopImmediatePropagation()
    // Chromium still emits click after a cancelled pointerdown. Consume only
    // this gesture, releasing the guard on the next press or cancellation.
    const guard = new AbortController()
    const stopClick = (next: MouseEvent): void => {
      if (next.detail === 0) return
      next.preventDefault()
      next.stopImmediatePropagation()
      guard.abort()
    }
    window.addEventListener('click', stopClick, { capture: true, signal: guard.signal })
    // Restoring focus while dismissing blurs the menu input synchronously.
    // That element blur belongs to this same gesture, so it must leave the guard armed.
    window.addEventListener('blur', () => guard.abort(), { once: true, signal: guard.signal })
    for (const end of ['pointerdown', 'pointercancel']) {
      window.addEventListener(end, () => guard.abort(), { capture: true, once: true, signal: guard.signal })
    }
  }
  layer.options.onDismiss('outside', target)
}

export function registerDismissibleLayer(root: HTMLElement, options: DismissOptions): () => void {
  const layer = { root, options }
  layers.push(layer)
  window.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('keydown', onKey, true)
  return () => {
    const index = layers.indexOf(layer)
    if (index !== -1) layers.splice(index, 1)
    if (!layers.length) {
      window.removeEventListener('pointerdown', onOutside, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }
}
