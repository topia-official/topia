import { flushSync } from 'react-dom'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, ChevronsRight, Maximize2, X } from 'lucide-react'
import {
  requestsNewTab,
  type BlockRecord,
  type BreadcrumbItem,
  type DatabasePeekMode,
  type BlockSubtree
} from '@topia/core/shared'
import { PageHeader } from './PageHeader'
import { PageBreadcrumbs } from './PageBreadcrumbs'
import { RecordProperties, RecordTemplatePicker, useRecordBundle } from './RecordProperties'
import { ResizableRecordPeek } from './ResizableRecordPeek'
import { applyToggleChange, keepNewerToggleRecords } from '../utils/toggle-change'
import { BlockEditor, type BlockEditorActions, type BlockEditorHandle } from '@topia/editor'
import type { DatabaseRecordSource } from '@topia/database'

interface RecordNeighbors {
  previous?: string
  next?: string
}

function recordNeighbors(source: DatabaseRecordSource | undefined, rowId: string): RecordNeighbors | undefined {
  if (!source?.root.isConnected || source.root.dataset.recordNavigationView !== source.viewId) return
  const order = new Set<string>()
  for (const item of source.root.querySelectorAll<HTMLElement>('[data-record-navigation-id]')) {
    if (item.dataset.recordNavigationId && item.closest('[data-record-navigation-view]') === source.root) {
      order.add(item.dataset.recordNavigationId)
    }
  }
  const rows = [...order]
  const index = rows.indexOf(rowId)
  if (index >= 0) return { previous: rows[index - 1], next: rows[index + 1] }
}

const mac = /Mac/i.test(navigator.platform)
const shortcut = mac ? '⌃⇧' : 'Ctrl+'

interface RecordPeekProps {
  rowId: string
  mode: Exclude<DatabasePeekMode, 'full'>
  source?: DatabaseRecordSource
  onStep: (rowId: string) => void
  sideWidth: number
  onResizeSide: (width: number) => void
  refreshSignal: number
  editorActions: BlockEditorActions
  renderCollectionView?: (block: BlockRecord) => ReactNode
  onPasteImageToParent: (file: File, parentId: string, afterBlockId?: string) => Promise<void>
  onUploadFilesToParent: (parentId: string, afterBlockId?: string, beforeBlockId?: string,
    kind?: Parameters<BlockEditorActions['onRequestUploadAsset']>[2]) => void
  onOpenFullPage: (rowId: string, newTab?: boolean) => void
  onClose: () => void
}

