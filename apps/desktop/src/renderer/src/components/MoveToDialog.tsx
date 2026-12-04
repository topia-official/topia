import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useId, useRef, useState } from 'react'
import { CornerUpRight, FileText, FolderRoot, Search, X } from 'lucide-react'
import type { SearchHit, SpaceRecord } from '@topia/core/shared'
import { attachDialogLightDismissFallback } from '../utils/dialog-fallback'

interface MoveToDialogProps {
  blockId: string | null
  excludedIds?: string[]
  defaultSpace?: SpaceRecord
  onMove: (targetParentId: string, targetParentTable: 'block' | 'space') => Promise<void>
  onClose: () => void
}

export function MoveToDialog({ blockId, excludedIds, defaultSpace, onMove, onClose }: MoveToDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const moving = useRef(false)
  const [error, setError] = useState('')
  async function move(parentId: string, table: 'block' | 'space') {
    if (moving.current) return
    moving.current = true
    try {
      await onMove(parentId, table)
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      moving.current = false
    }
  }
  const [query, setQuery] = useState('')
  const [pages, setPages] = useState<SearchHit[]>([])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    return attachDialogLightDismissFallback(dialog)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (blockId) {
      if (!dialog.open) dialog.showModal()
      setQuery('')
      setError('')
      requestAnimationFrame(() => inputRef.current?.focus())
    } else if (dialog.open) {
      dialog.close()
    }
  }, [blockId])

  useEffect(() => {
    if (!blockId) return
    let cancelled = false
    const timer = setTimeout(() => {
      void window.topia.search(query, 25).then((hits) => {
        if (!cancelled) {
          // Deduplicate by pageId and exclude the block itself
          const unique = new Map<string, SearchHit>()
          for (const h of hits) {
            if (h.pageId === blockId || excludedIds?.includes(h.pageId)) continue
            if (!unique.has(h.pageId)) unique.set(h.pageId, h)
          }
          setPages([...unique.values()])
        }
      })
    }, 50)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [blockId, query, excludedIds])

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={onClose}
      className="topia-dialog w-[460px]"
    >
      <div className="flex flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
          <h2 id={titleId} className="flex items-center gap-2 text-[13.5px] font-semibold">
            <CornerUpRight size={14} className="text-[var(--text-secondary)]" />
            <span>Move to</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭移动弹窗"
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
          >
            <X size={14} />
          </button>
        </div>

        <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2">
          <Search size={14} className="text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Move page or block to..."
            className="selectable-text w-full bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        <div className="topia-scroller max-h-[300px] overflow-y-auto p-1.5">
          {defaultSpace && !query.trim() && (
            <button
              type="button"
              onClick={() => void move(defaultSpace.id, 'space')}
              className="mb-1 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <FolderRoot size={14} />
              <span>Private (Workspace root)</span>
            </button>
          )}

          {pages.map((p) => (
            <button
              key={p.pageId}
              type="button"
              onClick={() => void move(p.pageId, 'block')}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span className="shrink-0">
                {<PageIcon value={p.pageIcon} fallback={<FileText size={14} className="text-[var(--text-muted)]" />} />}
              </span>
              <span className="truncate">{p.pageTitle}</span>
            </button>
          ))}

          {error && <div role="alert" className="px-2.5 py-1 text-[12px] text-[var(--accent-red)]">{error}</div>}
          {pages.length === 0 && (
            <div className="py-6 text-center text-[12.5px] text-[var(--text-muted)]">
              没有找到匹配的目标页面
            </div>
          )}
        </div>
      </div>
    </dialog>
  )
}
