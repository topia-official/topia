import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUiText } from '@topia/core/ui-language'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { useMenuPosition } from '@topia/editor'
import type { TextMenuAction, TextMenuRequest } from '../../../shared/ipc'

export function TextContextMenu() {
  const [request, setRequest] = useState<TextMenuRequest>()
  useLayoutEffect(() => window.topia.onTextMenu?.(setRequest), [])
  if (!request) return null
  const host = Array.from(document.querySelectorAll('dialog:modal')).at(-1) ?? document.body
  return createPortal(<TextMenuPanel key={request.id} request={request} close={() => setRequest(undefined)} />, host)
}

function TextMenuPanel({ request, close }: { request: TextMenuRequest, close: () => void }) {
  const t = useUiText()
  const panel = useMenuPosition<HTMLDivElement>(() => new DOMRect(request.x, request.y, 0, 0), 'pointer')
  const [active, setActive] = useState<TextMenuAction>()
  const modifier = window.topia.platform === 'darwin' ? '⌘' : 'Ctrl+'
  const items: { action: TextMenuAction, label: string, enabled: boolean, key?: string }[] = []
  if (request.editable) items.push({ action: 'cut', label: t('剪切', 'Cut'), enabled: request.canCut, key: 'X' })
  if (request.image) items.push({ action: 'copyImage', label: t('复制图片', 'Copy image'), enabled: true })
  if (!request.image || request.canCopy) items.push({ action: 'copy', label: t('复制', 'Copy'), enabled: request.canCopy, key: 'C' })
  if (request.editable) items.push({ action: 'paste', label: t('粘贴', 'Paste'), enabled: request.canPaste, key: 'V' })
  if (request.spellcheck !== null) items.push({ action: 'spellcheck', enabled: true,
    label: request.spellcheck ? t('关闭拼写检查', 'Disable spell check') : t('开启拼写检查', 'Enable spell check') })

  function finish(action?: TextMenuAction) {
    window.topia.finishTextMenu(request.id, action)
    close()
  }

  useLayoutEffect(() => {
    const dismiss = () => finish()
    const unregister = registerDismissibleLayer(panel.current!, { onDismiss: dismiss })
    // Keep the original editing host focused so native edit commands still target its selection.
    function keyDown(event: KeyboardEvent) {
      const enabled = items.filter(item => item.enabled)
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!enabled.length) return
        const index = enabled.findIndex(item => item.action === active)
        const forward = event.key === 'ArrowDown'
        const next = index < 0 ? (forward ? 0 : enabled.length - 1)
          : (index + (forward ? 1 : -1) + enabled.length) % enabled.length
        setActive(enabled[next].action)
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (active) finish(active)
      } else if (event.key !== 'Escape') dismiss()
    }
    window.addEventListener('keydown', keyDown, true)
    window.addEventListener('blur', dismiss)
    return () => {
      unregister()
      window.removeEventListener('keydown', keyDown, true)
      window.removeEventListener('blur', dismiss)
    }
  })

  return <div ref={panel} data-text-context-menu="" data-editor-menu="" role="menu" aria-label={request.image ? t('图片操作', 'Image actions') : t('文字操作', 'Text actions')}
    onMouseDown={e => e.preventDefault()} onContextMenu={e => e.preventDefault()}
    className="fixed z-[9999] w-48 select-none overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1 text-[13px] text-[var(--text-primary)] shadow-[0_4px_18px_rgba(0,0,0,0.12)]">
    {items.map(item => <div key={item.action}>
      {item.action === 'spellcheck' && <div role="separator" className="mx-2 my-1 border-t border-[var(--border-subtle)]" />}
      <button type="button" role="menuitem" tabIndex={-1} data-action={item.action} disabled={!item.enabled}
        onPointerMove={() => setActive(item.enabled ? item.action : undefined)} onPointerLeave={() => setActive(undefined)}
        onClick={() => finish(item.action)}
        className={'flex min-h-7 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left disabled:text-[var(--text-muted)] ' +
          (active === item.action ? 'bg-[var(--bg-hover)]' : '')}>
        {item.label}{item.key && <span aria-hidden className="text-[11px] text-[var(--text-muted)]">{modifier}{item.key}</span>}
      </button>
    </div>)}
  </div>
}
