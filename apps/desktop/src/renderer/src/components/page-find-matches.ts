// Offsets are half-open UTF-16 offsets in the control value or visible text run.
// A DOM range can span several inline marks. A real BR contributes one newline.
export type PageFindMatch = { element: HTMLElement; range?: Range; from: number; to: number }

const fields = [
  ':is(input, textarea):is([aria-label="Page title"], [aria-label="Record title"], [aria-label="Database title"])',
  ':is(input, textarea)[data-page-find-field]', '[data-block-id] textarea[aria-label="LaTeX equation"]',
  '[data-table-column] :is(input, textarea)', '[role="gridcell"] :is(input, textarea)',
  '[data-cell-editor]'
].join(',')

const textRuns = [
  '.ProseMirror', '.ln-pm-editor', '[data-page-find-text]', 'figcaption',
  '[data-cell-value]', '[data-calculate-value]', '[data-calendar-row]',
  '[data-timeline-row] > span'
].join(',')

// In these surfaces each leaf is a separate label, badge or property. Joining
// adjacent badges would invent matches that cross distinct database values.
const dataRegions = [
  '[role="gridcell"]', 'fieldset[aria-label="Record properties"]',
  '[data-board-row]', '[data-page-find-region]'
].join(',')
const candidates = [fields, textRuns, dataRegions].join(',')
const excluded = [
  '[hidden]', '[aria-hidden="true"]', '[popover]', 'dialog', '[role="dialog"]',
  '[role="toolbar"]', '[role="search"]', '[role="menu"]', '[role="listbox"]', '[role="tablist"]',
  '[data-page-actions]', '[data-page-find]', '[data-page-find-ignore]', '[data-editor-menu]',
  '[data-db-popup]', '[data-row-selector]', '[data-cell-value][title=""] > span',
  '.ProseMirror-trailingBreak', '.ProseMirror-widget', '.sr-only', 'svg', 'script', 'style', 'template'
].join(',')

type Piece = { node: Text | HTMLBRElement; start: number; end: number }

function setEndpoint(range: Range, piece: Piece, offset: number, start: boolean) {
  if (piece.node.nodeType === 3) {
    if (start) range.setStart(piece.node, offset - piece.start)
    else range.setEnd(piece.node, offset - piece.start)
  } else if (start) range.setStartBefore(piece.node)
  else range.setEndAfter(piece.node)
}

export function findPageMatches(scope: HTMLElement, query: string): PageFindMatch[] {
  if (!query) return []
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  const matches: PageFindMatch[] = []
  const doc = scope.ownerDocument
  const recordDialog = scope.closest('dialog[data-record-peek="center"]:modal')
  const visible = new Map<Element, boolean>()

  function searchable(el: Element): boolean {
    const cached = visible.get(el)
    if (cached !== undefined) return cached
    const parent = el.parentElement
    let allowed = (el === recordDialog || !el.matches(excluded)) && (!parent || searchable(parent))
    if (allowed && parent?.matches('details:not([open])')) {
      allowed = el === parent.querySelector(':scope > summary')
    }
    if (allowed) {
      const style = doc.defaultView?.getComputedStyle(el)
      allowed = style?.display !== 'none' && style?.visibility !== 'hidden' &&
        style?.visibility !== 'collapse' && style?.contentVisibility !== 'hidden' && style?.opacity !== '0'
    }
    visible.set(el, allowed)
    return allowed
  }

  function matchRun(element: HTMLElement, text: string, pieces?: Piece[]) {
    let index = 0
    for (const hit of text.matchAll(pattern)) {
      const from = hit.index
      const to = from + hit[0].length
      if (!pieces) {
        matches.push({ element, from, to })
        continue
      }
      while (pieces[index].end <= from) index++
      const range = doc.createRange()
      setEndpoint(range, pieces[index], from, true)
      while (pieces[index].end < to) index++
      setEndpoint(range, pieces[index], to, false)
      matches.push({ element, range, from, to })
    }
  }

  function matchInline(root: HTMLElement) {
    const pieces: Piece[] = []
    let text = ''
    function collect(node: Node) {
      let value: string
      if (node.nodeType === 3) value = node.nodeValue ?? ''
      else {
        if (node.nodeType !== 1 || !searchable(node as Element)) return
        if ((node as Element).localName !== 'br') {
          node.childNodes.forEach(collect)
          return
        }
        value = '\n'
      }
      if (!value) return
      pieces.push({ node: node as Text | HTMLBRElement, start: text.length, end: text.length + value.length })
      text += value
    }
    collect(root)
    matchRun(root, text, pieces)
  }

  function visit(el: HTMLElement) {
    if (!searchable(el)) return
    if (el.matches('input, textarea')) {
      const field = el as HTMLInputElement | HTMLTextAreaElement
      const display = el.hasAttribute('data-cell-editor')
        ? el.parentElement?.querySelector(':scope > [data-cell-value]') : null
      if (el.matches(fields) && /^(textarea|text|email|url|number|tel)$/.test(field.type) &&
          !(display && searchable(display))) {
        matchRun(el, field.value)
      }
      return
    }
    if (el.matches(textRuns)) {
      matchInline(el)
      return
    }
    if (el.matches('button:not([data-layer-trigger])')) {
      el.querySelectorAll<HTMLElement>('[data-page-find-text]').forEach(label => {
        if (!label.parentElement?.closest('[data-page-find-text]')) matchInline(label)
      })
      return
    }
    if (el.matches('select, [role="separator"]')) return
    // Empty date/select/relation prompts are bare muted spans inside the picker
    // trigger. Actual option names have their own value span, even when muted.
    if (el.matches('[data-layer-trigger] > span[class*="text-[var(--text-muted)]"]:only-child') &&
        !el.matches('.truncate, .whitespace-pre-wrap')) return
    if (!el.children.length) {
      matchInline(el)
      return
    }
    el.childNodes.forEach(node => {
      if (node.nodeType === 1) visit(node as HTMLElement)
      else if (node.nodeType === 3 && node.nodeValue?.trim()) {
        matchRun(el, node.nodeValue, [{ node: node as Text, start: 0, end: node.nodeValue.length }])
      }
    })
  }

  // Visit a content surface once, in DOM order, even if it contains other candidates.
  function scan(el: Element) {
    if (el.matches(candidates)) visit(el as HTMLElement)
    else for (const child of el.children) scan(child)
  }
  scan(scope)
  return matches
}
