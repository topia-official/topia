import { useRef, useState } from 'react'
import { getGalleryPreviewSource, type CollectionViewFormat, type GalleryLayoutEdit, type PropertySchema } from '@topia/core/shared'

interface Props {
  format: CollectionViewFormat
  schema: Record<string, PropertySchema>
  onChange: (edit: GalleryLayoutEdit) => Promise<void>
}

const selectClass = 'h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[13px] focus-visible:outline-[var(--accent-blue)]'

export function GalleryLayoutSettings({ format, schema, onChange }: Props) {
  const writing = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const source = getGalleryPreviewSource(format.cover_source, schema)

  async function change(edit: GalleryLayoutEdit) {
    if (writing.current) return
    writing.current = true
    setBusy(true)
    setError('')
    try { await onChange(edit) }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally {
      writing.current = false
      setBusy(false)
    }
  }

  return <div data-gallery-layout="" aria-busy={busy} className="space-y-3 p-2">
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>Card preview</span>
      <select aria-label="Card preview" value={source} aria-disabled={busy} className={selectClass}
        onChange={event => {
          const source = getGalleryPreviewSource(event.currentTarget.value, schema)
          void change({ kind: 'preview', source })
        }}>
        <option value="page_cover">Page cover</option>
        <option value="page_content">Page content</option>
        <option value="none">None</option>
        {Object.values(schema).filter(property => property.type === 'files').map(property =>
          <option key={property.id} value={'files:' + property.id}>{property.name}</option>)}
      </select>
    </label>
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>Card size</span>
      <select aria-label="Card size" value={format.card_size ?? 'medium'} aria-disabled={busy} className={selectClass}
        onChange={event => {
          const size = event.currentTarget.value
          if (size === 'small' || size === 'medium' || size === 'large') void change({ kind: 'size', size })
        }}>
        <option value="small">Small</option>
        <option value="medium">Medium</option>
        <option value="large">Large</option>
      </select>
    </label>
    {source !== 'none' && <label className="flex items-center justify-between gap-2 text-[13px]">
      Fit image
      <input type="checkbox" aria-label="Fit image" checked={Boolean(format.fit_image)} aria-disabled={busy}
        className="size-3.5 accent-[var(--accent-blue)]"
        onChange={event => void change({ kind: 'fit', fit: event.currentTarget.checked })} />
    </label>}
    {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}
