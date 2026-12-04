import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Cloud, FolderOpen, Globe, Monitor, ShieldCheck, X } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { DetectedCloudFolder, WorkspaceStorageType } from '../../../shared/ipc'

interface CreateWorkspaceDialogProps {
  open: boolean
  defaultRootDir: string
  detectedCloudFolders: DetectedCloudFolder[]
  onClose: () => void
  onCreated: () => void
}

const PRESET_ICONS = ['🍑', '📓', '💼', '🧠', '🌿', '⚡', '🗂️', '✨']

export function CreateWorkspaceDialog({
  open,
  defaultRootDir,
  detectedCloudFolders,
  onClose,
  onCreated
}: CreateWorkspaceDialogProps) {
  const t = useUiText()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('🍑')
  const [storage, setStorage] = useState<WorkspaceStorageType>('local')
  const [customLocalDir, setCustomLocalDir] = useState('')
  const [cloudSyncDir, setCloudSyncDir] = useState('')
  const [cloudProvider, setCloudProvider] = useState('OneDrive')
  const [serverUrl, setServerUrl] = useState('')
  const [serverUsername, setServerUsername] = useState('')
  const [serverPassword, setServerPassword] = useState('')
  const [testingServer, setTestingServer] = useState(false)
  const [serverTestResult, setServerTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [typeMenuOpen, setTypeMenuOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setName('')
    setIcon('🍑')
    setStorage('local')
    setCustomLocalDir('')
    const preferred =
      detectedCloudFolders.find((item) => /onedrive/i.test(item.provider)) ?? detectedCloudFolders[0]
    if (preferred) {
      setCloudSyncDir(preferred.suggestedSyncDir)
      setCloudProvider(preferred.provider)
    } else {
      setCloudSyncDir('')
      setCloudProvider('OneDrive')
    }
    setServerUrl('')
    setServerUsername('')
    setServerPassword('')
    setServerTestResult(null)
    setTypeMenuOpen(false)
    setError('')
    const timer = setTimeout(() => inputRef.current?.focus(), 20)
    return () => clearTimeout(timer)
  }, [open, detectedCloudFolders])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        if (typeMenuOpen) setTypeMenuOpen(false)
        else onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose, typeMenuOpen])

  if (!open) return null

  const effectiveLocalDir = customLocalDir || defaultRootDir

  async function handlePickFolder() {
    const defaultPath =
      storage === 'cloud'
        ? detectedCloudFolders.find((f) => cloudSyncDir.startsWith(f.path))?.path
        : customLocalDir || defaultRootDir
    const picked = await window.topia.pickWorkspaceFolder(defaultPath)
    if (!picked) return
    if (storage === 'cloud') {
      setCloudSyncDir(picked)
      if (/onedrive/i.test(picked)) setCloudProvider('OneDrive')
      else if (/icloud|CloudDocs/i.test(picked)) setCloudProvider('iCloud Drive')
      else if (/dropbox/i.test(picked)) setCloudProvider('Dropbox')
      else if (/google/i.test(picked)) setCloudProvider('Google Drive')
      else setCloudProvider(t('云盘同步', 'Cloud Folder'))
    } else {
      setCustomLocalDir(picked)
    }
  }

  async function handleTestServer() {
    if (!serverUrl.trim() || testingServer) return
    setTestingServer(true)
    setServerTestResult(null)
    try {
      const res = await window.topia.testRemoteServerConnection({
        url: serverUrl.trim(),
        username: serverUsername.trim() || undefined,
        password: serverPassword || undefined
      })
      setServerTestResult(res)
    } finally {
      setTestingServer(false)
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || submitting) return
    if (storage === 'cloud' && !cloudSyncDir.trim()) {
      setError(t('请选择 OneDrive 或其他云盘同步目录', 'Please choose a cloud sync folder (e.g. OneDrive)'))
      return
    }
    if (storage === 'server' && !serverUrl.trim()) {
      setError(t('请输入自定义云服务器地址（支持 WebDAV / HTTP）', 'Please enter a custom server URL (WebDAV / HTTP)'))
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await window.topia.createWorkspace({
        name: trimmed,
        directory: storage === 'local' ? customLocalDir || undefined : undefined,
        icon,
        storage,
        syncDir: storage === 'cloud' ? cloudSyncDir.trim() : undefined,
        cloudProvider: storage === 'cloud' ? cloudProvider : undefined,
        remoteServer:
          storage === 'server'
            ? {
                url: serverUrl.trim(),
                username: serverUsername.trim() || undefined,
                password: serverPassword || undefined
              }
            : undefined
      })
      onCreated()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      setSubmitting(false)
    }
  }

  const canSubmit =
    Boolean(name.trim()) &&
    (storage !== 'cloud' || Boolean(cloudSyncDir.trim())) &&
    (storage !== 'server' || Boolean(serverUrl.trim())) &&
    !submitting

  return (
    <div
      data-create-workspace-dialog=""
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('创建工作区', 'Create workspace')}
        className="max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-6 text-[var(--text-primary)] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[17px] font-semibold tracking-tight">
              {t('命名您的工作区', 'Name your workspace')}
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t('工作区是独立隔离的知识库与数据库空间，可选择纯本地、云盘同步或自定义云服务器。', 'An isolated space for notes and databases. Choose local, cloud drive, or custom server.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭', 'Close')}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {/* Workspace Name */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-primary)]">
              {t('工作区名称', 'Workspace name')}
            </label>
            <input
              ref={inputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('设置工作区名称（例如：工作、个人知识库）', 'Enter workspace name')}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
            />
            <div className="flex items-center gap-1 pt-1">
              {PRESET_ICONS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setIcon(item)}
                  className={`flex h-7 w-7 items-center justify-center rounded-md text-sm transition-colors ${
                    icon === item
                      ? 'bg-[var(--bg-hover)] ring-1 ring-[var(--accent-blue)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {/* Workspace Type */}
          <div className="relative space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-primary)]">
              {t('工作区类型', 'Workspace type')}
            </label>
            <button
              type="button"
              onClick={() => setTypeMenuOpen((prev) => !prev)}
              className="flex w-full items-center justify-between rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              <span className="flex items-center gap-2">
                {storage === 'cloud' ? (
                  <>
                    <Cloud size={15} className="text-[var(--accent-blue)]" />
                    <span>{t('云盘同步（OneDrive / iCloud / Dropbox）', 'Cloud drive (OneDrive / iCloud / Dropbox)')}</span>
                  </>
                ) : storage === 'server' ? (
                  <>
                    <Globe size={15} className="text-[var(--accent-blue)]" />
                    <span>{t('自定义云服务器（WebDAV / NAS / 自建服务）', 'Custom cloud server (WebDAV / NAS)')}</span>
                  </>
                ) : (
                  <>
                    <Monitor size={15} className="text-[var(--text-secondary)]" />
                    <span>{t('本地存储', 'Local storage')}</span>
                  </>
                )}
              </span>
              <ChevronDown size={14} className={`text-[var(--text-secondary)] transition-transform ${typeMenuOpen ? 'rotate-180' : ''}`} />
            </button>

            {typeMenuOpen && (
              <div className="absolute right-0 left-0 z-10 mt-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => {
                    setStorage('local')
                    setTypeMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2.5">
                    <Monitor size={15} className="text-[var(--text-secondary)]" />
                    <span>{t('本地存储', 'Local storage')}</span>
                  </span>
                  {storage === 'local' && <Check size={14} className="text-[var(--accent-blue)]" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStorage('cloud')
                    setTypeMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2.5">
                    <Cloud size={15} className="text-[var(--accent-blue)]" />
                    <span>{t('云盘同步（OneDrive / iCloud / Dropbox）', 'Cloud drive (OneDrive / iCloud / Dropbox)')}</span>
                  </span>
                  {storage === 'cloud' && <Check size={14} className="text-[var(--accent-blue)]" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStorage('server')
                    setTypeMenuOpen(false)
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2.5">
                    <Globe size={15} className="text-[var(--accent-blue)]" />
                    <span>{t('自定义云服务器（WebDAV / NAS / 自建服务）', 'Custom cloud server (WebDAV / NAS)')}</span>
                  </span>
                  {storage === 'server' && <Check size={14} className="text-[var(--accent-blue)]" />}
                </button>
              </div>
            )}
          </div>

          {/* Storage / Sync Details */}
          {storage === 'local' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t('本地存储位置', 'Local storage location')}
                </label>
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="inline-flex items-center gap-1 text-xs text-[var(--accent-blue)] hover:underline"
                >
                  <FolderOpen size={12} />
                  <span>{t('更改目录', 'Change folder')}</span>
                </button>
              </div>
              <div
                title={effectiveLocalDir}
                className="truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]"
              >
                {effectiveLocalDir}
              </div>
            </div>
          )}

          {storage === 'cloud' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t('云盘同步目录', 'Cloud sync folder')}
                </label>
                <button
                  type="button"
                  onClick={() => void handlePickFolder()}
                  className="inline-flex items-center gap-1 text-xs text-[var(--accent-blue)] hover:underline"
                >
                  <FolderOpen size={12} />
                  <span>{t('选择云盘目录', 'Choose cloud folder')}</span>
                </button>
              </div>

              {detectedCloudFolders.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {detectedCloudFolders.map((folder) => {
                    const target = folder.suggestedSyncDir
                    const selected = cloudSyncDir === target
                    return (
                      <button
                        key={folder.path}
                        type="button"
                        onClick={() => {
                          setCloudSyncDir(target)
                          setCloudProvider(folder.provider)
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors ${
                          selected
                            ? 'border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]'
                            : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Cloud size={12} />
                        <span>{folder.provider}</span>
                      </button>
                    )
                  })}
                </div>
              )}

              <div
                title={cloudSyncDir}
                className="truncate rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]"
              >
                {cloudSyncDir || t('尚未选择目录，请点击右上角选择云盘文件夹', 'No folder selected yet — click above to choose')}
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--accent-blue)]" />
                <span>
                  {t(
                    '安全同步模式：SQLite 保留在本机高速盘运行，自动以不可变快照 + 去重附件同步至云盘，不损坏数据库。',
                    'Safe sync mode: SQLite runs locally and syncs immutable snapshots + deduplicated assets without risking database corruption.'
                  )}
                </span>
              </div>
            </div>
          )}

          {storage === 'server' && (
            <div className="space-y-2.5">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {t('服务器地址（WebDAV / HTTP）', 'Server URL (WebDAV / HTTP)')}
                </label>
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => {
                    setServerUrl(e.target.value)
                    setServerTestResult(null)
                  }}
                  placeholder="https://dav.example.com/dav/Topia/Work"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    {t('用户名（可选）', 'Username (optional)')}
                  </label>
                  <input
                    type="text"
                    value={serverUsername}
                    onChange={(e) => setServerUsername(e.target.value)}
                    placeholder="user@example.com"
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-[var(--text-secondary)]">
                    {t('密码 / Token', 'Password / Token')}
                  </label>
                  <input
                    type="password"
                    value={serverPassword}
                    onChange={(e) => setServerPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={!serverUrl.trim() || testingServer}
                  onClick={() => void handleTestServer()}
                  className="rounded-md border border-[var(--border-strong)] px-2.5 py-1 text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-45"
                >
                  {testingServer ? t('正在测试…', 'Testing…') : t('测试连接', 'Test connection')}
                </button>
                {serverTestResult && (
                  <span
                    className={`truncate text-xs ${
                      serverTestResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--accent-red)]'
                    }`}
                  >
                    {serverTestResult.message}
                  </span>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                {t(
                  '支持坚果云、Nextcloud、群晖/威联通 NAS、Alist 或任意自建 WebDAV 服务；若只填密码不填用户名则自动使用 Bearer Token。',
                  'Works with Nextcloud, Synology/QNAP NAS, Alist, Jianguoyun, or any WebDAV server. Leave username blank to use Bearer token auth.'
                )}
              </p>
            </div>
          )}

          {error && <p className="text-xs text-[var(--accent-red)]">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              {t('取消', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-lg bg-[var(--accent-blue)] px-4 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitting ? t('正在创建…', 'Creating…') : t('创建工作区', 'Create workspace')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
