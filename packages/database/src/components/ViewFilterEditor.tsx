import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { BlockRecord, FilterGroup, PropertySchema } from '@topia/core/shared'
import { PropertyPopover } from './PropertyPicker.js'
import { defaultFilterCondition, FilterRuleEditor, isCompleteFilterCondition } from './FilterRuleEditor.js'
import { editRuleAtPath, findPropertyRule, groupDraft, newRule, projectFilter, ruleAtPath, type GroupDraft } from './filter-draft.js'

interface Props {
  filter: FilterGroup | null
  properties: PropertySchema[]
  relatedRowsById?: Record<string, BlockRecord>
  initialPath?: number[]
  anchorElement?: HTMLButtonElement
  initialPropertyId?: string
  onPreview: (filter: FilterGroup | null) => void
  onApply: (filter: FilterGroup | null, expected: FilterGroup | null) => Promise<void>
  onReload?: () => Promise<FilterGroup | null>
  onClose: (restoreFocus: boolean, useAnchor?: boolean) => void
}

const button = 'rounded px-2 py-1 text-sm hover:bg-[var(--bg-hover)] focus-visible:outline-auto disabled:opacity-40'

interface GroupProps extends Pick<Props, 'properties' | 'relatedRowsById'> {
  group: GroupDraft
  onChange: (group: GroupDraft) => void
  requestFocus: (id: string) => void
  onRemove?: () => void
  depth?: number
}

function GroupEditor({ group, properties, relatedRowsById, onChange, requestFocus, onRemove, depth = 0 }: GroupProps) {
  function replace(index: number, child: GroupDraft['children'][number]) {
    const children = group.children.slice()
    children[index] = child
    onChange({ ...group, children })
  }
  function add(child: GroupDraft['children'][number]) {
    requestFocus(child.id)
    onChange({ ...group, children: [...group.children, child] })
  }
  function remove(index: number) {
    requestFocus(group.id)
    onChange({ ...group, children: group.children.filter((_, i) => i !== index) })
  }

  return <fieldset data-filter-group="" data-draft-id={group.id} aria-label={depth ? 'Nested filter group' : 'Filter group'}
    className={'min-w-0 space-y-2 ' + (depth ? 'rounded border border-[var(--border-strong)] ' : '') + (depth <= 2 ? 'p-2' : 'py-2')}>
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-[var(--text-secondary)]">Match
        <select aria-label="Group operator" className={button} value={group.operator}
          onChange={e => onChange({ ...group, operator: e.target.value as FilterGroup['operator'] })}>
          <option value="and">All (AND)</option><option value="or">Any (OR)</option>
        </select>
      </label>
      {onRemove && <button type="button" className={button + ' ml-auto'} onClick={onRemove}>Remove group</button>}
    </div>
    {group.children.map((child, index) => child.kind === 'group'
      ? <GroupEditor key={child.id} group={child} depth={depth + 1} properties={properties} relatedRowsById={relatedRowsById}
          requestFocus={requestFocus} onChange={next => replace(index, next)} onRemove={() => remove(index)} />
      : <div key={child.id} data-filter-rule="" data-draft-id={child.id} className="flex min-w-0 flex-wrap items-start gap-1">
          <div className="flex min-w-0 flex-1 basis-56 flex-wrap items-center gap-1">
            <FilterRuleEditor condition={child.condition} properties={properties} relatedRowsById={relatedRowsById}
              onChange={condition => replace(index, { ...child, condition })} />
          </div>
          <button type="button" aria-label="Remove rule" title="Remove rule" className={button} onClick={() => remove(index)}>×</button>
        </div>)}
    <div className="flex flex-wrap gap-1 text-[var(--text-secondary)]">
      <button type="button" className={button} disabled={!properties.length}
        onClick={() => properties[0] && add(newRule(defaultFilterCondition(properties[0])))}>Add rule</button>
      <button type="button" className={button} onClick={() => add(groupDraft())}>Add group</button>
    </div>
  </fieldset>
}

