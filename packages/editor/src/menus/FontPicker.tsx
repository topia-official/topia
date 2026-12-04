import { useId, useRef, useState } from 'react'
import { Check, Plus, Search } from 'lucide-react'
import { inlineFontFamily, inlineFonts, type InlineFontId } from '@topia/core/shared'
import { useFontLibrary } from './FontLibrary.js'
import { useActiveOption } from './menu-hooks.js'

const defaults = [
  { id: null, label: '跟随页面', family: undefined, keywords: 'system default inherit 系统默认' },
  ...(Object.keys(inlineFonts) as (keyof typeof inlineFonts)[]).map(id => ({ id, ...inlineFonts[id], keywords: id }))
]

export function FontPicker({ current, mixed, onChoose }: {
  current: InlineFontId | null
  mixed: boolean
  onChoose: (font: InlineFontId | null) => void
}) {
  const library = useFontLibrary()
  const options = [...defaults, ...(library?.fonts ?? []).map(({ assetId, name }) => {
    const id: InlineFontId = `imported:${assetId}`
    return { id, label: name, family: inlineFontFamily(id), keywords: '本地 导入 imported' }
  })]
  const upload = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [active, setActive] = useState<InlineFontId | null | undefined>(current)
  const listId = useId()
  const list = useRef<HTMLDivElement>(null)
  const normalized = query.trim().toLocaleLowerCase()
  const filtered = normalized ? options.filter(option =>
    (option.label + ' ' + option.keywords).toLocaleLowerCase().includes(normalized)) : options
  const index = filtered.length ? Math.max(0, filtered.findIndex(option => option.id === active)) : -1
  useActiveOption(list, index, query)

  return <div data-font-picker="" className="w-[242px] max-w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 shadow-lg">
    <label className="mb-1 flex items-center gap-2 rounded-md bg-[var(--bg-sidebar)] px-2 text-[var(--text-muted)] focus-within:ring-1 focus-within:ring-[var(--accent-blue)]">
      <Search size={14} aria-hidden />
      <input ref={search} autoFocus type="text" role="combobox" aria-label="搜索字体" aria-expanded={true} aria-controls={listId}
        aria-activedescendant={index >= 0 ? listId + '-' + index : undefined}
        placeholder="搜索字体…" value={query} onChange={event => { setQuery(event.target.value); setActive(undefined) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.keyCode === 229 || !filtered.length) return
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            event.stopPropagation()
            const direction = event.key === 'ArrowDown' ? 1 : -1
            setActive(filtered[(index + direction + filtered.length) % filtered.length].id)
          } else if (event.key === 'Enter' && index >= 0) {
            event.preventDefault()
            event.stopPropagation()
            onChoose(filtered[index].id)
          }
        }}
        className="selectable-text min-w-0 flex-1 bg-transparent py-1.5 text-[13px] text-[var(--text-primary)] outline-none" />
    </label>
    <div ref={list} id={listId} role="listbox" aria-label="字体列表" className="topia-scroller max-h-[210px] overflow-y-auto">
      {filtered.map(({ id, label, family }, i) => <button key={id ?? 'system'} type="button" role="option" tabIndex={-1}
        id={listId + '-' + i} data-font-choice={id ?? 'system'} aria-selected={index === i}
        className="flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left text-[13px] aria-selected:bg-[var(--bg-hover)]"
        onMouseMove={() => { if (index !== i) setActive(id) }}
        onClick={() => onChoose(id)}>
        <span style={{ fontFamily: family }} className="min-w-0 flex-1 truncate">{label}</span>
        {!mixed && id === current && <Check size={14} className="shrink-0 text-[var(--accent-blue)]" aria-label="当前字体" />}
      </button>)}
      {!filtered.length && <p role="status" className="px-2 py-2 text-xs text-[var(--text-secondary)]">没有匹配的字体</p>}
    </div>
    {library && <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
      <input ref={upload} hidden type="file" aria-label="选择字体文件" accept=".ttf,.otf,.woff,.woff2"
        onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file || importing) return
          setImporting(true)
          setError('')
          void library.importFont(file).then(font => {
            setQuery(font.name)
            setActive(`imported:${font.assetId}`)
            search.current?.focus({ preventScroll: true })
          })
            .catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
            .finally(() => setImporting(false))
        }} />
      <button type="button" className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-hover)]"
        disabled={importing} onClick={() => upload.current?.click()}>
        <Plus size={14} aria-hidden />{importing ? '正在导入…' : '导入字体'}
      </button>
      {error && <p role="alert" className="px-2 py-1 text-xs text-[var(--accent-red)]">{error}</p>}
    </div>}
  </div>
}
