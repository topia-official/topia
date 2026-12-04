import { useUiText } from '@topia/core/ui-language'
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Apple, Clock3, Flag, Leaf, Lightbulb, Plane, Search, Shapes, Smile, Trophy } from 'lucide-react'
import { selectionScrollPane, useActiveOption, useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'

export interface InlineEmojiChoice { value: string; name: string }

interface EmojiCatalog {
  groups: readonly string[]
  recent: InlineEmojiChoice[]
  choices: (group: string, query: string) => InlineEmojiChoice[]
}

interface InlineEmojiLibrary {
  load: () => Promise<EmojiCatalog>
  remember: (choice: InlineEmojiChoice) => void
}

const context = createContext<InlineEmojiLibrary | null>(null)
const icons = [Smile, Leaf, Apple, Trophy, Plane, Lightbulb, Shapes, Flag]
const pageSize = 120

export function InlineEmojiProvider({ library, children }: { library: InlineEmojiLibrary; children: ReactNode }) {
  return <context.Provider value={library}>{children}</context.Provider>
}

export function useInlineEmojiLibrary() {
  return useContext(context)
}

export function InlineEmojiMenu({ owner, anchor, onSelect, onClose }: {
  owner?: HTMLElement
  anchor: MenuAnchor
  onSelect: (value: string) => Promise<boolean>
  onClose: (reason: 'outside' | 'escape') => void
}) {
  const t = useUiText()
  const library = useInlineEmojiLibrary()
  const listId = useId()
  const [query, setQuery] = useState('')
  const [catalog, setCatalog] = useState<EmojiCatalog>()
  const [failed, setFailed] = useState(false)
  const [group, setGroup] = useState('')
  const [visible, setVisible] = useState(pageSize)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const scroll = useRef<HTMLDivElement>(null)
  const selectedGroup = group || catalog?.groups[0] || ''
  const hasQuery = Boolean(query.trim())
  const choices = useMemo(() => catalog?.choices(selectedGroup, query.replaceAll('_', ' ')) ?? [],
    [catalog, selectedGroup, query])
  const recent = hasQuery || group ? [] : catalog?.recent.slice(0, 8) ?? []
  const items = [...recent, ...choices.slice(0, visible)]
  const index = Math.min(selectedIndex, items.length - 1)
  const ref = useMenuPosition<HTMLDivElement>(anchor, 'below', 320, selectionScrollPane(owner))
  useMenuDismiss(ref, onClose)
  useActiveOption(scroll, index, query)

  useEffect(() => {
    if (!library) return
    let active = true
    void library.load().then(result => { if (active) setCatalog(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [library])

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [query, group])

  function choose(item: InlineEmojiChoice) {
    void onSelect(item.value).then(inserted => { if (inserted) library?.remember(item) })
  }

  function grid(entries: InlineEmojiChoice[], start: number) {
    return <div className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-0.5">
      {entries.map((item, offset) => <button type="button" role="option" tabIndex={-1}
        key={item.value} id={listId + '-' + (start + offset)} data-inline-emoji={item.value} title={item.name} aria-label={item.name}
        aria-selected={index === start + offset}
        onMouseMove={() => { if (index !== start + offset) setSelectedIndex(start + offset) }}
        onClick={() => choose(item)}
        className="grid h-8 place-items-center rounded-md text-[23px] leading-none hover:bg-[var(--bg-hover)] aria-selected:bg-[var(--bg-active)]">
        {item.value}
      </button>)}
    </div>
  }

  return <div ref={ref} data-editor-menu="emoji"
    onMouseDown={event => { if (!(event.target instanceof HTMLInputElement)) event.preventDefault() }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onClose('outside') }}
    className="topia-scroller fixed z-50 flex w-[340px] flex-col overflow-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-lg">
    <label className="mx-2 mt-2 flex shrink-0 items-center gap-2 rounded-md bg-[var(--bg-sidebar)] px-2 text-[var(--text-muted)] focus-within:ring-1 focus-within:ring-[var(--accent-blue)]">
      <Search size={14} aria-hidden />
      <input autoFocus type="text" role="combobox" aria-label={t('搜索 Emoji', 'Search emoji')} aria-expanded="true" aria-controls={listId}
        aria-activedescendant={index < 0 ? undefined : listId + '-' + index}
        placeholder={t('搜索 Emoji…', 'Search emoji…')} value={query}
        onChange={event => { setQuery(event.target.value); setVisible(pageSize); setSelectedIndex(0) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229 || !items.length ||
              !['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return
          event.preventDefault()
          event.stopPropagation()
          if (event.key === 'Enter') choose(items[index])
          else setSelectedIndex((index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
        }}
        className="selectable-text min-w-0 flex-1 bg-transparent py-1.5 text-[13px] text-[var(--text-primary)] outline-none" />
    </label>
    <div ref={scroll} id={listId} role="listbox" aria-label={t('插入 Emoji', 'Insert emoji')} className="topia-scroller min-h-0 flex-1 overflow-y-auto p-2">
      {recent.length > 0 && <>
        <div className="px-1 pb-1 text-xs font-medium text-[var(--text-secondary)]">{t('最近使用', 'Recently used')}</div>
        {grid(recent, 0)}
      </>}
      {choices.length > 0 ? <>
        {!hasQuery && <div className="px-1 pt-1 pb-1 text-xs font-medium text-[var(--text-secondary)]">{selectedGroup}</div>}
        {grid(choices.slice(0, visible), recent.length)}
      </> : <p role="status" className="px-1 py-2 text-xs text-[var(--text-secondary)]">
        {failed ? t('无法加载 Emoji', 'Could not load emoji') : catalog ? t('没有匹配的 Emoji', 'No matching emoji') : t('正在加载 Emoji…', 'Loading emoji…')}
      </p>}
    </div>
    {choices.length > visible && <button type="button" onClick={() => setVisible(count => count + pageSize)}
      className="shrink-0 px-2 py-1 text-left text-xs text-[var(--accent-blue)] hover:bg-[var(--bg-hover)]">{t('显示更多', 'Show more')}</button>}
    {!hasQuery && catalog && <div role="group" aria-label={t('Emoji 分类', 'Emoji categories')}
      className="flex shrink-0 flex-wrap justify-between gap-0.5 border-t border-[var(--border-subtle)] p-1.5">
      {catalog.recent.length > 0 && <button type="button" title={t('最近使用', 'Recently used')} aria-label={t('最近使用', 'Recently used')}
        onClick={() => { setGroup(''); setVisible(pageSize); setSelectedIndex(0) }}
        className="grid size-7 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
        <Clock3 size={15} aria-hidden />
      </button>}
      {catalog.groups.map((name, offset) => {
        const Icon = icons[offset] ?? Smile
        return <button type="button" key={name} title={name} aria-label={name} aria-pressed={selectedGroup === name}
          onClick={() => { setGroup(name); setVisible(pageSize); setSelectedIndex(0) }}
          className="grid size-7 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] aria-pressed:bg-[var(--bg-active)]">
          <Icon size={15} aria-hidden />
        </button>
      })}
    </div>}
  </div>
}
