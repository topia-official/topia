import { isToggleBlock, type BlockRecord, type BlockSelectionCommand } from '../types/block.js'
import { isParagraphType } from './clipboard-paragraph.js'

type ReadBlock = (id: string) => BlockRecord | undefined

function closedToggle(block: BlockRecord, revealed?: ReadonlySet<string>): boolean {
  return isToggleBlock(block.type) && !!block.format.toggle_collapsed && !revealed?.has(block.id)
}

interface SelectionRun {
  parent: BlockRecord
  ids: string[]
  previous?: string
  next?: string
}

// Follow ownership up to establish membership, then visit just those paths in
// content order. A stale parent pointer alone cannot make a block selectable.
export function selectedBlockRuns(
  read: ReadBlock, page: BlockRecord, ids: string[], revealed?: ReadonlySet<string>
): SelectionRun[] {
  if (!Array.isArray(ids)) throw new Error('Expected an array of block IDs')
  const selected = new Set(ids)
  const branches = new Map<string, Set<string>>()
  const blocks = new Map([[page.id, page]])
  for (const id of selected) {
    if (typeof id !== 'string' || !id || id === page.id) throw new Error('Invalid selected block')
    let current = id
    const path = new Set<string>()
    while (!blocks.has(current)) {
      const block = read(current)
      if (!block?.alive || block.parent_table !== 'block') throw new Error('Selection is outside the current page')
      blocks.set(current, block)
      path.add(current)
      current = block.parent_id
      if (path.has(current)) throw new Error('Cycle in block selection')
      const children = branches.get(current) ?? new Set<string>()
      children.add(block.id)
      branches.set(current, children)
    }
  }

  const runs: SelectionRun[] = []
  function visit(parent: BlockRecord, covered: boolean): void {
    const children = branches.get(parent.id)
    if (!children) return
    if (parent.id !== page.id && (parent.type === 'page' || parent.type === 'collection_view_page' ||
        parent.type === 'synced_reference' || parent.type === 'table' || closedToggle(parent, revealed))) {
      throw new Error('Selection contains a hidden block')
    }
    let run: SelectionRun | undefined
    let matched = 0
    const seen = new Set<string>()
    for (const [index, id] of parent.content.entries()) {
      if (seen.has(id)) throw new Error('Duplicate id in sibling list')
      seen.add(id)
      if (!children.has(id)) {
        run = undefined
        continue
      }
      matched++
      const root = !covered && selected.has(id)
      if (root) {
        if (!run) {
          run = { parent, ids: [], previous: parent.content[index - 1] }
          runs.push(run)
        }
        run.ids.push(id)
        run.next = parent.content[index + 1]
      } else {
        run = undefined
      }
      visit(blocks.get(id)!, covered || root)
    }
    if (matched !== children.size) throw new Error('Detached block selection')
  }
  visit(page, false)
  return runs
}

export function selectedBlockRoots(
  read: ReadBlock, page: BlockRecord, ids: string[], revealed?: ReadonlySet<string>
): string[] {
  return selectedBlockRuns(read, page, ids, revealed).flatMap(run => run.ids)
}

interface Move {
  blockId: string
  targetParentId: string
  beforeId?: string
  afterId?: string
}

export function planSelectionMoves(
  read: ReadBlock, pageId: string, runs: SelectionRun[], command: Exclude<Extract<BlockSelectionCommand, string>, 'duplicate'>,
  revealed?: ReadonlySet<string>
): Move[] {
  const moves: Move[] = []
  const lastOutdented = new Map<string, string>()
  for (const { parent, ids, previous, next } of runs) {
    let targetParentId = parent.id
    let afterId: string | undefined
    let beforeId: string | undefined
    if (command === 'outdent') {
      if (parent.id === pageId || parent.type === 'column' || parent.type === 'column_list') continue
      targetParentId = parent.parent_id
      afterId = lastOutdented.get(parent.id) ?? parent.id
      lastOutdented.set(parent.id, ids.at(-1)!)
    } else {
      const anchorId = command === 'moveDown' ? next : previous
      if (!anchorId) continue
      const anchor = read(anchorId)
      if (!anchor?.alive || anchor.parent_table !== 'block' || anchor.parent_id !== parent.id) {
        throw new Error('Invalid selection anchor')
      }
      if (command === 'indent') {
        if ((!isParagraphType(anchor.type) && anchor.type !== 'synced_block') || closedToggle(anchor, revealed)) continue
        targetParentId = anchorId
      } else if (command === 'moveUp') {
        beforeId = anchorId
      } else {
        afterId = anchorId
      }
    }
    for (const blockId of ids) {
      moves.push({ blockId, targetParentId, beforeId, afterId })
      if (!beforeId) afterId = blockId
    }
  }
  return moves
}
