import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { findPageMatches, type PageFindMatch } from './page-find-matches'

interface PageFindBarProps {
  scope: HTMLElement
  initialQuery: string
  restoreFocus: () => void
  onClose: () => void
}

const allHighlight = 'ln-page-find'
const currentHighlight = 'ln-page-find-current'
const currentAttribute = 'data-page-find-current'
const buttonClass = 'grid h-6 w-6 place-items-center rounded hover:bg-[var(--bg-hover)] disabled:opacity-40'

// A remounted editor gets new DOM nodes but keeps its block or database cell ID.
function locationKey(element: HTMLElement, scope: HTMLElement) {
  const path: string[] = []
  for (let node: HTMLElement | null = element; node && node !== scope; node = node.parentElement) {
    const { blockId, rowId, propertyId } = node.dataset
    if (rowId || blockId) {
      path.push(JSON.stringify([rowId, propertyId, blockId]))
      break
    }
    path.push(node.tagName + ':' + Array.prototype.indexOf.call(node.parentElement?.children ?? [], node))
  }
  return JSON.stringify(path)
}

// Native controls expose offsets but no DOM Range. Measure wrapped text in a
// temporary mirror inside the bar so the editor keeps its caret and selection.
function nativeRects(field: HTMLInputElement | HTMLTextAreaElement, from: number, to: number, bar: HTMLElement) {
  const style = getComputedStyle(field)
  const mirror = document.createElement('div')
  mirror.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;'
  for (const prop of ['font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-variant',
    'font-kerning', 'font-feature-settings', 'font-variation-settings', 'letter-spacing', 'line-height', 'word-spacing', 'word-break',
    'overflow-wrap', 'white-space', 'tab-size', 'text-align', 'text-indent', 'text-transform', 'direction', 'padding']) {
    mirror.style.setProperty(prop, style.getPropertyValue(prop))
  }
  mirror.style.width = field.clientWidth + 'px'
  if (field instanceof HTMLInputElement) mirror.style.whiteSpace = 'pre'
  const text = mirror.appendChild(document.createTextNode(field.value))
  bar.appendChild(mirror)
  try {
    const range = document.createRange()
    range.setStart(text, from)
    range.setEnd(text, to)
    const box = mirror.getBoundingClientRect()
    const lines = Array.from(range.getClientRects(), line => {
      const y = field instanceof HTMLInputElement
        ? (field.clientHeight - line.height + parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / 2
        : line.top - box.top
      return new DOMRect(line.left - box.left, y, line.width, line.height)
    })
    // Cache field-local fragments. Scrolling translates them without repeating
    // text layout or touching the control's real selection.
    return () => {
      const bounds = field.getBoundingClientRect()
      const x = bounds.left + field.clientLeft - field.scrollLeft
      const y = bounds.top + field.clientTop - field.scrollTop
      return lines.map(line => new DOMRect(x + line.x, y + line.y, line.width, line.height))
    }
  } finally {
    mirror.remove()
  }
}

function paintNativeRects(overlay: HTMLElement, field: HTMLElement, rects: DOMRect[]) {
  const origin = overlay.getBoundingClientRect()
  let { left, top, right, bottom } = origin
  // Inner table scrollers can clip one axis independently of the page pane.
  for (let node: HTMLElement | null = field; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    const bounds = node.getBoundingClientRect()
    if (node === field || style.overflowX !== 'visible') {
      const x = bounds.left + node.clientLeft
      left = Math.max(left, x)
      right = Math.min(right, x + node.clientWidth)
    }
    if (node === field || style.overflowY !== 'visible') {
      const y = bounds.top + node.clientTop
      top = Math.max(top, y)
      bottom = Math.min(bottom, y + node.clientHeight)
    }
  }
  const fragments = document.createDocumentFragment()
  for (const rect of rects) {
    const x = Math.max(rect.left, left)
    const y = Math.max(rect.top, top)
    const width = Math.min(rect.right, right) - x
    const height = Math.min(rect.bottom, bottom) - y
    if (width <= 0 || height <= 0) continue
    const span = document.createElement('span')
    Object.assign(span.style, { position: 'absolute', left: (x - origin.left) + 'px', top: (y - origin.top) + 'px',
      width: width + 'px', height: height + 'px', backgroundColor: 'rgba(255, 161, 61, 0.48)' })
    fragments.appendChild(span)
  }
  overlay.replaceChildren(fragments)
}

function surfaceText(element: HTMLElement) {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
    ? element.value : element.textContent ?? ''
}

function updatedOffset(before: string, after: string, from: number, to: number) {
  if (before === after) return from
  // An unchanged suffix containing the match moved by the net edit length.
  const shift = after.length - before.length
  if (from + shift >= 0 && after.endsWith(before.slice(from))) return from + shift
  if (after.startsWith(before.slice(0, to))) return from
  return Math.max(0, from + shift)
}

function reveal(scope: HTMLElement, match: PageFindMatch, rectForMatch: () => DOMRect) {
  const { element, range } = match
  // Re-measure after each inner scroller moves. Range geometry identifies the
  // matching line even when its paragraph is several screens tall.
  for (let parent: HTMLElement | null = range?.startContainer.parentElement ?? element;
    parent && scope.contains(parent); parent = parent.parentElement) {
    if (parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth) {
      const style = getComputedStyle(parent)
      const rect = rectForMatch()
      const bounds = parent.getBoundingClientRect()
      const top = bounds.top + parent.clientTop
      const left = bounds.left + parent.clientLeft
      if (/auto|scroll|hidden|overlay/.test(style.overflowY) &&
          (rect.top < top || rect.bottom > top + parent.clientHeight)) {
        parent.scrollTop += rect.top - top - Math.max(0, (parent.clientHeight - rect.height) / 2)
      }
      if (/auto|scroll|hidden|overlay/.test(style.overflowX) &&
          (rect.left < left || rect.right > left + parent.clientWidth)) {
        parent.scrollLeft += rect.left - left - Math.max(0, (parent.clientWidth - rect.width) / 2)
      }
    }
    if (parent === scope) break
  }
}

export function PageFindBar({ scope, initialQuery, restoreFocus, onClose }: PageFindBarProps) {
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const nativeOverlay = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const [query, setQuery] = useState(initialQuery)
  const [count, setCount] = useState('0/0')
  const navigate = useRef<(step: number) => void>(() => {})
  const callbacks = useRef({ onClose, restoreFocus })

  useLayoutEffect(() => {
    callbacks.current = { onClose, restoreFocus }
  }, [onClose, restoreFocus])

  useLayoutEffect(() => {
    const field = input.current!
    field.value = initialQuery
    field.focus({ preventScroll: true })
    field.select()
    setQuery(initialQuery)
  }, [scope, initialQuery])

  function closeAndRestore() {
    callbacks.current.onClose()
    callbacks.current.restoreFocus()
  }

  useLayoutEffect(() => registerDismissibleLayer(root.current!, {
    onDismiss(reason) {
      if (reason === 'outside') callbacks.current.onClose()
      else if (!composing.current) closeAndRestore()
    }
  }), [])

  useLayoutEffect(() => {
    const bar = root.current!
    const overlay = nativeOverlay.current!
    let matches: PageFindMatch[] = []
    let index = 0
    let previous: PageFindMatch | undefined
    let previousKey = ''
    let previousText = ''
    let marked: HTMLElement | null = null
    let getNativeRects: (() => DOMRect[]) | undefined
    let paintFrame = 0
    let frame = 0

    function paint() {
      paintFrame = 0
      if (marked && getNativeRects && scope.contains(marked)) paintNativeRects(overlay, marked, getNativeRects())
      else overlay.replaceChildren()
    }

    function onScroll() {
      if (marked && !paintFrame) paintFrame = requestAnimationFrame(paint)
    }

    function showCurrent(remember: boolean) {
      const match = matches[index]
      if (match && remember) {
        previous = match
        previousKey = locationKey(match.element, scope)
        previousText = surfaceText(match.element)
      }
      const control = match && !match.range ? match.element : null
      if (marked !== control) {
        if (marked) resize.unobserve(marked)
        marked?.removeAttribute(currentAttribute)
        marked = control
        marked?.setAttribute(currentAttribute, '')
        if (marked) resize.observe(marked)
      }
      if (match?.range) {
        const highlight = new Highlight(match.range)
        highlight.priority = 1
        CSS.highlights.set(currentHighlight, highlight)
      } else CSS.highlights.delete(currentHighlight)
      setCount(matches.length ? `${index + 1}/${matches.length}` : '0/0')
      getNativeRects = match && (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
        ? nativeRects(control, match.from, match.to, bar) : undefined
      if (match) reveal(scope, match, () => getNativeRects?.()[0] ?? match.range?.getClientRects()[0] ?? match.element.getBoundingClientRect())
      cancelAnimationFrame(paintFrame)
      paint()
    }

    function refresh(step = 0) {
      matches = query ? findPageMatches(scope, query) : []
      let remember = !previous
      if (previous && matches.length) {
        const old = previous
        // Live Range endpoints track edits before a hit. If the editor was
        // replaced, use the nearest offset in the same logical surface.
        const range = old.range
        let retained = range && !range.collapsed ? matches.findIndex(({ range: next }) =>
          next?.startContainer === range.startContainer && next.startOffset === range.startOffset) : -1
        if (retained < 0) {
          let distance = Infinity
          let surface: HTMLElement | undefined
          let offset = old.from
          const sameNode = matches.some(match => match.element === old.element)
          for (const [i, match] of matches.entries()) {
            if (sameNode ? match.element !== old.element : locationKey(match.element, scope) !== previousKey) continue
            if (surface !== match.element) {
              surface = match.element
              offset = updatedOffset(previousText, surfaceText(surface), old.from, old.to)
            }
            const delta = Math.abs(match.from - offset)
            if (delta >= distance) continue
            retained = i
            distance = delta
          }
        }
        remember = retained >= 0
        index = remember ? retained : Math.min(index, matches.length - 1)
      }
      const highlight = new Highlight()
      for (const match of matches) if (match.range) highlight.add(match.range)
      if (highlight.size) CSS.highlights.set(allHighlight, highlight)
      else CSS.highlights.delete(allHighlight)
      if (step && matches.length) index = (index + step + matches.length) % matches.length
      showCurrent(remember || step !== 0)
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(() => {
        frame = 0
        refresh()
      })
    }

    function onInput(event: Event) {
      if (event.target instanceof Node && !bar.contains(event.target)) schedule()
    }

    const relevantMutation = (record: MutationRecord) =>
      !bar.contains(record.target) && !overlay.contains(record.target) && record.attributeName !== currentAttribute
    const mutations = new MutationObserver(records => {
      if (records.some(relevantMutation)) schedule()
    })
    navigate.current = step => {
      // Flush pending edits before navigation, but reuse the existing ranges
      // when cycling through an unchanged page.
      if (frame || mutations.takeRecords().some(relevantMutation)) {
        cancelAnimationFrame(frame)
        frame = 0
        refresh(step)
      } else if (matches.length) {
        const next = (index + step + matches.length) % matches.length
        if (matches[next].range) {
          index = next
          showCurrent(true)
        } else refresh(step)
      }
    }
    const resize = new ResizeObserver(schedule)
    refresh()
    mutations.observe(scope, { childList: true, characterData: true, attributes: true, subtree: true })
    resize.observe(scope)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', schedule)
    scope.addEventListener('load', onInput, true)
    scope.addEventListener('input', onInput, true)
    scope.addEventListener('change', onInput, true)
    return () => {
      mutations.disconnect()
      resize.disconnect()
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', schedule)
      cancelAnimationFrame(paintFrame)
      overlay.replaceChildren()
      scope.removeEventListener('load', onInput, true)
      scope.removeEventListener('input', onInput, true)
      scope.removeEventListener('change', onInput, true)
      cancelAnimationFrame(frame)
      CSS.highlights.delete(allHighlight)
      CSS.highlights.delete(currentHighlight)
      marked?.removeAttribute(currentAttribute)
    }
  }, [scope, query])

  useLayoutEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || composing.current || event.keyCode === 229 || event.altKey) return
      const target = event.target
      if (!(target instanceof Node) || !(root.current?.contains(target) || scope.contains(target))) return
      const repeat = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'g'
      const enter = target === input.current && event.key === 'Enter' && !event.metaKey && !event.ctrlKey
      if (!repeat && !enter) return
      event.preventDefault()
      event.stopPropagation()
      navigate.current(event.shiftKey ? -1 : 1)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [scope])

  return (
    <>
      <div ref={nativeOverlay} data-page-find-native-highlight="" aria-hidden="true"
        style={{ position: 'fixed', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 39 }} />
      <div ref={root} data-page-find role="search" aria-label="Page search"
        className="absolute top-2 right-3 z-40 flex max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--text-primary)] shadow-lg">
        <input ref={input} aria-label="Find in page" defaultValue={initialQuery} spellCheck={false}
          className="min-w-0 w-44 rounded bg-[var(--bg-canvas)] px-2 py-1"
          onCompositionStart={() => { composing.current = true }}
          onCompositionEnd={event => { composing.current = false; setQuery(event.currentTarget.value) }}
          onChange={event => { if (!composing.current) setQuery(event.currentTarget.value) }} />
        <span data-find-count aria-live="polite" className="px-1 text-xs whitespace-nowrap tabular-nums text-[var(--text-muted)]">{count}</span>
        <button type="button" aria-label="Previous match" className={buttonClass} disabled={count === '0/0'}
          onMouseDown={event => event.preventDefault()} onClick={() => navigate.current(-1)}><ChevronUp size={15} /></button>
        <button type="button" aria-label="Next match" className={buttonClass} disabled={count === '0/0'}
          onMouseDown={event => event.preventDefault()} onClick={() => navigate.current(1)}><ChevronDown size={15} /></button>
        <button type="button" aria-label="Close find" className={buttonClass} onClick={closeAndRestore}><X size={15} /></button>
      </div>
    </>
  )
}
