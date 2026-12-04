import { richTextToPlainText, type BlockRecord, type SimpleTableColor } from './block.js'

export type PropertyType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multi_select'
  | 'status'
  | 'date'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone_number'
  | 'files'
  | 'relation'
  | 'rollup'
  | 'formula'
  | 'button'
  | 'unique_id'
  | 'created_time'
  | 'last_edited_time'

export interface DatabaseCellChange {
  rowId: string
  propertyId: string
  value: unknown
  expected?: unknown
}

export interface DatabasePropertyPlacement {
  viewId: string
  anchorId: string
  side: 'before' | 'after'
}

export interface DatabaseCellUpdateOptions {
  createMissingSelectOptions?: boolean
}

export interface DatabaseRowMovePreview {
  recordCount: number
  unmatchedProperties: string[]
  detachedLinks: number
  token: string
}

export type DatabaseOptionEdit =
  | { action: 'update'; value?: string; color?: string }
  | { action: 'delete' }
  | { action: 'move'; targetId: string; side: 'before' | 'after' }

export interface SelectOption {
  id: string
  value: string
  color: string
}

export interface StatusGroup {
  id: string
  name: 'To-do' | 'In progress' | 'Complete' | string
  color: string
  optionIds: string[]
}

export interface RollupConfiguration {
  relation_property_id: string
  target_property_id: string
  aggregation: string
}

export type DatabaseButtonAssignment =
  | { propertyId: string; mode: 'value'; value: unknown }
  | { propertyId: string; mode: 'today' }

export type DatabaseButtonAction =
  | { type: 'edit'; values: DatabaseButtonAssignment[] }
  | { type: 'create'; collectionId: string; values: DatabaseButtonAssignment[]; open?: boolean }

export interface DatabaseButtonConfig {
  label: string
  confirmation?: string
  actions: DatabaseButtonAction[]
}

export interface PropertySchema {
  id: string
  name: string
  type: PropertyType
  icon?: string
  options?: SelectOption[]
  groups?: StatusGroup[]
  number_format?: string
  number_precision?: number
  number_display?: { type: 'ring'; color: string; maxValue: number; showValue: boolean }
  relation?: {
    collection_id: string
    synced_property_id?: string
    dual_property?: boolean
    sub_item_role?: 'parent' | 'children'
    dependency_role?: 'predecessor' | 'successor'
  }
  rollup?: RollupConfiguration
  formula?: {
    expression: string
  }
  button?: DatabaseButtonConfig
  unique_id?: {
    prefix?: string
  }
}

export function canWriteWithDatabaseButton(property: PropertySchema): boolean {
  return ['title', 'text', 'number', 'select', 'multi_select', 'status', 'date', 'checkbox', 'url', 'email', 'phone_number']
    .includes(property.type)
}

export function canDuplicateDatabaseProperty(property: PropertySchema): boolean {
  return property.id !== 'title' && !property.relation?.sub_item_role && !property.relation?.dependency_role &&
    !['title', 'unique_id', 'button'].includes(property.type)
}

export interface LinkedDatabaseSource {
  collectionId: string
  blockId: string
  name: string
  icon?: string
  path: string[]
  views: Array<Pick<CollectionViewRecord, 'id' | 'name' | 'type'>>
}

export const DATABASE_VIEW_REFERENCE_PREFIX = 'topia-view://'
export const DATABASE_VIEW_REFERENCE_PREFIXES = [DATABASE_VIEW_REFERENCE_PREFIX, 'localnotion-view://'] as const

export interface DatabaseViewPastePlacement {
  afterId?: string
  replaceBlockId?: string
}

export interface InsertLinkedDatabaseInput {
  collectionId: string
  parentId: string
  sourceViewId?: string
  afterId?: string
  beforeId?: string
  replaceBlockId?: string
}

export interface CollectionRecord {
  id: string
  parent_id: string
  name: string
  description?: string
  icon?: string
  cover?: string
  schema: Record<string, PropertySchema>
  template_pages: string[]
  format: Record<string, unknown>
  alive: boolean
  version: number
  created_time: number
  last_edited_time: number
}

