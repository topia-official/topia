import { useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { AlignCenter, AlignLeft, AlignRight, Copy, Download, X } from 'lucide-react'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { MAX_CLIPBOARD_IMAGE_PIXELS, type MediaAlignment } from '@topia/core/shared'
import { MediaActionsMenu } from './MediaActionsMenu.js'

interface Props {
  source: string
  title: string
  caption: string
  width?: number
  alignment?: MediaAlignment
  video?: boolean
  audio?: boolean
  readOnly?: boolean
  onResize: (width: number) => Promise<unknown>
  onOpen?: () => void
  onDownload?: () => Promise<void>
  onAlignment?: (alignment: MediaAlignment) => void
  onCopyLinkedImage?: (image: HTMLImageElement) => Promise<void>
  onCopy?: (png: Uint8Array) => Promise<void>
  onCaption?: (caption: string) => Promise<unknown>
  onReplace?: (file: File) => Promise<void>
  accept?: string
  onError?: (error: unknown) => void
}

export function MediaBlock({ source, title, caption, width, alignment = 'center', video, audio, readOnly,
  onResize, onOpen, onDownload, onAlignment, onCopy, onCopyLinkedImage, onCaption, onReplace, accept, onError }: Props) {
  const frame = useRef<HTMLDivElement>(null)
  const media = useRef<HTMLElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ id: number; x: number; width: number; scale: number }>(null)
  const [draft, setDraft] = useState<number>()
  const [failedSource, setFailedSource] = useState<string>()
  const [copying, setCopying] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [editingCaption, setEditingCaption] = useState(false)
  const [previewing, setPreviewing] = useState(false)

  function clamp(value: number) {
    const max = frame.current?.clientWidth ?? value
    return Math.round(Math.min(max, Math.max(80, value)))
  }

  function start(event: PointerEvent<HTMLButtonElement>, direction: number) {
    if (event.button !== 0 || !media.current || drag.current) return
    event.preventDefault()
    const startWidth = media.current.getBoundingClientRect().width
    drag.current = { id: event.pointerId, x: event.clientX, width: startWidth, scale: direction * (alignment === 'center' ? 2 : 1) }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDraft(startWidth)
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current
    if (current?.id === event.pointerId) {
      setDraft(clamp(current.width + (event.clientX - current.x) * current.scale))
    }
  }

  function finish(event: PointerEvent<HTMLButtonElement>, save: boolean) {
    const current = drag.current
    if (current?.id !== event.pointerId) return
    drag.current = null
    const next = clamp(current.width + (event.clientX - current.x) * current.scale)
    if (!save || Math.abs(next - current.width) < 1) { setDraft(undefined); return }
    setDraft(next)
    void onResize(next).finally(() => {
      if (!drag.current) setDraft(value => value === next ? undefined : value)
    })
  }

  const canCopy = Boolean(onCopy || onCopyLinkedImage) && failedSource !== source

  async function copy() {
    if (!canCopy || !image.current || copying) return
    setCopying(true)
    try {
      const displayed = image.current
      await displayed.decode()
      if (displayed.naturalWidth * displayed.naturalHeight > MAX_CLIPBOARD_IMAGE_PIXELS) {
        throw new Error('图片过大，无法复制到剪贴板。可以下载原文件。')
      }
      if (onCopyLinkedImage) await onCopyLinkedImage(displayed)
      else if (onCopy) await onCopy(await mediaImagePng(source))
    } catch (error) {
      onError?.(error)
    } finally {
      setCopying(false)
    }
  }

  async function download() {
    if (!onDownload || downloading) return
    setDownloading(true)
    try {
      await onDownload()
    } catch (error) {
      onError?.(error)
    } finally {
      setDownloading(false)
    }
  }

  const player = video || audio
  const failed = failedSource === source
  const canAlign = !readOnly && !player && !failed && onAlignment
  const canCaption = !readOnly && onCaption
  const replace = readOnly ? undefined : onReplace
  const preview = player || failed ? undefined : () => setPreviewing(true)
  const handles = alignment === 'left' ? [1] : alignment === 'right' ? [-1] : [-1, 1]
  const fallbackText = audio ? '此音频无法在应用内播放' : video ? '此视频无法在应用内播放' : '此图片无法在应用内预览'
  return (
    <div ref={frame} className="ln-media-block" data-media-align={alignment}>
      <figure ref={media} className="ln-media-body" style={{ width: audio ? 520 : draft ?? width ?? (video ? 640 : undefined) }}>
        <div className="ln-media-content" data-media-audio={audio || undefined} data-media-unavailable={failed || undefined}>
          {failed ? (
            <div className="ln-media-fallback">
              <span>{fallbackText}</span>
              {onOpen && <button type="button" onClick={onOpen}>在外部打开</button>}
            </div>
          ) : audio ? (
            <audio key={source} src={source} aria-label={title || '音频'} controls preload="metadata"
              onError={() => setFailedSource(source)} />
          ) : video ? (
            <video key={source} src={source} aria-label={title || '视频'} controls playsInline preload="metadata"
              onError={() => setFailedSource(source)} />
          ) : <img key={source} ref={image} src={source} alt={title || '图片'} draggable={false} onDoubleClick={preview}
            tabIndex={canCopy ? 0 : undefined}
            onKeyDown={event => {
              if (!canCopy || event.key.toLowerCase() !== 'c' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
              event.preventDefault()
              event.stopPropagation()
              void copy()
            }}
            onCopy={event => {
              if (!canCopy || !window.getSelection()?.isCollapsed) return
              event.preventDefault()
              event.stopPropagation()
              void copy()
            }}
            onError={() => setFailedSource(source)} />}
          {(canAlign || canCopy || onDownload || canCaption || replace || preview) && <div className="ln-media-tools" role="group" aria-label="媒体操作">
            {canAlign && <MediaAlignmentMenu alignment={alignment} onChange={onAlignment} />}
            {canCopy && <button type="button" className="ln-media-tool" aria-label="复制图片" title="复制图片" disabled={copying} onClick={() => { void copy() }}>
              <Copy size={15} aria-hidden />
            </button>}
            {onDownload && <button type="button" className="ln-media-tool" aria-label="下载附件" title="下载原文件" disabled={downloading} onClick={() => { void download() }}>
              <Download size={16} aria-hidden />
            </button>}
            <MediaActionsMenu accept={accept} hasCaption={Boolean(caption)} onReplace={replace} onCopy={canCopy ? copy : undefined} copying={copying}
              onCaption={canCaption ? () => setEditingCaption(true) : undefined} onPreview={preview} onError={onError} />
          </div>}
          {!readOnly && !failed && !audio && handles.map(direction => (
            <button key={direction} type="button" data-media-resize={direction === -1 ? 'left' : 'right'}
              className="ln-media-resize" aria-label={direction === -1 ? '从左侧调整媒体宽度' : '从右侧调整媒体宽度'}
              onPointerDown={event => start(event, direction)}
              onPointerMove={move}
              onPointerUp={event => finish(event, true)}
              onPointerCancel={event => finish(event, false)}
              onLostPointerCapture={event => finish(event, false)}
              onKeyDown={event => {
                if (!media.current || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
                event.preventDefault()
                event.stopPropagation()
                void onResize(clamp(media.current.getBoundingClientRect().width + (event.key === 'ArrowLeft' ? -1 : 1) * direction * 24))
              }} />
          ))}
        </div>
        {editingCaption && canCaption ? <CaptionInput value={caption} onFinish={(next, restoreFocus) => {
          setEditingCaption(false)
          if (next !== undefined && next !== caption) void canCaption(next).catch(error => onError?.(error))
          if (restoreFocus) requestAnimationFrame(() => {
            frame.current?.querySelector<HTMLButtonElement>('[aria-label="更多媒体操作"]')?.focus({ preventScroll: true })
          })
        }} /> : caption && <figcaption>
          {canCaption ? <button type="button" className="ln-media-caption-value" onClick={() => setEditingCaption(true)}
            aria-label="编辑媒体说明">{caption}</button> : caption}
        </figcaption>}
      </figure>
      {previewing && !player && <ImagePreview source={source} title={title} caption={caption} onClose={() => setPreviewing(false)} />}
    </div>
  )
}

function CaptionInput({ value, onFinish }: { value: string; onFinish: (value?: string, restoreFocus?: boolean) => void }) {
  const input = useRef<HTMLTextAreaElement>(null)
  const finished = useRef(false)
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.setSelectionRange(value.length, value.length)
  }, [value])

  function finish(next?: string, restoreFocus?: boolean) {
    if (finished.current) return
    finished.current = true
    onFinish(next, restoreFocus)
  }

  return <figcaption>
    <textarea ref={input} defaultValue={value} rows={1} placeholder="添加说明…" aria-label="媒体说明"
      className="ln-media-caption-input" onBlur={event => finish(event.currentTarget.value)}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        if (event.key !== 'Escape' && (event.key !== 'Enter' || event.shiftKey)) return
        event.preventDefault()
        event.stopPropagation()
        finish(event.key === 'Escape' ? undefined : event.currentTarget.value, true)
      }} />
  </figcaption>
}

