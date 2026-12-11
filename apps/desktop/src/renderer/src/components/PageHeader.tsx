import { useUiText } from '@topia/core/ui-language'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ImagePlus, Smile } from 'lucide-react'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { createRichTextDraft, imageMimeType, MEDIA_FILE_ACCEPT, richTextToPlainText, type BlockRecord } from '@topia/core/shared'
import { PageIcon } from '@topia/core/page-icon'
const PageIconPicker = lazy(() => import('./PageIconPicker'))

const covers = [
  ['Lilac', '#e0c3fc', '#8ec5fc'],
  ['Sunrise', '#f6d365', '#fda085'],
  ['Mint', '#84fab0', '#8fd3f4'],
  ['Sky', '#cfd9df', '#e2ebf0'],
  ['Violet', '#a18cd1', '#fbc2eb'],
  ['Ocean', '#2c3e50', '#4ca1af']
]
const actionClass = 'inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-[var(--bg-hover)] focus-visible:outline'
const pageIconClass = 'inline-flex size-[78px] shrink-0 items-center justify-center text-[78px] leading-none'

interface PageHeaderProps {
  page: BlockRecord
  coverHost: HTMLElement | null
  compact?: boolean
  focusBody: () => Promise<void> | void
  children?: ReactNode
}

export function PageHeader({ page, coverHost, compact = false, focusBody, children }: PageHeaderProps) {
  const t = useUiText()
  const title = useRef<HTMLTextAreaElement>(null)
  const titleDraft = useRef<ReturnType<typeof createRichTextDraft>>(undefined)
  const composing = useRef(false)
  const enteringBody = useRef(false)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const coverAction = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const [picker, setPicker] = useState<'icon' | 'cover' | null>(null)
  const locked = Boolean(page.format.page_locked)
  const savedTitle = richTextToPlainText(page.properties.title)
  const icon = page.format.page_icon
  const cover = page.format.page_cover

  // The DOM owns the active draft, including uncommitted IME text.
  useLayoutEffect(() => {
    if (title.current && document.activeElement !== title.current) title.current.value = savedTitle
  }, [savedTitle])

  useLayoutEffect(() => {
    if (!picker || !panel.current || locked) return
    const root = panel.current
    const opener = trigger.current
    const position = () => {
      if (!opener) return
      const anchor = opener.getBoundingClientRect()
      const below = innerHeight - anchor.bottom - 12
      const above = anchor.top - 12
      const fullHeight = root.scrollHeight
      const flip = fullHeight > below && above > below
      root.style.maxHeight = Math.max(100, flip ? above : below) + 'px'
      root.style.left = Math.max(8, Math.min(anchor.left, innerWidth - root.offsetWidth - 8)) + 'px'
      root.style.top = Math.max(8, flip ? anchor.top - root.offsetHeight - 4 : anchor.bottom + 4) + 'px'
    }
    const observer = new ResizeObserver(position)
    if (picker === 'icon') {
      root.showPopover()
      position()
      observer.observe(root)
      window.addEventListener('resize', position)
      window.addEventListener('scroll', position, true)
    }
    root.querySelector<HTMLElement>('[data-icon-initial-focus]')?.focus({ preventScroll: true })
    if (picker === 'cover') root.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true })
    const unregister = registerDismissibleLayer(root, {
      contains: target => root.contains(target) || !!opener?.contains(target),
      onDismiss: reason => {
        setPicker(null)
        if (reason === 'escape') opener?.focus({ preventScroll: true })
      }
    })
    return () => {
      unregister()
      observer.disconnect()
      if (picker === 'icon') {
        if (root.matches(':popover-open')) root.hidePopover()
        window.removeEventListener('resize', position)
        window.removeEventListener('scroll', position, true)
      }
    }
  }, [picker, locked])

  useEffect(() => {
    if (locked) setPicker(null)
  }, [locked])

  function toggle(which: 'icon' | 'cover', opener: HTMLButtonElement) {
    trigger.current = opener
    setPicker(current => current === which ? null : which)
  }

  function choose(patch: { page_icon?: string; page_cover?: string }, keepOpen = false) {
    if (!keepOpen) {
      setPicker(null)
      // Removing the banner unmounts its button. Return focus to the toolbar in that case.
      const nextFocus = patch.page_cover === '' ? coverAction.current : trigger.current
      nextFocus?.focus({ preventScroll: true })
    }
    void window.topia.updateBlockFormat(page.id, patch)
  }

  async function uploadCover(file: File) {
    const asset = await window.topia.uploadAsset({
      filename: file.name,
      mimeType: imageMimeType(file.name, file.type) ?? 'image/png',
      bytes: Array.from(new Uint8Array(await file.arrayBuffer()))
    })
    await window.topia.updateBlockFormat(page.id, { page_cover: `topia-asset://${asset.id}` })
  }

  return (
    <header data-page-header={page.id} className="group/header relative min-w-0">
      {cover && coverHost && createPortal(
        <button type="button" data-page-cover={page.id} aria-label={t('更换页面封面', 'Change page cover', true)}
          aria-haspopup="dialog" aria-expanded={!locked && picker === 'cover'} disabled={locked}
          className={`block w-full overflow-hidden p-0 focus-visible:outline-offset-[-2px] ${compact ? 'h-20' : 'h-32'}`}
          style={cover.startsWith('linear-gradient') ? { background: cover } : undefined}
          onClick={event => toggle('cover', event.currentTarget)}>
          {!cover.startsWith('linear-gradient') && <img src={cover} alt={t('页面封面', 'Page cover', true)} draggable={false} className="h-full w-full object-cover" />}
          {!locked && <span data-page-cover-caption="" aria-hidden><ImagePlus size={13} /> {t('更换封面', 'Change cover', true)}</span>}
        </button>,
        coverHost
      )}
      {!locked && (
        <div data-page-actions className="relative mb-1 flex flex-wrap items-center gap-1 text-xs text-[var(--text-muted)]">
          <div className={icon ? 'basis-full' : undefined}>
            <button type="button" aria-haspopup="dialog" aria-expanded={picker === 'icon'}
              aria-label={icon ? t('更换图标', 'Change icon', true) : t('添加图标', 'Add icon', true)} data-page-hero-icon={icon ? '' : undefined}
              className={icon ? pageIconClass + ' rounded-lg hover:bg-[var(--bg-hover)] focus-visible:outline' : actionClass}
              onClick={e => toggle('icon', e.currentTarget)}>
              {icon ? <PageIcon value={icon} /> : <><Smile size={13} /> {t('添加图标', 'Add icon', true)}</>}
            </button>
          </div>
          <button ref={coverAction} type="button" aria-haspopup="dialog" aria-expanded={picker === 'cover'}
            className={actionClass} onClick={e => toggle('cover', e.currentTarget)}>
            <ImagePlus size={13} /> {cover ? t('更换封面', 'Change cover', true) : t('添加封面', 'Add cover', true)}
          </button>
          {children}
          {picker && (
            <div key={picker} ref={panel} role="dialog" aria-label={picker === 'icon' ? t('选择图标', 'Choose icon', true) : t('选择封面', 'Choose cover', true)}
              popover={picker === 'icon' ? 'manual' : undefined}
              className={picker === 'icon'
                ? 'fixed inset-auto m-0 w-[28rem] max-w-[calc(100vw-1rem)] overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0 text-[var(--text-primary)] shadow-xl'
                : 'absolute top-full left-0 z-40 mt-1 w-56 max-w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2 text-[var(--text-primary)] shadow-lg'}>
              {picker === 'icon' ? (
                <Suspense fallback={<p role="status" className="p-3">{t('正在加载图标…', 'Loading icons…', true)}</p>}>
                  <PageIconPicker current={icon} onSelect={(value, keepOpen) => choose({ page_icon: value }, keepOpen)} />
                </Suspense>
              ) : (
                <>
                  <div className="mb-2 grid grid-cols-3 gap-1">
                    {covers.map(([name, from, to]) => {
                      const gradient = `linear-gradient(120deg, ${from} 0%, ${to} 100%)`
                      return <button type="button" key={name} aria-label={name} title={name}
                        aria-pressed={cover === gradient} className="h-8 rounded"
                        style={{ background: gradient }} onClick={() => choose({ page_cover: gradient })} />
                    })}
                  </div>
                  <button type="button" className={actionClass} onClick={() => {
                    setPicker(null)
                    trigger.current?.focus({ preventScroll: true })
                    upload.current?.click()
                  }}>{t('上传图片', 'Upload image', true)}</button>
                  {cover && <button type="button" className={actionClass} onClick={() => choose({ page_cover: '' })}>{t('移除封面', 'Remove cover', true)}</button>}
                </>
              )}
            </div>
          )}
          <input ref={upload} hidden type="file" accept={MEDIA_FILE_ACCEPT.image} onChange={e => {
            const file = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (file) void uploadCover(file)
          }} />
        </div>
      )}
      {locked && icon && <div className="mb-1"><span data-page-hero-icon className={pageIconClass}><PageIcon value={icon} /></span></div>}
      <textarea ref={title} data-page-title="" rows={1} defaultValue={savedTitle} placeholder={t('无标题', 'Untitled', true)} aria-label={t('页面标题', 'Page title', true)}
        readOnly={locked} autoFocus={!compact && !savedTitle && !page.content.length && !locked}
        onFocus={() => { titleDraft.current = createRichTextDraft(page.properties.title) }}
        onInput={event => {
          const { inputType, isComposing } = event.nativeEvent as InputEvent
          if (composing.current || isComposing) return
          const field = event.currentTarget
          titleDraft.current?.update(field.value, field.selectionEnd, inputType)
        }}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={event => {
          composing.current = false
          const field = event.currentTarget
          titleDraft.current?.update(field.value, field.selectionEnd)
        }}
        onBlur={e => {
          composing.current = false
          const draft = titleDraft.current
          titleDraft.current = undefined
          const field = e.currentTarget
          if (!locked && draft && field.value !== draft.initialText && field.value !== savedTitle) {
            void window.topia.updateBlockProperties(page.id, { title: draft.update(field.value, field.selectionEnd) })
          } else field.value = savedTitle
        }}
        onKeyDown={e => {
          if (locked || composing.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
          if (e.key !== 'Enter' && e.key !== 'ArrowDown') return
          const field = e.currentTarget
          if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
          if (e.key === 'ArrowDown' && (field.selectionStart !== field.value.length || field.selectionEnd !== field.value.length)) return
          e.preventDefault()
          if (e.repeat || enteringBody.current) return
          enteringBody.current = true
          void Promise.resolve(focusBody()).finally(() => { enteringBody.current = false })
        }}
        className={`selectable-text block w-full resize-none overflow-hidden bg-transparent [field-sizing:content] leading-tight font-bold tracking-tight text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none ${compact ? 'text-[30px]' : 'text-[38px]'}`}
      />
    </header>
  )
}
