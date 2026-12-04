import type { EditorView } from 'prosemirror-view'

export interface TextSelectionSnapshot {
  anchor: number
  head: number
  text: string
}

export function editorSelection(view: EditorView, readNative = view.hasFocus()): Pick<TextSelectionSnapshot, 'anchor' | 'head'> {
  const native = view.dom.ownerDocument.getSelection()
  // Chromium can move the caret one event before ProseMirror's selectionchange.
  if (readNative && native?.anchorNode && native.focusNode &&
      view.dom.contains(native.anchorNode) && view.dom.contains(native.focusNode)) {
    return { anchor: view.posAtDOM(native.anchorNode, native.anchorOffset), head: view.posAtDOM(native.focusNode, native.focusOffset) }
  }
  return { anchor: view.state.selection.anchor, head: view.state.selection.head }
}

export function selectionOffsets(currentText: string, snapshot: TextSelectionSnapshot): { anchor: number; head: number } {
  const clamp = (offset: number) => {
    const at = Math.max(0, Math.min(offset, currentText.length))
    const code = currentText.charCodeAt(at), previous = currentText.charCodeAt(at - 1)
    return code >= 0xdc00 && code <= 0xdfff && previous >= 0xd800 && previous <= 0xdbff ? at - 1 : at
  }
  const head = clamp(snapshot.head)
  // When another tab edits the text, retain a caret without selecting unfamiliar content.
  return { anchor: currentText === snapshot.text ? clamp(snapshot.anchor) : head, head }
}

export function snapshotNativeSelection(field: HTMLTextAreaElement): TextSelectionSnapshot {
  const backward = field.selectionDirection === 'backward'
  return { anchor: backward ? field.selectionEnd : field.selectionStart,
    head: backward ? field.selectionStart : field.selectionEnd, text: field.value }
}

export function restoreNativeSelection(field: HTMLTextAreaElement, selection: TextSelectionSnapshot): void {
  const { anchor, head } = selectionOffsets(field.value, selection)
  field.focus({ preventScroll: true })
  field.setSelectionRange(Math.min(anchor, head), Math.max(anchor, head), anchor > head ? 'backward' : 'forward')
}
