import { useState } from 'react'
import { ArrowUpRight, CheckCircle2, Download, RefreshCw, Sparkles, XCircle } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { AppUpdateCheckResult } from '../../../shared/ipc'

const AUTO_CHECK_STORAGE_KEY = 'topia-auto-check-updates-v1'
const OFFICIAL_REPO_URL = 'https://github.com/topia-official/topia'

export function SettingsAbout({ version }: { version: string }) {
  const t = useUiText()
  const [autoCheck, setAutoCheck] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(AUTO_CHECK_STORAGE_KEY) !== 'false'
    } catch {
      return true
    }
  })
  const [checking, setChecking] = useState(false)
  const [result, setResult] = useState<AppUpdateCheckResult | null>(null)

  function handleToggleAutoCheck() {
    const next = !autoCheck
    setAutoCheck(next)
    try {
      window.localStorage.setItem(AUTO_CHECK_STORAGE_KEY, String(next))
    } catch {
      // Ignore storage errors
    }
  }

  async function handleCheck() {
    if (checking) return
    setChecking(true)
    try {
      const res = await window.topia.checkForUpdates()
      setResult(res)
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="space-y-5" data-settings-about="">
      {/* Brand & Current Version Card */}
      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65">
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                {t('Topia · 桃源', 'Topia')}
              </span>
              <span className="rounded-md bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)]">
                v{version || '0.1.0'}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                '本地优先的跨平台知识库与多维表格桌面应用，数据完全保存在你的设备。',
                'Local-first cross-platform knowledge base and multi-view database.'
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheck()}
            className="ln-settings-button ln-settings-button-primary"
          >
            <RefreshCw size={13} className={checking ? 'animate-spin' : ''} aria-hidden />
            <span>{checking ? t('正在检查…', 'Checking…') : t('检查更新', 'Check for updates')}</span>
          </button>
        </div>

        {/* Auto-check toggle */}
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="space-y-0.5">
            <div className="text-[13px] font-medium text-[var(--text-primary)]">
              {t('自动检查更新', 'Automatically check for updates')}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t('定期检查官方 GitHub Releases 新版本，仅通知不强制升级。', 'Check official GitHub Releases periodically without forced upgrades.')}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoCheck}
            onClick={handleToggleAutoCheck}
            className={`relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              autoCheck ? 'bg-[var(--accent-blue)]' : 'bg-[var(--border-strong)]'
            }`}
          >
            <span
              className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform ${
                autoCheck ? 'translate-x-[19px]' : 'translate-x-[3px]'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Update Check Result Banner */}
      {result && (
        <div
          className={`rounded-2xl border p-4 text-xs ${
            result.status === 'update-available'
              ? 'border-[var(--accent-blue)]/40 bg-[var(--accent-blue)]/8'
              : result.status === 'error'
                ? 'border-[var(--accent-red)]/35 bg-[var(--accent-red)]/8'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
          }`}
        >
          {result.status === 'update-available' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">
                  <Sparkles size={14} className="text-[var(--accent-blue)]" />
                  <span>
                    {t(`发现新版本 v${result.latestVersion}`, `Update available: v${result.latestVersion}`)}
                  </span>
                </div>
                {result.releaseUrl && (
                  <button
                    type="button"
                    onClick={() => void window.topia.openExternalUrl(result.releaseUrl!)}
                    className="ln-settings-button ln-settings-button-primary"
                  >
                    <Download size={12} />
                    <span>{t('前往下载', 'Download release')}</span>
                    <ArrowUpRight size={12} />
                  </button>
                )}
              </div>
              {result.releaseNotes && (
                <pre className="max-h-[160px] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 font-sans text-[11.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]">
                  {result.releaseNotes}
                </pre>
              )}
            </div>
          )}

          {result.status === 'up-to-date' && (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 size={15} className="shrink-0" />
                <span className="font-medium">
                  {t(`当前已是最新版本（v${result.currentVersion}）`, `You're up to date (v${result.currentVersion})`)}
                </span>
              </div>
              {result.releaseUrl && (
                <button
                  type="button"
                  onClick={() => void window.topia.openExternalUrl(result.releaseUrl!)}
                  className="inline-flex items-center gap-1 text-[11.5px] text-[var(--accent-blue)] hover:underline"
                >
                  <span>Releases</span>
                  <ArrowUpRight size={11} />
                </button>
              )}
            </div>
          )}

          {result.status === 'error' && (
            <div className="flex items-center gap-2 text-[var(--accent-red)]">
              <XCircle size={15} className="shrink-0" />
              <span>{t('检查更新失败：', 'Update check failed: ')}{result.message}</span>
            </div>
          )}
        </div>
      )}

      {/* Official Links & License */}
      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
        <button
          type="button"
          onClick={() => void window.topia.openExternalUrl(OFFICIAL_REPO_URL)}
          className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[var(--bg-hover)]/60"
        >
          <span className="font-medium text-[var(--text-primary)]">{t('GitHub 官方开源仓库', 'GitHub Repository')}</span>
          <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[var(--text-secondary)]">
            <span>topia-official/topia</span>
            <ArrowUpRight size={12} />
          </span>
        </button>
        <button
          type="button"
          onClick={() => void window.topia.openExternalUrl(`${OFFICIAL_REPO_URL}/issues`)}
          className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[var(--bg-hover)]/60"
        >
          <span className="font-medium text-[var(--text-primary)]">{t('问题反馈与建议', 'Report an issue')}</span>
          <ArrowUpRight size={12} className="text-[var(--text-secondary)]" />
        </button>
        <div className="flex items-center justify-between px-4 py-3">
          <span className="font-medium text-[var(--text-primary)]">{t('开源协议', 'License')}</span>
          <span className="text-[var(--text-secondary)]">AGPL-3.0 / Commercial</span>
        </div>
      </div>
    </div>
  )
}
