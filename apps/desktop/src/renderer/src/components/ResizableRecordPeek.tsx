import { useId, useLayoutEffect, useRef, useState, type KeyboardEventHandler, type PointerEvent, type ReactNode } from 'react'
import { GripVertical } from 'lucide-react'

export const DEFAULT_RECORD_PEEK_WIDTH = 560
const MIN_PEEK_WIDTH = 320
const MIN_COMPACT_PEEK_WIDTH = 240
const COMPACT_RESIZE_RANGE = 96
const BACKGROUND_WIDTH = 64
const KEYBOARD_STEP = 24

interface Props {
  preferredWidth: number
  onResize: (width: number) => void
  onKeyDownCapture?: KeyboardEventHandler<HTMLElement>
  children: ReactNode
}

interface ResizeGesture {
  pointerId: number
  startX: number
  startWidth: number
}

export function ResizableRecordPeek({ preferredWidth, onResize, onKeyDownCapture, children }: Props) {
  const pane = useRef<HTMLElement>(null)
  const paneId = useId()
  const gesture = useRef<ResizeGesture | null>(null)
  const [hostWidth, setHostWidth] = useState<number>()
  const [previewWidth, setPreviewWidth] = useState<number>()

  useLayoutEffect(() => {
    const host = pane.current?.parentElement
    if (!host) return
    const measure = () => setHostWidth(host.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  const available = hostWidth ?? preferredWidth + BACKGROUND_WIDTH
  const backgroundWidth = Math.min(BACKGROUND_WIDTH, Math.round(available * 0.16))
  const max = available - backgroundWidth
  // Keep room for both panes and a usable drag range when zoom or the sidebar squeezes the workspace.
  const compactMin = Math.min(MIN_COMPACT_PEEK_WIDTH, Math.floor(max * 0.75))
  const min = Math.min(MIN_PEEK_WIDTH, Math.max(compactMin, max - COMPACT_RESIZE_RANGE))
  const clamp = (width: number) => Math.min(max, Math.max(min, Math.round(width)))
  const width = clamp(previewWidth ?? preferredWidth)

  function cancel() {
    gesture.current = null
    setPreviewWidth(undefined)
  }

  function move(event: PointerEvent<HTMLDivElement>, commit: boolean) {
    const drag = gesture.current
    if (!drag || event.pointerId !== drag.pointerId) return
    const next = clamp(drag.startWidth + drag.startX - event.clientX)
    if (commit) {
      cancel()
      if (next !== drag.startWidth) onResize(next)
    } else {
      setPreviewWidth(next)
    }
  }

  return (
    <aside ref={pane} id={paneId} aria-label="Record preview" data-record-peek="side" data-page-find-pane="" onKeyDownCapture={onKeyDownCapture}
      style={{ width }}
      className="@container/record-peek relative z-10 flex h-full min-w-0 shrink-0 flex-col border-l border-[var(--border-strong)] bg-[var(--bg-canvas)] shadow-2xl">
      <div role="separator" tabIndex={0} aria-label="Record preview width" aria-controls={paneId} aria-orientation="vertical"
        aria-valuemin={min} aria-valuemax={max} aria-valuenow={width} aria-valuetext={`${width} pixels`}
        title="拖动调整预览宽度" data-record-peek-resize data-resizing={previewWidth !== undefined || undefined}
        className="app-no-drag group/peek-resize absolute inset-y-0 -left-2.5 z-30 w-5 cursor-col-resize touch-none focus:outline-none"
        onPointerDown={event => {
          if (event.button !== 0 || !event.isPrimary) return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          gesture.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width }
          setPreviewWidth(width)
        }}
        onPointerMove={event => move(event, false)}
        onPointerUp={event => move(event, true)}
        onPointerCancel={event => { if (gesture.current?.pointerId === event.pointerId) cancel() }}
        onLostPointerCapture={event => { if (gesture.current?.pointerId === event.pointerId) cancel() }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          const drag = gesture.current
          if (drag) {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              cancel()
              if (event.currentTarget.hasPointerCapture(drag.pointerId)) event.currentTarget.releasePointerCapture(drag.pointerId)
            }
            return
          }
          let next: number
          switch (event.key) {
            case 'ArrowLeft': next = width + KEYBOARD_STEP; break
            case 'ArrowRight': next = width - KEYBOARD_STEP; break
            case 'Home': next = min; break
            case 'End': next = max; break
            default: return
          }
          event.preventDefault()
          event.stopPropagation()
          const resized = clamp(next)
          if (resized !== width) onResize(resized)
        }}>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors group-hover/peek-resize:bg-[var(--accent-blue)]/50 group-focus-visible/peek-resize:bg-[var(--accent-blue)] group-data-[resizing]/peek-resize:bg-[var(--accent-blue)] motion-reduce:transition-none" />
        <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 flex h-8 w-3.5 -translate-1/2 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-muted)] transition-colors group-hover/peek-resize:text-[var(--accent-blue)] group-focus-visible/peek-resize:text-[var(--accent-blue)] group-data-[resizing]/peek-resize:text-[var(--accent-blue)] motion-reduce:transition-none">
          <GripVertical size={12} />
        </span>
      </div>
      {children}
    </aside>
  )
}
