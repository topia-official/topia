import { useMemo } from 'react'
import type { RangePart } from './block-range.js'

// Separate contenteditables have no shared DOM node for the paragraph break.
// Paint a small tail at each selected break, even when both text ranges are empty.
export function useCharacterHighlight() {
  return useMemo(() => {
    const highlight = new Highlight()
    let marked = new Set<Element>()
    return {
      paint(parts: RangePart[]) {
        const next = new Set<Element>()
        highlight.clear()
        parts.forEach((part, index) => {
          if (!part.range) return
          highlight.add(part.range)
          if (index === parts.length - 1) return
          const end = part.range.endContainer
          const editor = (end instanceof Element ? end : end.parentElement)?.closest('.ln-pm-editor')
          if (editor) next.add(editor)
        })
        for (const el of marked) if (!next.has(el)) el.removeAttribute('data-selected-paragraph-break')
        for (const el of next) if (!marked.has(el)) el.setAttribute('data-selected-paragraph-break', '')
        marked = next
        CSS.highlights.set('ln-characters', highlight)
      },
      clear() {
        for (const el of marked) el.removeAttribute('data-selected-paragraph-break')
        marked.clear()
        highlight.clear()
        if (CSS.highlights.get('ln-characters') === highlight) CSS.highlights.delete('ln-characters')
      }
    }
  }, [])
}
