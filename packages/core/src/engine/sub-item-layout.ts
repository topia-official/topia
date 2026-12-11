import type { BlockRecord } from '../types/block.js'
import { subItemParentId, type DatabaseSubItems } from '../types/collection.js'

export interface SubItemRow {
  depth: number
  children: number
  expanded: boolean
}

export interface SubItemCardRow {
  row: BlockRecord
  depth: number
}

export function indexSubItems(rows: BlockRecord[], config: DatabaseSubItems) {
  const ids = new Set(rows.map(row => row.id))
  const parents = new Map<string, string>()
  const children = new Map<string, BlockRecord[]>()
  for (const row of rows) {
    const parent = subItemParentId(row, config)
    if (!parent || !ids.has(parent)) continue
    parents.set(row.id, parent)
    const siblings = children.get(parent)
    if (siblings) siblings.push(row)
    else children.set(parent, [row])
  }
  return { parents, children }
}

export function rootSubItems(matched: BlockRecord[], parents: ReadonlyMap<string, string>): Set<string> {
  const roots = new Set<string>()
  for (const row of matched) {
    let id = row.id
    const visited = new Set([id])
    for (let parent = parents.get(id); parent && !visited.has(parent); parent = parents.get(id)) {
      visited.add(parent)
      id = parent
    }
    roots.add(id)
  }
  return roots
}

export function layoutCardSubItems({ parents, children }: ReturnType<typeof indexSubItems>) {
  const cards = new Map<string, SubItemCardRow[]>()
  for (const [parent, direct] of children) {
    if (parents.has(parent)) continue
    const branch: SubItemCardRow[] = []
    const pending = direct.map(row => ({ row, depth: 0 })).reverse()
    while (pending.length) {
      const item = pending.pop()!
      branch.push(item)
      const nested = children.get(item.row.id) ?? []
      for (let index = nested.length - 1; index >= 0; index--) {
        pending.push({ row: nested[index], depth: item.depth + 1 })
      }
    }
    cards.set(parent, branch)
  }
  return cards
}

export function layoutSubItems(rows: BlockRecord[], config: DatabaseSubItems, collapsed: ReadonlySet<string>) {
  const { parents, children } = indexSubItems(rows, config)
  const roots = rows.filter(row => !parents.has(row.id))
  const ordered: BlockRecord[] = []
  const details = new Map<string, SubItemRow>()
  const visited = new Set<string>()
  for (const root of [...roots, ...rows]) {
    if (visited.has(root.id)) continue
    const stack = [{ row: root, depth: 0, visible: true }]
    while (stack.length) {
      const { row, depth, visible } = stack.pop()!
      if (visited.has(row.id)) continue
      visited.add(row.id)
      const childRows = children.get(row.id) ?? []
      const expanded = !collapsed.has(row.id)
      if (visible) {
        ordered.push(row)
        details.set(row.id, { depth, children: childRows.length, expanded })
      }
      for (let index = childRows.length - 1; index >= 0; index--) {
        stack.push({ row: childRows[index], depth: depth + 1, visible: visible && expanded })
      }
    }
  }
  return { rows: ordered, details }
}
