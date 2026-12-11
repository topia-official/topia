import { activateNow, updateEditorPreview, activateOnInteract } from '../rich-text/deferred-editor.js'
import { useLayoutEffect, useRef, useState } from 'react'
import { baseKeymap, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { parseWorkspaceLink, requestsNewTab, type BlockRecord, type RichText, type SimpleTableAlignment } from '@topia/core/shared'
import { SelectionLinkMenu } from '../menus/BubbleMenu.js'
import { readRichClipboard, writeRichClipboard } from '../rich-text/clipboard.js'
import { deletePageMention } from '../rich-text/page-mention-deletion.js'
import { externalLinkAt, pastedLinkTarget, pasteWorkspaceLink, workspaceLinkAt, type ResolveWorkspaceLink } from '../rich-text/paste-link.js'
import { richTextSchema } from '../rich-text/schema.js'
import { editorSelection, selectionOffsets, type TextSelectionSnapshot } from '../rich-text/selection-snapshot.js'
import { docToRichText, richTextToDoc } from '../rich-text/serializer.js'
import { inlineMarkdownPaste, inlineMarkdownTransaction } from '../rich-text/inline-markdown.js'
import { editEquationOnActivation, inlineEquationPreview } from '../rich-text/inline-equations.js'

export const SIMPLE_TABLE_TEXT = '[data-simple-table-text]'
const views = new WeakMap<Element, EditorView>()
type TableTextSnapshot = { value?: RichText; writes: Promise<unknown>[] }
const clipboardSnapshots = new WeakMap<Element, (saved: RichText) => TableTextSnapshot>()

export function snapshotTableText(element: Element, saved: RichText): TableTextSnapshot | undefined {
  return clipboardSnapshots.get(element)?.(saved)
}

export function simpleTableText(element: Element | null): string | undefined {
  const doc = element && views.get(element)?.state.doc
  return doc ? doc.textBetween(0, doc.content.size, '\n', '\n') : undefined
}

export function focusSimpleTableTextEnd(element: Element | null) {
  activateNow(element)
  const view = element && views.get(element)
  if (!view) return
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size)))
  view.focus()
}

export function snapshotTableSelection(element: Element): TextSelectionSnapshot | undefined {
  activateNow(element)
  const view = views.get(element)
  const text = simpleTableText(element)
  if (!view || view.composing || text === undefined) return
  return { ...editorSelection(view, true), text }
}

export function restoreTableSelection(element: HTMLElement, selection: TextSelectionSnapshot): boolean {
  activateNow(element)
  const view = views.get(element)
  const text = simpleTableText(element)
  if (!view || text === undefined) return false
  const { anchor, head } = selectionOffsets(text, selection)
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)))
  if (view.editable) view.focus()
  else {
    element.focus({ preventScroll: true })
    const start = view.domAtPos(anchor), end = view.domAtPos(head)
    element.ownerDocument.getSelection()?.setBaseAndExtent(start.node, start.offset, end.node, end.offset)
  }
  return true
}

interface Props {
  value: RichText
  version: number
  label: string
  alignment?: SimpleTableAlignment
  readOnly?: boolean
  save: (value: RichText) => Promise<BlockRecord | undefined>
  navigate: (event: KeyboardEvent, editor: HTMLElement) => void
  onFocus: () => void
  onUndo?: () => void
  onRedo?: () => void
  onNavigatePage: (id: string, newTab?: boolean) => void
  resolveWorkspaceLink?: ResolveWorkspaceLink
  onOpenExternalLink?: (href: string) => void
  onOpenWorkspaceLink?: (href: string, newTab?: boolean) => void
  consumePlainPaste: (target: EventTarget | null) => boolean
}

