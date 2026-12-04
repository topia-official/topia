import { Component, type ReactNode } from 'react'
import type { BlockSubtree } from '@topia/core/shared'
import type { RichTextEditorHandle } from './rich-text/RichTextEditor.js'

type Caret = { anchor: number; head: number }
export interface WritingFocus {
  blockId: string
  position: 'start' | 'end' | number | Caret
}

interface Props {
  subtree: BlockSubtree
  editableIds: string[]
  handles: Map<string, RichTextEditorHandle>
  restore: (focus: WritingFocus) => void
  children: ReactNode
}

interface Snapshot {
  element: Element
  focus: WritingFocus
}

// React can remove a focused EditorView when a block changes parents, including
// during workspace undo. Read its selection before React mutates the old tree.
export class WritingFocusTree extends Component<Props, object, Snapshot | null> {
  private pageCaret?: { id: string; caret: Caret }

  getSnapshotBeforeUpdate(prev: Props): Snapshot | null {
    const { subtree, handles, editableIds } = this.props
    if (prev.subtree === subtree || prev.subtree.root.id !== subtree.root.id) return null
    const element = document.activeElement
    if (!element?.matches('.ln-pm-editor, [data-code-editor], [data-child-page-link]') ||
        element.closest<HTMLElement>('[data-editor-page-id]')?.dataset.editorPageId !== subtree.root.id) return null
    const id = element.closest<HTMLElement>('[data-block-id]')?.dataset.blockId
    if (!id) return null
    let caret: Caret | undefined
    if (element instanceof HTMLTextAreaElement) {
      const backwards = element.selectionDirection === 'backward'
      caret = { anchor: backwards ? element.selectionEnd : element.selectionStart,
        head: backwards ? element.selectionStart : element.selectionEnd }
    } else if (element.matches('[data-child-page-link]')) {
      if (id === this.pageCaret?.id) caret = this.pageCaret.caret
    } else caret = handles.get(id)?.selection()
    if (!caret) return null
    const type = subtree.blocks[id]?.type
    if (editableIds.includes(id) || (type !== prev.subtree.blocks[id]?.type && (type === 'code' || type === 'page'))) return { element, focus: { blockId: id, position: caret } }

    // Undoing a split removes the focused continuation. Its offsets now start
    // at the end of the original left half, even if that sibling has children.
    const parent = prev.subtree.blocks[prev.subtree.blocks[id]?.parent_id]
    const siblings = parent?.content ?? []
    const left = siblings[siblings.indexOf(id) - 1]
    const previous = prev.editableIds[prev.editableIds.indexOf(id) - 1]
    const candidates = [left, previous].filter(candidate => editableIds.includes(candidate))
    const target = candidates.find(candidate => subtree.blocks[candidate].version !== prev.subtree.blocks[candidate].version) ?? candidates[0]
    if (!target) return null
    const offset = handles.get(target)?.size() ?? 0
    return { element, focus: { blockId: target, position: { anchor: offset + caret.anchor, head: offset + caret.head } } }
  }

  componentDidUpdate(_prev: Props, _state: object, snapshot: Snapshot | null) {
    if (snapshot && !snapshot.element.isConnected && document.activeElement === document.body) {
      const { blockId, position } = snapshot.focus
      if (this.props.subtree.blocks[blockId]?.type === 'page' && typeof position === 'object') {
        this.pageCaret = { id: blockId, caret: position }
      }
      this.props.restore(snapshot.focus)
    }
  }

  render() {
    return <div className="space-y-0.5">{this.props.children}</div>
  }
}
