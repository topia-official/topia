import { PageIcon } from '@topia/core/page-icon'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { PropertyRelationships, UpdateFormulaProperty } from '../types.js'
import { ArrowUpRight, FileText, Plus } from 'lucide-react'
import {
  externalAttachmentUrl, getGalleryPreviewSource, imageMimeType, localAttachmentId, readDatabaseAttachments, videoMimeType,
  type CardPreviewSource,
  requestsNewTab, richTextToPlainText,
  type BlockRecord,
  type DatabaseAttachmentInfo,
  type CollectionViewRecord,
  type GalleryContentPreview,
  type PropertySchema
} from '@topia/core/shared'
import { PropertyCell } from '../components/PropertyCell.js'
import { SubItemCardList } from '../components/SubItemControls.js'
import { useCardAttachmentDrop } from './use-card-attachment-drop.js'
import type { SubItemCardRow } from './sub-item-layout.js'

const DRAG_TYPE = 'application/x-topia-gallery-card'
const sizeClasses = {
  small: { grid: 'grid-cols-[repeat(auto-fill,minmax(min(100%,164px),1fr))]', preview: 'h-[86px]' },
  medium: { grid: 'grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))]', preview: 'h-[110px]' },
  large: { grid: 'grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))]', preview: 'h-[164px]' }
}

type Placement = { id: string; side: 'before' | 'after' }

interface GalleryViewProps {
  view: CollectionViewRecord
  rows: BlockRecord[]
  cardSubItems?: ReadonlyMap<string, readonly SubItemCardRow[]>
  properties: PropertySchema[]
  schema: Record<string, PropertySchema>
  relatedRowsById?: Record<string, BlockRecord>
  relationships?: PropertyRelationships
  onUpdateFormula?: UpdateFormulaProperty
  showTitle: boolean
  loadContentPreviews: (viewId: string, rowIds: string[]) => Promise<Record<string, GalleryContentPreview>>
  onMoveCard: (rowId: string, targetId: string, side: Placement['side']) => Promise<void>
  onUpdateCell: (rowId: string, propId: string, value: unknown) => void
  onCreateRow: () => void
  onOpenRow: (rowId: string, newTab?: boolean) => void
}

function attachmentPreview(row: BlockRecord, propertyId: string, metadata?: Record<string, DatabaseAttachmentInfo>): GalleryContentPreview | undefined {
  for (const source of readDatabaseAttachments(row.properties[propertyId])) {
    const id = localAttachmentId(source)
    const href = id ? 'topia-asset://' + id : externalAttachmentUrl(source)
    if (!href) continue
    const file = metadata?.[href]
    if (imageMimeType(file?.name ?? href, file?.mimeType)) return { kind: 'image', source: href }
    if (videoMimeType(file?.name ?? href, file?.mimeType)) return { kind: 'video', source: href }
  }
}

function CardPreview({ row, source, contentPreview, height, fit, onOpen }: {
  row: BlockRecord
  source: Exclude<CardPreviewSource, 'none'>
  contentPreview?: GalleryContentPreview
  height: string
  fit: boolean
  onOpen?: (newTab?: boolean) => void
}) {
  const cover = source === 'page_cover' ? row.format.page_cover : undefined
  const gradient = cover?.startsWith('linear-gradient')
  const mediaClass = 'block size-full ' + (fit ? 'object-contain' : 'object-cover')
  const text = contentPreview?.kind === 'text' ? contentPreview.text : undefined
  const image = cover && !gradient ? cover : contentPreview?.kind === 'image' ? contentPreview.source : undefined
  const content = image
    ? <img src={image} alt="" loading="lazy" draggable={false} className={mediaClass} />
    : contentPreview?.kind === 'video'
      ? <video src={contentPreview.source} aria-hidden muted playsInline preload="metadata" className={mediaClass} />
      : text
        ? <span className="min-w-0 self-start px-3 py-2.5 text-left text-[13px] leading-relaxed text-[var(--text-secondary)]">
            <span className="line-clamp-3 whitespace-pre-line [overflow-wrap:anywhere]">{text}</span>
          </span>
        : <span aria-hidden className="text-[26px] opacity-55">{<PageIcon value={row.format.page_icon} fallback={<FileText size={24} />} />}</span>
  const previewClass = 'flex w-full shrink-0 items-center justify-center overflow-hidden bg-[var(--bg-sidebar)] ' + height
  const style = gradient ? { background: cover } : undefined
  return onOpen ?
    <button type="button" data-gallery-preview={source} data-gallery-open="" aria-label={'Open ' + (richTextToPlainText(row.properties.title) || 'Untitled')}
      style={style} className={previewClass + ' cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--accent-blue)]'}
      onClick={event => { event.stopPropagation(); onOpen(requestsNewTab(event)) }}>{content}</button> :
    <div data-gallery-preview={source} style={style} className={previewClass}>{content}</div>
}

