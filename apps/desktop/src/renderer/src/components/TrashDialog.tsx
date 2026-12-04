import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useId, useRef, useState } from 'react'
import { FileText, RotateCcw, Trash2, X } from 'lucide-react'
import { richTextToPlainText, type TrashedPage } from '@topia/core/shared'
import { attachDialogLightDismissFallback } from '../utils/dialog-fallback'

interface TrashDialogProps {
  open: boolean
  pages: TrashedPage[]
  onRestore: (pageId: string) => Promise<void>
  onDeletePermanent: (pageId: string) => Promise<void>
  onEmptyTrash: () => Promise<void>
  onClose: () => void
}

export function TrashDialog({
  open,
  pages,
  onRestore,
  onDeletePermanent,
  onEmptyTrash,
  onClose
}: TrashDialogProps) {
  const t = useUiText()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [filter, setFilter] = useState('')
  const [confirmEmpty, setConfirmEmpty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const confirmButton = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const needle = filter.trim().toLowerCase()
  const matches = pages.filter(p => [richTextToPlainText(p.properties.title) || t('无标题', 'Untitled', true), ...p.originalPath].join(' / ').toLowerCase().includes(needle))

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    return attachDialogLightDismissFallback(dialog)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
      setFilter('')
      setConfirmEmpty(false)
      setError('')
      input.current?.focus()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (confirmEmpty) confirmButton.current?.focus()
  }, [confirmEmpty])

  async function runAction(action: () => Promise<void>, failure: string) {
    setBusy(true)
    setError('')
    try {
      await action()
      setConfirmEmpty(false)
    } catch (cause) {
      setError(failure + (cause instanceof Error ? cause.message : String(cause)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={event => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          if (busy) return
          if (confirmEmpty) setConfirmEmpty(false)
          else dialogRef.current?.close()
        }
      }}
      className="topia-dialog w-[500px]"
    >
      <div className="flex max-h-[70vh] flex-col">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
          <h2 id={titleId} className="text-[14px] font-semibold text-[var(--text-primary)]">
            {t('回收站', 'Trash', true)} ({pages.length})
          </h2>
          <div className="flex items-center gap-3">
            {pages.length > 0 && (
              <button
                type="button"
                disabled={busy || confirmEmpty}
                onClick={() => setConfirmEmpty(true)}
                className="rounded px-2 py-1 text-xs text-[var(--accent-red)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                {t('清空回收站', 'Empty trash')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('关闭回收站', 'Close trash')}
              className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {confirmEmpty && (
          <div className="border-b border-[var(--border-subtle)] px-4 py-3 text-sm">
            <p>{t(`永久删除回收站中的全部 ${pages.length} 项及其子内容，包括搜索未显示的项目。此操作无法撤销。`,
              `Permanently delete all ${pages.length} items in Trash and their contents, including items hidden by search. This cannot be undone.`)}</p>
            <div className="mt-2 flex justify-end gap-2">
              <button ref={confirmButton} type="button" disabled={busy} onClick={() => setConfirmEmpty(false)} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)]">{t('取消', 'Cancel')}</button>
              <button type="button" disabled={busy || !pages.length} onClick={() => void runAction(onEmptyTrash, t('删除失败。', 'Deletion failed. '))} className="rounded bg-[var(--accent-red)] px-2 py-1 text-white disabled:opacity-50">{t('永久删除全部', 'Permanently delete all')}</button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="px-4 pt-2 text-xs text-[var(--accent-red)]">{error}</p>}
        <input ref={input} type="search" value={filter} onChange={e => setFilter(e.target.value)} aria-label={t('搜索回收站', 'Search trash')} placeholder={t('按页面名称或原路径搜索…', 'Search by page name or original path…')} className="mx-3 mt-2 rounded border border-[var(--border-subtle)] bg-transparent px-2 py-1 text-sm" />
        <div className="topia-scroller overflow-y-auto p-2">
          {matches.length === 0 ? (
            <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              {pages.length ? t('没有匹配的页面', 'No matching pages') : t('回收站为空', 'Trash is empty')}
            </div>
          ) : (
            matches.map((page) => {
              const title = richTextToPlainText(page.properties.title) || t('无标题', 'Untitled', true)
              return (
                <div
                  key={page.id}
                  className="flex items-center justify-between gap-2 rounded-md px-2.5 py-2 hover:bg-[var(--bg-hover)]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-[14px]">
                      <PageIcon value={page.format.page_icon} fallback={
                        <FileText size={14} className="text-[var(--text-secondary)]" />
                      } />
                    </span>
                    <span className="truncate text-[13.5px] text-[var(--text-primary)]">
                      {title}
                      <small className="block truncate text-[var(--text-muted)]" title={page.originalPath.join(' / ')}>{page.originalPath.join(' / ')}</small>
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title={t('还原页面', 'Restore page')}
                      disabled={busy || confirmEmpty}
                      onClick={() => void runAction(() => onRestore(page.id), t('还原失败。', 'Restore failed. '))}
                      className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw size={14} />
                    </button>
                    <button
                      type="button"
                      title={t('永久删除', 'Delete permanently')}
                      disabled={busy || confirmEmpty}
                      onClick={() => void runAction(() => onDeletePermanent(page.id), t('删除失败。', 'Deletion failed. '))}
                      className="flex h-7 w-7 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--accent-red)]"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>
    </dialog>
  )
}
