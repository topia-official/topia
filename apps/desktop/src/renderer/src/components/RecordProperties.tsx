import { useEffect, useState } from 'react'
import { ChevronRight, FileText } from 'lucide-react'
import { canApplyTemplateToRecord, getRecordPropertyLayout, getRowPropertyRawValue, richTextToPlainText,
  type BlockRecord, type BlockSubtree, type CollectionRecord, type DatabaseBundle, type PropertyType } from '@topia/core/shared'
import { PropertyCell } from '@topia/database'
import { RecordPropertyLayoutMenu, type RecordPropertyItem } from './RecordPropertyLayoutMenu'
import { PinnedRecordProperties } from './PinnedRecordProperties'
import { desktopAttachments } from './database-attachments'

export function useRecordBundle(row: BlockRecord | null | undefined, refreshSignal: number) {
  const collectionId = row?.parent_table === 'collection' ? row.parent_id : undefined
  const [bundle, setBundle] = useState<DatabaseBundle | null>(null)
  useEffect(() => {
    if (!collectionId) return
    let active = true
    void window.topia.getDatabaseBundle(collectionId).then((result) => {
      if (active) setBundle(result ?? null)
    })
    return () => { active = false }
  }, [collectionId, refreshSignal])
  return bundle && bundle.collection.id === collectionId ? bundle : null
}

interface RecordPropertiesProps {
  row: BlockRecord
  bundle: DatabaseBundle | null
  onOpenRelatedRow: (id: string, newTab?: boolean) => void
}

export function RecordProperties({ row, bundle, onOpenRelatedRow }: RecordPropertiesProps) {
  const [showHidden, setShowHidden] = useState(false)
  const [appliedLayout, setAppliedLayout] = useState<CollectionRecord>()
  if (!bundle) return null
  const { collection, relatedRowsById } = bundle
  const format = appliedLayout?.id === collection.id && appliedLayout.version > collection.version
    ? appliedLayout.format : collection.format
  const items = getRecordPropertyLayout({ schema: collection.schema, format })
    .map(item => ({ ...item, property: collection.schema[item.propertyId] }))
  if (!items.length) return null
  // Render option labels and stored row values from the same database snapshot.
  const record = bundle.rows.find(item => item.id === row.id) ?? row
  const visible: RecordPropertyItem[] = []
  const hidden: RecordPropertyItem[] = []
  const pinned: RecordPropertyItem[] = []
  for (const item of items) {
    if (item.pinned) {
      pinned.push(item)
      continue
    }
    const shown = item.visibility === 'always' || (item.visibility === 'when_filled' && hasPropertyValue(item.property.type,
      getRowPropertyRawValue(record, item.propertyId, collection.schema, relatedRowsById, undefined, bundle.relatedCollectionsById)))
    if (shown) visible.push(item)
    else hidden.push(item)
  }
  const displayed = [...visible, ...(hidden.length ? [null, ...(showHidden ? hidden : [])] : [])]
  const renderCell = (item: RecordPropertyItem) => <PropertyCell
    row={record}
    property={item.property}
    schema={collection.schema}
    relatedRowsById={relatedRowsById}
    relationships={{
      collections: bundle.relatedCollectionsById ?? {},
      attachments: { ...desktopAttachments, metadata: bundle.attachmentsBySource },
      setLink: window.topia.setDatabaseRelationLink,
      updateRollup: (propertyId, configuration, expected) => window.topia.updateDatabaseRollup(collection.id, propertyId, configuration, expected),
      runButton: async (rowId, propertyId, expected, confirmed) => {
        const opened = await window.topia.runDatabaseButton(collection.id, rowId, propertyId, expected, confirmed)
        if (opened) onOpenRelatedRow(opened)
      }
    }}
    onOpenRelatedRow={onOpenRelatedRow}
    onUpdateFormula={(expression, expected) => window.topia.updateDatabaseFormula(collection.id, item.propertyId, expression, expected)}
    onCreateAndSelectOption={name =>
      window.topia.createAndSelectDatabaseOption(collection.id, item.propertyId, row.id, name)
    }
    onEditOption={(optionId, edit) =>
      window.topia.updateDatabaseOption(collection.id, item.propertyId, optionId, edit)
    }
    onChange={value => { void window.topia.updateDatabaseRowProperty(row.id, item.propertyId, value) }}
  />
  return (
    <fieldset
      aria-label="Record properties"
      disabled={Boolean(row.format.page_locked)}
      className="relative mt-5 mb-6 min-w-0 space-y-2 border-y border-[var(--border-subtle)] py-3 text-[13px]"
    >
      <RecordPropertyLayoutMenu items={items} onChange={async edit => {
        setAppliedLayout(await window.topia.updateRecordPropertyLayout(collection.id, edit))
      }} />
      {pinned.length > 0 && <PinnedRecordProperties>
        {pinned.map(item => <div key={item.propertyId} data-record-property={item.propertyId}
          className="w-40 min-w-0 space-y-1 rounded-md border border-[var(--border-subtle)] px-2 py-1.5">
          <div title={item.property.name} className="truncate text-[12px] text-[var(--text-muted)]">{item.property.name}</div>
          {renderCell(item)}
        </div>)}
      </PinnedRecordProperties>}
      {displayed.map(item => {
        if (!item) return <button key="hidden-properties" type="button" data-hidden-record-properties aria-expanded={showHidden}
          onClick={() => setShowHidden(current => !current)}
          className="flex items-center gap-1.5 rounded px-1 py-1 text-[12.5px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]">
          <ChevronRight size={13} aria-hidden className={showHidden ? 'rotate-90' : ''} />
          {showHidden ? 'Hide additional properties' : `Show ${hidden.length} hidden ${hidden.length === 1 ? 'property' : 'properties'}`}
        </button>
        const { property, propertyId } = item
        return <div key={'property:' + propertyId} data-record-property={propertyId}
          className="grid grid-cols-[130px_minmax(0,1fr)] items-center gap-2 @max-[460px]/record-peek:grid-cols-[96px_minmax(0,1fr)] @max-[360px]/record-peek:grid-cols-1 @max-[360px]/record-peek:gap-1">
          <span className="truncate text-[12.5px] text-[var(--text-muted)]">{property.name}</span>
          {renderCell(item)}
        </div>
      })}
    </fieldset>
  )
}