export interface DatabaseSubItems {
  enabled: boolean
  parent_property: string
  children_property: string
}

export interface DatabaseDependencies {
  enabled: boolean
  predecessor_property: string
  successor_property: string
  scheduling?: DependencyScheduling
}

export const DEPENDENCY_SHIFT_MODES = ['manual', 'overlap', 'keep_gap'] as const

export interface DependencyScheduling {
  mode: typeof DEPENDENCY_SHIFT_MODES[number]
  date_property: string
  avoid_weekends: boolean
}

export function isDependencyScheduling(value: unknown): value is DependencyScheduling {
  if (!value || typeof value !== 'object') return false
  const settings = value as Partial<DependencyScheduling>
  return typeof settings.date_property === 'string' && typeof settings.avoid_weekends === 'boolean' &&
    settings.mode !== undefined && DEPENDENCY_SHIFT_MODES.includes(settings.mode)
}

export function getDependencyScheduling(collection: Pick<CollectionRecord, 'schema'>, config?: DatabaseDependencies): DependencyScheduling | undefined {
  const settings = config?.scheduling
  if (isDependencyScheduling(settings) && Object.hasOwn(collection.schema, settings.date_property) &&
      collection.schema[settings.date_property].type === 'date') return settings
}

export function getDatabaseDependencies(collection: CollectionRecord): DatabaseDependencies | undefined {
  const config = collection.format.dependencies as Partial<DatabaseDependencies> | undefined
  if (!config || typeof config.enabled !== 'boolean' || typeof config.predecessor_property !== 'string' ||
      typeof config.successor_property !== 'string' || config.predecessor_property === config.successor_property) return
  const predecessor = collection.schema[config.predecessor_property]?.relation
  const successor = collection.schema[config.successor_property]?.relation
  if (predecessor?.dependency_role !== 'predecessor' || successor?.dependency_role !== 'successor' ||
      !predecessor.dual_property || !successor.dual_property || predecessor.collection_id !== collection.id ||
      successor.collection_id !== collection.id || predecessor.synced_property_id !== config.successor_property ||
      successor.synced_property_id !== config.predecessor_property) return
  return config as DatabaseDependencies
}

export function taskDependencyIds(row: BlockRecord, propertyId: string): string[] {
  const raw = row.properties[propertyId]
  return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []
}

export type SubItemDisplay = 'nested' | 'card' | 'flat'

export function subItemViewKind(type: ViewType | undefined): 'nested' | 'card' | undefined {
  switch (type) {
    case 'table': case 'list': case 'timeline': return 'nested'
    case 'board': case 'calendar': case 'gallery': return 'card'
  }
}

export function getSubItemDisplay(view: Pick<CollectionViewRecord, 'type' | 'format'>): SubItemDisplay | undefined {
  const kind = subItemViewKind(view.type)
  return kind && (view.format.sub_items_display === 'flat' ? 'flat' : kind)
}

export type SubItemViewEdit =
  | { kind: 'display'; display: SubItemDisplay }
  | { kind: 'filter'; filter: 'all' | 'parents' | 'children' }
  | { kind: 'collapse'; rowId: string; collapsed: boolean }

export function getDatabaseSubItems(collection: CollectionRecord): DatabaseSubItems | undefined {
  const config = collection.format.sub_items as Partial<DatabaseSubItems> | undefined
  if (!config || typeof config.enabled !== 'boolean' || typeof config.parent_property !== 'string' ||
      typeof config.children_property !== 'string' || config.parent_property === config.children_property) return
  const parent = collection.schema[config.parent_property]?.relation
  const children = collection.schema[config.children_property]?.relation
  if (!parent?.dual_property || !children?.dual_property || parent.collection_id !== collection.id ||
      children.collection_id !== collection.id || parent.synced_property_id !== config.children_property ||
      children.synced_property_id !== config.parent_property) return
  return config as DatabaseSubItems
}

export function subItemParentId(row: BlockRecord, config: DatabaseSubItems): string | undefined {
  const raw = row.properties[config.parent_property]
  if (Array.isArray(raw) && typeof raw[0] === 'string' && raw[0] !== row.id) return raw[0]
}