export function ViewFilterEditor({ filter, properties, relatedRowsById, initialPropertyId, initialPath, anchorElement, onPreview, onApply, onReload, onClose }: Props) {
  const id = useId()
  const [expected, setExpected] = useState(filter)
  const [draft, setDraft] = useState(() => {
    const root = groupDraft(filter)
    const seed = properties.find(p => p.id === initialPropertyId)
    if (seed && !findPropertyRule(root, seed.id)) root.children.push(newRule(defaultFilterCondition(seed)))
    return root
  })
  const panel = useRef<HTMLDivElement>(null)
  const [initialFocus] = useState(() => (initialPath && ruleAtPath(draft, initialPath)?.id)
    || (initialPropertyId && findPropertyRule(draft, initialPropertyId)?.id) || draft.id)
  const [expanded, setExpanded] = useState(!initialPath)
  const quickRule = !expanded && initialPath ? ruleAtPath(draft, initialPath) : undefined
  const focusRequest = useRef<string | undefined>(initialFocus)
  const busy = useRef(false)
  const mounted = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const projection = useMemo(() => projectFilter(draft, rule => isCompleteFilterCondition(rule, properties)), [draft, properties])
  const lastPreview = useRef<string | undefined>(undefined)

  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useLayoutEffect(() => {
    const signature = JSON.stringify(projection.filter)
    if (lastPreview.current !== signature) {
      lastPreview.current = signature
      onPreview(projection.filter)
    }
  }, [projection, onPreview])
  useLayoutEffect(() => {
    if (!focusRequest.current || pending) return
    const target = panel.current?.querySelector<HTMLElement>('[data-draft-id="' + focusRequest.current + '"]')
    const operand = initialPath && focusRequest.current === initialFocus
      ? target?.querySelector<HTMLElement>('[aria-label="Filter value"]:not(:disabled)')
        ?? target?.querySelector<HTMLElement>('[aria-label="Filter operator"]:not(:disabled)')
      : undefined
    const field = operand ?? target?.querySelector<HTMLElement>('select:not(:disabled),input:not(:disabled),button:not(:disabled)')
    field?.focus()
    focusRequest.current = undefined
  }, [draft, pending, initialFocus, initialPath, expanded])

  async function submit(reload = false) {
    if (busy.current || (!reload && !projection.complete)) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      if (reload && onReload) {
        const saved = await onReload()
        if (mounted.current) {
          const next = groupDraft(saved)
          focusRequest.current = next.id
          setExpanded(true)
          setExpected(saved)
          setDraft(next)
        }
      } else {
        await onApply(projection.filter, expected)
        if (mounted.current) onClose(true, !initialPath || ruleAtPath(draft, initialPath)?.id === initialFocus)
      }
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  return <PropertyPopover id={id} anchorElement={anchorElement} width={quickRule ? 344 : undefined} kind="filter" label="View filter" onClose={restore => { if (!busy.current) onClose(restore) }}>
    <div ref={panel} onKeyDown={event => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        void submit()
      }
    }}>
      <fieldset disabled={pending} aria-busy={pending} aria-label="View filter settings" className="min-w-0">
        {quickRule && initialPath ? (
          <div className="space-y-2 px-2 pb-2 pt-1">
            <div data-filter-rule="" data-draft-id={quickRule.id} className="flex flex-wrap items-center gap-1">
              <FilterRuleEditor condition={quickRule.condition} properties={properties} relatedRowsById={relatedRowsById}
                onChange={condition => setDraft(editRuleAtPath(draft, initialPath, condition))} />
            </div>
            <button type="button" className={button + ' text-[var(--text-secondary)]'} onClick={() => {
              focusRequest.current = quickRule.id
              setExpanded(true)
            }}>Edit all filters</button>
          </div>
        ) : (
          <GroupEditor group={draft} properties={properties} relatedRowsById={relatedRowsById} onChange={setDraft}
            requestFocus={target => { focusRequest.current = target }} />
        )}
        {error && <div className="px-2 py-1"><p role="alert" className="break-words">{error}</p>
          {onReload && <button type="button" className={button} onClick={() => void submit(true)}>Reload filter</button>}
        </div>}
        <div className="sticky bottom-0 flex flex-wrap items-center gap-1 border-t border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2">
          <button type="button" className={button + ' mr-auto'} onClick={() => {
            if (quickRule && initialPath) {
              focusRequest.current = draft.id
              setExpanded(true)
              setDraft(editRuleAtPath(draft, initialPath, null))
            } else {
              const next = groupDraft()
              focusRequest.current = next.id
              setDraft(next)
            }
          }}>{quickRule ? 'Remove filter' : 'Clear'}</button>
          <button type="button" className={button} onClick={() => onClose(true)}>Cancel</button>
          <button type="button" className={button} disabled={!projection.complete} onClick={() => void submit()}>Apply</button>
        </div>
      </fieldset>
    </div>
  </PropertyPopover>
}
