import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Plus, Search, Shuffle, Upload } from 'lucide-react'
import { describePageIcon, PageIcon, pageIconColors, pageIconImageUrl, type PageIconColor } from '@topia/core/page-icon'
import { emojiChoicesFor, emojiGroups, matchesIcon, normalizeIconSearch, symbolChoices, symbolGroups, type IconChoice } from './page-icons'
import { defaultIconPreferences, loadIconPreferences, withRecentIcon, writePreferences, type IconPreferences } from './icon-preferences'
import { uploadIconImage } from '../utils/upload-icon-image'
import { MEDIA_FILE_ACCEPT } from '@topia/core/shared'

type Tab = 'Emoji' | 'Icons' | 'Upload'

const tabs: Tab[] = ['Emoji', 'Icons', 'Upload']
const skinTones = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿']
const pageSize = 120
const controlClass = 'rounded-md px-2.5 py-1.5 font-medium hover:bg-[var(--bg-hover)] focus-visible:outline'
const fieldClass = 'min-w-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-sm focus-visible:outline focus-visible:outline-[var(--accent-blue)]'

function choice(value: string, name: string): IconChoice {
  return { value, name, search: normalizeIconSearch(name + ' ' + value) }
}

export default function PageIconPicker({ current, onSelect }: { current?: string; onSelect: (value: string, keepOpen?: boolean) => void }) {
  const id = useId()
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const lastRandom = useRef<string>(undefined)
  const [tab, setTab] = useState<Tab>(() => {
    const kind = describePageIcon(current)?.kind
    return kind === 'symbol' ? 'Icons' : kind === 'image' ? 'Upload' : 'Emoji'
  })
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('People')
  const [symbolGroup, setSymbolGroup] = useState<typeof symbolGroups[number]>('All icons')
  const [visible, setVisible] = useState(pageSize)
  const [prefs, setPrefs] = useState(defaultIconPreferences)
  const [color, setColor] = useState<PageIconColor>(() => {
    const saved = current?.startsWith('lucide:') ? current.split(':')[2] : undefined
    return saved && Object.hasOwn(pageIconColors, saved) ? saved as PageIconColor : 'default'
  })
  const [file, setFile] = useState<File>()
  const [url, setUrl] = useState('')
  const [custom, setCustom] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const hasQuery = Boolean(query.trim())

  useLayoutEffect(() => { search.current?.focus({ preventScroll: true }) }, [])

  useEffect(() => {
    let active = true
    void loadIconPreferences().then(value => {
      if (active) setPrefs(value)
    }).catch(() => undefined)
    return () => { active = false }
  }, [])

  const builtInEmoji = useMemo(() => emojiChoicesFor(group, query, prefs.tone), [group, prefs.tone, query])
  const customChoices = useMemo(() => prefs.custom.map(icon => choice(icon.value, icon.name)), [prefs.custom])
  const emojiChoices = group === 'Recent' && !hasQuery ? prefs.recent.filter(icon => !icon.value.startsWith('lucide:'))
    : hasQuery ? [...builtInEmoji, ...customChoices.filter(icon => matchesIcon(icon, query))]
    : group === 'Custom' ? customChoices : builtInEmoji
  const iconChoices = useMemo(() => {
    if (tab !== 'Icons') return []
    if (symbolGroup === 'Recent' && !hasQuery) return prefs.recent.filter(icon => icon.value.startsWith('lucide:'))
    return symbolChoices(color, symbolGroup, query)
  }, [color, hasQuery, prefs.recent, query, symbolGroup, tab])
  const choices = tab === 'Emoji' ? emojiChoices : iconChoices
  const title = hasQuery ? 'Search results' : tab === 'Emoji' ? group : symbolGroup

  function resetResults() {
    setVisible(pageSize)
    if (results.current) results.current.scrollTop = 0
  }

  function openTab(next: Tab) {
    setTab(next)
    setQuery('')
    setError('')
    resetResults()
  }

  function select(icon: IconChoice, customName?: string, keepOpen = false) {
    const entry = customName ? choice(icon.value, customName) : icon
    const update = (old: IconPreferences): IconPreferences => ({
      ...withRecentIcon(old, entry),
      custom: customName ? [...old.custom.filter(item => item.name !== customName), { name: customName, value: icon.value }] : old.custom
    })
    setPrefs(update)
    void writePreferences(update).catch(() => undefined)
    onSelect(icon.value, keepOpen)
  }

  function random() {
    const different = choices.filter(icon => icon.value !== (lastRandom.current ?? current))
    const pool = different.length ? different : choices
    const item = pool[Math.floor(Math.random() * pool.length)]
    if (item) {
      lastRandom.current = item.value
      select(item, undefined, true)
    }
  }

  async function saveImage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const source = url.trim()
    const label = name.trim()
    if (custom && !label) { setError('Enter a name for your custom emoji.'); return }
    setBusy(true)
    setError('')
    try {
      const value = file ? await uploadIconImage(file) : pageIconImageUrl(source)
      if (!value) throw new Error('Enter an image URL starting with https:// or choose a file.')
      select(choice(value, label || file?.name || 'Image'), custom ? label : undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  function moveWithinGrid(event: KeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-icon-value]')]
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const columns = getComputedStyle(event.currentTarget).gridTemplateColumns.split(' ').length
    const offsets: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }
    const offset = offsets[event.key]
    if (offset === undefined) return
    event.preventDefault()
    if (index + offset < 0 && event.key === 'ArrowUp') search.current?.focus()
    else buttons[index + offset]?.focus()
  }

  return <>
    <div className="flex items-center justify-between gap-1 border-b border-[var(--border-subtle)] px-2.5 py-2">
      <div role="tablist" aria-label="Icon source" className="flex gap-0.5 rounded-lg bg-[var(--bg-sidebar)] p-0.5">
        {tabs.map((item, index) => <button key={item} type="button" role="tab" id={id + item} aria-controls={id + 'panel'}
          aria-selected={tab === item} tabIndex={tab === item ? 0 : -1}
          className={controlClass + (tab === item ? ' bg-[var(--bg-elevated)] text-[var(--accent-blue)] shadow-sm' : ' text-[var(--text-secondary)]')}
          onClick={() => openTab(item)}
          onKeyDown={event => {
            const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
            if (!offset) return
            event.preventDefault()
            const next = (index + offset + tabs.length) % tabs.length
            openTab(tabs[next])
            document.getElementById(id + tabs[next])?.focus()
          }}>
          {item}
        </button>)}
      </div>
      {current && <button type="button" onClick={() => onSelect('')} className={controlClass + ' text-[var(--text-secondary)]'}>Remove icon</button>}
    </div>
    <div role="tabpanel" id={id + 'panel'} aria-labelledby={id + tab} className="flex min-h-0 flex-col">
      {tab === 'Upload' ? (
        <form className="space-y-3 overflow-auto p-3" onSubmit={saveImage}>
          <input ref={fileInput} type="file" accept={MEDIA_FILE_ACCEPT.image} hidden data-page-icon-file onChange={event => {
            const next = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (next) { setFile(next); setUrl(''); setError('') }
          }} />
          <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className={controlClass + ' flex max-w-full items-center gap-2 border border-[var(--border-subtle)]'}>
            <Upload size={14} aria-hidden />
            <span className="truncate">{file?.name ?? 'Choose image file'}</span>
          </button>
          <label className="flex flex-col gap-1">Image URL
            <input type="url" placeholder="https://…" value={url} onChange={event => { setUrl(event.currentTarget.value); setFile(undefined); setError('') }} className={fieldClass} />
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={custom} onChange={event => setCustom(event.currentTarget.checked)} />
            Save to workspace emoji library
          </label>
          {custom && <label className="flex flex-col gap-1">Emoji name
            <input value={name} maxLength={80} required onChange={event => setName(event.currentTarget.value)} className={fieldClass} />
          </label>}
          {error && <p role="alert" className="text-[var(--text-primary)]">{error}</p>}
          <button type="submit" disabled={busy || (!file && !url.trim())} className={controlClass + ' bg-[var(--accent-blue)] text-white hover:brightness-110 disabled:opacity-50'}>
            {busy ? 'Adding…' : 'Use image'}
          </button>
        </form>
      ) : <>
        <div className="flex items-center gap-1.5 px-2.5 py-2">
          <label className="relative min-w-0 flex-1">
            <Search size={14} aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input ref={search} type="search" data-icon-initial-focus aria-label={tab === 'Emoji' ? 'Search emoji' : 'Search icons'}
              placeholder={tab === 'Emoji' ? 'Find an emoji…' : 'Find an icon…'} value={query}
              className={fieldClass + ' w-full pl-8'}
              onChange={event => { setQuery(event.currentTarget.value); resetResults() }}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  results.current?.querySelector<HTMLButtonElement>('[data-icon-value]')?.focus()
                } else if (event.key === 'Enter' && hasQuery && choices[0]) {
                  event.preventDefault()
                  select(choices[0])
                }
              }} />
          </label>
          <button type="button" aria-label="Random icon" title="Random icon" disabled={!choices.length}
            className={controlClass + ' shrink-0 border border-[var(--border-subtle)] disabled:opacity-40'} onClick={random}><Shuffle size={16} /></button>
          {tab === 'Emoji' ? <select aria-label="Skin tone" title="Skin tone" value={prefs.tone}
            className={fieldClass + ' w-auto px-1.5'} onChange={event => {
              const tone = Number(event.currentTarget.value)
              setPrefs(previous => ({ ...previous, tone }))
              void writePreferences(previous => ({ ...previous, tone })).catch(() => undefined)
            }}>
            {skinTones.map((hand, index) => <option key={hand} value={index}>{hand}</option>)}
          </select> : <select aria-label="Icon color" value={color} className={fieldClass + ' w-auto px-1.5'}
            onChange={event => setColor(event.currentTarget.value as PageIconColor)}>
            {Object.keys(pageIconColors).map(item => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}
          </select>}
        </div>
        <div className="flex h-[min(22rem,48vh)] min-h-0 border-t border-[var(--border-subtle)]">
          {!hasQuery && <div role="group" aria-label="Icon categories" className="topia-scroller w-[7.25rem] shrink-0 overflow-auto border-r border-[var(--border-subtle)] p-1.5">
            {(tab === 'Emoji' ? ['Recent', ...emojiGroups, 'Custom'] : symbolGroups).map(item => {
              const active = title === item
              return <button key={item} type="button" aria-current={active ? 'true' : undefined}
                className={controlClass + ' block w-full px-1.5 text-left ' + (active
                  ? ' bg-[var(--bg-active)] text-[var(--text-primary)]' : ' text-[var(--text-secondary)]')}
                onClick={() => { resetResults(); if (tab === 'Emoji') setGroup(item); else setSymbolGroup(item as typeof symbolGroup) }}>{item}</button>
            })}
            {tab === 'Emoji' && <button type="button" className={controlClass + ' mt-1 flex items-center gap-1 text-[var(--accent-blue)]'}
              onClick={() => { setCustom(true); openTab('Upload') }}><Plus size={13} /> Add emoji</button>}
          </div>}
          <div ref={results} className="topia-scroller min-w-0 flex-1 overflow-auto p-2.5">
            <p className="mb-1.5 text-xs font-medium text-[var(--text-secondary)]">{title}</p>
            {choices.length ? (
              <div onKeyDown={moveWithinGrid} className="grid grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))] gap-0.5">
                {choices.slice(0, visible).map(item => <button type="button" key={item.value} data-icon-value={item.value}
                  title={item.name} aria-label={item.name} aria-pressed={current === item.value}
                  className="grid aspect-square place-items-center rounded-md text-[24px] leading-none hover:bg-[var(--bg-hover)] focus-visible:outline aria-pressed:bg-[var(--bg-active)]"
                  onClick={() => select(item)}><PageIcon value={item.value} /></button>)}
              </div>
            ) : <p role="status" className="pt-1 text-xs text-[var(--text-muted)]">
              {hasQuery ? tab === 'Emoji' ? 'No matching emoji' : 'No matching icons' : 'No icons yet'}
            </p>}
            {visible < choices.length && <button type="button" className={controlClass + ' mt-2 text-[var(--accent-blue)]'}
              onClick={() => setVisible(previous => previous + pageSize)}>Show more</button>}
          </div>
        </div>
      </>}
    </div>
  </>
}
