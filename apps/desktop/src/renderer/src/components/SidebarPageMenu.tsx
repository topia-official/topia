import { useUiText } from '@topia/core/ui-language'
import { useLayoutEffect, useRef } from 'react'
import { Copy, CornerUpRight, Link, Pencil, Star, Trash2 } from 'lucide-react'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { moveMenuFocus, useMenuPosition } from '@topia/editor'

interface Props {
  anchor: () => DOMRect
  opener: HTMLElement
  favorite: boolean
  onClose: (restoreFocus: boolean) => void
  onRename: () => void
  onToggleFavorite: () => void
  onDuplicate: () => void
  onCopyLink: () => void
  onMove: () => void
  onTrash: () => void
}

export function SidebarPageMenu({ anchor, opener, favorite, onClose, onRename, onToggleFavorite, onDuplicate, onCopyLink, onMove, onTrash }: Props) {
  const t = useUiText()
  const panel = useMenuPosition<HTMLDivElement>(anchor, 'below')
  const close = useRef(onClose)
  close.current = onClose
  const isTrigger = (target: Node) => opener instanceof HTMLButtonElement && opener.contains(target)
  useLayoutEffect(() => {
    const element = panel.current!
    element.querySelector('button')?.focus({ preventScroll: true })
    return registerDismissibleLayer(element, {
      contains: target => opener instanceof HTMLButtonElement && opener.contains(target),
      onDismiss: reason => close.current(reason === 'escape')
    })
  }, [opener, panel])

  const items = [
    { label: t('重命名', 'Rename', true), Icon: Pencil, action: onRename },
    { label: favorite ? t('取消收藏', 'Remove from Favorites', true) : t('添加到收藏', 'Add to Favorites', true), Icon: Star, action: onToggleFavorite },
    { label: t('复制页面', 'Duplicate', true), Icon: Copy, action: onDuplicate },
    { label: t('复制链接', 'Copy link', true), Icon: Link, action: onCopyLink },
    { label: t('移动到', 'Move to', true), Icon: CornerUpRight, action: onMove },
    { label: t('移至回收站', 'Move to Trash', true), Icon: Trash2, action: onTrash, danger: true }
  ]
  return <div ref={panel} role="menu" aria-label={t('页面操作', 'Page actions', true)} onKeyDown={moveMenuFocus}
    onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && !isTrigger(event.relatedTarget)) onClose(false)
    }}
    className="fixed z-50 w-[205px] overflow-y-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1.5 text-[13px] shadow-2xl">
    {items.map(({ label, Icon, action, danger }) => <button key={label} type="button" role="menuitem" tabIndex={-1}
      onClick={action}
      className={'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-hover)] focus:outline-none ' +
        (danger ? 'mt-1 border-t border-[var(--border-subtle)] text-[var(--accent-red)]' : 'text-[var(--text-primary)]')}>
      <Icon size={14} aria-hidden className={danger ? undefined : 'text-[var(--text-secondary)]'} />
      {label}
    </button>)}
  </div>
}
