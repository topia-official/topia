import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PageFindBar } from './PageFindBar'

function captureOrigin(origin: HTMLElement | null, scope: HTMLElement) {
  if (origin instanceof HTMLTextAreaElement || origin instanceof HTMLInputElement) {
    const start = origin.selectionStart, end = origin.selectionEnd
    const direction = origin.selectionDirection ?? 'none'
    const value = origin.value
    return {
      text: start !== null && end !== null && scope.contains(origin) ? value.slice(start, end) : '',
      restore() {
        if (!origin.isConnected) return
        origin.focus({ preventScroll: true })
        if (start !== null && end !== null && origin.value === value) origin.setSelectionRange(start, end, direction)
      }
    }
  }
  const selection = window.getSelection()
  const range = selection?.rangeCount && scope.contains(selection.getRangeAt(0).commonAncestorContainer)
    ? selection.getRangeAt(0).cloneRange() : null
  const backwards = range && selection?.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset
  return {
    text: range?.toString() ?? '',
    restore() {
      if (origin?.isConnected) origin.focus({ preventScroll: true })
      if (!selection || !range || !scope.contains(range.commonAncestorContainer)) return
      const { startContainer, startOffset, endContainer, endOffset } = range
      if (backwards) selection.setBaseAndExtent(endContainer, endOffset, startContainer, startOffset)
      else selection.setBaseAndExtent(startContainer, startOffset, endContainer, endOffset)
    }
  }
}

interface FindSession {
  scope: HTMLElement
  host: HTMLElement
  initialQuery: string
  restore: () => void
}

export function PageFindController({ workspace }: { workspace: RefObject<HTMLElement | null> }) {
  const [session, setSession] = useState<FindSession | null>(null)
  const lastQuery = useRef('')
  const close = useCallback(() => setSession(null), [])
  useEffect(() => {
    function open(event: Event) {
      const root = workspace.current
      if (!root || document.querySelector(':popover-open')) return
      const modal = Array.from(document.querySelectorAll('dialog:modal')).at(-1)
      if (modal && !modal.matches('[data-record-peek="center"]')) return
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const openInput = active?.closest('[data-page-find]')?.querySelector('input')
      if (openInput) {
        event.preventDefault()
        openInput.focus()
        openInput.select()
        return
      }
      const pane = active?.closest<HTMLElement>('[data-page-find-pane]')
      const scope = (pane && root.contains(pane) && pane.querySelector<HTMLElement>('[data-page-find-scope]'))
        || root.querySelector<HTMLElement>('[data-page-find-scope="peek"]')
        || root.querySelector<HTMLElement>('[data-page-find-scope="page"]')
      const host = scope?.closest<HTMLElement>('[data-page-find-pane]')
      if (!scope || !host) return
      const origin = captureOrigin(active, scope)
      const initialQuery = origin.text.trim() && !/[\n\r]/.test(origin.text) ? origin.text : lastQuery.current
      event.preventDefault()
      setSession({scope, host, initialQuery, restore: origin.restore})
    }
    window.addEventListener('topia:find-in-page', open)
    return () => window.removeEventListener('topia:find-in-page', open)
  }, [workspace])

  return session && createPortal(
    <div className="contents" onInput={e => {
      if (e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) lastQuery.current = e.target.value
    }}>
      <PageFindBar scope={session.scope} initialQuery={session.initialQuery} onClose={close} restoreFocus={session.restore} />
    </div>, session.host)
}
