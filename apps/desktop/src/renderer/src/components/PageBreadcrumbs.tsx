import { useUiText } from '@topia/core/ui-language'
import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useId, useRef, useState } from 'react'
import { ChevronRight, Ellipsis, Globe, Lock } from 'lucide-react'
import { PropertyPopover } from '@topia/database'
import { requestsNewTab, richTextToPlainText, type BlockRecord, type BreadcrumbItem } from '@topia/core/shared'

interface Props {
  page: BlockRecord
  path: BreadcrumbItem[]
  compact?: boolean
  onNavigate: (pageId: string, newTab?: boolean) => void
}

function CrumbTitle({ item }: { item: BreadcrumbItem }) {
  return <>
    {item.icon && <span className="shrink-0" aria-hidden><PageIcon value={item.icon} /></span>}
    <span className="min-w-0 truncate">{item.title}</span>
  </>
}

function PageShareBadge({ pageId }: { pageId: string }) {
  const t = useUiText()
  const [visibility, setVisibility] = useState<'private' | 'shared' | 'expired'>()
  useEffect(() => {
    let generation = 0
    let timeout: number | undefined
    async function refresh() {
      const current = ++generation
      window.clearTimeout(timeout)
      try {
        const status = await window.topia.getPageShareStatus(pageId)
        if (current !== generation) return
        const remaining = status.expiresAt === undefined ? Infinity : status.expiresAt - Date.now()
        if (!status.url) setVisibility('private')
        else if (remaining <= 0) setVisibility('expired')
        else {
          setVisibility('shared')
          if (Number.isFinite(remaining)) timeout = window.setTimeout(refresh, Math.min(remaining, 2147483647))
        }
      } catch {
        if (current === generation) setVisibility(undefined)
      }
    }
    const unsubscribe = window.topia.onPageShareChanged(id => { if (id === pageId) void refresh() })
    void refresh()
    return () => { generation++; window.clearTimeout(timeout); unsubscribe() }
  }, [pageId])

  if (!visibility) return null
  return <span data-page-share-state={visibility} title={t('本页的网页分享链接状态', 'Web sharing status for this page')}
    className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[var(--text-muted)]">
    {visibility === 'shared' ? <Globe size={11} aria-hidden /> : <Lock size={11} aria-hidden />}
    {visibility === 'shared' ? t('已分享', 'Shared') : visibility === 'expired' ? t('已过期', 'Expired') : t('私有', 'Private')}
  </span>
}

export function PageBreadcrumbs({ page, path, compact = false, onNavigate }: Props) {
  const t = useUiText()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const overflowTrigger = useRef<HTMLButtonElement>(null)
  const ancestors = path.at(-1)?.id === page.id ? path.slice(0, -1) : []
  const current = { id: page.id, title: richTextToPlainText(page.properties.title) || t('无标题', 'Untitled', true), icon: page.format.page_icon }
  const showOverflow = compact ? ancestors.length > 1 : ancestors.length > 2
  const hidden = showOverflow ? ancestors.slice(compact ? 0 : 1, -1) : []
  const first = showOverflow && !compact ? ancestors[0] : undefined
  const tail = showOverflow ? ancestors.slice(-1) : ancestors
  const separator = <ChevronRight size={12} className="shrink-0 text-[var(--text-muted)]" aria-hidden />
  const itemClass = 'flex min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 focus-visible:outline-[var(--accent-blue)]'

  function closeOverflow(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) overflowTrigger.current?.focus({ preventScroll: true })
  }

  function ancestorButton(item: BreadcrumbItem, inMenu = false) {
    return <button type="button" data-breadcrumb-id={item.id} title={item.title}
      className={itemClass + (inMenu ? ' w-full text-left' : ' max-w-[10rem]') + ' text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'}
      onClick={event => { setOpen(false); onNavigate(item.id, requestsNewTab(event)) }}
      onAuxClick={event => {
        if (event.button === 1) { setOpen(false); onNavigate(item.id, true) }
      }}>
      <CrumbTitle item={item} />
    </button>
  }

  return <nav aria-label={compact ? t('记录路径', 'Record breadcrumb', true) : t('页面路径', 'Breadcrumb', true)}
    className="flex min-w-0 flex-1 items-center gap-1.5">
    <ol className="flex min-w-0 items-center gap-0.5">
      {first && <li className="flex min-w-0 items-center">{ancestorButton(first)}{separator}</li>}
      {showOverflow && <li className="flex shrink-0 items-center">
        <div className="relative">
          <button ref={overflowTrigger} type="button" data-layer-trigger aria-label={t('查看上级页面', 'Show ancestor pages', true)} title={t('查看上级页面', 'Show ancestor pages', true)}
            aria-haspopup="dialog" aria-controls={open ? panelId : undefined} aria-expanded={open}
            onClick={() => setOpen(value => !value)}
            className="grid size-6 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
            <Ellipsis size={16} aria-hidden />
          </button>
          {open && <PropertyPopover kind="breadcrumbs" id={panelId} label={t('上级页面', 'Ancestor pages', true)} width={240} onClose={closeOverflow}>
            <ul>{hidden.map(item => <li key={item.id}>{ancestorButton(item, true)}</li>)}</ul>
          </PropertyPopover>}
        </div>
        {separator}
      </li>}
      {tail.map(item => <li key={item.id} className="flex min-w-0 items-center">{ancestorButton(item)}{separator}</li>)}
      <li className="min-w-0" aria-current="page" data-breadcrumb-id={current.id}>
        <span title={current.title} className={itemClass + ' max-w-[14rem] font-medium text-[var(--text-primary)]'}>
          <CrumbTitle item={current} />
        </span>
      </li>
    </ol>
    {!compact && <PageShareBadge key={page.id} pageId={page.id} />}
    {!compact && page.format.page_locked && <span className="inline-flex shrink-0 items-center gap-1 text-[11.5px] text-[var(--text-muted)]">
      <Lock size={11} aria-hidden /> {t('已锁定', 'Locked')}
    </span>}
  </nav>
}
