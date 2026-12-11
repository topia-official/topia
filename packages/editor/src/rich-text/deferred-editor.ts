import { DOMSerializer } from 'prosemirror-model'
import type { RichText } from '@topia/core/shared'
import { richTextSchema } from './schema.js'
import { richTextToDoc } from './serializer.js'
import { serializeInlineEquationPreview } from './inline-equations.js'

const pending = new WeakMap<Element, () => void>()
const lastPreviewValue = new WeakMap<Element, RichText | undefined>()
const queued = new Set<Element>()
let observer: IntersectionObserver | undefined
let drainScheduled = false
let cachedSerializer: DOMSerializer | undefined

function getSerializer(): DOMSerializer {
  cachedSerializer ??= DOMSerializer.fromSchema(richTextSchema)
  return cachedSerializer
}

function scheduleDrain() {
  if (drainScheduled || !queued.size) return
  drainScheduled = true
  requestAnimationFrame(() => {
    drainScheduled = false
    const budgetEnd = performance.now() + 5
    for (const el of queued) {
      queued.delete(el)
      if (el.isConnected) pending.get(el)?.()
      if (performance.now() >= budgetEnd) break
    }
    if (queued.size) scheduleDrain()
  })
}

// Focus and keyboard navigation can reach a row before the next intersection notification.
export function activateNow(element: Element | null) {
  if (!element) return
  queued.delete(element)
  pending.get(element)?.()
}

// Mount only on explicit user interaction (pointerdown/focus) or programmatic activateNow.
// Ideal for dense SimpleTable cells where scrolling past 70+ tables should mount 0 editors.
export function activateOnInteract(element: HTMLElement, mount: (event?: Event) => (() => void) | void) {
  let dispose: (() => void) | void
  function stopWatching() {
    pending.delete(element)
    lastPreviewValue.delete(element)
    element.removeEventListener('pointerdown', activate, true)
    element.removeEventListener('focus', activate, true)
  }
  function activate(event?: Event) {
    stopWatching()
    dispose = mount(event)
  }
  pending.set(element, activate)
  element.addEventListener('pointerdown', activate, true)
  element.addEventListener('focus', activate, true)
  return () => { stopWatching(); dispose?.() }
}

// Mount lazily as the block approaches the viewport, time-sliced across animation frames
// so scrolling or opening a 1,000-block page never blocks the main thread.
export function activateOnApproach(element: HTMLElement, mount: (event?: Event) => (() => void) | void) {
  if (typeof IntersectionObserver === 'undefined') return mount()
  observer ??= new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        queued.add(entry.target)
      } else {
        queued.delete(entry.target)
      }
    }
    if (queued.size) scheduleDrain()
  }, { rootMargin: '120px' })

  let dispose: (() => void) | void
  function stopWatching() {
    pending.delete(element)
    lastPreviewValue.delete(element)
    queued.delete(element)
    observer?.unobserve(element)
    element.removeEventListener('pointerdown', activate, true)
    element.removeEventListener('focus', activate, true)
  }
  function activate(event?: Event) {
    stopWatching()
    dispose = mount(event)
  }
  pending.set(element, activate)
  element.addEventListener('pointerdown', activate, true)
  element.addEventListener('focus', activate, true)
  observer.observe(element)
  return () => { stopWatching(); dispose?.() }
}

// The preview uses the same marks and hard breaks as the live editor.
export function updateEditorPreview(element: HTMLElement, value: RichText | undefined) {
  if (!pending.has(element)) return
  if (lastPreviewValue.has(element) && lastPreviewValue.get(element) === value) return
  lastPreviewValue.set(element, value)
  const hasDollar = value?.some(([text]) => text.includes('$'))
  if (!value?.length || (value.length === 1 && !value[0][1]?.length && !hasDollar && !value[0][0].includes('\n'))) {
    element.textContent = value?.[0]?.[0] ?? ''
    return
  }
  const doc = richTextToDoc(value)
  const serializer = getSerializer()
  const document = element.ownerDocument
  const preview = hasDollar ? serializeInlineEquationPreview(doc, serializer, document)
    : serializer.serializeFragment(doc.content, { document })
  element.replaceChildren(preview)
}
