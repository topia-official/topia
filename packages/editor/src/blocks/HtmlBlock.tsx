import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronRight, Code2, Copy, Eye, Maximize2, Pencil, Upload, X } from 'lucide-react'
import { isWorkspaceAssetUrl } from '@topia/core/shared'
import { useUiText } from '@topia/core/ui-language'

export interface HtmlBlockProps {
  title: string
  inlineHtml: string
  source?: string
  collapsed: boolean
  height?: number
  readOnly?: boolean
  onToggleCollapsed: (collapsed: boolean) => void
  onUpdateTitle: (title: string) => void
  onUpdateInlineHtml: (html: string) => void
  onImportHtmlFile?: (file: File, extractedTitle: string) => Promise<void>
  onResizeHeight?: (height: number) => void
  onError?: (error: unknown) => void
}

const DEFAULT_PREVIEW_HEIGHT = 460
const MIN_PREVIEW_HEIGHT = 160
const MAX_AUTO_HEIGHT = 760
const MAX_MANUAL_HEIGHT = 1400

function extractHtmlTitle(html: string, fallbackName: string): string {
  const match = /<title[^>]*>([^<]+)<\/title>/i.exec(html)
  const raw = match?.[1]?.trim()
  if (raw) return raw.slice(0, 80)
  return fallbackName.replace(/\.html?$/i, '').trim() || 'HTML'
}

function readHostThemeVars(): Record<string, string> {
  if (typeof window === 'undefined') return {}
  const root = document.documentElement
  const cs = getComputedStyle(root)
  const get = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback
  const bg = get('--bg-canvas', '#ffffff')
  const card = get('--bg-elevated', bg)
  const sidebar = get('--bg-sidebar', '#f7f7f5')
  const border = get('--border-subtle', '#e5e5e3')
  const fg = get('--text-primary', '#18181b')
  const muted = get('--text-secondary', '#71717a')
  const accent = get('--bg-hover', '#f4f4f5')
  const primary = get('--accent-blue', '#2563eb')
  return {
    '--background': bg,
    '--content': bg,
    '--card': card,
    '--sidebar': sidebar,
    '--border': border,
    '--card-border': border,
    '--foreground': fg,
    '--muted-foreground': muted,
    '--placeholder': muted,
    '--accent': accent,
    '--primary': primary,
    '--primary-foreground': '#ffffff',
    '--secondary': accent,
    '--secondary-foreground': fg
  }
}

