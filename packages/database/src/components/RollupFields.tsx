import { useRef, useState } from 'react'
import {
  canRollupTarget, getRollupAggregationOptions,
  type CollectionRecord, type PropertySchema, type RollupConfiguration
} from '@topia/core/shared'

type Schema = Record<string, PropertySchema>
type Collections = Record<string, CollectionRecord>

interface RollupFieldChoices {
  relations: { property: PropertySchema; target: CollectionRecord; fields: PropertySchema[] }[]
  fields: PropertySchema[]
  options: readonly { id: string; label: string }[]
  configuration?: RollupConfiguration
}

export function getRollupFieldChoices(schema: Schema, collections: Collections, value?: RollupConfiguration): RollupFieldChoices {
  const relations = Object.values(schema).flatMap(property => {
    const target = property.type === 'relation' && property.relation ? collections[property.relation.collection_id] : undefined
    if (!target?.alive) return []
    const fields = Object.values(target.schema).filter(field => canRollupTarget(field.type))
    return fields.length ? [{ property, target, fields }] : []
  })
  const relation = relations.find(item => item.property.id === value?.relation_property_id) ?? relations[0]
  const fields = relation?.fields ?? []
  const field = fields.find(item => item.id === value?.target_property_id) ?? fields.find(item => item.type === 'title') ?? fields[0]
  const options = field ? getRollupAggregationOptions(field.type) : []
  const previous = value?.aggregation === 'count_unique' ? 'count_unique_values' : value?.aggregation
  const aggregation = options.some(option => option.id === previous) && previous ? previous : 'count_all'
  const configuration = relation && field ? {
    relation_property_id: relation.property.id, target_property_id: field.id, aggregation
  } : undefined
  return { relations, fields, options, configuration }
}

const fieldClass = 'h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-[13px] text-[var(--text-primary)]'

export function RollupFields({ choices, onChange }: {
  choices: RollupFieldChoices
  onChange: (configuration: RollupConfiguration) => void
}) {
  const { relations, fields, options, configuration } = choices
  if (!configuration) return <p role="status" className="px-1 py-1 text-xs text-[var(--text-secondary)]">Add a relation to a database with available properties first.</p>

  return <div className="space-y-2">
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>Relation</span>
      <select aria-label="Rollup relation" data-layer-initial-focus="" value={configuration.relation_property_id} className={fieldClass}
        onChange={event => onChange({ ...configuration, relation_property_id: event.currentTarget.value, target_property_id: '' })}>
        {relations.map(({ property, target }) => <option key={property.id} value={property.id}>{property.name} · {target.name}</option>)}
      </select>
    </label>
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>Target property</span>
      <select aria-label="Rollup target property" value={configuration.target_property_id} className={fieldClass}
        onChange={event => onChange({ ...configuration, target_property_id: event.currentTarget.value })}>
        {fields.map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
      </select>
    </label>
    <label className="block space-y-1 text-xs text-[var(--text-secondary)]">
      <span>Calculation</span>
      <select aria-label="Rollup calculation" value={configuration.aggregation} className={fieldClass}
        onChange={event => onChange({ ...configuration, aggregation: event.currentTarget.value })}>
        {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  </div>
}

export function RollupEditor({ schema, collections, configuration, onSave, onClose }: {
  schema: Schema
  collections: Collections
  configuration?: RollupConfiguration
  onSave: (next: RollupConfiguration, expected?: RollupConfiguration) => Promise<void>
  onClose: () => void
}) {
  const [expected] = useState(configuration)
  const [draft, setDraft] = useState(configuration)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const choices = getRollupFieldChoices(schema, collections, draft)

  async function save() {
    if (!choices.configuration || active.current) return
    active.current = true
    setSaving(true)
    setError('')
    try {
      await onSave(choices.configuration, expected)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      active.current = false
      setSaving(false)
    }
  }

  return <form aria-busy={saving} className="space-y-2 p-2" onSubmit={event => { event.preventDefault(); void save() }}>
    <RollupFields choices={choices} onChange={next => {
      if (!active.current) { setDraft(next); setError('') }
    }} />
    {error && <p role="alert" className="text-xs text-[var(--accent-red)]">{error}</p>}
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onClose} className="rounded px-2 py-1 text-xs hover:bg-[var(--bg-hover)]">Cancel</button>
      <button type="submit" disabled={!choices.configuration} aria-disabled={saving || !choices.configuration}
        className="rounded bg-[var(--accent-blue)] px-2.5 py-1 text-xs font-medium text-white aria-disabled:opacity-45">Save rollup</button>
    </div>
  </form>
}
