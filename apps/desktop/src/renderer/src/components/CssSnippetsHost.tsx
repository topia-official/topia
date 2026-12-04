import { useCallback, useEffect, useState } from 'react'
import { FileCode2, FolderOpen, Plus, RefreshCw } from 'lucide-react'
import { useUiText } from '@topia/core/ui-language'
import type { CssSnippetListResult, CssSnippetRecord } from '../../../shared/ipc'

const SNIPPETS_UPDATED_EVENT = 'topia:snippets-updated'

export function applyCssSnippetsToDom(snippets: CssSnippetRecord[]): void {
  const existing = Array.from(document.head.querySelectorAll<HTMLStyleElement>('style[data-topia-snippet]'))
  const existingByName = new Map(existing.map((el) => [el.dataset.topiaSnippet ?? '', el]))
  const activeNames = new Set<string>()

  for (const snippet of snippets) {
    if (!snippet.enabled) continue
    activeNames.add(snippet.filename)
    let styleEl = existingByName.get(snippet.filename)
    if (!styleEl) {
      styleEl = document.createElement('style')
      styleEl.dataset.topiaSnippet = snippet.filename
      document.head.appendChild(styleEl)
    }
    if (styleEl.textContent !== snippet.css) {
      styleEl.textContent = snippet.css
    }
  }

  for (const [name, el] of existingByName) {
    if (!activeNames.has(name)) {
      el.remove()
    }
  }
}

function broadcastSnippets(snippets: CssSnippetRecord[]): void {
  applyCssSnippetsToDom(snippets)
  window.dispatchEvent(new CustomEvent(SNIPPETS_UPDATED_EVENT, { detail: snippets }))
}

export function CssSnippetsHost() {
  useEffect(() => {
    let active = true
    const reload = () => {
      void window.topia
        .listCssSnippets()
        .then((res) => {
          if (active) applyCssSnippetsToDom(res.snippets)
        })
        .catch(() => {})
    }
    reload()

    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<CssSnippetRecord[]>).detail
      if (Array.isArray(detail)) applyCssSnippetsToDom(detail)
    }
    window.addEventListener(SNIPPETS_UPDATED_EVENT, onUpdated)
    window.addEventListener('topia-css-snippets-updated', reload)
    return () => {
      active = false
      window.removeEventListener(SNIPPETS_UPDATED_EVENT, onUpdated)
      window.removeEventListener('topia-css-snippets-updated', reload)
    }
  }, [])

  return null
}

export function CssSnippetsSettingsSection({
  busy,
  onRun
}: {
  busy: boolean
  onRun: (work: () => Promise<void>, message?: string) => Promise<void>
}) {
  const t = useUiText()
  const [data, setData] = useState<CssSnippetListResult | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      const res = await window.topia.listCssSnippets()
      setData(res)
      broadcastSnippets(res.snippets)
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  function handleToggle(filename: string, enabled: boolean) {
    void onRun(async () => {
      const res = await window.topia.setCssSnippetEnabled(filename, enabled)
      setData(res)
      broadcastSnippets(res.snippets)
    })
  }

  function handleCreateStarter() {
    void onRun(async () => {
      const res = await window.topia.createStarterCssSnippet()
      setData(res)
      broadcastSnippets(res.snippets)
    }, t('已创建示例 CSS 代码片段', 'Created starter CSS snippet'))
  }

  function handleOpenFolder() {
    void onRun(async () => {
      if (!(await window.topia.openCssSnippetsFolder())) {
        throw new Error(t('无法打开 snippets 目录', 'Could not open snippets folder'))
      }
    })
  }

  const snippets = data?.snippets ?? []

  return (
    <section data-css-snippets-settings="">
      <div className="ln-settings-group-heading">
        <h3>{t('CSS 代码片段', 'CSS Snippets')}</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            className="ln-settings-button"
            disabled={busy || refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} aria-hidden />
            {t('刷新', 'Refresh')}
          </button>
          <button
            type="button"
            className="ln-settings-button"
            disabled={busy}
            onClick={handleCreateStarter}
          >
            <Plus size={12} aria-hidden />
            {t('新建示例', 'New starter')}
          </button>
          <button
            type="button"
            className="ln-settings-button"
            disabled={busy}
            onClick={handleOpenFolder}
          >
            <FolderOpen size={12} aria-hidden />
            {t('打开目录', 'Open folder')}
          </button>
        </div>
      </div>

      <p className="mb-2.5 text-xs text-[var(--text-secondary)]">
        {t(
          '将自定义 .css 样式文件放入当前工作区的 snippets 目录并开启开关，即可实时自定义界面外观。',
          'Place custom .css files in your workspace snippets folder and toggle them on to style your workspace in real time.'
        )}
      </p>

      {snippets.length === 0 ? (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/50 px-3 py-3 text-xs text-[var(--text-muted)]">
          {t('暂无 CSS 代码片段。点击右上角「新建示例」快速开始。', 'No CSS snippets yet. Click "New starter" above to create one.')}
        </div>
      ) : (
        <div className="ln-settings-list">
          {snippets.map((item) => (
            <div
              key={item.filename}
              className="flex items-center justify-between gap-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                <FileCode2 size={14} className="shrink-0 text-[var(--text-secondary)]" aria-hidden />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-[var(--text-primary)]">{item.filename}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {(item.sizeBytes / 1024).toFixed(1)} KB
                  </div>
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={item.enabled}
                  disabled={busy}
                  onChange={(e) => handleToggle(item.filename, e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent-blue)]"
                />
                <span>{item.enabled ? t('已启用', 'On') : t('已关闭', 'Off')}</span>
              </label>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