export type RecordPropertyVisibility = 'always' | 'when_filled' | 'hidden'

export const MAX_PINNED_RECORD_PROPERTIES = 15

export interface RecordPropertyLayoutEntry {
  propertyId: string
  visibility: RecordPropertyVisibility
  pinned?: true
}

export type RecordPropertyLayoutEdit =
  | { kind: 'pin'; propertyId: string; pinned: boolean }
  | { kind: 'visibility'; propertyId: string; visibility: RecordPropertyVisibility }
  | { kind: 'move'; propertyId: string; targetId: string; side: 'before' | 'after' }

export function isRecordPropertyVisibility(value: unknown): value is RecordPropertyVisibility {
  return value === 'always' || value === 'when_filled' || value === 'hidden'
}

export function getRecordPropertyLayout(collection: Pick<CollectionRecord, 'schema' | 'format'>): RecordPropertyLayoutEntry[] {
  const remaining = new Set(Object.entries(collection.schema)
    .filter(([id, property]) => id !== 'title' && property.type !== 'title')
    .map(([id]) => id))
  const layout: RecordPropertyLayoutEntry[] = []
  let pinCount = 0
  const stored = collection.format.record_property_layout
  if (Array.isArray(stored)) {
    for (const entry of stored) {
      if (entry && isRecordPropertyVisibility(entry.visibility) && remaining.delete(entry.propertyId)) {
        const normalized: RecordPropertyLayoutEntry = { propertyId: entry.propertyId, visibility: entry.visibility }
        if (entry.pinned === true && pinCount < MAX_PINNED_RECORD_PROPERTIES) {
          normalized.pinned = true
          pinCount++
        }
        layout.push(normalized)
      }
    }
  }
  for (const propertyId of remaining) layout.push({ propertyId, visibility: 'always' })
  return layout
}

export type ViewType =
  | 'table'
  | 'board'
  | 'timeline'
  | 'calendar'
  | 'list'
  | 'gallery'
  | 'chart'
  | 'form'

export interface DatabaseFormQuestion {
  propertyId: string
  label?: string
  description?: string
  required?: boolean
}

export interface DatabaseFormSettings {
  title?: string
  description?: string
  submitLabel?: string
  confirmation?: string
  questions: DatabaseFormQuestion[]
}

