import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookmarkPlus, Bot, Check, Clock, RotateCcw, Trash2, X } from 'lucide-react'
import type { TransactionRecord } from '@topia/core'
import { useUiText } from '@topia/core/ui-language'
import type { PageSnapshotSummary } from '../../../shared/ipc'

interface PageHistoryDrawerProps {
  pageId: string
  refreshTick: number
  onClose: () => void
  onRestored?: () => void
}

interface GroupedTransaction {
  id: string
  label: string
  author: TransactionRecord['author']
  count: number
  latestTimestamp: number
  earliestTimestamp: number
}

function groupTransactions(items: TransactionRecord[]): GroupedTransaction[] {
  const groups: GroupedTransaction[] = []
  for (const tx of items) {
    const label = tx.label || 'Edit page'
    const prev = groups[groups.length - 1]
    if (
      prev &&
      prev.label === label &&
      prev.author === tx.author &&
      Math.abs(prev.earliestTimestamp - tx.timestamp) <= 10 * 60 * 1000
    ) {
      prev.count += 1
      prev.earliestTimestamp = tx.timestamp
    } else {
      groups.push({
        id: tx.id,
        label,
        author: tx.author,
        count: 1,
        latestTimestamp: tx.timestamp,
        earliestTimestamp: tx.timestamp
      })
    }
  }
  return groups
}

