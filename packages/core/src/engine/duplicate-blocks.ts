import { randomUUID } from 'node:crypto'
import { isInlineSubpage, type BlockRecord } from '../types/block.js'
import type { CollectionRecord, CollectionViewRecord, FilterGroup } from '../types/collection.js'
import type { Operation } from '../types/transaction.js'
import { simpleTableGrid } from './simple-table-grid.js'
import { parseWorkspaceLink, workspaceLink } from '../workspace-link.js'
import type { TopiaEngine } from './workspace-service.js'

/** Allocate the whole group's identities before resolving any non-owning references. */
export function planDuplicateBlocks(
  engine: TopiaEngine, rootIds: string[], rootIdsToReuse?: ReadonlyMap<string, string>
): {
  operations: Operation[]
  copies: Map<string, string>
} {
  const copies = new Map<string, string>()
  const blocks = new Map<string, BlockRecord>()
  const collections = new Map<string, CollectionRecord>()
  const views = new Map<string, CollectionViewRecord>()
  const blockViews = new Map<string, string[]>()
  const children = new Map<string, string[]>()
  const owners = new Map<string, string>()
  const collectionCache = new Map<string, CollectionRecord | undefined>()
  function collection(id: string) {
    if (!collectionCache.has(id)) collectionCache.set(id, engine.tx.getRecord<CollectionRecord>('collection', id))
    return collectionCache.get(id)
  }
  function enqueue(block: BlockRecord) {
    if (blocks.has(block.id)) return
    blocks.set(block.id, block)
    copies.set(block.id, rootIdsToReuse?.get(block.id) ?? randomUUID())
  }
  for (const id of rootIds) {
    const block = engine.getBlock(id)
    if (!block?.alive) throw new Error(`Block unavailable: ${id}`)
    enqueue(block)
  }

  // Map iteration also visits subsequently enqueued blocks, including databases inside row bodies.
  for (const block of blocks.values()) {
    const content: string[] = []
    for (const id of new Set(block.content)) {
      const child = engine.getBlock(id)
      if (!child?.alive || child.parent_table !== 'block' || child.parent_id !== block.id) continue
      content.push(id)
      owners.set(id, block.id)
      enqueue(child)
    }
    children.set(block.id, content)
    if (block.type !== 'collection_view' && block.type !== 'collection_view_page') continue
    const id = block.format.collection_id
    if (!id) continue
    const db = collection(id)
    if (!db?.alive) throw new Error(`Collection unavailable: ${id}`)
    if (db.parent_id === block.id) {
      collections.set(id, db)
      copies.set(id, randomUUID())
      owners.set(id, block.id)
      for (const row of engine.tx.getCollectionRows(id, false, true)) {
        owners.set(row.id, id)
        enqueue(row)
      }
    }
    // Older blocks can omit view_ids and display all live views in the collection.
    const viewIds = block.format.view_ids?.length ? block.format.view_ids :
      engine.getDatabaseBundle(id)!.views.map(view => view.id)
    const live: string[] = []
    for (const viewId of new Set(viewIds)) {
      const view = engine.tx.getRecord<CollectionViewRecord>('collection_view', viewId)
      if (!view?.alive || view.collection_id !== id) continue
      live.push(viewId)
      if (!views.has(viewId)) {
        views.set(viewId, view)
        copies.set(viewId, randomUUID())
      }
    }
    if (!live.length && db.parent_id !== block.id) throw new Error(`Linked view unavailable: ${block.id}`)
    blockViews.set(block.id, live)
  }

  // Walk the reversed expansion graph, including ownership through collection rows.
  // External sources cannot reference newly allocated records.
  const references = new Map<string, string[]>()
  for (const block of blocks.values()) {
    const source = block.format.synced_source_id
    if (block.type !== 'synced_reference' || !source || !blocks.has(source)) continue
    const refs = references.get(source)
    if (refs) refs.push(block.id)
    else references.set(source, [block.id])
  }
  const verified = new Set<string>()
  const visiting = new Set<string>()
  for (const start of blocks.keys()) {
    const stack = [{ id: start, leaving: false }]
    while (stack.length) {
      const { id, leaving } = stack.pop()!
      if (verified.has(id)) continue
      if (leaving) {
        verified.add(id)
        visiting.delete(id)
        continue
      }
      if (visiting.has(id)) throw new Error(`Cycle in duplicate graph at ${id}`)
      visiting.add(id)
      stack.push({ id, leaving: true })
      const parent = owners.get(id)
      if (parent) stack.push({ id: parent, leaving: false })
      for (const ref of references.get(id) ?? []) stack.push({ id: ref, leaving: false })
    }
  }

  const operations: Operation[] = []
  const now = Date.now()
  function clone<T extends BlockRecord | CollectionRecord | CollectionViewRecord>(record: T): T {
    return Object.assign(structuredClone(record), {
      id: copies.get(record.id)!, version: 1, created_time: now, last_edited_time: now
    })
  }
  function insert(table: Operation['table'], record: { id: string }) {
    operations.push({ table, id: record.id, path: [], command: 'set', args: record })
  }
  function rowId(id: unknown, target: string, remap: boolean): string | undefined {
    if (typeof id !== 'string') return
    const row = blocks.get(id) ?? engine.getBlock(id)
    if (!row?.alive || row.parent_table !== 'collection' || row.parent_id !== target || collection(target)?.template_pages.includes(id)) return
    return remap ? copies.get(id) ?? id : id
  }

  function remapDefaultTemplate(format: Record<string, unknown>, db: CollectionRecord) {
    const id = format.default_template_id
    if (typeof id !== 'string') return
    const replacement = db.template_pages.includes(id) ? copies.get(id) : undefined
    if (replacement) format.default_template_id = replacement
    else delete format.default_template_id
  }

  for (const db of collections.values()) {
    const copy = clone(db)
    copy.parent_id = copies.get(db.parent_id)!
    copy.template_pages = db.template_pages.flatMap(id => copies.get(id) ?? [])
    remapDefaultTemplate(copy.format, db)
    for (const prop of Object.values(copy.schema)) {
      if (!prop.relation || prop.type !== 'relation') continue
      const rel = prop.relation
      const target = collections.get(rel.collection_id)
      const mirror = rel.synced_property_id && target?.schema[rel.synced_property_id]
      if (target) rel.collection_id = copies.get(target.id)!
      if (!rel.synced_property_id && !rel.dual_property) continue
      if (!mirror || mirror.type !== 'relation' || !mirror.relation?.dual_property ||
          mirror.relation.collection_id !== db.id || mirror.relation.synced_property_id !== prop.id) {
        delete rel.synced_property_id
        rel.dual_property = false
      }
    }
    insert('collection', copy)
  }

  for (const view of views.values()) {
    const copy = clone(view)
    delete copy.format.sidebar_pin
    const db = collection(view.collection_id)!
    const clonedDb = collections.has(db.id)
    if (clonedDb) {
      copy.collection_id = copies.get(db.id)!
      remapDefaultTemplate(copy.format, db)
    }
    for (const key of ['table_order', 'board_order', 'gallery_order', 'sub_items_collapsed'] as const) {
      const order = view.format[key]
      if (Array.isArray(order)) copy.format[key] = order.flatMap(id => rowId(id, db.id, clonedDb) ?? [])
    }
    // Property IDs are scoped to the collection and retained, including sort and rollup keys.
    function remapFilter(group: FilterGroup) {
      for (const node of group.filters) {
        if (!node || typeof node !== 'object') continue
        if ('filters' in node) {
          if (Array.isArray(node.filters)) remapFilter(node)
        } else {
          const target = db.schema[node.property]?.relation?.collection_id
          if (target && clonedDb && typeof node.value === 'string') {
            node.value = rowId(node.value, target, true) ?? node.value
          }
        }
      }
    }
    const filter = copy.query.filter
    if (filter && Array.isArray(filter.filters)) remapFilter(filter)
    insert('collection_view', copy)
  }

  for (const block of blocks.values()) {
    const copy = clone(block)
    delete copy.format.database_template_repeat
    const owner = owners.get(block.id)
    if (owner) copy.parent_id = copies.get(owner)!
    if (copy.format.page_inline_parent_id) {
      if (owner && isInlineSubpage(block)) copy.format.page_inline_parent_id = copy.parent_id
      else delete copy.format.page_inline_parent_id
    }
    copy.content = children.get(block.id)!.map(id => copies.get(id)!)
    if (block.type === 'table' && block.format.table_block_cell_merges?.length) {
      const rows = children.get(block.id)!.map(id => blocks.get(id)!).filter(row => row.type === 'table_row')
      copy.format.table_block_cell_merges = simpleTableGrid(block, rows).spans.map(({ range }) => ({
        ...range, rowIds: range.rowIds.map(id => copies.get(id)!)
      }))
    }
    const viewIds = blockViews.get(block.id)
    if (viewIds) {
      copy.format.view_ids = viewIds.map(id => copies.get(id)!)
      const id = block.format.collection_id!
      copy.format.collection_id = copies.get(id) ?? id
    }
    const source = copy.format.synced_source_id
    if (source && blocks.has(source)) copy.format.synced_source_id = copies.get(source)!
    const schema = block.parent_table === 'collection' ? collection(block.parent_id)?.schema : undefined
    for (const [key, value] of Object.entries(copy.properties)) {
      if (!Array.isArray(value)) continue
      const target = schema?.[key]?.relation?.collection_id
      if (target) {
        // An external row schema still targets its original collection.
        const remap = collections.has(block.parent_id) || !collections.has(target)
        copy.properties[key] = value.flatMap(id => rowId(id, target, remap) ?? [])
      } else if (block.type === 'table_row' && key === 'cells') {
        value.forEach(cell => remapRichText(cell, copies))
      } else {
        remapRichText(value, copies)
      }
    }
    insert('block', copy)
  }
  return { operations, copies }
}

function remapRichText(value: unknown, copies: Map<string, string>) {
  if (!Array.isArray(value)) return
  for (const segment of value) {
    if (!Array.isArray(segment) || typeof segment[0] !== 'string' || !Array.isArray(segment[1])) continue
    for (const mark of segment[1]) {
      if (!Array.isArray(mark) || typeof mark[1] !== 'string') continue
      if (mark[0] === 'p') mark[1] = copies.get(mark[1]) ?? mark[1]
      if (mark[0] === 'a') {
        const link = parseWorkspaceLink(mark[1])
        if (!link || (link.blockId && !copies.has(link.blockId))) continue
        mark[1] = workspaceLink({
          pageId: copies.get(link.pageId) ?? link.pageId,
          blockId: link.blockId ? copies.get(link.blockId) : undefined
        })
      }
    }
  }
}
