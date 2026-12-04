import { useCallback, useEffect, useId, useLayoutEffect, useState } from 'react'
import { Check, ChevronDown, Cloud, FolderOpen, Globe, Monitor, Plus, RefreshCw, X } from 'lucide-react'
import type { SpaceRecord } from '@topia/core/shared'
import { PageIcon } from '@topia/core/page-icon'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { useUiText } from '@topia/core/ui-language'
import { useMenuPosition } from '@topia/editor'
import type { WorkspaceEntry, WorkspaceListResult, WorkspaceSyncStatus } from '../../../shared/ipc'
import { CreateWorkspaceDialog } from './CreateWorkspaceDialog'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function workspaceInitial(name: string): string {
  return graphemes.segment(name.trim())[Symbol.iterator]().next().value?.segment ?? 'T'
}

function formatSyncTime(t: (zh: string, en: string) => string, ts?: number): string {
  if (!ts) return ''
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 15) return t('刚刚', 'just now')
  if (diffSec < 60) return t(`${diffSec} 秒前`, `${diffSec}s ago`)
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return t(`${diffMin} 分钟前`, `${diffMin}m ago`)
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function WorkspaceRow({
  item,
  isActive,
  onSwitch,
  onRemove
}: {
  item: WorkspaceEntry
  isActive: boolean
  onSwitch: (path: string) => void
  onRemove: (path: string) => void
}) {
  const t = useUiText()
  const icon = item.icon === 'N' ? undefined : item.icon
  return (
    <div
      className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors ${
        isActive ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]'
      }`}
    >
      <button
        type="button"
        role="menuitemradio"
        aria-checked={isActive}
        onClick={() => onSwitch(item.path)}
        title={item.remoteServer?.url || item.syncDir || item.path}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-[var(--bg-badge)] text-[13px]">
          <PageIcon
            value={icon}
            fallback={<span className="text-[11px] font-semibold">{workspaceInitial(item.name)}</span>}
          />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-[var(--text-primary)]">
            {item.name}
          </span>
          {(item.storage === 'cloud' || item.storage === 'server') && item.cloudProvider && (
            <span className="block truncate text-[10px] text-[var(--text-muted)]">
              {item.cloudProvider}
            </span>
          )}
        </span>
      </button>
      {isActive ? (
        <Check size={14} className="shrink-0 text-[var(--accent-blue)]" />
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            onRemove(item.path)
          }}
          title={t('从列表移除（不删除磁盘文件）', 'Remove from list (keeps disk files)')}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-primary)] hover:text-[var(--text-primary)] group-hover:opacity-100"
        >
          <X size={12} />
        </button>
      )}
    </div>
  )
}

function WorkspaceSwitcherMenu({
  id,
  anchor,
  listResult,
  syncStatus,
  onClose,
  onSwitch,
  onSyncNow,
  onOpenSyncFolder,
  onOpenFolder,
  onOpenCreate,
  onRemove
}: {
  id: string
  anchor: HTMLButtonElement
  listResult: WorkspaceListResult | null
  syncStatus: WorkspaceSyncStatus
  onClose: () => void
  onSwitch: (path: string) => void
  onSyncNow: () => void
  onOpenSyncFolder: (syncDir: string) => void
  onOpenFolder: () => void
  onOpenCreate: () => void
  onRemove: (path: string) => void
}) {
  const t = useUiText()
  const panel = useMenuPosition<HTMLDivElement>(() => anchor.getBoundingClientRect(), 'below', 440)

  useLayoutEffect(() => {
    const root = panel.current
    if (!root) return
    root.showPopover()
    const unregister = registerDismissibleLayer(root, {
      contains: (target) => anchor.contains(target),
      onDismiss: (reason) => {
        onClose()
        if (reason === 'escape') anchor.focus({ preventScroll: true })
      }
    })
    return () => {
      unregister()
      if (root.matches(':popover-open')) root.hidePopover()
    }
  }, [anchor, onClose, panel])

  const workspaces = listResult?.workspaces ?? []
  const activePath = listResult?.activePath ?? ''
  const cloudWorkspaces = workspaces.filter((item) => item.storage === 'cloud' || item.storage === 'server')
  const localWorkspaces = workspaces.filter((item) => item.storage === 'local')

  return (
    <div
      ref={panel}
      id={id}
      popover="manual"
      role="menu"
      data-workspace-switcher-menu=""
      className="fixed inset-auto m-0 w-[280px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-sm text-[var(--text-primary)] shadow-xl outline-none"
    >
      {/* Active Cloud Sync Status Card */}
      {syncStatus.enabled && (
        <div className="mb-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
              {syncStatus.mode === 'server' ? (
                <Globe size={13} className="shrink-0 text-[var(--accent-blue)]" />
              ) : (
                <Cloud size={13} className="shrink-0 text-[var(--accent-blue)]" />
              )}
              <span className="truncate">{syncStatus.provider || t('云端同步', 'Cloud sync')}</span>
            </div>
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncStatus.state === 'syncing'}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--accent-blue)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              <RefreshCw size={11} className={syncStatus.state === 'syncing' ? 'animate-spin' : ''} />
              <span>{syncStatus.state === 'syncing' ? t('同步中', 'Syncing') : t('立即同步', 'Sync now')}</span>
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
            <span className="truncate">
              {syncStatus.state === 'error'
                ? syncStatus.error || t('同步失败', 'Sync failed')
                : syncStatus.lastSyncedAt
                  ? `${t('已同步', 'Synced')} · ${formatSyncTime(t, syncStatus.lastSyncedAt)}`
                  : t('等待首次同步', 'Ready to sync')}
            </span>
            {syncStatus.syncDir && (
              <button
                type="button"
                onClick={() => onOpenSyncFolder(syncStatus.syncDir!)}
                className="shrink-0 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
              >
                {t('打开目录', 'Reveal')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Cloud Workspaces Section */}
      {cloudWorkspaces.length > 0 && (
        <div className="mb-1.5">
          <div className="flex items-center gap-2 px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
            <Cloud size={13} />
            <span>{t('云盘同步', 'Cloud sync')}</span>
          </div>
          <div className="max-h-[150px] space-y-0.5 overflow-y-auto">
            {cloudWorkspaces.map((item) => (
              <WorkspaceRow
                key={item.path}
                item={item}
                isActive={item.path === activePath}
                onSwitch={onSwitch}
                onRemove={onRemove}
              />
            ))}
          </div>
          <div className="my-1.5 border-t border-[var(--border-subtle)]" />
        </div>
      )}

      {/* Local Storage Section */}
      <div className="flex items-center gap-2 px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
        <Monitor size={13} />
        <span>{t('本地存储', 'Local storage')}</span>
      </div>

      <div className="max-h-[180px] space-y-0.5 overflow-y-auto">
        {localWorkspaces.map((item) => (
          <WorkspaceRow
            key={item.path}
            item={item}
            isActive={item.path === activePath}
            onSwitch={onSwitch}
            onRemove={onRemove}
          />
        ))}
      </div>

      <div className="my-1.5 border-t border-[var(--border-subtle)]" />

      <button
        type="button"
        role="menuitem"
        onClick={onOpenFolder}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <FolderOpen size={14} />
        <span>{t('打开已有工作区（本地 / 云盘）', 'Open local or cloud workspace')}</span>
      </button>

      <button
        type="button"
        role="menuitem"
        onClick={onOpenCreate}
        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <Plus size={14} />
        <span>{t('创建工作区', 'Create workspace')}</span>
      </button>
    </div>
  )
}

export function WorkspaceSwitcher({ space }: { space?: SpaceRecord }) {
  const t = useUiText()
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null)
  const [listResult, setListResult] = useState<WorkspaceListResult | null>(null)
  const [syncStatus, setSyncStatus] = useState<WorkspaceSyncStatus>({ enabled: false, state: 'idle' })
  const [createOpen, setCreateOpen] = useState(false)
  const menuId = useId()

  const refreshList = useCallback(async () => {
    try {
      const next = await window.topia.listWorkspaces()
      setListResult(next)
    } catch {
      // Ignore transient IPC errors
    }
  }, [])

  useEffect(() => {
    void window.topia.getWorkspaceSyncStatus().then(setSyncStatus).catch(() => {})
    return window.topia.onWorkspaceSyncStatusChanged((status) => {
      setSyncStatus(status)
    })
  }, [])

  useEffect(() => {
    if (opener || createOpen) {
      void refreshList()
    }
  }, [opener, createOpen, refreshList])

  const closeMenu = useCallback(() => setOpener(null), [])

  async function handleSwitch(targetPath: string) {
    closeMenu()
    if (targetPath === listResult?.activePath) return
    await window.topia.switchWorkspace(targetPath)
    window.location.reload()
  }

  async function handleSyncNow() {
    const next = await window.topia.syncWorkspaceNow()
    setSyncStatus(next)
    await refreshList()
  }

  async function handleOpenFolder() {
    closeMenu()
    const opened = await window.topia.openWorkspaceFolder()
    if (opened) {
      window.location.reload()
    }
  }

  async function handleRemove(targetPath: string) {
    await window.topia.removeWorkspaceFromList(targetPath)
    await refreshList()
  }

  return (
    <>
      <button
        type="button"
        data-workspace-switcher=""
        aria-haspopup="menu"
        aria-expanded={Boolean(opener)}
        aria-controls={opener ? menuId : undefined}
        onClick={(event) => setOpener(opener ? null : event.currentTarget)}
        title={t('切换或创建工作区', 'Switch or create workspace')}
        className="flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
      >
        <span data-workspace-name="" className="truncate text-[13.5px] font-semibold text-[var(--text-primary)]">
          {space?.name || t('桃源', 'Topia')}
        </span>
        {syncStatus.enabled && (
          <Cloud
            size={12}
            className={`shrink-0 ${
              syncStatus.state === 'error'
                ? 'text-[var(--accent-red)]'
                : syncStatus.state === 'syncing'
                  ? 'animate-pulse text-[var(--accent-blue)]'
                  : 'text-[var(--accent-blue)]/80'
            }`}
          />
        )}
        <ChevronDown size={13} className="shrink-0 text-[var(--text-secondary)]" />
      </button>

      {opener && (
        <WorkspaceSwitcherMenu
          id={menuId}
          anchor={opener}
          listResult={listResult}
          syncStatus={syncStatus}
          onClose={closeMenu}
          onSwitch={(p) => void handleSwitch(p)}
          onSyncNow={() => void handleSyncNow()}
          onOpenSyncFolder={(dir) => {
            closeMenu()
            void window.topia.openLocalPath(dir)
          }}
          onOpenFolder={() => void handleOpenFolder()}
          onOpenCreate={() => {
            closeMenu()
            setCreateOpen(true)
          }}
          onRemove={(p) => void handleRemove(p)}
        />
      )}

      <CreateWorkspaceDialog
        open={createOpen}
        defaultRootDir={listResult?.defaultRootDir ?? ''}
        detectedCloudFolders={listResult?.detectedCloudFolders ?? []}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setCreateOpen(false)
          window.location.reload()
        }}
      />
    </>
  )
}
