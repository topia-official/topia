import { useEffect, useState } from 'react'
import { Cloud, CloudOff, FolderOpen, Globe, RefreshCw, ShieldCheck } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { DetectedCloudFolder, WorkspaceSyncStatus } from '../../../shared/ipc'

interface WorkspaceCloudSyncCardProps {
  busy: boolean
  onRun: (work: () => Promise<void>, message?: string) => Promise<void>
}

export function WorkspaceCloudSyncCard({ busy, onRun }: WorkspaceCloudSyncCardProps) {
  const t = useUiText()
  const [syncStatus, setSyncStatus] = useState<WorkspaceSyncStatus>({ enabled: false, state: 'idle' })
  const [detectedCloudFolders, setDetectedCloudFolders] = useState<DetectedCloudFolder[]>([])
  const [showServerForm, setShowServerForm] = useState(false)
  const [serverUrl, setServerUrl] = useState('')
  const [serverUsername, setServerUsername] = useState('')
  const [serverPassword, setServerPassword] = useState('')
  const [testingServer, setTestingServer] = useState(false)
  const [serverTestResult, setServerTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  useEffect(() => {
    void window.topia.getWorkspaceSyncStatus().then(setSyncStatus).catch(() => {})
    void window.topia
      .listWorkspaces()
      .then((res) => setDetectedCloudFolders(res.detectedCloudFolders))
      .catch(() => {})
    return window.topia.onWorkspaceSyncStatusChanged(setSyncStatus)
  }, [])

  function inferProvider(dir: string): string {
    if (/onedrive/i.test(dir)) return 'OneDrive'
    if (/icloud|CloudDocs/i.test(dir)) return 'iCloud Drive'
    if (/dropbox/i.test(dir)) return 'Dropbox'
    if (/google/i.test(dir)) return 'Google Drive'
    return t('云盘同步', 'Cloud Folder')
  }

  function handleBindDetected(folder: DetectedCloudFolder) {
    void onRun(async () => {
      const picked = await window.topia.pickWorkspaceFolder(folder.path)
      if (!picked) return
      const pickedRoot = picked === folder.path
      const next = await window.topia.enableWorkspaceCloudSync({
        syncDir: pickedRoot ? folder.suggestedSyncDir : picked,
        cloudProvider: folder.provider,
        appendWorkspaceFolder: pickedRoot
      })
      setSyncStatus(next)
      setShowServerForm(false)
      if (next.state === 'error') throw new Error(next.error || t('同步失败', 'Sync failed'))
    }, t(`已开启 ${folder.provider} 安全同步并完成首次备份`, `Enabled ${folder.provider} sync and pushed initial snapshot`))
  }

  function handlePickCustomFolder() {
    void onRun(async () => {
      const picked = await window.topia.pickWorkspaceFolder(syncStatus.syncDir)
      if (!picked) return
      const provider = inferProvider(picked)
      const isCloudRoot = detectedCloudFolders.some((f) => f.path === picked)
      const next = await window.topia.enableWorkspaceCloudSync({
        syncDir: picked,
        cloudProvider: provider,
        appendWorkspaceFolder: isCloudRoot
      })
      setSyncStatus(next)
      setShowServerForm(false)
      if (next.state === 'error') throw new Error(next.error || t('同步失败', 'Sync failed'))
    }, t('已绑定云盘同步目录并完成首次同步', 'Cloud sync folder connected and synced'))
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

  function handleConnectServer(event: React.FormEvent) {
    event.preventDefault()
    if (!serverUrl.trim()) return
    void onRun(async () => {
      const next = await window.topia.enableWorkspaceServerSync({
        remoteServer: {
          url: serverUrl.trim(),
          username: serverUsername.trim() || undefined,
          password: serverPassword || undefined
        }
      })
      setSyncStatus(next)
      if (next.state === 'error') throw new Error(next.error || t('同步失败', 'Sync failed'))
      setShowServerForm(false)
    }, t('已连接自定义云服务器并完成首次同步', 'Connected custom server and pushed initial snapshot'))
  }

  function handleSyncNow() {
    void onRun(async () => {
      const next = await window.topia.syncWorkspaceNow()
      setSyncStatus(next)
      if (next.state === 'error') throw new Error(next.error || t('同步失败', 'Sync failed'))
    }, t('已完成云端同步', 'Synced successfully'))
  }

  function handleDisconnect() {
    void onRun(async () => {
      const next = await window.topia.disableWorkspaceCloudSync()
      setSyncStatus(next)
    }, t('已断开云端同步（本地与远端数据均已保留）', 'Cloud sync disconnected (local and remote data are kept)'))
  }

  const isServer = syncStatus.mode === 'server'

  return (
    <div className="ln-settings-storage space-y-3" data-workspace-cloud-sync="">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isServer ? (
            <Globe size={15} className="text-[var(--accent-blue)]" aria-hidden />
          ) : (
            <Cloud size={15} className={syncStatus.enabled ? 'text-[var(--accent-blue)]' : 'text-[var(--text-secondary)]'} aria-hidden />
          )}
          <h3 className="text-sm font-semibold">
            {t('云端同步（云盘 / 自定义服务器）', 'Cloud sync (Cloud drive / Custom server)')}
          </h3>
        </div>

        {syncStatus.enabled ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="ln-settings-button"
              disabled={busy || syncStatus.state === 'syncing'}
              onClick={handleSyncNow}
            >
              <RefreshCw size={13} className={syncStatus.state === 'syncing' ? 'animate-spin' : ''} aria-hidden />
              {syncStatus.state === 'syncing' ? t('同步中…', 'Syncing…') : t('立即同步', 'Sync now')}
            </button>
            {syncStatus.syncDir && (
              <button
                type="button"
                className="ln-settings-button"
                disabled={busy}
                onClick={() => void onRun(async () => {
                  if (!await window.topia.openLocalPath(syncStatus.syncDir!)) {
                    throw new Error(t('无法打开云盘目录。', 'Could not open the cloud sync folder.'))
                  }
                })}
              >
                <FolderOpen size={13} aria-hidden />
                {t('打开目录', 'Open folder')}
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className="ln-settings-button"
              disabled={busy}
              onClick={handlePickCustomFolder}
            >
              <FolderOpen size={14} aria-hidden />
              {t('选择云盘目录', 'Choose folder')}
            </button>
            <button
              type="button"
              className="ln-settings-button"
              disabled={busy}
              onClick={() => setShowServerForm((prev) => !prev)}
            >
              <Globe size={14} aria-hidden />
              {t('自定义服务器', 'Custom server')}
            </button>
          </div>
        )}
      </div>

      {syncStatus.enabled ? (
        <div className="space-y-2.5">
          <p className="selectable-text ln-settings-path">{syncStatus.serverUrl || syncStatus.syncDir}</p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
            <span>
              {syncStatus.state === 'error'
                ? `${t('同步出错：', 'Sync error: ')}${syncStatus.error ?? ''}`
                : `${syncStatus.provider || t('云端同步', 'Cloud sync')} · ${
                    syncStatus.lastSyncedAt
                      ? `${t('上次同步：', 'Last synced: ')}${new Date(syncStatus.lastSyncedAt).toLocaleString()}`
                      : t('已就绪', 'Ready')
                  }`}
            </span>
            <div className="flex items-center gap-3">
              {!isServer && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handlePickCustomFolder}
                  className="text-xs text-[var(--accent-blue)] hover:underline disabled:opacity-50"
                >
                  {t('更换目录', 'Change folder')}
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleDisconnect}
                className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-red)] disabled:opacity-50"
              >
                <CloudOff size={12} aria-hidden />
                {t('断开同步', 'Disconnect')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
            {t(
              '为当前已有工作区开启云盘（OneDrive / iCloud / Dropbox）或自定义云服务器（WebDAV / NAS / 自建服务）同步。',
              'Sync this workspace to a cloud drive (OneDrive / iCloud / Dropbox) or a custom cloud server (WebDAV / NAS / self-hosted).'
            )}
          </p>
          {detectedCloudFolders.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {detectedCloudFolders.map((folder) => (
                <button
                  key={folder.path}
                  type="button"
                  disabled={busy}
                  onClick={() => handleBindDetected(folder)}
                  className="ln-settings-button"
                >
                  <Cloud size={13} className="text-[var(--accent-blue)]" aria-hidden />
                  {t(`一键同步到 ${folder.provider}`, `Sync to ${folder.provider}`)}
                </button>
              ))}
            </div>
          )}

          {showServerForm && (
            <form onSubmit={handleConnectServer} className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-primary)] p-3">
              <div className="space-y-1">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  {t('服务器地址（WebDAV / HTTP）', 'Server URL (WebDAV / HTTP)')}
                </label>
                <input
                  type="url"
                  required
                  value={serverUrl}
                  onChange={(e) => {
                    setServerUrl(e.target.value)
                    setServerTestResult(null)
                  }}
                  placeholder="https://dav.example.com/dav/Topia/MyWorkspace"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-blue)] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={serverUsername}
                  onChange={(e) => setServerUsername(e.target.value)}
                  placeholder={t('用户名（可选）', 'Username (optional)')}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-blue)] focus:outline-none"
                />
                <input
                  type="password"
                  value={serverPassword}
                  onChange={(e) => setServerPassword(e.target.value)}
                  placeholder={t('密码 / Token', 'Password / Token')}
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:border-[var(--accent-blue)] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!serverUrl.trim() || testingServer || busy}
                    onClick={() => void handleTestServer()}
                    className="ln-settings-button"
                  >
                    {testingServer ? t('正在测试…', 'Testing…') : t('测试连接', 'Test connection')}
                  </button>
                  {serverTestResult && (
                    <span className={`text-xs ${serverTestResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--accent-red)]'}`}>
                      {serverTestResult.message}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={!serverUrl.trim() || busy}
                  className="ln-settings-button ln-settings-button-primary"
                >
                  {t('连接并同步', 'Connect & sync')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <p className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
        <ShieldCheck size={13} className="shrink-0 text-[var(--accent-blue)]" aria-hidden />
        <span>
          {t(
            '本地 SQLite 原地运行，编辑后 4 秒自动静默推送不可变快照与去重附件。',
            'SQLite stays local and auto-pushes immutable snapshots + deduplicated assets 4s after edits.'
          )}
        </span>
      </p>
    </div>
  )
}
