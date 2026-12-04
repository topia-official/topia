import { useLayoutEffect } from 'react'
import { Bookmark, Link2, Type } from 'lucide-react'
import { moveMenuFocus, selectionScrollPane, useMenuDismiss, useMenuPosition, type MenuAnchor } from './menu-hooks.js'

export type PastedLinkFormat = 'link' | 'bookmark' | 'text'

const formats = [
  { id: 'link', label: '保留链接', icon: Link2 },
  { id: 'bookmark', label: '转为网页书签', icon: Bookmark },
  { id: 'text', label: '转为纯文本', icon: Type }
] as const

export function PastedLinkMenu({ anchor, editor, onSelect, onClose }: {
  anchor: MenuAnchor
  editor: HTMLElement
  onSelect: (format: PastedLinkFormat) => void
  onClose: (restoreFocus: boolean) => void
}) {
  const ref = useMenuPosition<HTMLDivElement>(anchor, 'below', undefined, selectionScrollPane(editor))
  useMenuDismiss(ref, reason => onClose(reason === 'escape'))

  useLayoutEffect(() => {
    const focusChoices = (event: KeyboardEvent) => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key) || event.shiftKey || event.metaKey || event.ctrlKey ||
          event.altKey || event.isComposing || event.keyCode === 229) return
      const buttons = ref.current?.querySelectorAll<HTMLButtonElement>('button')
      const button = event.key === 'ArrowDown' ? buttons?.[0] : buttons?.[buttons.length - 1]
      if (!button || ref.current?.style.visibility === 'hidden') return
      event.preventDefault()
      event.stopImmediatePropagation()
      button.focus()
    }
    editor.addEventListener('keydown', focusChoices, true)
    return () => editor.removeEventListener('keydown', focusChoices, true)
  }, [editor, ref])

  return (
    <div ref={ref} data-editor-menu="pasted-link" role="menu" aria-label="网址粘贴选项"
      onKeyDown={moveMenuFocus}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) onClose(false) }}
      className="topia-scroller fixed z-50 grid w-44 gap-0.5 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 text-sm shadow-lg">
      {formats.map(({ id, label, icon: Icon }) => (
        <button type="button" role="menuitem" key={id} data-pasted-link-format={id} onClick={() => onSelect(id)}
          className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-active)]">
          <Icon size={15} className="shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  )
}