function ImagePreview({ source, title, caption, onClose }: { source: string; title: string; caption: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const backdrop = useRef(false)
  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { if (element?.open) element.close() }
  }, [])

  return <dialog ref={dialog} className="ln-image-preview" aria-label="图片预览" data-editor-menu="image-preview"
    onCancel={event => { event.preventDefault(); onClose() }}
    onPointerDown={event => { backdrop.current = event.button === 0 && event.target === event.currentTarget }}
    onClick={event => {
      if (backdrop.current && event.target === event.currentTarget) onClose()
      backdrop.current = false
    }}>
    <figure>
      <button type="button" autoFocus className="ln-image-preview-close" aria-label="关闭图片预览" onClick={onClose}>
        <X size={20} aria-hidden />
      </button>
      <img src={source} alt={title || '图片'} draggable={false} />
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  </dialog>
}

const ALIGNMENTS = [
  { value: 'left', label: '居左', Icon: AlignLeft },
  { value: 'center', label: '居中', Icon: AlignCenter },
  { value: 'right', label: '居右', Icon: AlignRight }
] as const

function MediaAlignmentMenu({ alignment, onChange }: { alignment: MediaAlignment; onChange: NonNullable<Props['onAlignment']> }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const CurrentIcon = ALIGNMENTS.find(item => item.value === alignment)?.Icon ?? AlignCenter
  function close(restoreFocus: boolean) {
    setOpen(false)
    if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    const element = root.current
    if (!open || !element) return
    element.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
    return registerDismissibleLayer(element, { onDismiss: reason => close(reason === 'escape') })
  }, [open])

  return <div className="relative" ref={root} onBlur={event => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) close(false)
  }}>
    <button ref={trigger} type="button" className="ln-media-tool" aria-label="图片对齐" title="图片对齐" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(current => !current)}><CurrentIcon size={16} aria-hidden /></button>
    {open && <div id={id} data-editor-menu="media-alignment" role="group" aria-label="选择图片对齐" className="ln-media-align-menu">
      {ALIGNMENTS.map(({ value, label, Icon }) => <button key={value} type="button" className="ln-media-tool"
        title={label} aria-label={label} aria-pressed={alignment === value} onClick={() => {
          close(true)
          if (alignment !== value) onChange(value)
        }}><Icon size={16} aria-hidden /></button>)}
    </div>}
  </div>
}

async function mediaImagePng(source: string): Promise<Uint8Array> {
  // Use the stored bytes rather than the displayed size. A blob URL is same-origin for canvas.
  const response = await fetch(source)
  if (!response.ok) throw new Error('无法读取原图片')
  const url = URL.createObjectURL(await response.blob())
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法读取图片像素')
    ctx.drawImage(image, 0, 0)
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw new Error('无法复制图片')
    return new Uint8Array(await png.arrayBuffer())
  } finally {
    URL.revokeObjectURL(url)
  }
}