function hasPropertyValue(type: PropertyType, value: unknown): boolean {
  if (value == null) return false
  if (typeof value === 'string') return Boolean(value.trim())
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.length > 0
  if (type === 'date') return typeof value === 'object' && 'start' in value &&
    typeof value.start === 'string' && Boolean(value.start.trim())
  return true
}

export function RecordTemplatePicker({ subtree, bundle }: { subtree: BlockSubtree; bundle: DatabaseBundle | null }) {
  const row = subtree.root
  if (!bundle?.templates.length || bundle.collection.template_pages.includes(row.id) ||
      !canApplyTemplateToRecord(row, id => subtree.blocks[id])) return null
  return <RecordTemplateChoices key={row.id} rowId={row.id} templates={bundle.templates} />
}

function RecordTemplateChoices({ rowId, templates }: { rowId: string; templates: BlockRecord[] }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function apply(templateId: string) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await window.topia.applyDatabaseTemplateToRow(rowId, templateId)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setPending(false)
    }
  }

  return <section data-record-templates="" aria-label="Record templates" aria-busy={Boolean(pending)}
    className="my-4 max-h-48 overflow-y-auto rounded-lg border border-[var(--border-subtle)] p-2 text-[13px]">
    <h2 className="px-2 py-1 font-medium text-[var(--text-secondary)]">Start with a template</h2>
    {templates.map(template => {
      const name = richTextToPlainText(template.properties.title) || 'Untitled template'
      return <button key={template.id} type="button" aria-label={'Apply ' + name} disabled={Boolean(pending)}
        onClick={() => void apply(template.id)}
        className="flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-[var(--bg-hover)] disabled:opacity-50">
        <FileText size={14} aria-hidden className="shrink-0 text-[var(--text-muted)]" />
        <span className="truncate">{name}</span>
      </button>
    })}
    {error && <p role="alert" className="px-2 py-1 text-[var(--accent-red)]">{error}</p>}
  </section>
}
