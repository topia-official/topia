import { PageIcon } from '@topia/core/page-icon'
import { useActiveOption, useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'
import { useEffect, useMemo, useState } from 'react'
import { CornerUpRight, FilePlus2, FileText } from 'lucide-react'
import type { PageMentionTrigger, SearchHit } from '@topia/core/shared'

interface MentionMenuProps {
  blockId: string
  prefix: PageMentionTrigger['prefix']
  query: string
  searchInput?: boolean
  anchor: MenuAnchor
  onSearchPages: (query: string) => Promise<SearchHit[]>
  onSelect: (pageId: string, title: string) => void
  onCreate?: () => void
  onCreateIn?: () => void
  onClose: (reason: 'outside' | 'escape') => void
}

export function MentionMenu({
  blockId,
  prefix,
  query,
  searchInput,
  anchor,
  onSearchPages,
  onSelect,
  onCreate,
  onCreateIn,
  onClose
}: MentionMenuProps) {
  const [localQuery, setLocalQuery] = useState('')
  const searchQuery = (searchInput ? localQuery : query).trim()
  const [result, setResult] = useState<{ query: string; hits: SearchHit[]; failed?: boolean }>()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const current = result?.query === searchQuery ? result : undefined
  const canCreate = Boolean(onCreate && searchQuery && current && !current.failed)
  const canChooseLocation = Boolean(onCreateIn && searchQuery && current && !current.failed)
  const options = useMemo(() => {
    type Entry = { kind: 'page'; hit: SearchHit } | { kind: 'create' } | { kind: 'location' }
    const entries: Entry[] =
      (current?.hits ?? []).map(hit => ({ kind: 'page', hit }))
    const create: Entry[] = []
    if (canCreate) create.push({ kind: 'create' })
    if (canChooseLocation) create.push({ kind: 'location' })
    return prefix === '+' ? [...create, ...entries] : [...entries, ...create]
  }, [current, canCreate, canChooseLocation, prefix])

  const menuRef = useMenuPosition<HTMLDivElement>(anchor, 'below', 280)
  useMenuDismiss(menuRef, onClose, true)
  useActiveOption(menuRef, selectedIndex, searchQuery, options)
  useEffect(() => {
    let cancelled = false
    void onSearchPages(searchQuery).then((rows) => {
      if (cancelled) return
      setSelectedIndex(0)
      setResult({ query: searchQuery, hits: rows })
    }).catch(() => {
      if (!cancelled) setResult({ query: searchQuery, hits: [], failed: true })
    })
    return () => {
      cancelled = true
    }
  }, [searchQuery, onSearchPages])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const focus = document.activeElement
      const ownsFocus = searchInput ? menuRef.current?.contains(focus) : focus?.matches('.ln-pm-editor') &&
        focus.closest<HTMLElement>('[data-block-id]')?.dataset.blockId === blockId &&
        focus.closest('[data-block-editor]') === menuRef.current?.closest('[data-block-editor]')
      if (!options.length || e.isComposing || e.keyCode === 229 || e.defaultPrevented ||
          e.altKey || e.shiftKey || e.metaKey || e.ctrlKey || !ownsFocus) return
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedIndex(i => (i + 1) % options.length)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        setSelectedIndex(i => (i - 1 + options.length) % options.length)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        e.stopPropagation()
        const picked = options[selectedIndex]
        if (picked?.kind === 'page') onSelect(picked.hit.pageId, picked.hit.pageTitle)
        if (picked?.kind === 'create') onCreate?.()
        if (picked?.kind === 'location') onCreateIn?.()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [blockId, options, selectedIndex, onCreate, onCreateIn, onSelect, menuRef, searchInput])

  return (
    <div
      ref={menuRef}
      data-editor-menu={searchInput ? 'page-link' : 'mention'}
      role={searchInput ? 'dialog' : 'listbox'} aria-label={searchInput ? '链接到页面' : 'Page mentions'}
      onMouseDown={event => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault() }}
      className="topia-scroller fixed z-50 max-h-[280px] w-[290px] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-lg"
    >
      {searchInput && <input autoFocus type="search" value={localQuery} onChange={event => setLocalQuery(event.target.value)}
        aria-label="查找要链接的页面" placeholder="查找页面…"
        className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1.5 text-sm" />}
      <div role={searchInput ? 'listbox' : undefined} aria-label={searchInput ? '页面搜索结果' : undefined}>
      <div className="px-2 py-1 text-[11px] font-semibold text-[var(--text-muted)]">
        {searchQuery ? '页面' : '最近访问的页面'}
      </div>
      {!options.length ? (
        <div role="status" className="px-2 py-2 text-[12px] text-[var(--text-muted)]">
          {!current ? '正在查找页面…' : current.failed ? '无法查找页面' : searchQuery ? '没有匹配的页面' : '暂无最近访问的页面，输入标题查找'}
        </div>
      ) : (
        options.map((option, idx) => {
          const hit = option.kind === 'page' ? option.hit : undefined
          const isLocation = option.kind === 'location'
          const NewIcon = isLocation ? CornerUpRight : FilePlus2
          return (
            <button
              key={hit?.pageId ?? option.kind}
              role="option" aria-selected={idx === selectedIndex}
              type="button"
              tabIndex={-1}
              data-create-referenced-subpage={option.kind === 'create' || undefined}
              data-create-referenced-page-in={isLocation || undefined}
              onMouseMove={() => setSelectedIndex(idx)}
              onClick={() => hit ? onSelect(hit.pageId, hit.pageTitle) : isLocation ? onCreateIn?.() : onCreate?.()}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] transition-colors ${
                idx === selectedIndex ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-hover)]'
              }`}
            >
              <span className="shrink-0">
                {hit ? <PageIcon value={hit.pageIcon} fallback={<FileText size={14} className="text-[var(--text-muted)]" />} /> :
                  <NewIcon size={14} className="text-[var(--text-muted)]" />}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[var(--text-primary)]">{hit?.pageTitle ?? (isLocation ? '在其他位置新建页面…' : '新建子页面')}</span>
                {!hit || hit.pagePath?.length ? <span className="truncate text-[11px] text-[var(--text-muted)]">
                  {hit ? hit.pagePath?.join(' / ') : searchQuery}
                </span> : null}
              </span>
            </button>
          )
        })
      )}
      </div>
    </div>
  )
}
