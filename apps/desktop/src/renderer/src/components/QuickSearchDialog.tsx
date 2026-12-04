import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react'
import { FileText, Search, Table2, X } from 'lucide-react'
import type { SearchHit } from '@topia/core'
import { searchHighlights, searchTerms } from '@topia/core/shared'
import { attachDialogLightDismissFallback } from '../utils/dialog-fallback'

interface QuickSearchDialogProps {
  open: boolean
  onClose: () => void
  newTab: boolean
  onCreatePage?: () => void
  currentPageId: string | null
  onSelectPage: (pageId: string, blockId?: string, query?: string) => void
}

function Highlight({ value, pattern }: { value: string; pattern?: RegExp }) {
  if (!pattern) return <>{value}</>
  const parts = []
  let start = 0
  for (const hit of value.matchAll(pattern)) {
    parts.push(value.slice(start, hit.index), <mark key={hit.index} className="rounded-sm bg-amber-200/70 text-inherit dark:bg-amber-600/40">{hit[0]}</mark>)
    start = hit.index + hit[0].length
  }
  parts.push(value.slice(start))
  return <>{parts}</>
}

export function QuickSearchDialog({ open, newTab, onCreatePage, onClose, currentPageId, onSelectPage }: QuickSearchDialogProps) {
  const t = useUiText()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const listId = useId()
  const [query, setQuery] = useState('')
  const [titleOnly, setTitleOnly] = useState(false)
  const [withinPage, setWithinPage] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const [response, setResponse] = useState<{ key: string; hits: SearchHit[]; failed?: boolean } | null>(null)
  const [composing, setComposing] = useState(false)
  const requestedOpen = useRef<string | null>(null)
  const scope = withinPage ? currentPageId ?? undefined : undefined
  const requestKey = JSON.stringify([query, titleOnly, scope])
  const currentResponse = response?.key === requestKey ? response : null
  const results = currentResponse?.hits ?? []
  const pattern = useMemo(() => searchHighlights(searchTerms(query)), [query])
  const firstIndex = newTab && onCreatePage && !query.trim() ? -1 : 0
  const [selectedIndex, setSelectedIndex] = useState(0)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    return attachDialogLightDismissFallback(dialog)
  }, [])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) {
        dialog.showModal()
      }
      setTitleOnly(false)
      setWithinPage(false)
      setResponse(null)
      setQuery('')
      setComposing(false)
      requestedOpen.current = null
      setSelectedIndex(newTab ? -1 : 0)
      inputRef.current?.focus()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open, newTab])

  useEffect(() => {
    if (!open || composing) return
    let cancelled = false
    const timer = setTimeout(() => {
      void window.topia.search(query, 40, { titleOnly, withinPageId: scope, recentOnly: true }).then((hits) => {
        if (!cancelled) {
          setResponse({ key: requestKey, hits })
          setSelectedIndex(firstIndex)
        }
      }).catch(() => {
        if (!cancelled) setResponse({ key: requestKey, hits: [], failed: true })
      })
    }, 60)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [query, open, titleOnly, scope, firstIndex, requestKey, composing])

  useLayoutEffect(() => {
    if (requestedOpen.current !== requestKey) requestedOpen.current = null
  }, [requestKey])

  useEffect(() => {
    if (!open || composing || !currentResponse || requestedOpen.current !== requestKey) return
    requestedOpen.current = null
    const hit = currentResponse.hits[0]
    if (hit) {
      onSelectPage(hit.pageId, hit.blockId !== hit.pageId ? hit.blockId : undefined, query)
      onClose()
    }
  }, [currentResponse, requestKey, open, composing, onClose, onSelectPage, query])

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex, currentResponse])

  const handleSelect = (hit: SearchHit): void => {
    onSelectPage(hit.pageId, hit.blockId !== hit.pageId ? hit.blockId : undefined, query)
    onClose()
  }

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose() }}
      onClose={event => { if (open && !event.currentTarget.open) onClose() }}
      className="topia-dialog w-[600px]"
    >
      <div className="flex flex-col">
        <h2 id={titleId} className="sr-only">
          {newTab ? t('在新标签页中打开', 'Open in a new tab') : t('搜索工作区', 'Search workspace')}
        </h2>

        <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
          <Search size={17} className="shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label={newTab ? t('在新标签页中打开', 'Open in a new tab') : t('搜索工作区', 'Search workspace')}
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={selectedIndex === -1 && firstIndex === -1 || results[selectedIndex]
              ? `${listId}-${selectedIndex}` : undefined}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onCompositionStart={() => { setComposing(true); requestedOpen.current = null }}
            onCompositionEnd={event => { setComposing(false); setQuery(event.currentTarget.value) }}
            onKeyDown={(e) => {
              if (composing || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSelectedIndex((i) => results.length ? Math.max(0, Math.min(results.length - 1, i + 1)) : firstIndex)
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSelectedIndex((i) => Math.max(firstIndex, i - 1))
              } else if (e.key === 'Enter' && selectedIndex === -1 && firstIndex === -1) {
                e.preventDefault()
                onCreatePage?.()
              } else if (e.key === 'Enter' && results[selectedIndex]) {
                e.preventDefault()
                handleSelect(results[selectedIndex])
              } else if (e.key === 'Enter' && query.trim() && !currentResponse) {
                e.preventDefault()
                requestedOpen.current = requestKey
              }
            }}
            placeholder={newTab ? t('在新标签页中打开…', 'Open in a new tab…') : t('搜索页面标题或任意块内容…', 'Search page titles or content…')}
            className="selectable-text w-full bg-transparent text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('关闭搜索弹窗', 'Close search')}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex items-center gap-2 px-4 pt-2 text-xs text-[var(--text-secondary)]">
          <button type="button" aria-pressed={titleOnly} onClick={() => { setTitleOnly(!titleOnly); inputRef.current?.focus() }} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--bg-active)]">{t('仅标题', 'Titles only')}</button>
          <button type="button" disabled={!currentPageId} aria-pressed={withinPage} onClick={() => { setWithinPage(!withinPage); inputRef.current?.focus() }} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--bg-active)] disabled:opacity-40">{t('当前页下', 'Within current page')}</button>
        </div>
        {!query.trim() && <div className="px-4 pt-2 text-xs text-[var(--text-muted)]">{t('最近访问', 'Recently visited')}</div>}
        <div ref={list} id={listId} role="listbox" aria-label={t('搜索结果', 'Search results')} aria-busy={open && !currentResponse} className="topia-scroller max-h-[380px] overflow-y-auto p-2">
          {firstIndex === -1 && <button id={`${listId}--1`} type="button" role="option" aria-selected={selectedIndex === -1}
            className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--bg-hover)] aria-selected:bg-[var(--bg-active)]"
            onClick={onCreatePage}>{t('新建空白页', 'New blank page')}</button>}
          {results.length === 0 ? (
            <div role="status" className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              {currentResponse?.failed ? t('搜索失败，请重试', 'Search failed. Try again.') : !currentResponse ? t('正在搜索…', 'Searching…')
                : query.trim() ? t('没有找到匹配的页面或块内容', 'No matching pages or blocks') : t('暂无最近访问的页面', 'No recently visited pages')}
            </div>
          ) : (
            results.map((hit, idx) => (
              <button
                key={`${hit.pageId}:${hit.blockId}`}
                id={`${listId}-${idx}`}
                type="button"
                onClick={() => handleSelect(hit)}
                role="option"
                aria-selected={idx === selectedIndex}
                className={`flex w-full items-start gap-2.5 rounded-md px-3 py-2 text-left transition-colors ${
                  idx === selectedIndex ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span className="mt-0.5 shrink-0 text-[15px]">
                  {hit.blockType === 'table_row' ? <Table2 size={15} className="text-[var(--text-secondary)]" aria-hidden />
                    : <PageIcon value={hit.pageIcon} fallback={<FileText size={15} className="text-[var(--text-secondary)]" />} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                    <Highlight value={hit.pageTitle} pattern={pattern} />
                  </div>
                  {hit.snippet && (
                    <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                      <Highlight value={hit.snippet} pattern={pattern} />
                    </div>
                  )}
                </div>
                {!!hit.pagePath?.length && <span title={hit.pagePath.join(' / ')}
                  className="mt-0.5 max-w-[40%] shrink-0 truncate text-[11px] text-[var(--text-muted)]">{hit.pagePath.join(' / ')}</span>}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-4 py-2 text-[11px] text-[var(--text-muted)]">
          <span>{t('↑↓ 选择 · Enter 打开 · Esc 或点击外部关闭', '↑↓ Select · Enter Open · Esc Close')}</span>
        </div>
      </div>
    </dialog>
  )
}