export function GalleryView({
  view, rows, cardSubItems, properties, schema, relatedRowsById, relationships, showTitle, loadContentPreviews,
  onMoveCard, onUpdateCell, onUpdateFormula, onCreateRow, onOpenRow
}: GalleryViewProps) {
  const grid = useRef<HTMLDivElement>(null)
  const sourceId = useRef<string | null>(null)
  const moving = useRef(false)
  const [dragging, setDragging] = useState<string | null>(null)
  const [drop, setDrop] = useState<Placement>()
  const [previews, setPreviews] = useState<Record<string, GalleryContentPreview>>({})
  const [previewError, setPreviewError] = useState(false)
  const source = getGalleryPreviewSource(view.format.cover_source, schema)
  const previewField = source.startsWith('files:') ? schema[source.slice(6)] : undefined
  const dropField = previewField ?? properties.find(property => property.type === 'files') ??
    Object.values(schema).find(property => property.type === 'files')
  const attachmentDrop = useCardAttachmentDrop(dropField, relationships?.attachments)
  const size = view.format.card_size ?? 'medium'
  const layout = sizeClasses[size] ?? sizeClasses.medium
  const canReorder = !view.query.sorts?.length

  useEffect(() => {
    if (source !== 'page_content') return
    let current = true
    void loadContentPreviews(view.id, rows.map(row => row.id)).then(next => {
      if (current) {
        setPreviews(next)
        setPreviewError(false)
      }
    }).catch(() => {
      if (current) {
        setPreviews({})
        setPreviewError(true)
      }
    })
    return () => { current = false }
  }, [source, view.id, rows, loadContentPreviews])

  function endDrag() {
    sourceId.current = null
    setDragging(null)
    setDrop(undefined)
  }

  function placement(event: DragEvent<HTMLDivElement>, id: string): Placement | undefined {
    if (!canReorder || !sourceId.current || sourceId.current === id || !event.dataTransfer.types.includes(DRAG_TYPE)) return
    const rect = event.currentTarget.getBoundingClientRect()
    const edge = Math.min(20, rect.height / 4)
    const side = event.clientY < rect.top + edge ? 'before' :
      event.clientY > rect.bottom - edge ? 'after' :
      event.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
    return { id, side }
  }

  async function move(rowId: string, target: Placement, focus: boolean) {
    if (moving.current) return
    moving.current = true
    try {
      await onMoveCard(rowId, target.id, target.side)
      if (focus) requestAnimationFrame(() => {
        const open = grid.current?.querySelector<HTMLButtonElement>(`[data-gallery-card="${CSS.escape(rowId)}"] [data-gallery-open]`)
        if (open && (document.activeElement === document.body || document.activeElement === open)) open.focus()
      })
    } finally {
      moving.current = false
    }
  }

  return <div ref={grid} data-gallery-view="" data-card-size={size}
    className={'grid gap-3 border-t border-[var(--border-subtle)] p-3 ' + layout.grid}>
    {attachmentDrop.error && <p role="alert" className="col-span-full text-xs text-[var(--accent-red)]">{attachmentDrop.error}</p>}
    {previewError && source === 'page_content' && <p role="status" className="col-span-full text-xs text-[var(--text-muted)]">Page previews could not be loaded.</p>}
    {rows.map((row, index) => {
      const subItems = cardSubItems?.get(row.id)
      const title = richTextToPlainText(row.properties.title)
      const open = (newTab?: boolean) => onOpenRow(row.id, newTab)
      const preview = previewField ? attachmentPreview(row, previewField.id, relationships?.attachments?.metadata) :
        source === 'page_content' ? previews[row.id] : undefined
      return <div key={row.id} data-page-find-region="" data-gallery-card={row.id} data-record-navigation-id={row.id}
        data-gallery-drop={drop?.id === row.id ? drop.side : undefined}
        data-gallery-dragging={dragging === row.id || undefined}
        data-card-attachment-drop={attachmentDrop.active === row.id || undefined}
        draggable={canReorder}
        onDragStart={event => {
          if (!canReorder || moving.current || event.target instanceof HTMLElement &&
              event.target.closest('input,textarea,select,[contenteditable="true"]')) {
            event.preventDefault()
            return
          }
          event.stopPropagation()
          event.dataTransfer.setData(DRAG_TYPE, row.id)
          event.dataTransfer.effectAllowed = 'move'
          sourceId.current = row.id
          setDragging(row.id)
        }}
        onDragEnd={endDrag}
        onDragOver={event => {
          if (attachmentDrop.over(event, row)) return
          const target = placement(event, row.id)
          if (!target) return
          event.preventDefault()
          event.dataTransfer.dropEffect = 'move'
          setDrop(previous => previous?.id === target.id && previous.side === target.side ? previous : target)
        }}
        onDragLeave={event => {
          attachmentDrop.leave(event, row.id)
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            setDrop(previous => previous?.id === row.id ? undefined : previous)
          }
        }}
        onDrop={event => {
          if (attachmentDrop.drop(event, row)) return
          const target = placement(event, row.id)
          const id = sourceId.current
          if (!target || !id) return
          event.preventDefault()
          event.stopPropagation()
          endDrag()
          void move(id, target, false)
        }}
        onKeyDown={event => {
          if (!canReorder || !event.altKey || event.shiftKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing ||
              !(event.target instanceof HTMLElement) || !event.target.matches('[data-gallery-open]')) return
          const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
          if (!direction) return
          event.preventDefault()
          event.stopPropagation()
          const target = rows[index + direction]
          if (target) void move(row.id, { id: target.id, side: direction < 0 ? 'before' : 'after' }, true)
        }}
        onClick={event => open(requestsNewTab(event))}
        className="relative flex cursor-pointer flex-col rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] shadow-xs hover:shadow-md data-[gallery-dragging=true]:opacity-60 data-[card-attachment-drop=true]:outline-2 data-[card-attachment-drop=true]:outline-[var(--accent-blue)]">
        {drop?.id === row.id && <span aria-hidden className={`pointer-events-none absolute inset-y-0 z-10 w-0.5 rounded bg-[var(--accent-blue)] ${drop.side === 'before' ? '-left-[7px]' : '-right-[7px]'}`} />}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
          {source !== 'none' && <CardPreview row={row} source={source} contentPreview={preview} height={layout.preview}
            fit={Boolean(view.format.fit_image)} onOpen={showTitle ? undefined : open} />}
          {(showTitle || properties.length > 0 || source === 'none' || Boolean(subItems?.length)) && <div className={'flex flex-1 flex-col gap-2 p-3 ' +
            (source !== 'none' ? 'border-t border-[var(--border-subtle)]' : '')}>
            {showTitle && <button type="button" data-gallery-title="" data-gallery-open=""
              onClick={event => { event.stopPropagation(); open(requestsNewTab(event)) }}
              className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded text-left text-[13.5px] font-semibold text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)]">
              <span aria-hidden className="shrink-0">{<PageIcon value={row.format.page_icon} fallback={<FileText size={13} className="text-[var(--text-muted)]" />} />}</span>
              <span className="truncate">{title || <span data-page-find-ignore="">Untitled</span>}</span>
            </button>}
            {!showTitle && source === 'none' && <button type="button" data-gallery-open="" aria-label={'Open ' + (title || 'Untitled')}
              onClick={event => { event.stopPropagation(); open(requestsNewTab(event)) }}
              className="grid size-6 place-items-center self-end rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
              <ArrowUpRight size={14} aria-hidden />
            </button>}
            {properties.length > 0 && <div onClick={event => event.stopPropagation()} className="space-y-1 text-xs">
              {properties.map(prop => <div key={prop.id} data-card-property={prop.id}>
                <PropertyCell row={row} property={prop} schema={schema} relatedRowsById={relatedRowsById} relationships={relationships}
                  onUpdateFormula={onUpdateFormula && ((expression, expected) => onUpdateFormula(prop.id, expression, expected))}
                  compact onChange={value => onUpdateCell(row.id, prop.id, value)} onOpenRelatedRow={onOpenRow} />
              </div>)}
            </div>}
            {subItems && <SubItemCardList rows={subItems} onOpen={onOpenRow} />}
          </div>}
        </div>
      </div>
    })}
    <button type="button" onClick={onCreateRow}
      className={'flex flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-strong)] text-[13px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] ' +
        (source === 'none' ? 'min-h-12' : layout.preview)}>
      <Plus size={18} aria-hidden />
      <span>New page</span>
    </button>
  </div>
}
