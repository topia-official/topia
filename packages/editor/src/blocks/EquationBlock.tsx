import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import { registerDismissibleLayer } from '@topia/core/overlay'

interface EquationBlockProps {
  value: string
  readOnly?: boolean
  onCommit: (value: string) => void
}

export function EquationBlock({ value, readOnly, onCommit }: EquationBlockProps) {
  const [editing, setEditing] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const initialValue = useRef('')
  const commit = useRef(onCommit)
  useLayoutEffect(() => { commit.current = onCommit }, [onCommit])

  const finish = (save: boolean, focus: boolean): void => {
    const draft = input.current?.value
    if (save && draft !== undefined && draft !== initialValue.current) commit.current(draft)
    restoreFocus.current = focus
    setEditing(false)
  }

  useLayoutEffect(() => {
    if (editing && !readOnly && form.current) {
      input.current?.focus()
      return registerDismissibleLayer(form.current, {
        onDismiss: reason => finish(reason === 'outside', reason === 'escape')
      })
    }
    if (restoreFocus.current) {
      trigger.current?.focus({ preventScroll: true })
      restoreFocus.current = false
    }
    if (readOnly && editing) setEditing(false)
  }, [editing, readOnly])

  const html = useMemo(() => katex.renderToString(value, { displayMode: true, throwOnError: false }), [value])
  return (
    <div className="my-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-callout)]/60 p-3">
      {editing && !readOnly ? (
        <form ref={form} className="flex items-start gap-2" onSubmit={event => {
          event.preventDefault()
          finish(true, true)
        }}>
          <textarea
            ref={input}
            aria-label="LaTeX equation"
            defaultValue={initialValue.current}
            rows={Math.max(3, initialValue.current.split('\n').length)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                event.stopPropagation()
                form.current?.requestSubmit()
              }
            }}
            className="selectable-text min-w-0 flex-1 resize-y rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-1.5 font-mono text-[13px]"
          />
          <button type="submit" className="rounded bg-[var(--accent-blue)] px-3 py-1.5 text-[12px] font-medium text-white">
            Done
          </button>
        </form>
      ) : (
        <button
          type="button"
          ref={trigger}
          disabled={readOnly}
          aria-label="Edit equation"
          onClick={() => {
            initialValue.current = value
            setEditing(true)
          }}
          className="block w-full overflow-x-auto py-1 text-center"
        >
          {value ? <span dangerouslySetInnerHTML={{ __html: html }} /> : 'Add equation'}
        </button>
      )}
    </div>
  )
}