export const FORM_QUESTION_TYPES = ['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'email', 'phone_number', 'files'] as const

export type DatabaseAttachmentInput =
  | { source: string }
  | { file: { filename: string; mimeType: string; data: Uint8Array } }

export interface DatabaseAttachmentInfo {
  name: string
  mimeType: string
}

export interface DatabaseFormPropertyInput {
  id: string
  name: string
  type: typeof FORM_QUESTION_TYPES[number]
  options?: string[]
}

export type RelativeDateFilterValue = 'today' | 'yesterday' | 'tomorrow' | 'past_week' | 'next_week'

export interface FilterCondition {
  property: string
  operator: string
  value?: unknown
}

export interface FilterGroup {
  operator: 'and' | 'or'
  filters: Array<FilterCondition | FilterGroup>
}

export type DatabaseColorRule = {
  id: string
  property: string
  target: 'record' | 'property'
} & ({ mode: 'option' } | { mode: 'fixed'; operator: string; value?: unknown; color: SimpleTableColor })

export interface DatabaseRecordColors {
  record?: SimpleTableColor
  properties?: Record<string, SimpleTableColor>
}

export interface SortRule {
  property: string
  direction: 'ascending' | 'descending'
}

const tableGroupingTypes = new Set<PropertyType>([
  'select', 'status', 'checkbox', 'title', 'text', 'number', 'date', 'url', 'email', 'phone_number'
])

export function canGroupTableBy(type: PropertyType): boolean {
  return tableGroupingTypes.has(type)
}

export interface TableGrouping {
  property: string
  hide_empty?: boolean
  sort?: 'default' | 'ascending' | 'descending'
  order?: string[]
  collapsed?: string[]
}

export interface TableGroupingPatch {
  property?: string | null
  hide_empty?: boolean
  sort?: TableGrouping['sort']
  collapse?: { key: string; collapsed: boolean }
}

export function canGroupBoardBy(property: Pick<PropertySchema, 'type'>): boolean {
  return property.type === 'status' || property.type === 'select' || property.type === 'multi_select'
}

export function getBoardGroupingProperty(schema: CollectionRecord['schema'], propertyId?: string): PropertySchema | undefined {
  const configured = propertyId !== undefined && Object.hasOwn(schema, propertyId) ? schema[propertyId] : undefined
  const properties = Object.values(schema)
  return configured && canGroupBoardBy(configured) ? configured :
    properties.find(property => property.type === 'status' || property.type === 'select') ?? properties.find(canGroupBoardBy)
}

export function getBoardSubgroupProperty(schema: CollectionRecord['schema'], propertyId?: string, groupId?: string): PropertySchema | undefined {
  const property = propertyId && propertyId !== groupId && Object.hasOwn(schema, propertyId) ? schema[propertyId] : undefined
  return property && canGroupBoardBy(property) ? property : undefined
}

export interface BoardGroup {
  id: string
  value: string | null
  label: string
  color: string
}

export const UNASSIGNED_BOARD_GROUP = 'unassigned'

export function getBoardRowGroups(value: unknown, knownOptions: ReadonlySet<string>, multiSelect: boolean): Array<string | null> {
  const candidates = multiSelect && Array.isArray(value) ? value : [value]
  const groups = [...new Set(candidates.filter((item): item is string => typeof item === 'string' && knownOptions.has(item)))]
  return groups.length ? groups : [null]
}

export function getBoardGroups(property?: PropertySchema): BoardGroup[] {
  return [
    ...(property?.options ?? []).map(option => ({
      id: `option:${option.id}`, value: option.value, label: option.value, color: option.color
    })),
    { id: UNASSIGNED_BOARD_GROUP, value: null, label: property ? `No ${property.name}` : 'All records', color: 'gray' }
  ]
}

export type BoardSettingsEdit =
  | { kind: 'property'; propertyId: string }
  | { kind: 'hide_empty'; propertyId: string; hidden: boolean }
  | { kind: 'visibility'; propertyId: string; groupId: string; hidden: boolean }
  | { kind: 'move'; propertyId: string; groupId: string; targetId: string; side: 'before' | 'after' }
  | { kind: 'color'; enabled: boolean }
  | { kind: 'size'; size: NonNullable<CollectionViewFormat['card_size']> }
  | { kind: 'subgroup'; propertyId: string | null }
  | { kind: 'subgroup_hide_empty'; propertyId: string; hidden: boolean }
  | { kind: 'subgroup_collapse'; propertyId: string; groupId: string; collapsed: boolean }

export interface BoardSubgroupMove {
  propertyId: string | null
  source: string | null
  target: string | null
}

export interface CollectionViewQuery {
  filter?: FilterGroup
  sorts?: SortRule[]
  group_by?: TableGrouping
  sub_group_by?: {
    property: string
    hide_empty?: boolean
    collapsed?: string[]
  }
  aggregations?: Record<string, string>
  search_query?: string
}

export function canApplyTemplateToRecord(row: BlockRecord, getBlock: (id: string) => BlockRecord | undefined): boolean {
  return row.alive && row.type === 'page' && row.parent_table === 'collection' &&
    !row.format.page_locked && !row.format.database_template_applied && row.content.every(id => {
      const block = getBlock(id)
      return !block?.alive || (block.type === 'text' && !block.content.length && !richTextToPlainText(block.properties.title))
    })
}

export interface DatabaseRowCreationOptions {
  parentRowId?: string
  initialProperties?: import('./block.js').BlockProperties
  fallbackProperties?: import('./block.js').BlockProperties
  templateId?: string | null
}

export type DatabasePeekMode = 'side' | 'center' | 'full'

export type CalendarMode = 'month' | 'week'
export type CalendarWeekStart = 0 | 1
export type CalendarLayoutEdit =
  | { kind: 'mode'; mode: CalendarMode }
  | { kind: 'week_start'; day: CalendarWeekStart | null }

export const TIMELINE_SCALES = ['day', 'week', 'biweek', 'month', 'quarter', 'year'] as const
export type TimelineScale = (typeof TIMELINE_SCALES)[number]
export type TimelineLayoutEdit =
  | { kind: 'scale'; scale: TimelineScale }
  | { kind: 'task_list'; shown: boolean }

export const CHART_KINDS = ['bar', 'horizontal_bar', 'line', 'donut', 'number'] as const
export type ChartKind = (typeof CHART_KINDS)[number]
export const CHART_METRICS = ['count', 'sum', 'average', 'min', 'max'] as const
export type ChartMetric = (typeof CHART_METRICS)[number]
export const CHART_DATE_UNITS = ['day', 'week', 'month', 'year'] as const
export type ChartDateUnit = (typeof CHART_DATE_UNITS)[number]
export const CHART_SORTS = ['category', 'category_desc', 'value_desc', 'value_asc'] as const
export type ChartSort = (typeof CHART_SORTS)[number]
export type ChartBarMode = 'grouped' | 'stacked'

export type ChartLayoutEdit =
  | { kind: 'type'; type: ChartKind }
  | { kind: 'group'; propertyId: string | null }
  | { kind: 'series'; propertyId: string | null }
  | { kind: 'bar_mode'; mode: ChartBarMode }
  | { kind: 'metric'; metric: ChartMetric; propertyId?: string }
  | { kind: 'date_unit'; unit: ChartDateUnit }
  | { kind: 'sort'; sort: ChartSort }
  | { kind: 'show_empty'; show: boolean }
  | { kind: 'category_visibility'; key: string; visible: boolean }
  | { kind: 'series_visibility'; key: string; visible: boolean }

export function canGroupChartBy(type: PropertyType): boolean {
  return ['title', 'text', 'number', 'select', 'multi_select', 'status', 'checkbox', 'date', 'created_time',
    'last_edited_time', 'relation', 'formula'].includes(type)
}

export function canMeasureChart(type: PropertyType): boolean { return type === 'number' || type === 'formula' }
export function canUseChartDateUnit(type: PropertyType | undefined): boolean {
  return type === 'date' || type === 'created_time' || type === 'last_edited_time' || type === 'formula'
}

export type CardPreviewSource = 'page_cover' | 'page_content' | 'none' | `files:${string}`
export type CardSize = 'small' | 'medium' | 'large'
export type GalleryLayoutEdit =
  | { kind: 'preview'; source: CardPreviewSource }
  | { kind: 'size'; size: CardSize }
  | { kind: 'fit'; fit: boolean }

export type GalleryContentPreview =
  | { kind: 'image' | 'video'; source: string }
  | { kind: 'text'; text: string }

export function getGalleryPreviewSource(source?: string, schema?: Record<string, PropertySchema>): CardPreviewSource {
  if (source === 'none' || source === 'page_content' || source === 'page_cover') return source
  if (source && schema) {
    const id = source.startsWith('files:') ? source.slice(6) : source
    if (Object.hasOwn(schema, id) && schema[id].type === 'files') return `files:${id}`
  }
  return 'page_cover'
}

export interface ViewPropertyLayout {
  property: string
  visible: boolean
  width?: number
  wrap?: boolean
}

export type ViewPropertyEdit =
  | { kind: 'visibility'; propertyId: string; visible: boolean }
  | { kind: 'move'; propertyId: string; targetId: string; side?: 'before' | 'after' }
  | { kind: 'width'; propertyId: string; width: number }
  | { kind: 'wrap'; propertyId: string; wrap: boolean }

export interface CollectionViewFormat {
  properties?: ViewPropertyLayout[]
  conditional_colors?: DatabaseColorRule[]
  database_form?: DatabaseFormSettings
  show_page_icon?: boolean
  card_properties_customized?: boolean
  date_property?: string
  calendar_mode?: CalendarMode
  calendar_week_start?: CalendarWeekStart
  timeline_scale?: TimelineScale
  timeline_show_task_list?: boolean
  chart_kind?: ChartKind
  chart_group_by?: string | null
  chart_series_by?: string | null
  chart_bar_mode?: ChartBarMode
  chart_metric_kind?: ChartMetric
  chart_metric_prop?: string
  chart_date_unit?: ChartDateUnit
  chart_sort?: ChartSort
  chart_show_empty?: boolean
  chart_hidden_categories?: string[]
  chart_hidden_series?: string[]
  table_order?: string[]
  sub_items_display?: SubItemDisplay
  sub_items_filter?: 'all' | 'parents' | 'children'
  sub_items_collapsed?: string[]
  frozen_through?: string
  board_order?: string[]
  board_group_order?: string[]
  board_hidden_groups?: string[]
  board_color_columns?: boolean
  gallery_order?: string[]
  peek_mode?: DatabasePeekMode
  sidebar_pin?: { blockId: string; pinnedAt: number }
  layout_grouping?: Partial<Record<'table' | 'list' | 'board', TableGrouping | null>>
  default_template_id?: string | null
  cover_source?: string
  card_size?: CardSize
  fit_image?: boolean
  [key: string]: unknown
}

export interface CollectionViewRecord {
  id: string
  collection_id: string
  name: string
  type: ViewType
  query: CollectionViewQuery
  format: CollectionViewFormat
  alive: boolean
  version: number
  created_time: number
  last_edited_time: number
}

export function getDatabasePeekMode(view: Pick<CollectionViewRecord, 'type' | 'format'>): DatabasePeekMode {
  return view.format.peek_mode ?? (view.type === 'gallery' || view.type === 'calendar' ? 'center' : 'side')
}

export function supportsViewPropertyLayout(type: ViewType): boolean {
  return type === 'table' || type === 'board' || type === 'gallery' || type === 'list' || type === 'calendar'
}

export function getViewPropertyLayout(schema: CollectionRecord['schema'], view: CollectionViewRecord): ViewPropertyLayout[] {
  const properties = Object.values(schema)
  const title = properties.find(property => property.type === 'title')
  const ordered = title ? [title, ...properties.filter(property => property !== title)] : properties
  const saved = new Map<string, ViewPropertyLayout>()
  for (const entry of view.format.properties ?? []) {
    if (Object.hasOwn(schema, entry.property) && !saved.has(entry.property)) saved.set(entry.property, entry)
  }
  const table = view.type === 'table'
  if (!table && !view.format.card_properties_customized) {
    const groupId = view.type === 'board' ? getBoardGroupingProperty(schema, view.query.group_by?.property)?.id : undefined
    const subgroupId = view.type === 'board' ? getBoardSubgroupProperty(schema, view.query.sub_group_by?.property, groupId)?.id : undefined
    const cards = ordered.filter(property => property !== title && property.id !== groupId && property.id !== subgroupId &&
      !property.relation?.sub_item_role && !property.relation?.dependency_role)
      .slice(0, view.type === 'calendar' ? 0 : view.type === 'list' ? 4 : 3)
    const defaults = new Set(cards.map(property => property.id))
    return ordered.map(property => ({
      ...saved.get(property.id), property: property.id, visible: property === title || defaults.has(property.id)
    }))
  }
  const ids = [...new Set([...saved.keys(), ...ordered.map(property => property.id)])]
  return ids.map(id => ({
    ...saved.get(id), property: id,
    visible: (schema[id].type === 'title' && view.type !== 'gallery') || (saved.get(id)?.visible ?? (table && !schema[id].relation?.sub_item_role))
  }))
}

export interface DatabaseBundle {
  collection: CollectionRecord
  views: CollectionViewRecord[]
  rows: import('./block.js').BlockRecord[]
  templates: import('./block.js').BlockRecord[]
  relatedRowsById?: Record<string, import('./block.js').BlockRecord>
  relatedCollectionsById?: Record<string, CollectionRecord>
  attachmentsBySource?: Record<string, DatabaseAttachmentInfo>
}