export function SimpleTableText(props: Props) {
  const mount = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const update = useRef<() => void>(undefined)
  const [linkMenu, setLinkMenu] = useState<{
    href: string; anchor: () => DOMRect; submit: (href: string) => void; restore: () => void
  } | null>(null)

  function mountEditor(element: HTMLElement, event?: Event) {
    let emitted = richTextToDoc(latest.current.value)
    let version = latest.current.version
    let synchronizedVersion = version
    const inFlight = new Set<Promise<unknown>>()
    let composing = false
    let compositionBase: EditorState | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const documentIsDirty = () => !view.state.doc.eq(emitted)
    const isComposing = (): boolean => composing || view.composing
    const plugins = [history(), inlineEquationPreview(), keymap({
      'Mod-b': toggleMark(richTextSchema.marks.bold),
      'Mod-i': toggleMark(richTextSchema.marks.italic),
      'Mod-u': toggleMark(richTextSchema.marks.underline),
      'Mod-Shift-s': toggleMark(richTextSchema.marks.strike),
      'Mod-e': toggleMark(richTextSchema.marks.code),
      Backspace: (_state, _dispatch, editor) => !!editor && !isComposing() && deletePageMention(editor, 'backward', commit),
      Delete: (_state, _dispatch, editor) => !!editor && !isComposing() && deletePageMention(editor, 'forward', commit),
      'Mod-z': (state, dispatch) => stepHistory('onUndo') || undo(state, dispatch),
      'Ctrl-z': (state, dispatch) => stepHistory('onUndo') || undo(state, dispatch),
      'Mod-Shift-z': (state, dispatch) => stepHistory('onRedo') || redo(state, dispatch),
      'Ctrl-Shift-z': (state, dispatch) => stepHistory('onRedo') || redo(state, dispatch),
      'Mod-y': (state, dispatch) => stepHistory('onRedo') || redo(state, dispatch),
      'Ctrl-y': (state, dispatch) => stepHistory('onRedo') || redo(state, dispatch),
      'Shift-Enter': (state, dispatch) => {
        dispatch?.(state.tr.replaceSelectionWith(richTextSchema.nodes.hard_break.create()).scrollIntoView())
        return true
      }
    }), keymap(baseKeymap)]

    function sync() {
      const current = latest.current
      // A refresh for an earlier write must leave the active draft and IME alone.
      if (view.isDestroyed || inFlight.size || isComposing() || documentIsDirty() ||
          current.version < version || current.version === synchronizedVersion) return
      synchronizedVersion = current.version
      version = current.version
      const doc = richTextToDoc(current.value)
      if (doc.eq(view.state.doc)) return
      emitted = doc
      const { anchor, head } = view.state.selection
      const size = doc.content.size
      const selection = TextSelection.create(doc, Math.min(size, anchor), Math.min(size, head))
      view.updateState(EditorState.create({ doc, selection, plugins }))
    }

    function commit() {
      clearTimeout(timer)
      if (isComposing() || !documentIsDirty()) return
      const previous = emitted
      const doc = view.state.doc
      emitted = doc
      const write = latest.current.save(docToRichText(doc)).then(record => {
        if (record) version = Math.max(version, record.version)
        else if (emitted === doc) emitted = previous
      }).finally(() => {
        inFlight.delete(write)
        sync()
      })
      inFlight.add(write)
    }

    function schedule() {
      clearTimeout(timer)
      timer = setTimeout(commit, 250)
    }

    function applyInlineMarkdown(input?: Transaction) {
      if (latest.current.readOnly) return
      const formatted = inlineMarkdownTransaction(view.state, input)
      if (!formatted) return
      commit()
      view.updateState(view.state.apply(formatted))
      commit()
    }

    function stepHistory(key: 'onUndo' | 'onRedo') {
      const action = latest.current[key]
      if (!action) return false
      commit()
      action()
      return true
    }

    function copy(event: ClipboardEvent, cut: boolean) {
      const { from, to } = view.state.selection
      if (!event.clipboardData || from === to) return false
      event.preventDefault()
      writeRichClipboard(event.clipboardData, [{ type: 'text', title: docToRichText(view.state.doc.cut(from, to)) }])
      if (cut && !latest.current.readOnly && !isComposing()) view.dispatch(view.state.tr.deleteSelection().scrollIntoView())
      return true
    }

    const linkMark = richTextSchema.marks.link
    function activateLink(_view: EditorView, event: MouseEvent): boolean {
      if (event.button > 1) return false
      const newTab = requestsNewTab(event)
      const local = workspaceLinkAt(event.target)
      if (local && latest.current.onOpenWorkspaceLink) {
        event.preventDefault()
        latest.current.onOpenWorkspaceLink(local, newTab)
        return true
      }
      const target = event.target instanceof Element ? event.target : null
      const href = externalLinkAt(target)
      const pageId = target?.closest<HTMLElement>('[data-ln-mention-page]')?.dataset.lnMentionPage
      if (!href && !pageId) return false
      event.preventDefault()
      if (pageId) latest.current.onNavigatePage(pageId, newTab)
      else if (href) latest.current.onOpenExternalLink?.(href)
      return true
    }

    function applyLink(from: number, to: number, href: string) {
      const tr = view.state.tr.removeMark(from, to, linkMark)
      if (href) tr.addMark(from, to, linkMark.create({ href }))
      view.dispatch(tr)
    }

    const win = element.ownerDocument.defaultView
    function editSelectionLink(event: Event) {
      if (latest.current.readOnly || isComposing() || !view.hasFocus()) return
      const selection = element.ownerDocument.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed || !element.contains(selection.anchorNode) || !element.contains(selection.focusNode)) return
      const range = selection.getRangeAt(0).cloneRange()
      const from = view.posAtDOM(range.startContainer, range.startOffset)
      const to = view.posAtDOM(range.endContainer, range.endOffset)
      if (from >= to) return
      event.preventDefault()
      const doc = view.state.doc
      const href = linkMark.isInSet(doc.resolve(from).nodeAfter?.marks ?? [])?.attrs.href ?? ''
      const rect = range.getBoundingClientRect()
      setLinkMenu({
        href, anchor: () => range.collapsed ? rect : range.getBoundingClientRect(),
        submit(href) {
          if (view.state.doc.eq(doc) && (!href || pastedLinkTarget(href) || parseWorkspaceLink(href))) {
            applyLink(from, to, href)
            commit()
          }
          view.focus()
        },
        restore: () => view.focus()
      })
    }

    const view = new EditorView({ mount: element }, {
      state: EditorState.create({ doc: emitted, plugins }),
      editable: () => !latest.current.readOnly,
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr))
        if (!tr.docChanged || isComposing()) return
        if (!tr.getMeta('paste')) applyInlineMarkdown(tr)
        schedule()
      },
      handlePaste(_view, event) {
        if (latest.current.readOnly || isComposing() || !event.clipboardData) return true
        const clip = event.clipboardData
        const plain = latest.current.consumePlainPaste(event.target)
        const { from, to } = view.state.selection
        const text = clip.getData('text/plain').replace(/\r\n|[\r\u2029]/g, '\n')
        if (!plain && pasteWorkspaceLink(view, text, latest.current.resolveWorkspaceLink,
          () => !latest.current.readOnly && !isComposing(), commit)) {
          commit()
          return true
        }
        const href = !plain && from !== to ? pastedLinkTarget(text) : undefined
        if (href) {
          applyLink(from, to, href)
          return true
        }
        const paragraphs = !plain && clip.types.includes('text/html') ? readRichClipboard(clip, true) : undefined
        const markdown = !plain && !clip.types.includes('text/html') && inlineMarkdownPaste(view.state, text)
        if (markdown) {
          view.dispatch(markdown.setMeta('paste', true).scrollIntoView())
          return true
        }
        if (!paragraphs && text && !text.includes('\n')) {
          view.dispatch(view.state.tr.insertText(text).setMeta('paste', true).scrollIntoView())
          return true
        }
        const value: RichText = []
        if (paragraphs) {
          paragraphs.forEach(({ title }, index) => {
            if (index) value.push(['\n'])
            value.push(...title)
          })
        } else if (text) value.push([text])
        if (value.length || paragraphs?.length) {
          view.dispatch(view.state.tr.replaceWith(from, to, richTextToDoc(value).content).setMeta('paste', true).scrollIntoView())
        }
        return true
      },
      handleDOMEvents: {
        keydown(_view, event) {
          if (event.isComposing || event.keyCode === 229 || isComposing()) return false
          if (event.key === 'Tab' || event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) commit()
          latest.current.navigate(event, element)
          return event.defaultPrevented
        },
        compositionstart() {
          commit()
          compositionBase = view.state
          composing = true
          return false
        },
        compositionend() {
          composing = false
          const base = compositionBase
          requestAnimationFrame(() => {
            if (view.isDestroyed || isComposing() || compositionBase !== base) return
            compositionBase = undefined
            if (base && !view.state.doc.eq(base.doc) && !inlineMarkdownTransaction(base)) applyInlineMarkdown()
            schedule()
          })
          return false
        },
        focus() {
          win?.addEventListener('topia:edit-selection-link', editSelectionLink)
          latest.current.onFocus()
          return false
        },
        blur() {
          win?.removeEventListener('topia:edit-selection-link', editSelectionLink)
          commit()
          return false
        },
        copy: (_view, event) => copy(event, false),
        cut: (_view, event) => copy(event, true),
        click: activateLink,
        auxclick: activateLink
      }
    })
    views.set(element, view)
    clipboardSnapshots.set(element, saved => {
      if (isComposing()) throw new Error('请先完成输入法选字再复制表格')
      const doc = view.state.doc
      commit()
      return { value: doc.eq(richTextToDoc(saved)) ? undefined : docToRichText(doc), writes: [...inFlight] }
    })
    element.addEventListener('topia:flush-edit', commit)
    update.current = sync
    editEquationOnActivation(view, event)
    return () => {
      element.removeEventListener('topia:flush-edit', commit)
      win?.removeEventListener('topia:edit-selection-link', editSelectionLink)
      commit()
      views.delete(element)
      clipboardSnapshots.delete(element)
      update.current = undefined
      view.destroy()
    }
  }

  useLayoutEffect(() => {
    const element = mount.current!
    return activateOnInteract(element, event => mountEditor(element, event))
  }, [])

  useLayoutEffect(() => {
    if (update.current) update.current()
    else updateEditorPreview(mount.current!, props.value)
  }, [props.value, props.version])
  useLayoutEffect(() => {
    views.get(mount.current!)?.setProps({ editable: () => !latest.current.readOnly })
  }, [props.readOnly])

  return <>
    <div ref={mount} data-simple-table-text="" data-page-find-text="" role="textbox" tabIndex={0} aria-label={props.label}
      aria-multiline="true" aria-readonly={props.readOnly || undefined} style={{ textAlign: props.alignment }}
      className="selectable-text min-h-8 w-full cursor-text py-1.5 pr-6 pl-2.5 text-[14px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] text-inherit outline-none" />
    {linkMenu && !props.readOnly && <SelectionLinkMenu href={linkMenu.href} anchor={linkMenu.anchor}
      onSubmit={href => { setLinkMenu(null); linkMenu.submit(href) }}
      onClose={reason => { setLinkMenu(null); if (reason === 'escape') linkMenu.restore() }} />}
  </>
}
