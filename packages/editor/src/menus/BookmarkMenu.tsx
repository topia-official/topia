import { useState } from 'react'
import { webBookmarkUrl } from '@topia/core/shared'
import { useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'

interface Props {
  anchor: MenuAnchor
  url?: string
  title?: string
  editing?: boolean
  onSave: (url: string, title: string) => Promise<void>
  onClose: (reason: 'outside' | 'escape') => void
}

const field = 'w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5'

export function BookmarkMenu({ anchor, url = '', title = '', editing, onSave, onClose }: Props) {
  const [address, setAddress] = useState(url)
  const [name, setName] = useState(title)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const href = webBookmarkUrl(address)
  const ref = useMenuPosition<HTMLFormElement>(anchor, 'below')
  useMenuDismiss(ref, reason => { if (!saving) onClose(reason) }, true)

  return (
    <form ref={ref} data-editor-menu="bookmark" role="dialog" aria-label={editing ? '编辑网页书签' : '插入网页书签'}
      className="topia-scroller fixed z-50 w-[320px] space-y-2.5 overflow-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 text-sm shadow-xl"
      onSubmit={event => {
        event.preventDefault()
        if (!href || saving) return
        setSaving(true)
        setError('')
        void onSave(href, name.trim() || new URL(href).hostname)
          .catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
          .finally(() => setSaving(false))
      }}>
      <label className="block space-y-1">
        <span>网址</span>
        <input autoFocus type="url" required placeholder="https://…" value={address} className={field}
          onChange={event => setAddress(event.target.value)} />
      </label>
      <label className="block space-y-1">
        <span>标题（可选）</span>
        <input type="text" value={name} placeholder="使用网站域名" className={field} onChange={event => setName(event.target.value)} />
      </label>
      {address && !href && <p className="text-xs text-[var(--text-secondary)]">请输入完整的 HTTP 或 HTTPS 网址。</p>}
      {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
      <div className="flex justify-end gap-1.5">
        <button type="button" disabled={saving} onClick={() => onClose('escape')} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)]">取消</button>
        <button type="submit" disabled={!href || saving} className="rounded bg-[var(--accent-blue)] px-3 py-1 text-white disabled:opacity-50">
          {editing ? '保存' : '创建书签'}
        </button>
      </div>
    </form>
  )
}
