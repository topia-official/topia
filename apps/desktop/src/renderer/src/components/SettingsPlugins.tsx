import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  FolderOpen,
  MoreHorizontal,
  Plus,
  Puzzle,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert
} from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { InstalledPluginRecord, PluginListResult } from '../../../shared/ipc'
import { broadcastPluginsUpdated, usePluginUi, type PluginSettingsSpec } from './PluginsHost'

function ToggleSwitch({
  checked,
  disabled,
  tone = 'accent',
  onChange,
  label
}: {
  checked: boolean
  disabled?: boolean
  tone?: 'accent' | 'amber'
  onChange: () => void
  label: string
}) {
  const activeBg = tone === 'amber' ? 'bg-amber-500' : 'bg-[var(--accent-blue)]'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        checked ? activeBg : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[19px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  )
}

function PluginCustomSettingsHost({ spec }: { spec: PluginSettingsSpec }) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    el.innerHTML = ''
    let cleanup: void | (() => void)
    try {
      cleanup = spec.render(el)
    } catch (err) {
      el.textContent = `Plugin settings render error: ${err instanceof Error ? err.message : String(err)}`
    }
    return () => {
      try {
        cleanup?.()
      } catch {
        // Ignore cleanup errors
      }
      el.innerHTML = ''
    }
  }, [spec])

  return <div ref={hostRef} />
}