function buildSandboxedHtmlDoc(rawHtml: string, instanceId: string, enableAutoHeight: boolean): string {
  const vars = readHostThemeVars()
  const cssVars = Object.entries(vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join('\n      ')

  const themeShim = `<style id="topia-theme-bridge">
    :root {
      ${cssVars}
    }
    html, body {
      color: var(--foreground);
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Helvetica Neue", sans-serif;
    }
  </style>`

  const heightScript = enableAutoHeight
    ? `<script id="topia-height-reporter">
    (function () {
      var id = ${JSON.stringify(instanceId)};
      var last = 0;
      function send() {
        var h = Math.max(
          document.documentElement ? document.documentElement.scrollHeight : 0,
          document.body ? document.body.scrollHeight : 0
        );
        if (h > 0 && Math.abs(h - last) > 4) {
          last = h;
          try { window.parent.postMessage({ __topiaHtmlHeight: true, id: id, height: h }, '*'); } catch (e) {}
        }
      }
      window.addEventListener('load', send);
      if (typeof ResizeObserver !== 'undefined') {
        var ro = new ResizeObserver(send);
        if (document.documentElement) ro.observe(document.documentElement);
        if (document.body) ro.observe(document.body);
      }
      setTimeout(send, 120);
      setTimeout(send, 500);
    })();
  </script>`
    : ''

  const trimmed = rawHtml.trim()
  if (!trimmed) return ''

  if (/<head[^>]*>/i.test(trimmed)) {
    let out = trimmed.replace(/<head([^>]*)>/i, `<head$1>\n${themeShim}`)
    if (heightScript) {
      if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, `${heightScript}\n</body>`)
      else out += `\n${heightScript}`
    }
    return out
  }

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${themeShim}
  <style>body { margin: 0; padding: 16px; background: var(--background); }</style>
</head>
<body>
${trimmed}
${heightScript}
</body>
</html>`
}

export function HtmlBlock({
  title,
  inlineHtml,
  source,
  collapsed,
  height,
  readOnly,
  onToggleCollapsed,
  onUpdateTitle,
  onUpdateInlineHtml,
  onImportHtmlFile,
  onResizeHeight,
  onError
}: HtmlBlockProps) {
  const t = useUiText()
  const instanceId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [loadedAssetHtml, setLoadedAssetHtml] = useState<string>('')
  const [loadingAsset, setLoadingAsset] = useState(false)
  const [assetError, setAssetError] = useState<string | null>(null)
  const [mode, setMode] = useState<'preview' | 'code'>(() => (inlineHtml.trim() || source ? 'preview' : 'code'))
  const [draftCode, setDraftCode] = useState(inlineHtml)
  const [editingTitle, setEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(title)
  const [fullscreen, setFullscreen] = useState(false)
  const [autoHeight, setAutoHeight] = useState<number>(DEFAULT_PREVIEW_HEIGHT)
  const [draggingHeight, setDraggingHeight] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)

  const hasContent = Boolean(inlineHtml.trim() || source)
  const effectiveHtml = inlineHtml.trim() ? inlineHtml : loadedAssetHtml

  useEffect(() => {
    setDraftTitle(title)
  }, [title])

  useEffect(() => {
    if (inlineHtml.trim()) setDraftCode(inlineHtml)
    else if (loadedAssetHtml) setDraftCode(loadedAssetHtml)
  }, [inlineHtml, loadedAssetHtml])

  // Lazily fetch asset-backed HTML only when expanded or opened in fullscreen
  useEffect(() => {
    if (!source || !isWorkspaceAssetUrl(source)) {
      setLoadedAssetHtml('')
      return
    }
    if (collapsed && !fullscreen) return
    const controller = new AbortController()
    setLoadingAsset(true)
    setAssetError(null)
    void fetch(source, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const text = await res.text()
        if (!controller.signal.aborted) {
          setLoadedAssetHtml(text)
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setAssetError(err instanceof Error ? err.message : String(err))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingAsset(false)
      })
    return () => controller.abort()
  }, [source, collapsed, fullscreen])

  // Listen for auto-height postMessage from sandboxed iframe
  useEffect(() => {
    if (collapsed || mode !== 'preview' || height) return
    const handleMessage = (event: MessageEvent) => {
      const data = event.data as { __topiaHtmlHeight?: boolean; id?: string; height?: number } | null
      if (!data?.__topiaHtmlHeight || data.id !== instanceId || typeof data.height !== 'number') return
      const clamped = Math.max(MIN_PREVIEW_HEIGHT, Math.min(MAX_AUTO_HEIGHT, Math.ceil(data.height) + 4))
      setAutoHeight(clamped)
    }
    window.addEventListener('message', handleMessage)
    return () => window.removeEventListener('message', handleMessage)
  }, [collapsed, mode, height, instanceId])

  // Close fullscreen on Escape
  useEffect(() => {
    if (!fullscreen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setFullscreen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [fullscreen])

  const inlineDoc = useMemo(
    () => (effectiveHtml ? buildSandboxedHtmlDoc(effectiveHtml, instanceId, !height) : ''),
    [effectiveHtml, instanceId, height]
  )

  const fullscreenDoc = useMemo(
    () => (effectiveHtml ? buildSandboxedHtmlDoc(effectiveHtml, `${instanceId}-fs`, false) : ''),
    [effectiveHtml, instanceId]
  )

  const commitTitle = useCallback(() => {
    setEditingTitle(false)
    const next = draftTitle.trim()
    if (next !== title.trim()) onUpdateTitle(next)
  }, [draftTitle, title, onUpdateTitle])

  const commitCode = useCallback(() => {
    if (draftCode !== effectiveHtml) {
      onUpdateInlineHtml(draftCode)
    }
  }, [draftCode, effectiveHtml, onUpdateInlineHtml])

  const handleFilePicked = useCallback(
    async (file: File) => {
      try {
        const text = await file.text()
        const extracted = extractHtmlTitle(text, file.name)
        if (onImportHtmlFile && text.length > 16_000) {
          await onImportHtmlFile(file, extracted)
        } else {
          if (!title.trim()) onUpdateTitle(extracted)
          onUpdateInlineHtml(text)
        }
        setMode('preview')
        if (collapsed) onToggleCollapsed(false)
      } catch (err) {
        onError?.(err)
      }
    },
    [collapsed, onError, onImportHtmlFile, onToggleCollapsed, onUpdateInlineHtml, onUpdateTitle, title]
  )

  const startResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (readOnly || !onResizeHeight) return
      event.preventDefault()
      const startY = event.clientY
      const startHeight = height ?? autoHeight
      let latest = startHeight

      const onMove = (ev: PointerEvent) => {
        latest = Math.max(MIN_PREVIEW_HEIGHT, Math.min(MAX_MANUAL_HEIGHT, Math.round(startHeight + (ev.clientY - startY))))
        setDraggingHeight(latest)
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setDraggingHeight(null)
        onResizeHeight(latest)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [autoHeight, height, onResizeHeight, readOnly]
  )

  const displayTitle = title.trim() ? `HTML · ${title.trim()}` : 'HTML'
  const currentPreviewHeight = draggingHeight ?? height ?? autoHeight

  return (
    <div
      data-html-block=""
      className="my-1.5 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] transition-colors hover:border-[var(--border-strong)]"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".html,.htm,text/html"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleFilePicked(file)
          e.target.value = ''
        }}
      />

      {/* Header bar — matches minimalist collapsed card */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          if (!editingTitle) onToggleCollapsed(!collapsed)
        }}
        onKeyDown={(e) => {
          if (!editingTitle && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            onToggleCollapsed(!collapsed)
          }
        }}
        className={`group flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3.5 py-2 select-none transition-colors hover:bg-[var(--bg-hover)]/50 ${
          !collapsed ? 'border-b border-[var(--border-subtle)]' : ''
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ChevronRight
            size={15}
            className={`shrink-0 text-[var(--text-secondary)] transition-transform duration-150 ${
              !collapsed ? 'rotate-90' : ''
            }`}
          />
          <Code2 size={15} className="shrink-0 text-[var(--text-muted)]" />

          {editingTitle && !readOnly ? (
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') commitTitle()
                if (e.key === 'Escape') {
                  setDraftTitle(title)
                  setEditingTitle(false)
                }
              }}
              placeholder={t('输入 HTML 标题…', 'HTML title…')}
              className="min-w-0 flex-1 rounded border border-[var(--accent-blue)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[14px] font-semibold text-[var(--text-primary)] outline-none"
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <span
                data-page-find-text=""
                onDoubleClick={(e) => {
                  if (readOnly) return
                  e.stopPropagation()
                  setEditingTitle(true)
                }}
                className="truncate text-[14px] font-semibold text-[var(--text-primary)]"
              >
                {displayTitle}
              </span>
              {!readOnly && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setEditingTitle(true)
                  }}
                  title={t('重命名', 'Rename')}
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] group-hover:opacity-100"
                >
                  <Pencil size={11} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Controls */}
        <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {!collapsed && !readOnly && (
            <div className="inline-flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-sidebar)] p-0.5 text-[11.5px]">
              <button
                type="button"
                onClick={() => {
                  commitCode()
                  setMode('preview')
                }}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  mode === 'preview'
                    ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Eye size={12} />
                <span>{t('预览', 'Preview')}</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('code')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors ${
                  mode === 'code'
                    ? 'bg-[var(--bg-canvas)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Code2 size={12} />
                <span>{t('源码', 'Code')}</span>
              </button>
            </div>
          )}

          {hasContent && (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              title={t('全屏沉浸预览', 'Open fullscreen')}
              className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-all hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] ${
                collapsed ? 'opacity-0 group-hover:opacity-100' : ''
              }`}
            >
              <Maximize2 size={13} />
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleCollapsed(!collapsed)}
            className="rounded-md px-2 py-1 text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {collapsed ? t('展开', 'Expand') : t('收起', 'Collapse')}
          </button>
        </div>
      </div>

      {/* Expanded Body */}
      {!collapsed && (
        <div>
          {mode === 'preview' && hasContent ? (
            <div className="relative bg-[var(--bg-canvas)]">
              {loadingAsset ? (
                <div className="flex h-[200px] items-center justify-center text-xs text-[var(--text-muted)]">
                  {t('正在加载 HTML 内容…', 'Loading HTML…')}
                </div>
              ) : assetError ? (
                <div className="p-4 text-xs text-[var(--accent-red)]">
                  {t('HTML 附件加载失败：', 'Failed to load HTML asset: ')}
                  {assetError}
                </div>
              ) : (
                <iframe
                  title={displayTitle}
                  sandbox="allow-scripts"
                  srcDoc={inlineDoc}
                  style={{ height: `${currentPreviewHeight}px` }}
                  className="block w-full border-0 bg-[var(--bg-canvas)]"
                />
              )}
              {!readOnly && onResizeHeight && !loadingAsset && !assetError && (
                <div
                  role="separator"
                  aria-orientation="horizontal"
                  title={t('拖动调整高度', 'Drag to resize height')}
                  onPointerDown={startResize}
                  className="flex h-3 cursor-ns-resize items-center justify-center border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/60 hover:bg-[var(--bg-hover)]"
                >
                  <span className="h-0.5 w-8 rounded-full bg-[var(--border-strong)]" />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 bg-[var(--bg-sidebar)]/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--text-secondary)]">
                  {t('粘贴完整 HTML 代码，或直接导入本地 .html 文件', 'Paste HTML code or import a local .html file')}
                </span>
                <div className="flex items-center gap-1.5">
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      <Upload size={12} />
                      <span>{t('导入 .html 文件', 'Import .html')}</span>
                    </button>
                  )}
                  {effectiveHtml && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(effectiveHtml).then(() => {
                          setCopied(true)
                          setTimeout(() => setCopied(false), 1500)
                        })
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      {copied ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copied ? t('已复制', 'Copied') : t('复制', 'Copy')}</span>
                    </button>
                  )}
                </div>
              </div>

              <textarea
                value={draftCode}
                readOnly={readOnly}
                onChange={(e) => setDraftCode(e.target.value)}
                onBlur={commitCode}
                rows={10}
                spellCheck={false}
                placeholder={'<!DOCTYPE html>\n<html>\n  <body>\n    <h3>Hello Topia</h3>\n  </body>\n</html>'}
                className="w-full resize-y rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[12px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-blue)] focus:outline-none"
              />

              {!readOnly && (
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={!draftCode.trim()}
                    onClick={() => {
                      commitCode()
                      setMode('preview')
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-blue)] px-3 py-1 text-xs font-medium text-white hover:opacity-90 disabled:opacity-45"
                  >
                    <Eye size={12} />
                    <span>{t('保存并预览', 'Save & preview')}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Immersive Overlay */}
      {fullscreen &&
        createPortal(
          <div
            data-html-fullscreen-modal=""
            className="fixed inset-0 z-50 flex flex-col bg-black/55 p-3 backdrop-blur-xs sm:p-5"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setFullscreen(false)
            }}
          >
            <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] shadow-2xl">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Code2 size={15} className="shrink-0 text-[var(--text-muted)]" />
                  <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{displayTitle}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--text-muted)]">Esc</span>
                  <button
                    type="button"
                    onClick={() => setFullscreen(false)}
                    aria-label={t('退出全屏', 'Exit fullscreen')}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              <div className="relative flex-1 bg-[var(--bg-canvas)]">
                {loadingAsset ? (
                  <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
                    {t('正在加载 HTML 内容…', 'Loading HTML…')}
                  </div>
                ) : (
                  <iframe
                    title={`${displayTitle} (Fullscreen)`}
                    sandbox="allow-scripts"
                    srcDoc={fullscreenDoc}
                    className="block h-full w-full border-0 bg-[var(--bg-canvas)]"
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
