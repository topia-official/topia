import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Copy, Ellipsis, ImageUp, Maximize2, Type } from 'lucide-react'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { moveMenuFocus, useMenuPosition } from '../menus/menu-hooks.js'

interface Props {
  accept?: string
  hasCaption?: boolean
  onCopy?: () => void
  copying?: boolean
  onCaption?: () => void
  onPreview?: () => void
  onReplace?: (file: File) => Promise<void>
  onError?: (error: unknown) => void
}

export function MediaActionsMenu({ accept, hasCaption, onCopy, copying, onCaption, onPreview, onReplace, onError }: Props) {
  const [open, setOpen] = useState(false)
  const [replacing, setReplacing] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const upload = useRef<HTMLInputElement>(null)
  const id = useId()
  const item = 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] focus-visible:bg-[var(--bg-hover)]'

  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    if (!open || !root.current) return
    return registerDismissibleLayer(root.current, { onDismiss: reason => close(reason === 'escape') })
  }, [open])

  if (!onCopy && !onCaption && !onPreview && !onReplace) return null
  return <div className="relative" ref={root} onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close(false)
  }}>
    <button ref={trigger} type="button" className="ln-media-tool" aria-label="更多媒体操作" title="更多媒体操作"
      aria-expanded={open} aria-controls={open ? id : undefined} aria-busy={replacing || undefined}
      onClick={() => setOpen(current => !current)}><Ellipsis size={17} aria-hidden /></button>
    {open && <MediaMenuPanel id={id} trigger={trigger}>
      {onPreview && <button type="button" className={item} onClick={() => { close(true); onPreview() }}>
        <Maximize2 size={14} aria-hidden /> 查看大图
      </button>}
      {onCopy && <button type="button" disabled={copying} className={item} onClick={() => { close(true); onCopy() }}>
        <Copy size={15} aria-hidden /> 复制图片
      </button>}
      {onCaption && <button type="button" className={item} onClick={() => { close(true); onCaption() }}>
        <Type size={15} aria-hidden /> {hasCaption ? '编辑说明' : '添加说明'}
      </button>}
      {onReplace && <button type="button" disabled={replacing} className={item} onClick={() => {
        close(true)
        upload.current?.click()
      }}><ImageUp size={15} aria-hidden /> 替换附件</button>}
    </MediaMenuPanel>}
    {onReplace && <input ref={upload} type="file" hidden aria-label="选择替换文件" accept={accept} onChange={event => {
      const file = event.currentTarget.files?.[0]
      event.currentTarget.value = ''
      if (!file || replacing) return
      setReplacing(true)
      void onReplace(file).catch(error => onError?.(error)).finally(() => setReplacing(false))
    }} />}
  </div>
}

function MediaMenuPanel({ id, trigger, children }: { id: string; trigger: RefObject<HTMLButtonElement | null>; children: ReactNode }) {
  const panel = useMenuPosition<HTMLDivElement>(() => trigger.current?.getBoundingClientRect() ?? new DOMRect(), 'below')
  const mount = useCallback((element: HTMLDivElement | null) => {
    panel.current = element
    if (element) element.showPopover()
  }, [panel])
  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [panel])
  return <div ref={mount} id={id} popover="manual" data-editor-menu="media-actions" role="group"
    aria-label="更多媒体操作" className="ln-media-menu" onKeyDown={moveMenuFocus}>
    {children}
  </div>
}