export function SettingsPlugins({
  busy,
  onRun
}: {
  busy: boolean
  onRun: (work: () => Promise<void>, message?: string) => Promise<void>
}) {
  const t = useUiText()
  const { runtimeErrors, settingsTabs } = usePluginUi()
  const [data, setData] = useState<PluginListResult | null>(null)
  const [query, setQuery] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [menuPluginId, setMenuPluginId] = useState<string | null>(null)
  const [detailPluginId, setDetailPluginId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const next = await window.topia.listPlugins()
      setData(next)
      broadcastPluginsUpdated(next)
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!menuPluginId) return
    const close = () => setMenuPluginId(null)
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [menuPluginId])

  const filtered = useMemo(() => {
    const list = data?.plugins ?? []
    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (p) =>
        p.manifest.name.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        (p.manifest.description ?? '').toLowerCase().includes(q) ||
        (p.manifest.author ?? '').toLowerCase().includes(q)
    )
  }, [data?.plugins, query])

  const totalCount = data?.plugins.length ?? 0
  const enabledCount = (data?.plugins ?? []).filter((p) => p.enabled).length
  const safeMode = Boolean(data?.safeMode)

  const selectedPlugin: InstalledPluginRecord | null = detailPluginId
    ? (data?.plugins.find((p) => p.id === detailPluginId) ?? null)
    : null

  function handleToggleSafeMode(nextSafeMode: boolean) {
    void onRun(async () => {
      const next = await window.topia.setPluginsSafeMode(nextSafeMode)
      setData(next)
      broadcastPluginsUpdated(next)
    }, nextSafeMode ? t('已开启安全模式，所有插件已停用', 'Safe mode enabled') : t('已关闭安全模式', 'Safe mode disabled'))
  }

  function handleTogglePlugin(pluginId: string, currentlyEnabled: boolean) {
    void onRun(async () => {
      if (safeMode && !currentlyEnabled) {
        await window.topia.setPluginsSafeMode(false)
      }
      const next = await window.topia.setPluginEnabled(pluginId, !currentlyEnabled)
      setData(next)
      broadcastPluginsUpdated(next)
    }, safeMode && !currentlyEnabled ? t('已关闭安全模式并启用插件', 'Safe mode off & plugin enabled') : undefined)
  }

  function handleDeletePlugin(plugin: InstalledPluginRecord) {
    setMenuPluginId(null)
    if (detailPluginId === plugin.id) setDetailPluginId(null)
    void onRun(async () => {
      const next = await window.topia.deletePlugin(plugin.id)
      setData(next)
      broadcastPluginsUpdated(next)
    }, t(`已卸载插件 ${plugin.manifest.name}`, `Uninstalled ${plugin.manifest.name}`))
  }

  function handleRevealPluginFolder(plugin: InstalledPluginRecord) {
    setMenuPluginId(null)
    if (!data?.dir) return
    void window.topia.openLocalPath(`${data.dir}/${plugin.dirName}`)
  }

  // Dedicated Plugin Detail & Settings View
  if (selectedPlugin) {
    const settingsSpec = settingsTabs[selectedPlugin.id]
    const err = selectedPlugin.error || runtimeErrors[selectedPlugin.id]
    return (
      <div className="space-y-5" data-plugin-detail={selectedPlugin.id}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setDetailPluginId(null)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft size={14} />
            <span>{t('返回插件列表', 'Back to plugins')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleRevealPluginFolder(selectedPlugin)}
              className="ln-settings-button"
            >
              <FolderOpen size={12} aria-hidden />
              <span>{t('在访达中显示', 'Reveal folder')}</span>
            </button>
            <ToggleSwitch
              checked={selectedPlugin.enabled}
              disabled={busy}
              label={selectedPlugin.manifest.name}
              onChange={() => handleTogglePlugin(selectedPlugin.id, selectedPlugin.enabled)}
            />
          </div>
        </div>

        {/* Plugin Header & Metadata Card */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65 p-4 space-y-2.5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--accent-blue)]">
              <Puzzle size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">{selectedPlugin.manifest.name}</h3>
                <span className="rounded-md bg-[var(--bg-canvas)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  v{selectedPlugin.manifest.version}
                </span>
                {selectedPlugin.manifest.author && (
                  <span className="text-xs text-[var(--text-muted)]">
                    {t(`作者：${selectedPlugin.manifest.author}`, `by ${selectedPlugin.manifest.author}`)}
                  </span>
                )}
              </div>
              {selectedPlugin.manifest.description && (
                <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {selectedPlugin.manifest.description}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] pt-2.5 font-mono text-[11px] text-[var(--text-muted)]">
            <span>ID: {selectedPlugin.id}</span>
            <span>Entry: {selectedPlugin.manifest.main ?? 'main.js'}</span>
            <span>CSS: {selectedPlugin.css ? 'styles.css' : '—'}</span>
          </div>

          {err && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-red)]/10 px-2.5 py-1.5 text-xs text-[var(--accent-red)]">
              <AlertTriangle size={13} className="shrink-0" />
              <span>{err}</span>
            </div>
          )}
        </div>

        {/* Custom Plugin Settings Section */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
            <Settings2 size={14} className="text-[var(--accent-blue)]" />
            <span>{t('插件设置', 'Plugin settings')}</span>
          </div>

          {!selectedPlugin.enabled ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 px-4 py-5 text-center text-xs text-[var(--text-secondary)]">
              {t('请先开启右上角开关启用此插件，再配置其选项。', 'Enable this plugin first to configure its settings.')}
            </div>
          ) : settingsSpec ? (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
              <PluginCustomSettingsHost spec={settingsSpec} />
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/40 px-4 py-5 text-center text-xs text-[var(--text-muted)]">
              {t('该插件暂无可配置选项。', 'This plugin does not provide custom settings.')}
            </div>
          )}
        </div>

        {/* Danger Footer */}
        <div className="flex justify-end border-t border-[var(--border-subtle)] pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleDeletePlugin(selectedPlugin)}
            className="rounded-lg border border-[var(--accent-red)]/35 px-3 py-1.5 text-xs font-medium text-[var(--accent-red)] hover:bg-[var(--accent-red)]/10"
          >
            {t('卸载此插件', 'Uninstall plugin')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5" data-settings-plugins="">
      {/* Top Grouped Settings Card */}
      <div className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/65">
        {/* Row 1: Safe Mode */}
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--text-primary)]">
              <ShieldAlert size={15} className={safeMode ? 'text-amber-500' : 'text-[var(--accent-blue)]'} aria-hidden />
              <span>{t('安全模式', 'Safe mode')}</span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {t(
                '开启受限模式以临时停用全部第三方插件，方便排查异常。',
                'Temporarily disable all third-party plugins for safe troubleshooting.'
              )}
            </p>
          </div>
          <ToggleSwitch
            checked={safeMode}
            disabled={busy || !data}
            tone="amber"
            label={t('切换安全模式', 'Toggle safe mode')}
            onChange={() => handleToggleSafeMode(!safeMode)}
          />
        </div>

        {/* Row 2: Plugin Summary & Starter */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              {t('插件安装情况', 'Installed overview')}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {t(
                `当前工作区已安装 ${totalCount} 个插件，已启用 ${enabledCount} 个。`,
                `${totalCount} installed, ${enabledCount} active in this workspace.`
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void onRun(async () => {
                if (safeMode) await window.topia.setPluginsSafeMode(false)
                const next = await window.topia.createStarterPlugin()
                setData(next)
                broadcastPluginsUpdated(next)
              }, t('已安装并启用示例插件「番茄专注」', 'Installed & enabled starter plugin'))
            }
            className="ln-settings-button"
          >
            <Plus size={13} aria-hidden />
            <span>{t('安装示例插件', 'Install starter')}</span>
          </button>
        </div>
      </div>

      {/* Safe Mode Active Notice */}
      {safeMode && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
          <span>{t('当前处于安全模式，所有插件均已暂停运行。', 'Safe mode is active — all plugins are paused.')}</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleToggleSafeMode(false)}
            className="shrink-0 rounded-lg border border-amber-500/40 bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-amber-800 hover:bg-amber-500/10 dark:text-amber-200"
          >
            {t('关闭安全模式', 'Turn off')}
          </button>
        </div>
      )}

      {/* Installed Plugins Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t('已安装插件', 'Installed plugins')}</h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={busy || refreshing}
              onClick={() => void refresh()}
              title={t('重新扫描插件目录', 'Rescan plugins folder')}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void window.topia.openPluginsFolder()}
              title={t('打开工作区 plugins 目录', 'Open plugins folder')}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
            >
              <FolderOpen size={14} aria-hidden />
            </button>
          </div>
        </div>

        {/* Clean Flex Search Box */}
        <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 transition-colors focus-within:border-[var(--accent-blue)]">
          <Search size={14} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('搜索已安装插件…', 'Filter installed plugins…')}
            className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)]/40 px-4 py-8 text-center">
            <Puzzle size={22} className="mx-auto mb-2 text-[var(--text-muted)]" />
            <div className="text-[13px] font-medium text-[var(--text-primary)]">
              {totalCount > 0 ? t('没有匹配的插件', 'No matching plugins') : t('暂无已安装插件', 'No plugins installed yet')}
            </div>
            <p className="mx-auto mt-1 max-w-[360px] text-xs leading-relaxed text-[var(--text-secondary)]">
              {t(
                '点击上方「安装示例插件」体验番茄专注插件，或把插件文件夹（含 manifest.json 与 main.js）放入工作区 plugins/ 目录。',
                'Click "Install starter" above to try Pomodoro Focus, or drop plugin folders into your workspace plugins/ directory.'
              )}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
            {filtered.map((plugin) => {
              const err = plugin.error || runtimeErrors[plugin.id]
              const menuOpen = menuPluginId === plugin.id
              return (
                <div
                  key={plugin.id}
                  className="relative flex items-center justify-between gap-3.5 px-4 py-3.5 transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-[var(--bg-hover)]/45"
                >
                  <button
                    type="button"
                    onClick={() => setDetailPluginId(plugin.id)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] text-[var(--accent-blue)]">
                      <Puzzle size={15} />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                          {plugin.manifest.name}
                        </span>
                        <span className="rounded-md bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-muted)]">
                          v{plugin.manifest.version}
                        </span>
                        {plugin.manifest.author && (
                          <span className="text-[11.5px] text-[var(--text-muted)]">
                            {t(`作者：${plugin.manifest.author}`, `by ${plugin.manifest.author}`)}
                          </span>
                        )}
                      </div>
                      {plugin.manifest.description && (
                        <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                          {plugin.manifest.description}
                        </p>
                      )}
                      {err && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-[var(--accent-red)]/10 px-2 py-0.5 text-[11px] text-[var(--accent-red)]">
                          <AlertTriangle size={11} className="shrink-0" />
                          <span>{err}</span>
                        </div>
                      )}
                    </div>
                  </button>

                  <div className="relative flex shrink-0 items-center gap-2">
                    {/* Obsidian-style ... Action Menu Trigger */}
                    <button
                      type="button"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        setMenuPluginId((cur) => (cur === plugin.id ? null : plugin.id))
                      }}
                      title={t('更多操作', 'More options')}
                      className={`flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
                        menuOpen ? 'bg-[var(--bg-active)] text-[var(--text-primary)]' : ''
                      }`}
                    >
                      <MoreHorizontal size={15} />
                    </button>

                    {menuOpen && (
                      <div
                        onMouseDown={(e) => e.stopPropagation()}
                        className="absolute top-full right-10 z-30 mt-1 w-[156px] overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 text-xs shadow-xl"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setMenuPluginId(null)
                            setDetailPluginId(plugin.id)
                          }}
                          className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        >
                          {t('设置', 'Settings')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuPluginId(null)
                            setDetailPluginId(plugin.id)
                          }}
                          className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        >
                          {t('查看详情', 'View details')}
                        </button>
                        <div className="my-1 border-t border-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => handleRevealPluginFolder(plugin)}
                          className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                        >
                          {t('在访达中显示', 'Reveal in folder')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePlugin(plugin)}
                          className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[var(--accent-red)] hover:bg-[var(--accent-red)]/10"
                        >
                          {t('卸载', 'Uninstall')}
                        </button>
                      </div>
                    )}

                    <ToggleSwitch
                      checked={plugin.enabled}
                      disabled={busy}
                      label={plugin.manifest.name}
                      onChange={() => handleTogglePlugin(plugin.id, plugin.enabled)}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
