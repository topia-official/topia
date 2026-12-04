// The range textarea represents a selection of workspace blocks. Its native undo
// stack does not contain the paste, even after SQLite has committed the new blocks.
export function bindRangeHistory(
  target: EventTarget,
  pendingEdit: () => Promise<void> | null,
  run: (redo: boolean) => void
): () => void {
  const handle = (event: Event) => {
    let redo = event.type === 'topia:workspace-redo'
    if (event.type === 'keydown') {
      const key = event as KeyboardEvent
      if (key.isComposing || key.keyCode === 229 || key.altKey || !(key.metaKey || key.ctrlKey) ||
          key.key.toLowerCase() !== 'z') return
      redo = key.shiftKey
    }
    if (event.defaultPrevented) return
    event.preventDefault()
    event.stopPropagation()
    const pending = pendingEdit()
    if (pending) {
      // The edit reports its own failure. Never undo an older transaction if this one failed.
      void pending.then(() => run(redo), () => {})
    } else {
      run(redo)
    }
  }
  const events = ['keydown', 'topia:workspace-undo', 'topia:workspace-redo']
  for (const type of events) target.addEventListener(type, handle)
  return () => { for (const type of events) target.removeEventListener(type, handle) }
}