export function RecordPeek({
  rowId,
  mode,
  source,
  onStep,
  sideWidth,
  onResizeSide,
  refreshSignal,
  editorActions,
  renderCollectionView,
  onPasteImageToParent,
  onUploadFilesToParent,
  onOpenFullPage,
  onClose
}: RecordPeekProps) {
  const [loaded, setLoaded] = useState<{ rowId: string; subtree: BlockSubtree | null; path: BreadcrumbItem[] }>()
  const subtree = loaded?.rowId === rowId ? loaded.subtree : null
  const bundle = useRecordBundle(loaded?.subtree?.root, refreshSignal)
  const dialog = useRef<HTMLDialogElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const backdropPress = useRef(false)
  const editorRef = useRef<BlockEditorHandle>(null)
  const [coverHost, setCoverHost] = useState<HTMLDivElement | null>(null)
  const requestId = useRef(0)
  const appliedRowRead = useRef(0)
  const activeRow = useRef<{ id: string } | null>(null)
  const [neighbors, setNeighbors] = useState<RecordNeighbors>()
  useLayoutEffect(() => {
    activeRow.current = { id: rowId }
    if (scroller.current) scroller.current.scrollTop = 0
    return () => { activeRow.current = null }
  }, [rowId])

  useLayoutEffect(() => {
    const update = () => {
      const next = recordNeighbors(source, rowId)
      setNeighbors(current => Boolean(current) === Boolean(next) &&
        current?.previous === next?.previous && current?.next === next?.next ? current : next)
    }
    update()
    if (!source) return
    const observer = new MutationObserver(update)
    observer.observe(source.root, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-record-navigation-id', 'data-record-navigation-view'] })
    if (source.root.parentElement) observer.observe(source.root.parentElement, { childList: true })
    return () => observer.disconnect()
  }, [source, rowId])

  const reloadRow = useCallback(async (immediate = false) => {
    const owner = activeRow.current
    if (owner?.id !== rowId) return
    const request = ++requestId.current
    const [next, path] = await Promise.all([
      window.topia.getBlockSubtree(rowId, 'page').catch(() => undefined),
      window.topia.getBreadcrumbs(rowId).catch(() => [])
    ])
    if (activeRow.current !== owner || request <= appliedRowRead.current || (!immediate && request !== requestId.current)) return
    appliedRowRead.current = request
    const apply = () => setLoaded(current => ({
      rowId,
      subtree: keepNewerToggleRecords(next?.root.alive ? next : null, current?.subtree ?? null),
      path
    }))
    if (immediate) flushSync(apply)
    else apply()
  }, [rowId])
  useEffect(() => {
    void reloadRow()
  }, [reloadRow, refreshSignal])

  const applySavedToggle = useCallback((block: BlockRecord) => {
    setLoaded(current => {
      if (!current) return current
      const subtree = applyToggleChange(current.subtree, block)
      return subtree === current.subtree ? current : { ...current, subtree }
    })
  }, [])

  useEffect(() => window.topia.onWorkspaceChanged(({ toggleChange, blockChange }) => {
    const single = toggleChange ?? blockChange
    if (single) applySavedToggle(single.block)
  }), [applySavedToggle])

  const scopedActions: BlockEditorActions = useMemo(() => {
    const parentOf = (afterId?: string) => afterId ? subtree?.blocks[afterId]?.parent_id ?? rowId : rowId
    return {
      ...editorActions,
      updateBlockFormat: async (id, patch) => {
        const block = await editorActions.updateBlockFormat(id, patch)
        if (typeof patch.toggle_collapsed === 'boolean') flushSync(() => applySavedToggle(block))
        return block
      },
      formatTextRanges: async (ranges, mark, mode) => {
        await window.topia.formatTextRanges(ranges, mark, mode)
        await reloadRow(true)
      },
      onPasteImage: (file, afterId) => onPasteImageToParent(file, parentOf(afterId), afterId),
      onRequestUploadAsset: (afterId, beforeId, kind) => onUploadFilesToParent(parentOf(beforeId ?? afterId), afterId, beforeId, kind)
    }
  }, [applySavedToggle, editorActions, onPasteImageToParent, onUploadFilesToParent, reloadRow, rowId, subtree])

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) {
      toolbar.current?.focus({ preventScroll: true })
      return
    }
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [mode])

  useEffect(() => {
    if (mode !== 'side') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && !document.querySelector('dialog[open], :popover-open')) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, onClose])

  function step(direction: 'previous' | 'next') {
    const next = recordNeighbors(source, rowId)?.[direction]
    if (!next) return
    const active = document.activeElement
    if (active && scroller.current?.contains(active)) {
      active.dispatchEvent(new Event('topia:flush-edit'))
      toolbar.current?.focus({ preventScroll: true })
    }
    onStep(next)
  }

  function navigateWithKeys(event: ReactKeyboardEvent<HTMLElement>) {
    if (!neighbors || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
        !event.ctrlKey || event.metaKey || event.altKey || event.shiftKey !== mac) return
    const key = event.key.toLowerCase()
    if (key !== 'k' && key !== 'j') return
    if (!(event.target instanceof HTMLElement) || event.target.closest('[data-record-peek]') !== event.currentTarget) return
    event.preventDefault()
    if (event.target.closest('[data-page-find]') ||
        event.currentTarget.querySelector(':popover-open, [role="dialog"], [data-editor-menu]:not([data-editor-menu=""])')) return
    event.stopPropagation()
    if (!event.repeat) step(key === 'k' ? 'previous' : 'next')
  }

  const row = subtree?.root
  const content = <>
    {/* Record toolbar */}
    <div ref={toolbar} tabIndex={-1} role="group" aria-label="Record controls"
      className="flex h-[42px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 text-[12px] text-[var(--text-secondary)] outline-none @max-[210px]/record-peek:px-1">
      <div className="flex shrink-0 items-center gap-1 @max-[210px]/record-peek:gap-0">
        <button
          type="button"
          onClick={onClose}
          title={mode === 'center' ? 'Close record (Esc)' : '关闭侧滑抽屉 (Esc)'}
          aria-label="Close record"
          className="flex h-7 w-7 items-center justify-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] @max-[210px]/record-peek:w-6"
        >
          {mode === 'center' ? <X size={16} aria-hidden /> : <ChevronsRight size={16} aria-hidden />}
        </button>
        <button
          type="button"
          onClick={event => onOpenFullPage(rowId, requestsNewTab(event))}
          onAuxClick={event => { if (event.button === 1) onOpenFullPage(rowId, true) }}
          title="全屏打开为页面"
          aria-label="Open as full page"
          className="flex h-7 items-center justify-center gap-1 rounded px-2 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] @max-[210px]/record-peek:w-6 @max-[210px]/record-peek:px-0"
        >
          <Maximize2 size={13} aria-hidden />
          <span className="@max-[300px]/record-peek:hidden">Open as full page</span>
        </button>
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
        {row && loaded && <PageBreadcrumbs key={row.id} page={row} path={loaded.path} compact onNavigate={onOpenFullPage} />}
        {(neighbors?.previous || neighbors?.next) && <div role="group" aria-label="Browse records" className="flex shrink-0 gap-0.5">
          {([{ direction: 'previous', label: 'Previous record', key: 'K', Icon: ChevronUp },
            { direction: 'next', label: 'Next record', key: 'J', Icon: ChevronDown }] as const).map(({ direction, label, key, Icon }) =>
            <button key={direction} type="button" aria-label={label} aria-disabled={!neighbors[direction]}
              aria-keyshortcuts={mac ? `Control+Shift+${key}` : `Control+${key}`}
              title={`${label} (${shortcut}${key})`} onClick={() => step(direction)}
              className="grid size-6 place-items-center rounded hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] aria-disabled:opacity-40 aria-disabled:hover:bg-transparent">
              <Icon size={15} aria-hidden />
            </button>
          )}
        </div>}
      </div>
    </div>

    {/* Scrollable row page + properties */}
    <div ref={scroller} data-page-find-scope="peek" className="topia-scroller flex min-w-0 flex-1 flex-col overflow-y-auto">
      <div ref={setCoverHost} className="shrink-0" />
      {row && subtree ? <div key={row.id} className="flex min-w-0 flex-col">
        <div className="min-w-0 px-8 pt-4 pl-20 @max-[460px]/record-peek:pr-4 @max-[460px]/record-peek:pl-16">
          <PageHeader page={row} coverHost={coverHost} compact focusBody={() => editorRef.current?.focusFirstOrCreateBlock()} />
          <RecordProperties row={row} bundle={bundle} onOpenRelatedRow={onOpenFullPage} />
          <RecordTemplatePicker subtree={subtree} bundle={bundle} />
        </div>
        <BlockEditor
          contentClassName="px-8 @max-[460px]/record-peek:px-4"
          ref={editorRef}
          subtree={subtree}
          readOnly={Boolean(row.format.page_locked)}
          actions={scopedActions}
          renderCollectionView={renderCollectionView}
        />
      </div> : <p role="status" className="px-8 py-6 text-sm text-[var(--text-muted)]">
        {loaded?.rowId === rowId ? 'This record is unavailable.' : 'Loading record…'}
      </p>}
    </div>
  </>

  if (mode === 'center') {
    return <dialog ref={dialog} aria-label="Record preview" data-record-peek="center" data-page-find-pane="" onKeyDownCapture={navigateWithKeys}
      className="topia-dialog fixed inset-0 flex h-[min(80vh,720px)] w-[min(780px,calc(100vw-40px))] flex-col"
      onCancel={event => { event.preventDefault(); onClose() }}
      onPointerDown={event => { backdropPress.current = event.target === event.currentTarget && event.button === 0 }}
      onClick={event => {
        if (backdropPress.current && event.target === event.currentTarget) onClose()
        backdropPress.current = false
      }}>
      {content}
    </dialog>
  }
  return <ResizableRecordPeek preferredWidth={sideWidth} onResize={onResizeSide} onKeyDownCapture={navigateWithKeys}>
    {content}
  </ResizableRecordPeek>
}
