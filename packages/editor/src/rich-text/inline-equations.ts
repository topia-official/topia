import katex from 'katex'
import type { DOMSerializer, Node } from 'prosemirror-model'
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view'

interface InlineEquation {
  from: number
  to: number
  latex: string
}

export function displayEquationSource(text: string): string | undefined {
  const match = /^\s*\$\$(?!\$)([\s\S]*?[^$])\$\$\s*$/.exec(text)
  const latex = match?.[1].trim()
  if (latex && !latex.includes('$$')) return latex
}

export function findInlineEquations(text: string): InlineEquation[] {
  const equations: InlineEquation[] = []
  let opener = -1
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\n' || char === '\r') opener = -1
    if (char !== '$') continue
    let slashes = 0
    while (text[index - slashes - 1] === '\\') slashes++
    if (slashes % 2) continue
    if (text[index + 1] === '$') {
      while (text[index + 1] === '$') index++
      opener = -1
      continue
    }
    const before = text[index - 1]
    const after = text[index + 1]
    const betweenAmounts = /\d/.test(text[opener + 1] ?? '') && /\d/.test(after ?? '')
    if (opener >= 0 && index > opener + 1 && !/\s/u.test(before) && !betweenAmounts) {
      const latex = text.slice(opener + 1, index)
      if (latex.length <= 4096) equations.push({ from: opener, to: index + 1, latex })
      opener = -1
    } else {
      opener = after && !/\s/u.test(after) ? index : -1
    }
  }
  return equations
}

function equationsIn(doc: Node): InlineEquation[] {
  const equations: InlineEquation[] = []
  let text = ''
  let start = 0
  const finish = () => {
    for (const equation of findInlineEquations(text)) {
      equations.push({ ...equation, from: equation.from + start, to: equation.to + start })
    }
    text = ''
  }
  doc.forEach((node, offset) => {
    if (!node.isText || node.marks.some(mark => ['code', 'link', 'mention'].includes(mark.type.name))) {
      finish()
      return
    }
    if (!text) start = offset
    text += node.text ?? ''
  })
  finish()
  return equations
}

function renderInlineEquation(document: Document, { from, latex }: InlineEquation): HTMLSpanElement {
  const element = document.createElement('span')
  element.className = 'ln-inline-equation'
  element.dataset.lnEquationStart = String(from)
  katex.render(latex, element, { throwOnError: false, trust: false, maxSize: 10 })
  return element
}

export function editEquationOnActivation(view: EditorView, event?: Event): void {
  if (!(event instanceof MouseEvent) || event.type !== 'pointerdown' || event.button !== 0 ||
      event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || !view.editable ||
      !(event.target instanceof Element)) return
  const from = event.target.closest<HTMLElement>('[data-ln-equation-start]')?.dataset.lnEquationStart
  const span = key.getState(view.state)?.equations.find(equation => equation.from === Number(from))
  if (!span) return
  // Mounting the editor replaces the clicked preview before its mousedown.
  event.preventDefault()
  event.stopPropagation()
  editEquation(view, span.from)
}

function editEquation(view: EditorView, from: number) {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from + 1)))
  view.focus()
}

export function serializeInlineEquationPreview(doc: Node, serializer: DOMSerializer, document: Document): DocumentFragment {
  const output = document.createDocumentFragment()
  let from = 0
  for (const equation of equationsIn(doc)) {
    serializer.serializeFragment(doc.content.cut(from, equation.from), { document }, output)
    output.append(renderInlineEquation(document, equation))
    from = equation.to
  }
  serializer.serializeFragment(doc.content.cut(from), { document }, output)
  return output
}

interface InlineEquationState {
  equations: InlineEquation[]
  focused: boolean
}

const key = new PluginKey<InlineEquationState>('inline-equations')

export function inlineEquationPreview(): Plugin<InlineEquationState> {
  return new Plugin<InlineEquationState>({
    key,
    state: {
      init: (_config, state) => ({ equations: equationsIn(state.doc), focused: false }),
      apply: (tr, previous) => ({
        equations: tr.docChanged ? equationsIn(tr.doc) : previous.equations,
        focused: tr.getMeta(key) ?? previous.focused
      })
    },
    props: {
      handleKeyDown(view, event) {
        if (!view.editable || view.composing || event.isComposing || event.keyCode === 229 ||
            event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
            !view.state.selection.empty || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false
        const left = event.key === 'ArrowLeft'
        const caret = view.state.selection.from
        const equation = key.getState(view.state)?.equations.find(span => (left ? span.to : span.from) === caret)
        if (!equation) return false
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret + (left ? -1 : 1))))
        return true
      },
      handleDOMEvents: {
        mousedown(view, event) {
          if (!view.editable || view.composing || event.button !== 0 || event.shiftKey || event.altKey ||
              event.ctrlKey || event.metaKey || (event.target as Element).closest('.ln-inline-equation')) return false
          const terminal = key.getState(view.state)?.equations.find(equation => equation.to === view.state.doc.content.size)
          if (!terminal) return false
          const preview = view.dom.querySelector(`[data-ln-equation-start="${terminal.from}"]`)
          if (!preview) return false
          const bounds = preview.getBoundingClientRect()
          const lineHeight = parseFloat(getComputedStyle(view.dom).lineHeight) || bounds.height
          const center = bounds.top + bounds.height / 2
          if (event.clientX < bounds.right || Math.abs(event.clientY - center) > Math.max(lineHeight, bounds.height) / 2) return false
          event.preventDefault()
          view.focus()
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, terminal.to)))
          return true
        },
        focus(view) {
          if (view.editable) view.dispatch(view.state.tr.setMeta(key, true))
          return false
        },
        blur(view) {
          if (key.getState(view.state)?.focused) view.dispatch(view.state.tr.setMeta(key, false))
          return false
        }
      },
      decorations(state) {
        const preview = key.getState(state)
        if (!preview?.equations.length) return null
        const decorations: Decoration[] = []
        for (const { from, to, latex } of preview.equations) {
          const { anchor, head } = state.selection
          if (preview.focused && (from < anchor && anchor < to || from < head && head < to)) continue

          // Keep a text node after the preview, including at paragraph end. ProseMirror
          // inserts a trailing line break after a noneditable terminal widget.
          decorations.push(
            Decoration.inline(from, to, { nodeName: 'span', class: 'ln-inline-equation-source-text' }),
            Decoration.inline(from, to, { nodeName: 'span', class: 'ln-inline-equation-source', 'aria-hidden': 'true' })
          )
          decorations.push(Decoration.widget(from, (view, getPos) => {
            const element = renderInlineEquation(view.dom.ownerDocument, { from, to, latex })
            element.addEventListener('mousedown', event => {
              const start = getPos()
              if (event.button !== 0 || event.shiftKey || !view.editable || view.composing || start === undefined) return
              event.preventDefault()
              event.stopPropagation()
              editEquation(view, start)
            })
            return element
          }, { key: 'equation:' + from + ':' + latex, side: 1 }))
        }
        return DecorationSet.create(state.doc, decorations)
      }
    }
  })
}