export function PageHistoryDrawer({ pageId, refreshTick, onClose, onRestored }: PageHistoryDrawerProps) {
  const t = useUiText()
  const [tab, setTab] = useState<'snapshots' | 'changes'>('snapshots')
  const [snapshots, setSnapshots] = useState<PageSnapshotSummary[]>([])
  const [transactions, setTransactions] = useState<TransactionRecord[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null)
  const [labelInput, setLabelInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [onlyMcp, setOnlyMcp] = useState(false)

  const load = useCallback(async () => {
    try {
      const [snaps, txs] = await Promise.all([
        window.topia.listPageSnapshots(pageId),
        window.topia.getPageHistory(pageId, 80)
      ])
      setSnapshots(snaps)
      setTransactions(txs)
      setSelectedId((prev) => (prev && snaps.some((s) => s.id === prev) ? prev : snaps[0]?.id ?? null))
    } catch {
      // Ignore transient IPC read errors
    }
  }, [pageId])

  useEffect(() => {
    void load()
  }, [load, refreshTick])

  useEffect(() => {
    if (!feedback) return
    const timer = setTimeout(() => setFeedback(null), 2400)
    return () => clearTimeout(timer)
  }, [feedback])

  const groupedChanges = useMemo(() => {
    const filtered = onlyMcp ? transactions.filter((tx) => tx.author === 'mcp') : transactions
    return groupTransactions(filtered)
  }, [transactions, onlyMcp])

  const mcpCount = useMemo(
    () => transactions.filter((tx) => tx.author === 'mcp').length,
    [transactions]
  )

  async function handleSaveSnapshot(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const created = await window.topia.createPageSnapshot(pageId, labelInput.trim() || undefined)
      setLabelInput('')
      await load()
      setSelectedId(created.id)
      setFeedback(t('已保存当前版本快照', 'Version snapshot saved'))
    } finally {
      setBusy(false)
    }
  }

  async function handleRestore(snapshotId: string) {
    if (busy) return
    setBusy(true)
    try {
      await window.topia.restorePageSnapshot(pageId, snapshotId)
      setConfirmRestoreId(null)
      await load()
      onRestored?.()
      setFeedback(t('已恢复该版本（原内容已自动备份）', 'Version restored (previous state backed up)'))
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(snapshotId: string) {
    if (busy) return
    setBusy(true)
    try {
      await window.topia.deletePageSnapshot(pageId, snapshotId)
      if (selectedId === snapshotId) setSelectedId(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  function kindBadge(kind: PageSnapshotSummary['kind']) {
    if (kind === 'manual') {
      return (
        <span className="rounded bg-[var(--accent-blue)]/15 px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-blue)]">
          {t('手动', 'Saved')}
        </span>
      )
    }
    if (kind === 'before-restore') {
      return (
        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
          {t('恢复前备份', 'Pre-restore')}
        </span>
      )
    }
    return (
      <span className="rounded bg-[var(--bg-badge)] px-1.5 py-0.5 text-[10px] text-[var(--text-muted)]">
        {t('自动', 'Auto')}
      </span>
    )
  }

  return (
    <aside
      aria-label={t('版本历史', 'Version history')}
      data-page-history-drawer=""
      className="flex w-[340px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3.5 py-2.5 text-[13px] font-semibold">
        <span className="flex items-center gap-1.5">
          <Clock size={14} /> {t('版本历史', 'Version history')}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
        >
          <X size={14} />
        </button>
      </div>

      {/* Save Named Snapshot Form */}
      <form onSubmit={(e) => void handleSaveSnapshot(e)} className="border-b border-[var(--border-subtle)] p-2.5">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            maxLength={60}
            placeholder={t('版本备注（可选，如：初稿）', 'Version note (optional)')}
            className="min-w-0 flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent-blue)] px-2.5 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            <BookmarkPlus size={13} />
            <span>{t('存快照', 'Save')}</span>
          </button>
        </div>
        {feedback && (
          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
            <Check size={12} />
            <span>{feedback}</span>
          </p>
        )}
      </form>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-[var(--border-subtle)] px-2.5 py-1.5 text-xs">
        <button
          type="button"
          onClick={() => setTab('snapshots')}
          className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
            tab === 'snapshots'
              ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('版本快照', 'Snapshots')} ({snapshots.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('changes')}
          className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
            tab === 'changes'
              ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t('变更记录', 'Edits')} ({groupedChanges.length})
        </button>
      </div>

      {/* Body */}
      <div className="topia-scroller flex-1 space-y-2 overflow-y-auto p-3">
        {tab === 'snapshots' ? (
          snapshots.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              {t('暂无版本快照，点击上方「存快照」记录当前版本', 'No snapshots yet. Click Save above to capture this version.')}
            </div>
          ) : (
            snapshots.map((snap) => {
              const isExpanded = selectedId === snap.id
              const confirming = confirmRestoreId === snap.id
              return (
                <div
                  key={snap.id}
                  className={`rounded-xl border bg-[var(--bg-canvas)] transition-colors ${
                    isExpanded ? 'border-[var(--accent-blue)]/60' : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(isExpanded ? null : snap.id)
                      setConfirmRestoreId(null)
                    }}
                    className="w-full p-2.5 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {snap.label || snap.title}
                      </span>
                      {kindBadge(snap.kind)}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span>
                        {snap.wordCount} {t('字', 'words')} · {snap.blockCount} {t('块', 'blocks')}
                      </span>
                      <span>{new Date(snap.createdAt).toLocaleString()}</span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-[var(--border-subtle)] px-2.5 pt-2 pb-2.5 space-y-2">
                      {/* Content Preview */}
                      <div className="rounded-lg bg-[var(--bg-sidebar)] p-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                        <div className="mb-1 truncate font-semibold text-[var(--text-primary)]">
                          {snap.title}
                        </div>
                        {snap.previewLines.length === 0 ? (
                          <p className="italic text-[var(--text-muted)]">{t('（空白正文）', '(Empty body)')}</p>
                        ) : (
                          <div className="max-h-[160px] space-y-1 overflow-y-auto">
                            {snap.previewLines.map((line, idx) => (
                              <p key={idx} className="truncate">
                                {line}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex items-center justify-between gap-2">
                        {confirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRestore(snap.id)}
                              className="rounded-md bg-[var(--accent-blue)] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                            >
                              {t('确认恢复', 'Confirm restore')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreId(null)}
                              className="rounded-md px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                            >
                              {t('取消', 'Cancel')}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmRestoreId(snap.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                          >
                            <RotateCcw size={11} />
                            <span>{t('恢复此版本', 'Restore version')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(snap.id)}
                          title={t('删除此快照', 'Delete snapshot')}
                          className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-red)]"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            })
          )
        ) : (
          <div className="space-y-2">
            {mcpCount > 0 && (
              <div className="flex items-center justify-between pb-1">
                <button
                  type="button"
                  onClick={() => setOnlyMcp((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                    onlyMcp
                      ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                      : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Bot size={12} />
                  <span>{t(`仅看 AI (MCP) 修改 (${mcpCount})`, `AI (MCP) edits only (${mcpCount})`)}</span>
                </button>
              </div>
            )}

            {groupedChanges.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                {t('暂无变更记录', 'No recent edits')}
              </div>
            ) : (
              groupedChanges.map((group) => (
                <div
                  key={group.id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-[var(--text-primary)]">{group.label}</span>
                    {group.count > 1 && (
                      <span className="shrink-0 rounded bg-[var(--bg-badge)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                        ×{group.count}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                        group.author === 'mcp'
                          ? 'bg-[var(--accent-blue)]/15 font-medium text-[var(--accent-blue)]'
                          : 'bg-[var(--bg-badge)]'
                      }`}
                    >
                      {group.author === 'mcp' ? 'AI · MCP' : group.author}
                    </span>
                    <span>{new Date(group.latestTimestamp).toLocaleString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  )
}
