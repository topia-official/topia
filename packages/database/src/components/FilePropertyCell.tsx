import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Download, ExternalLink, FileText, GripVertical, Paperclip, Plus, Trash2, X } from 'lucide-react'
import {
  attachmentDisplayName, audioMimeType, externalAttachmentUrl, imageMimeType, localAttachmentId,
  readDatabaseAttachments, videoMimeType, type BlockRecord, type PropertySchema
} from '@topia/core/shared'
import type { DatabaseAttachmentDraft, PropertyRelationships } from '../types.js'
import { EndGridPicker, PropertyPopover } from './PropertyPicker.js'

type AttachmentActions = NonNullable<PropertyRelationships['attachments']>
const control = 'grid size-7 shrink-0 place-items-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35'

export function FilePropertyCell({ row, property, actions, inGrid }: {
  row: BlockRecord
  property: PropertySchema
  actions?: AttachmentActions
  inGrid: boolean
}) {
  const source = row.properties[property.id]
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [insertion, setInsertion] = useState<number>()
  const [link, setLink] = useState('')
  const [preview, setPreview] = useState<{ source: string; label: string; kind: 'image' | 'video' | 'audio' }>()
  const [optimistic, setOptimistic] = useState<{ base: unknown; sources: string[] }>()
  const saving = useRef(false)
  const draggingFile = useRef<number | undefined>(undefined)
  const upload = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const endGrid = useContext(EndGridPicker)
  const popup = useId()
  const list = optimistic && optimistic.base === source ? optimistic.sources : readDatabaseAttachments(source)
  const editable = Boolean(actions) && !row.format.page_locked
  const label = (href: string) => metadata(href)?.name ?? attachmentDisplayName(href)
  const metadata = (href: string) => actions?.metadata?.[href] ??
    actions?.metadata?.['topia-asset://' + localAttachmentId(href)]

  function close(restoreFocus: boolean) {
    setOpen(false)
    setLink('')
    setError('')
    if (endGrid) endGrid(restoreFocus)
    else if (restoreFocus) trigger.current?.focus({ preventScroll: true })
  }

  async function save(items: DatabaseAttachmentDraft[]) {
    if (!actions || !editable || saving.current) return
    saving.current = true
    setPending(true)
    setError('')
    try {
      const next = await actions.save(row.id, property.id, list, items)
      setOptimistic({ base: source, sources: next })
      setLink('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  function addFiles(files: File[]) {
    if (files.length) void save([...list.map(source => ({ source })), ...files.map(file => ({ file }))])
  }

  function move(from: number, to: number) {
    if (from === to) return
    const next = [...list]
    next.splice(to, 0, ...next.splice(from, 1))
    void save(next.map(source => ({ source })))
  }

  function inspect(href: string) {
    if (!actions) return
    const file = metadata(href)
    if (file && localAttachmentId(href)) {
      const kind = imageMimeType(file.name, file.mimeType) ? 'image' :
        videoMimeType(file.name, file.mimeType) ? 'video' : audioMimeType(file.name, file.mimeType) ? 'audio' : undefined
      if (kind) {
        setPreview({ source: href, label: label(href), kind })
        return
      }
    }
    void actions.open(href).then(ok => { if (!ok) setError('Could not open this attachment') })
      .catch(() => setError('Could not open this attachment'))
  }

  function download(href: string) {
    void actions?.download(href).catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
  }

  return <div data-file-property="" data-files-drop-target={editable || undefined}
    className={'min-w-0 rounded ' + (inGrid ? 'px-2 py-1 ' : '') +
      (dropActive ? 'bg-[var(--accent-blue)]/10 outline-1 outline-[var(--accent-blue)]' : '')}
    onPaste={event => {
      const files = Array.from(event.clipboardData.files)
      if (!files.length) return
      event.preventDefault()
      event.stopPropagation()
      if (editable) addFiles(files)
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = editable ? 'copy' : 'none'
      if (!editable) return
      setDropActive(true)
    }}
    onDragLeave={event => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropActive(false)
    }}
    onDrop={event => {
      if (!event.dataTransfer.files.length) return
      event.preventDefault()
      event.stopPropagation()
      setDropActive(false)
      if (editable) addFiles([...event.dataTransfer.files])
    }}>
    <button type="button" data-layer-trigger ref={trigger} tabIndex={inGrid ? -1 : 0}
      aria-label={property.name} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popup : undefined}
      className="flex min-h-7 w-full items-center gap-1.5 overflow-hidden rounded px-1 text-left text-[13px] hover:bg-[var(--bg-hover)]"
      onClick={event => {
        event.stopPropagation()
        if (open) close(true)
        else { setOpen(true); setError('') }
      }}>
      {list.length ? <>
        <Paperclip size={13} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
        <span className="truncate">{label(list[0])}</span>
        {list.length > 1 && <span className="shrink-0 text-[11px] text-[var(--text-muted)]">+{list.length - 1}</span>}
      </> : editable && <span className="flex items-center gap-1 text-[var(--text-muted)]"><Plus size={13} aria-hidden /> Add files</span>}
    </button>
    {editable && <input ref={upload} type="file" hidden multiple aria-label="Choose files"
      onChange={event => {
        const files = Array.from(event.currentTarget.files ?? [])
        event.currentTarget.value = ''
        addFiles(files)
      }} />}
    {error && !open && <p role="alert" className="break-words text-xs text-[var(--accent-red)]">{error}</p>}
    {open && <PropertyPopover kind="files" label={property.name} id={popup} width={350} onClose={close}>
      <div className="space-y-2 p-1.5" aria-busy={pending}>
        {list.map((href, index) => {
          const name = label(href)
          const local = Boolean(localAttachmentId(href))
          const available = local || Boolean(externalAttachmentUrl(href))
          const thumbnail = local && metadata(href)?.mimeType.startsWith('image/')
          return <div key={index} data-file-item={href}
            className={'flex min-h-8 items-center gap-1 rounded ' + (insertion === index ? 'shadow-[0_-2px_var(--accent-blue)]' : '')}
            onDragOver={event => {
              if (draggingFile.current === undefined) return
              event.preventDefault()
              event.stopPropagation()
              setInsertion(index)
            }}
            onDrop={event => {
              if (draggingFile.current === undefined) return
              event.preventDefault()
              event.stopPropagation()
              move(draggingFile.current, index)
              draggingFile.current = undefined
              setInsertion(undefined)
            }}>
            {editable && list.length > 1 && <span draggable={!pending} title="Drag to reorder" aria-hidden
              onDragStart={event => {
                event.stopPropagation()
                draggingFile.current = index
                event.dataTransfer.setData('application/x-topia-attachment', String(index))
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={event => { event.stopPropagation(); draggingFile.current = undefined; setInsertion(undefined) }}
              className="cursor-grab p-1 text-[var(--text-muted)]"><GripVertical size={13} /></span>}
            <button type="button" title={name} aria-label={'Open ' + name} disabled={!available || !actions}
              className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-[var(--bg-hover)]"
              onClick={() => inspect(href)}>
              {thumbnail ? <img src={href} alt="" className="size-6 shrink-0 rounded object-cover" draggable={false} /> :
                <FileText size={15} aria-hidden className="shrink-0 text-[var(--text-muted)]" />}
              <span className="truncate">{name}</span>
            </button>
            {local && actions && <button type="button" className={control} aria-label={'Download ' + name} title="Download original"
              onClick={() => download(href)}><Download size={14} aria-hidden /></button>}
            {editable && list.length > 1 && <div className="flex">
              <button type="button" className={control} aria-label={'Move up: ' + name} disabled={pending || index === 0}
                onClick={() => move(index, index - 1)}><ArrowUp size={13} aria-hidden /></button>
              <button type="button" className={control} aria-label={'Move down: ' + name} disabled={pending || index === list.length - 1}
                onClick={() => move(index, index + 1)}><ArrowDown size={13} aria-hidden /></button>
            </div>}
            {editable && <button type="button" disabled={pending} className={control} title="Remove attachment" aria-label={'Remove ' + name}
              onClick={() => void save(list.filter((_, position) => position !== index).map(source => ({ source })))}>
              <Trash2 size={14} aria-hidden />
            </button>}
          </div>
        })}
        {!list.length && !editable && <p className="p-1 text-[var(--text-secondary)]">No attachments</p>}
        {editable && <>
          <button type="button" className="flex items-center gap-1.5 rounded px-2 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-45"
            disabled={pending} onClick={() => upload.current?.click()}><Plus size={14} aria-hidden /> Upload files</button>
          <form className="flex gap-1.5" onSubmit={event => {
            event.preventDefault()
            event.stopPropagation()
            const href = externalAttachmentUrl(link.trim())
            if (!href) { setError('Enter a valid HTTP or HTTPS link'); return }
            void save([...list.map(source => ({ source })), { source: href }])
          }}>
            <input aria-label="Attachment URL" placeholder="Paste a file link…" value={link}
              onChange={event => setLink(event.target.value)}
              className="selectable-text min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-xs" />
            <button type="submit" disabled={!link.trim() || pending} className="rounded px-2 py-1 hover:bg-[var(--bg-hover)] disabled:opacity-40">Add link</button>
          </form>
        </>}
        {error && <p role="alert" className="break-words text-xs text-[var(--accent-red)]">{error}</p>}
      </div>
    </PropertyPopover>}
    {preview && actions && <AttachmentPreview {...preview} onClose={() => setPreview(undefined)}
      onOpen={() => { void actions.open(preview.source).catch(() => setError('Could not open this attachment')) }}
      onDownload={() => download(preview.source)} />}
  </div>
}

function AttachmentPreview({ source, label, kind, onClose, onOpen, onDownload }: {
  source: string; label: string; kind: 'image' | 'video' | 'audio'; onClose: () => void; onOpen: () => void; onDownload: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => { if (element.open) element.close() }
  }, [])
  return <dialog ref={dialog} data-attachment-preview="" aria-label={label} onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { event.stopPropagation(); if (event.target === event.currentTarget) onClose() }}
    className="topia-dialog fixed inset-0 m-auto w-fit max-w-[calc(100vw-32px)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] backdrop:bg-black/70">
    <div className="min-w-0">
      <header className="flex items-center gap-1 border-b border-[var(--border-subtle)] px-2 py-1">
        <span className="min-w-0 flex-1 truncate px-1 text-sm" title={label}>{label}</span>
        <button type="button" className={control} aria-label="Open original" onClick={onOpen}><ExternalLink size={15} aria-hidden /></button>
        <button type="button" className={control} aria-label="Download original" onClick={onDownload}><Download size={15} aria-hidden /></button>
        <button type="button" className={control} aria-label="Close attachment preview" onClick={onClose} autoFocus><X size={16} aria-hidden /></button>
      </header>
      {kind === 'image' ? <img alt={label} src={source} className="block max-h-[75dvh] max-w-full object-contain" draggable={false} /> :
        kind === 'video' ? <video controls src={source} aria-label={label} className="block max-h-[75dvh] max-w-full" /> :
        <audio controls src={source} aria-label={label} className="m-3 max-w-[calc(100vw-56px)]" />}
    </div>
  </dialog>
}
