import { useRef, useState } from 'react'
import { Bookmark, ExternalLink, Pencil } from 'lucide-react'
import { bookmarkBlockUrl, richTextToPlainText, type BlockRecord, type RichText } from '@topia/core/shared'
import { BookmarkMenu } from '../menus/BookmarkMenu.js'

interface Props {
  block: BlockRecord
  readOnly?: boolean
  onOpen?: (href: string) => void
  onSave: (title: RichText) => Promise<unknown>
}

export function BookmarkBlock({ block, readOnly, onOpen, onSave }: Props) {
  const [editing, setEditing] = useState(false)
  const edit = useRef<HTMLButtonElement>(null)
  const href = bookmarkBlockUrl(block)
  const title = richTextToPlainText(block.properties.title)
  const description = richTextToPlainText(block.properties.description)
  function close(restore: boolean) {
    setEditing(false)
    if (restore) edit.current?.focus({ preventScroll: true })
  }
  return (
    <div data-web-bookmark="" className="relative my-1.5 flex min-w-0 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
      <button type="button" data-bookmark-open="" disabled={!href || !onOpen}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-md px-3 py-2.5 text-left hover:bg-[var(--bg-hover)] disabled:opacity-60"
        onClick={() => { if (href) onOpen?.(href) }}>
        <Bookmark size={17} aria-hidden="true" className="shrink-0 text-[var(--text-secondary)]" />
        <span className="min-w-0 flex-1">
          <span data-page-find-text="" className="block truncate text-[14px] font-medium">{title || (href ? new URL(href).hostname : '网页书签')}</span>
          {description && <span data-page-find-text="" className="block truncate text-xs text-[var(--text-secondary)]">{description}</span>}
          <span data-page-find-text="" title={href} className="block truncate text-xs text-[var(--text-secondary)]">{href || '缺少可打开的网址'}</span>
        </span>
        <ExternalLink size={14} aria-hidden="true" className="shrink-0 text-[var(--text-secondary)]" />
      </button>
      {!readOnly && (
        <button ref={edit} type="button" aria-label="编辑书签" onClick={() => setEditing(true)}
          className="mx-1.5 grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
          <Pencil size={13} aria-hidden="true" />
        </button>
      )}
      {editing && !readOnly && <BookmarkMenu anchor={() => edit.current?.getBoundingClientRect() ?? new DOMRect()}
        url={href} title={title} editing onSave={async (href, nextTitle) => {
          await onSave([[nextTitle, [['a', href]]]])
          close(true)
        }} onClose={reason => close(reason === 'escape')} />}
    </div>
  )
}
