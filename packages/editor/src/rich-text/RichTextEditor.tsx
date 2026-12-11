import { activateNow, updateEditorPreview, activateOnApproach } from './deferred-editor.js'
import { clipboardTableText, readRichClipboard, writeRichClipboard } from './clipboard.js'
import { firstTransferredImage } from './clipboard-image.js'
import { dateMentionLabel, readDateMention } from './date-mention.js'
import { deletePageMention, pageMentionDeletionRange } from './page-mention-deletion.js'
import { slashQueryAtEnd } from '../menus/slash-query.js'
import { PastedLinkMenu, type PastedLinkFormat } from '../menus/PastedLinkMenu.js'
import { caretRectAt, caretXAt, extendAtBoundary, offsetAtVisualEdge, stepGrapheme, stepVisualLine, type ExtendSelection } from './keyboard-movement.js'
import { pointerTextPosition } from './pointer-text-position.js'
import { externalLinkAt, pastedLinkTarget, pasteWorkspaceLink, workspaceLinkAt, type ResolveWorkspaceLink } from './paste-link.js'
import { inlineMarkdownPaste, inlineMarkdownTransaction } from './inline-markdown.js'
import { displayEquationSource, editEquationOnActivation, inlineEquationPreview } from './inline-equations.js'
import { blockPrefix, MAX_BLOCK_PREFIX_LENGTH } from './block-shortcuts.js'
import { editorSelection } from './selection-snapshot.js'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, forwardRef } from 'react'
import { baseKeymap, toggleMark } from 'prosemirror-commands'
import { history, redo, undo } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { isInlineFont, isToggleBlock, pageMentionLabel, pageMentionTrigger, pastedMarkdownTable, requestsNewTab, webBookmarkUrl, type BlockType, type ClipboardParagraph,
  type BlockRecord, type CreateReferencedSubpageResult, type DateMention, type InlineFontId, type PageMentionTrigger, type RichText } from '@topia/core/shared'
import { richTextSchema } from './schema.js'
import {
  docToRichText,
  richTextEquals,
  richTextToDoc,
  splitDocAtRange
} from './serializer.js'

export interface SelectionBubbleInfo {
  blockId: string
  anchor: () => DOMRect
  anchorElement?: HTMLElement
  mixedFont?: boolean
  from: number
  to: number
  activeMarks: {
    bold: boolean
    italic: boolean
    underline: boolean
    strike: boolean
    code: boolean
    link: string | null
    color: string | null
    font: InlineFontId | null
  }
}

export interface SlashTriggerInfo {
  blockId: string
  query: string
  anchor: () => DOMRect
  fromPos: number
  toPos: number
}

export interface MentionTriggerInfo {
  blockId: string
  prefix: PageMentionTrigger['prefix']
  query: string
  anchor: () => DOMRect
  fromPos: number
  toPos: number
}

export interface DateTriggerInfo {
  blockId: string
  fromPos: number
  toPos: number
  anchor: () => DOMRect
  expected: string
  date?: DateMention
}

export interface RichTextEditorHandle {
  selectRange: (anchor: number, head: number, caretX?: number) => void
  syncNativeSelection: () => void
  stepGrapheme: (offset: number, direction: 'left' | 'right') => number | null
  stepVisualLine: (offset: number, direction: 'up' | 'down', caretX: number) => number | null
  offsetAtVisualEdge: (edge: 'top' | 'bottom', caretX: number) => number
  caretRectAt: (offset: number, goalX?: number) => ReturnType<typeof caretRectAt> | undefined
  caretXAt: (offset: number) => number
  size: () => number
  selection: (readNative?: boolean) => { anchor: number; head: number } | undefined
  positionAt: (x: number, y: number) => number
  slice: (from: number, to?: number) => RichText
  domRange: (from: number, to: number) => Range | undefined
  nativeSelectionBounds: () => { from: number; to: number } | null
  applyLink: (from: number, to: number, href: string | null) => void
  showReplacement: (title: RichText, caret: number, version?: number) => void
  focusAtStart: () => void
  focusAtEnd: () => void
  focusAtX: (x: number, edge: 'top' | 'bottom') => void
  toggleInlineMark: (markName: 'bold' | 'italic' | 'underline' | 'strike' | 'code') => void
  setLink: (href: string | null) => void
  setColor: (colorValue: string | null) => void
  applyFont: (from: number, to: number, font: InlineFontId | null) => void
  insertMention: (trigger: MentionTriggerInfo, pageId: string, label: string) => void
  stagePageCreation: (trigger: MentionTriggerInfo) => string | undefined
  createMention: (trigger: MentionTriggerInfo, create: (expectedText: string) => Promise<CreateReferencedSubpageResult | undefined>) => Promise<void>
  dismissMention: () => void
  deleteRange: (from: number, to: number) => void
  pageMentionDeletionRange: (from: number, to: number) => { from: number; to: number } | undefined
  replaceCommandText: (from: number, to: number, text: string) => void
  applyDateMention: (trigger: DateTriggerInfo, date: DateMention) => boolean
  isComposing: () => boolean
  flushPendingChange: () => void
  getCurrentRichText: () => RichText
}

interface RichTextEditorProps {
  blockId: string
  blockType: BlockType
  blockVersion?: number
  value?: RichText
  placeholder?: string
  readOnly?: boolean
  className?: string
  onChange: (next: RichText) => Promise<BlockRecord>
  onActivateBlock?: () => boolean
  onSplit: (before: RichText, after: RichText, atStart: boolean) => void
  onBackspaceAtStart: (current: RichText) => void
  onDeleteAtEnd?: (current: RichText) => void
  onIndent: () => void
  onOutdent: () => void
  onUndo?: () => void
  onRedo?: () => void
  onExtendSelection?: ExtendSelection
  onNavigateVertical: (direction: 'up' | 'down', caretX: number) => void
  onNavigateHorizontal?: (direction: 'prev' | 'next') => void
  consumePlainPaste?: (target: EventTarget | null) => boolean
  onPasteMultiLine?: (text: string | ClipboardParagraph[], from: number, to: number) => void
  onPasteImageFile?: (file: File) => void
  onMarkdownPrefix: (type: BlockType, title: RichText, listFormat?: 'letters') => Promise<number>
  onSelectionBubble: (info: SelectionBubbleInfo | null) => void
  onSlashChange: (info: SlashTriggerInfo | null) => void
  onMentionChange?: (info: MentionTriggerInfo | null) => void
  onDateClick?: (info: DateTriggerInfo) => void
  onMentionClick?: (pageId: string, newTab?: boolean) => void
  resolveWorkspaceLink?: ResolveWorkspaceLink
  onOpenExternalLink?: (href: string) => void
  onOpenWorkspaceLink?: (href: string, newTab?: boolean) => void
  onFocusBlock?: (blockId: string) => void
}

export function readEditorPaste(data: DataTransfer, plainOnly: boolean): string | ClipboardParagraph[] | undefined {
  if (!plainOnly && data.getData('text/html')) return readRichClipboard(data, true)
  const text = data.getData('text/plain')
  if (plainOnly && /[\r\n\u2029]/.test(text)) {
    return text.split(/\r\n|[\r\n\u2029]/).map(line => ({ type: 'text', title: line ? [[line]] : [] }))
  }
  if (!plainOnly) {
    const table = pastedMarkdownTable(text)
    if (table) {
      const plain = clipboardTableText(table)
      return [{ type: 'table', table, title: plain ? [[plain]] : [] }]
    }
  }
  return text || undefined
}

const DEBOUNCE_MS = 280

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  function RichTextEditor(props, ref) {
    const mountRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<EditorView | null>(null)
    const propsRef = useRef(props)
    const lastEmittedRef = useRef<RichText>(props.value ?? [])
    const pendingRichTextRef = useRef<RichText | null>(null)
    const inFlightTitleWrites = useRef(new Set<Promise<BlockRecord>>())
    const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    const lastSyncedVersionRef = useRef<number>(props.blockVersion ?? 0)
    const lastLocalEditTimeRef = useRef<number>(0)
    const prefixWritePending = useRef(false)
    const prefixStart = useRef<{ state: EditorState; type: BlockType } | null>(null)
    const verticalGoal = useRef<number | null>(null)
    const composingRef = useRef(false)
    const settleCompositionRef = useRef<(() => void) | null>(null)
    const activeMention = useRef<MentionTriggerInfo | null>(null)
    const dismissedMention = useRef<MentionTriggerInfo | null>(null)
    const creatingMention = useRef(false)
    const [pastedLink, setPastedLink] = useState<{ href: string; view: EditorView; doc: EditorState['doc']; anchor: () => DOMRect } | null>(null)
    propsRef.current = props
    const isEditable = () => !propsRef.current.readOnly && !creatingMention.current

    const restorePrefixStart = () => {
      const view = viewRef.current
      const snapshot = prefixStart.current
      if (!snapshot || !view?.hasFocus() || view.composing || composingRef.current ||
          !view.state.doc.eq(snapshot.state.doc)) return
      if (!view.state.selection.eq(snapshot.state.selection)) {
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 0)))
      }
      const start = view.domAtPos(0, 1)
      view.dom.ownerDocument.getSelection()?.collapse(start.node, start.offset)
    }

    const commitPendingChange = (): void => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      if (pendingRichTextRef.current !== null) {
        const toSend = pendingRichTextRef.current
        pendingRichTextRef.current = null
        lastEmittedRef.current = toSend
        const write = propsRef.current.onChange(toSend)
        inFlightTitleWrites.current.add(write)
        void write.then(record => {
          lastSyncedVersionRef.current = Math.max(lastSyncedVersionRef.current, record.version)
          inFlightTitleWrites.current.delete(write)
          if ((propsRef.current.blockVersion ?? 0) > lastSyncedVersionRef.current) syncSavedTitle()
        }, () => {
          inFlightTitleWrites.current.delete(write)
        })
      }
    }

    const flushPendingChange = (): void => {
      settleCompositionRef.current?.()
      commitPendingChange()
    }

    const scheduleChange = (nextRich: RichText, immediate = false): void => {
      pendingRichTextRef.current = nextRich
      lastLocalEditTimeRef.current = Date.now()
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
        debounceTimerRef.current = null
      }
      if (immediate) {
        commitPendingChange()
        return
      }
      debounceTimerRef.current = setTimeout(() => {
        flushPendingChange()
      }, DEBOUNCE_MS)
    }

    const selectionAnchor = (view: EditorView, from: number, to: number): (() => DOMRect) => {
      const measure = () => {
        const size = view.state.doc.content.size
        const start = view.coordsAtPos(Math.min(from, size)), end = view.coordsAtPos(Math.min(to, size))
        return new DOMRect(Math.min(start.left, end.left), Math.min(start.top, end.top),
          Math.max(2, Math.max(start.right, end.right) - Math.min(start.left, end.left)),
          Math.max(16, Math.max(start.bottom, end.bottom) - Math.min(start.top, end.top)))
      }
      const initial = measure()
      return () => view.isDestroyed ? initial : measure()
    }

    const emitBubbleState = (view: EditorView): void => {
      const { selection } = view.state
      // Chromium can synchronize its DOM selection again after the link input receives focus.
      // Preserve the original endpoints while the user edits that input.
      const bubble = document.activeElement?.closest<HTMLElement>('[data-editor-menu="bubble"]')
      if (bubble?.dataset.blockOwner === propsRef.current.blockId && !view.hasFocus()) return
      if (selection.empty || !view.hasFocus()) {
        propsRef.current.onSelectionBubble(null)
        return
      }
      const hasMark = (markName: string): boolean => {
        const markType = richTextSchema.marks[markName]
        if (!markType) return false
        return view.state.doc.rangeHasMark(selection.from, selection.to, markType)
      }

      let linkHref: string | null = null
      let colorVal: string | null = null
      const fonts = new Set<InlineFontId | null>()
      view.state.doc.nodesBetween(selection.from, selection.to, (node) => {
        if (node.isText) {
          const value = node.marks.find(mark => mark.type === richTextSchema.marks.font)?.attrs.value
          fonts.add(isInlineFont(value) ? value : null)
        }
        for (const m of node.marks) {
          if (m.type.name === 'link') linkHref = String(m.attrs.href || '')
          if (m.type.name === 'color') colorVal = String(m.attrs.value || '')
        }
      })

      propsRef.current.onSelectionBubble({
        blockId: propsRef.current.blockId,
        anchor: selectionAnchor(view, selection.from, selection.to),
        anchorElement: view.dom,
        from: selection.from,
        to: selection.to,
        mixedFont: fonts.size > 1,
        activeMarks: {
          bold: hasMark('bold'),
          italic: hasMark('italic'),
          underline: hasMark('underline'),
          strike: hasMark('strike'),
          code: hasMark('code'),
          link: linkHref,
          color: colorVal,
          font: fonts.size === 1 ? fonts.values().next().value ?? null : null
        }
      })
    }

    const closeMention = (suppress = false): void => {
      if (!activeMention.current) return
      if (suppress) dismissedMention.current = activeMention.current
      activeMention.current = null
      propsRef.current.onMentionChange?.(null)
    }

    const detectTriggers = (view: EditorView, insertedText = false): void => {
      if (composingRef.current || view.composing || !view.hasFocus() || propsRef.current.readOnly) return
      const { selection } = view.state
      if (!selection.empty) {
        propsRef.current.onSlashChange(null)
        closeMention()
        return
      }
      const { doc, schema } = view.state
      const textBefore = doc.textBetween(0, selection.from, '', '\n')

      // 1. Slash command trigger
      const query = slashQueryAtEnd(textBefore)
      if (query !== undefined) {
        const fromPos = Math.max(0, selection.from - (query.length + 1))
        closeMention()
        propsRef.current.onSlashChange({
          blockId: propsRef.current.blockId,
          query,
          fromPos,
          toPos: selection.from,
          anchor: selectionAnchor(view, selection.from, selection.from)
        })
        return
      }
      propsRef.current.onSlashChange(null)

      if (!propsRef.current.onMentionChange) return
      const trigger = pageMentionTrigger(textBefore)
      const dismissed = dismissedMention.current
      if (dismissed) {
        const end = dismissed.fromPos + dismissed.prefix.length
        if (end > doc.content.size || doc.textBetween(dismissed.fromPos, end, '', '\n') !== dismissed.prefix) {
          dismissedMention.current = null
        }
      }

      const current = activeMention.current
      if (!trigger || (dismissedMention.current?.fromPos === trigger.from && dismissedMention.current.prefix === trigger.prefix) ||
          (!insertedText && (!current || current.fromPos !== trigger.from || current.prefix !== trigger.prefix)) ||
          [schema.marks.code, schema.marks.mention, schema.marks.link].some(mark =>
            doc.rangeHasMark(trigger.from, trigger.from + trigger.prefix.length, mark))) {
        closeMention()
        return
      }
      if (current?.fromPos === trigger.from && current.toPos === selection.from && current.query === trigger.query) return
      activeMention.current = {
        blockId: propsRef.current.blockId, prefix: trigger.prefix, query: trigger.query,
        fromPos: trigger.from, toPos: selection.from, anchor: selectionAnchor(view, selection.from, selection.from)
      }
      propsRef.current.onMentionChange(activeMention.current)
    }

    const applyLink = (from: number, to: number, href: string | null): void => {
      const view = viewRef.current
      if (!view || from === to) return
      const mark = richTextSchema.marks.link
      view.dispatch(href ? view.state.tr.addMark(from, to, mark.create({ href }))
        : view.state.tr.removeMark(from, to, mark))
      flushPendingChange()
    }

    const mentionView = (trigger: MentionTriggerInfo): EditorView | undefined => {
      const view = viewRef.current
      if (!view || !view.editable || !view.hasFocus() || composingRef.current || view.composing || activeMention.current !== trigger) return
      const { fromPos, toPos, prefix, query } = trigger
      const { doc, selection } = view.state
      if (selection.empty && selection.from === toPos && doc.textBetween(fromPos, toPos, '', '\n') === prefix + query) return view
    }

    const showCommittedText = (view: EditorView, title: RichText, caret: number): void => {
      const doc = richTextToDoc(title)
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
      tr.setSelection(TextSelection.create(tr.doc, Math.min(caret, doc.content.size))).setStoredMarks([])
      view.updateState(view.state.apply(tr))
      lastEmittedRef.current = title
    }

    const stagePageCreation = (trigger: MentionTriggerInfo) => {
      const view = mentionView(trigger)
      if (!view || trigger.prefix === '@') return
      const { doc } = view.state
      const expectedText = doc.textBetween(0, doc.content.size, '', '\n')
      flushPendingChange()
      closeMention()
      return { view, expectedText }
    }

    function ensureView() {
      activateNow(mountRef.current)
      return viewRef.current
    }

    useImperativeHandle(ref, () => ({
      selectRange(anchor, head, caretX) {
        const view = ensureView()
        if (!view) return
        verticalGoal.current = caretX ?? null
        if (view.editable) view.focus()
        else view.dom.focus({ preventScroll: true })
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)))
        if (!view.editable) {
          const start = view.domAtPos(anchor), end = view.domAtPos(head)
          view.dom.ownerDocument.getSelection()?.setBaseAndExtent(start.node, start.offset, end.node, end.offset)
        }
      },
      syncNativeSelection() {
        const view = viewRef.current
        if (!view?.hasFocus() || !isEditable() || view.composing || composingRef.current) return
        const { anchor, head } = editorSelection(view)
        const selection = view.state.selection
        if (anchor !== selection.anchor || head !== selection.head) {
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)))
        } else emitBubbleState(view)
      },
      stepGrapheme: (offset, direction) => stepGrapheme(viewRef.current?.state.doc ?? richTextToDoc(propsRef.current.value), offset, direction),
      stepVisualLine(offset, direction, x) {
        const view = ensureView()
        return view ? stepVisualLine(view, offset, direction, x) : null
      },
      offsetAtVisualEdge(edge, x) {
        const view = ensureView()
        return view ? offsetAtVisualEdge(view, edge, x) : 0
      },
      caretRectAt(offset, goalX) {
        const view = ensureView()
        return view ? caretRectAt(view, offset, goalX) : undefined
      },
      caretXAt(offset) {
        const view = ensureView()
        return view ? caretXAt(view, offset) : 0
      },
      size: () => viewRef.current?.state.doc.content.size ?? richTextToDoc(propsRef.current.value).content.size,
      selection: readNative => {
        const view = viewRef.current
        return view ? editorSelection(view, readNative) : undefined
      },
      positionAt(x, y) {
        const view = ensureView()
        if (!view) return 0
        return pointerTextPosition(view, x, y)
      },
      slice(from, to) {
        const doc = viewRef.current?.state.doc ?? richTextToDoc(propsRef.current.value)
        return docToRichText(doc.cut(from, to))
      },
      domRange(from, to) {
        const view = ensureView()
        if (!view) return
        const start = view.domAtPos(from), end = view.domAtPos(to)
        const range = document.createRange()
        range.setStart(start.node, start.offset)
        range.setEnd(end.node, end.offset)
        return range
      },
      nativeSelectionBounds() {
        const view = viewRef.current
        const selection = window.getSelection()
        if (!view?.hasFocus() || !selection?.rangeCount || selection.isCollapsed) return null
        const range = selection.getRangeAt(0)
        if (!view.dom.contains(range.commonAncestorContainer)) return null
        return {
          from: view.posAtDOM(range.startContainer, range.startOffset),
          to: view.posAtDOM(range.endContainer, range.endOffset)
        }
      },
      applyLink,
      showReplacement(title, caret, version) {
        const view = ensureView()
        if (!view) return
        if (version === undefined || version >= lastSyncedVersionRef.current) {
          if (version !== undefined) lastSyncedVersionRef.current = version
          showCommittedText(view, title, caret)
        }
        view.focus()
      },
      focusAtStart() {
        const view = ensureView()
        if (!view) return
        view.focus()
        const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, 0))
        view.dispatch(tr)
      },
      focusAtEnd() {
        const view = ensureView()
        if (!view) return
        view.focus()
        const end = view.state.doc.content.size
        const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, end))
        view.dispatch(tr)
      },
      focusAtX(x: number, edge: 'top' | 'bottom') {
        const view = ensureView()
        if (!view) return
        view.focus()
        const domRect = view.dom.getBoundingClientRect()
        const targetY = edge === 'top' ? domRect.top + 8 : domRect.bottom - 8
        const posInfo = view.posAtCoords({ left: x, top: targetY })
        const pos = posInfo ? posInfo.pos : edge === 'top' ? 0 : view.state.doc.content.size
        const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
        view.dispatch(tr)
      },
      toggleInlineMark(markName) {
        const view = ensureView()
        if (!view) return
        const markType = richTextSchema.marks[markName]
        if (!markType) return
        toggleMark(markType)(view.state, view.dispatch)
        flushPendingChange()
        view.focus()
      },
      setLink(href) {
        const view = ensureView()
        if (!view) return
        const { from, to } = view.state.selection
        if (from === to) return
        applyLink(from, to, href)
        view.focus()
      },
      setColor(colorValue) {
        const view = ensureView()
        if (!view || !isEditable() || view.composing || composingRef.current) return
        const { anchor, head } = editorSelection(view)
        const from = Math.min(anchor, head), to = Math.max(anchor, head)
        if (from === to) return
        flushPendingChange()
        const markType = richTextSchema.marks.color
        let tr = view.state.tr
          .setSelection(TextSelection.create(view.state.doc, anchor, head))
          .removeMark(from, to, markType)
        if (colorValue && colorValue !== 'default') {
          tr = tr.addMark(from, to, markType.create({ value: colorValue }))
        }
        if (!tr.doc.eq(view.state.doc)) view.dispatch(tr)
        flushPendingChange()
        view.focus()
      },
      applyFont(from, to, font) {
        const view = ensureView()
        if (!view || !isEditable() || composingRef.current || view.composing ||
            from < 0 || from >= to || to > view.state.doc.content.size || (font !== null && !isInlineFont(font))) return
        flushPendingChange()
        const reversed = view.state.selection.anchor > view.state.selection.head
        const markType = richTextSchema.marks.font
        const tr = view.state.tr
          .setSelection(TextSelection.create(view.state.doc, reversed ? to : from, reversed ? from : to))
          .removeMark(from, to, markType)
        if (font) tr.addMark(from, to, markType.create({ value: font }))
        if (!tr.doc.eq(view.state.doc)) view.dispatch(tr)
        flushPendingChange()
        view.focus()
      },
      insertMention(trigger, pageId, label) {
        const view = mentionView(trigger)
        if (!view) return
        const { fromPos, toPos } = trigger
        const { doc } = view.state
        // Commit the actual typed query before replacing it, even within the save debounce.
        flushPendingChange()
        closeMention()
        const title = pageMentionLabel(label)
        const mentionNode = richTextSchema.text(title, [
          richTextSchema.marks.mention.create({ pageId, labelSnapshot: title })
        ])
        const nextCharacter = doc.textBetween(toPos, Math.min(toPos + 1, doc.content.size), '', '\n')
        const nodes = /\s/.test(nextCharacter) ? [mentionNode] : [mentionNode, richTextSchema.text(' ')]
        const tr = view.state.tr.replaceWith(fromPos, toPos, nodes)
        tr.setSelection(TextSelection.create(tr.doc, fromPos + nodes.reduce((sum, node) => sum + node.nodeSize, 0)))
        tr.setStoredMarks([]).setMeta('literalClipboardText', true)
        view.dispatch(tr)
        view.focus()
      },
      stagePageCreation: trigger => stagePageCreation(trigger)?.expectedText,
      async createMention(trigger, create) {
        const staged = stagePageCreation(trigger)
        if (!staged) return
        const { view, expectedText } = staged
        // The saved range must stay stable until the page and the reference commit together.
        creatingMention.current = true
        view.setProps({ editable: isEditable })
        const owner = view.dom.ownerDocument
        let leftEditor = false
        const noteFocusChange = (event: Event): void => {
          if (event.target instanceof Node && !view.dom.contains(event.target)) leftEditor = true
        }
        owner.addEventListener('focusin', noteFocusChange)
        owner.addEventListener('pointerdown', noteFocusChange, true)
        try {
          const result = await create(expectedText)
          if (!result || view.isDestroyed || result.source.version < lastSyncedVersionRef.current) return
          lastSyncedVersionRef.current = result.source.version
          showCommittedText(view, result.source.properties.title ?? [], result.caret)
        } finally {
          owner.removeEventListener('focusin', noteFocusChange)
          owner.removeEventListener('pointerdown', noteFocusChange, true)
          creatingMention.current = false
          if (!view.isDestroyed) {
            view.setProps({ editable: isEditable })
            if (!leftEditor && isEditable() && (owner.activeElement === owner.body || view.hasFocus())) view.focus()
          }
        }
      },
      dismissMention() { closeMention(true) },
      deleteRange(from, to) {
        const view = ensureView()
        if (!view) return
        const safeFrom = Math.max(0, Math.min(from, view.state.doc.content.size))
        const safeTo = Math.max(safeFrom, Math.min(to, view.state.doc.content.size))
        view.dispatch(view.state.tr.delete(safeFrom, safeTo))
        flushPendingChange()
        view.focus()
      },
      replaceCommandText(from, to, text) {
        const view = ensureView()
        if (!view || !isEditable() || view.composing || composingRef.current) return
        view.focus()
        view.dispatch(view.state.tr.insertText(text, from, to))
        detectTriggers(view, true)
      },
      applyDateMention({ fromPos, toPos, expected, date: previous }, date) {
        const view = ensureView()
        if (!view || !isEditable() || view.composing || composingRef.current) return false
        const doc = view.state.doc
        if (toPos > doc.content.size || doc.textBetween(fromPos, toPos, '', '\n') !== expected) return false
        const text = dateMentionLabel(date)
        const marks = doc.nodeAt(fromPos)?.marks.filter(mark => mark.type !== richTextSchema.marks.storedAnnotation) ?? []
        const node = richTextSchema.text(text, [...marks, richTextSchema.marks.storedAnnotation.create({ decorations: [['d', date]] })])
        const next = doc.textBetween(toPos, Math.min(toPos + 1, doc.content.size), '', '\n')
        const trailing = !previous && !/\s/.test(next)
        const transaction = view.state.tr.replaceWith(fromPos, toPos, trailing ? [node, richTextSchema.text(' ')] : node)
        transaction.setSelection(TextSelection.create(transaction.doc, fromPos + text.length + Number(trailing)))
          .setStoredMarks([]).setMeta('literalClipboardText', true)
        view.dispatch(transaction)
        flushPendingChange()
        view.focus()
        return true
      },
      isComposing: () => composingRef.current || Boolean(viewRef.current?.composing),
      pageMentionDeletionRange(from, to) {
        const doc = viewRef.current?.state.doc
        if (doc && from >= 0 && to > from && to <= doc.content.size) return pageMentionDeletionRange(doc, from, to)
      },
      flushPendingChange,
      getCurrentRichText() {
        const view = viewRef.current
        return view ? docToRichText(view.state.doc) : propsRef.current.value ?? []
      }
    }))

    function mountEditor(mount: HTMLElement, event?: Event) {
      const initialDoc = richTextToDoc(propsRef.current.value)
      lastEmittedRef.current = propsRef.current.value ?? []

      const state = EditorState.create({
        doc: initialDoc,
        schema: richTextSchema,
        plugins: [
          history(),
          inlineEquationPreview(),
          keymap({
            'Mod-b': toggleMark(richTextSchema.marks.bold),
            'Mod-i': toggleMark(richTextSchema.marks.italic),
            'Mod-u': toggleMark(richTextSchema.marks.underline),
            'Mod-Shift-s': toggleMark(richTextSchema.marks.strike),
            'Mod-e': toggleMark(richTextSchema.marks.code),
            'Mod-z': (st, dispatch) => {
              if (propsRef.current.onUndo) {
                flushPendingChange()
                propsRef.current.onUndo()
                return true
              }
              return undo(st, dispatch)
            },
            'Ctrl-z': (st, dispatch) => {
              if (propsRef.current.onUndo) {
                flushPendingChange()
                propsRef.current.onUndo()
                return true
              }
              return undo(st, dispatch)
            },
            'Mod-Shift-z': (st, dispatch) => {
              if (propsRef.current.onRedo) {
                flushPendingChange()
                propsRef.current.onRedo()
                return true
              }
              return redo(st, dispatch)
            },
            'Ctrl-Shift-z': (st, dispatch) => {
              if (propsRef.current.onRedo) {
                flushPendingChange()
                propsRef.current.onRedo()
                return true
              }
              return redo(st, dispatch)
            },
            'Ctrl-y': (st, dispatch) => {
              if (propsRef.current.onRedo) {
                flushPendingChange()
                propsRef.current.onRedo()
                return true
              }
              return redo(st, dispatch)
            },
            'Shift-Enter': (st, dispatch) => {
              if (dispatch) {
                dispatch(st.tr.replaceSelectionWith(richTextSchema.nodes.hard_break.create()))
              }
              return true
            },
            Enter: (st, _dispatch, view) => {
              if (composingRef.current || view?.composing) return false
              // A single undo of the split must restore the text just typed.
              flushPendingChange()
              const current = view?.state ?? st
              const { anchor, head } = view ? editorSelection(view) : current.selection
              const from = Math.min(anchor, head), to = Math.max(anchor, head)
              const { before, after } = splitDocAtRange(current.doc, from, to)
              propsRef.current.onSlashChange(null)
              closeMention()
              propsRef.current.onSplit(before, after, to === 0 && current.doc.content.size > 0)
              return true
            },
            Backspace: (st, _dispatch, view) => {
              if (composingRef.current) return false
              if (view && deletePageMention(view, 'backward', flushPendingChange)) return true
              if (st.selection.empty && st.selection.from === 0) {
                flushPendingChange()
                propsRef.current.onBackspaceAtStart(docToRichText(st.doc))
                return true
              }
              return false
            },
            Delete: (st, _dispatch, view) => {
              if (composingRef.current) return false
              if (view && deletePageMention(view, 'forward', flushPendingChange)) return true
              if (
                st.selection.empty &&
                st.selection.from === st.doc.content.size &&
                propsRef.current.onDeleteAtEnd
              ) {
                flushPendingChange()
                propsRef.current.onDeleteAtEnd(docToRichText(st.doc))
                return true
              }
              return false
            },
            Tab: () => {
              if (composingRef.current) return false
              flushPendingChange()
              propsRef.current.onIndent()
              return true
            },
            'Shift-Tab': () => {
              if (composingRef.current) return false
              flushPendingChange()
              propsRef.current.onOutdent()
              return true
            },
            ArrowLeft: (st) => {
              if (composingRef.current || !st.selection.empty) return false
              if (st.selection.from === 0 && propsRef.current.onNavigateHorizontal) {
                flushPendingChange()
                propsRef.current.onNavigateHorizontal('prev')
                return true
              }
              return false
            },
            ArrowRight: (st) => {
              if (composingRef.current || !st.selection.empty) return false
              if (
                st.selection.from === st.doc.content.size &&
                propsRef.current.onNavigateHorizontal
              ) {
                flushPendingChange()
                propsRef.current.onNavigateHorizontal('next')
                return true
              }
              return false
            },
            ArrowUp: (st, _dispatch, view) => {
              if (!view || composingRef.current || view.composing || !st.selection.empty) return false
              const coords = view.coordsAtPos(st.selection.from)
              const domRect = view.dom.getBoundingClientRect()
              if (coords.top - domRect.top < 14) {
                flushPendingChange()
                propsRef.current.onNavigateVertical('up', coords.left)
                return true
              }
              return false
            },
            ArrowDown: (st, _dispatch, view) => {
              if (!view || composingRef.current || view.composing || !st.selection.empty) return false
              const coords = view.coordsAtPos(st.selection.from)
              const domRect = view.dom.getBoundingClientRect()
              if (domRect.bottom - coords.bottom < 14) {
                flushPendingChange()
                propsRef.current.onNavigateVertical('down', coords.left)
                return true
              }
              return false
            }
          }),
          keymap(baseKeymap)
        ]
      })

      let compositionBase: EditorState | undefined
      let deferredCompositionDoc: EditorState['doc'] | undefined
      function applyInlineMarkdown(view: EditorView, input?: Transaction): boolean {
        if (propsRef.current.readOnly) return false
        const formatted = inlineMarkdownTransaction(view.state, input)
        if (!formatted) return false
        // Undo returns the exact delimiters and inline marks the user typed.
        scheduleChange(docToRichText(view.state.doc), true)
        view.updateState(view.state.apply(formatted))
        scheduleChange(docToRichText(view.state.doc), true)
        detectTriggers(view)
        emitBubbleState(view)
        return true
      }
      const startsWithPrefix = (st: EditorState, type: BlockType) =>
        blockPrefix(st.doc.textBetween(0, Math.min(MAX_BLOCK_PREFIX_LENGTH, st.doc.content.size), '', '\n'), type)
      const equationAt = (st: EditorState, type: BlockType) =>
        type === 'text' && !st.doc.rangeHasMark(0, st.doc.content.size, richTextSchema.marks.code)
          ? displayEquationSource(st.doc.textBetween(0, st.doc.content.size, '', '\n')) : undefined

      let committedPrefix: { type: BlockType; version: number } | undefined
      function convertPrefix(view: EditorView, previous: EditorState): boolean {
        const savedVersion = propsRef.current.blockVersion ?? 0
        const current = committedPrefix && committedPrefix.version > savedVersion ? committedPrefix :
          { type: propsRef.current.blockType, version: savedVersion }
        if (composingRef.current || view.composing || prefixWritePending.current || propsRef.current.readOnly ||
            current.version < lastSyncedVersionRef.current || startsWithPrefix(previous, current.type) ||
            equationAt(previous, current.type)) return false
        const prefix = startsWithPrefix(view.state, current.type)
        const latex = equationAt(view.state, current.type)
        if (!prefix && !latex) return false
        const type = prefix?.type ?? 'equation'

        // Persist the literal input first so undo of the atomic conversion restores it.
        const before = view.state.doc
        prefixWritePending.current = true
        scheduleChange(docToRichText(before), true)
        const tr = prefix ? view.state.tr.delete(0, prefix.length) :
          view.state.tr.insertText(latex!, 0, before.content.size)
        const changedThrough = before.content.findDiffEnd(previous.doc.content)?.a
        const keepAtStart = prefix && tr.doc.content.size > 0 &&
          (tr.doc.textContent === previous.doc.textContent || (changedThrough !== undefined && changedThrough <= prefix.length))
        if (keepAtStart) tr.setSelection(TextSelection.create(tr.doc, 0))
        const stripped = view.state.apply(tr)
        prefixStart.current = keepAtStart ? { state: stripped, type } : null
        view.updateState(stripped)
        if (keepAtStart) restorePrefixStart()
        const title = docToRichText(stripped.doc)
        lastEmittedRef.current = title
        propsRef.current.onSlashChange(null)
        closeMention()
        void propsRef.current.onMarkdownPrefix(type, title, prefix?.listFormat).then(version => {
          lastSyncedVersionRef.current = Math.max(lastSyncedVersionRef.current, version)
          committedPrefix = { type, version }
          prefixWritePending.current = false
          restorePrefixStart()
          if (!view.isDestroyed && !view.state.doc.eq(stripped.doc)) {
            convertPrefix(view, stripped)
          }
        }, () => {
          prefixWritePending.current = false
          prefixStart.current = null
          if (view.isDestroyed) return
          const restored = view.state.apply(prefix ? view.state.tr.insert(0, before.cut(0, prefix.length).content) :
            view.state.tr.replaceWith(0, view.state.doc.content.size, before.content))
          view.updateState(restored)
          scheduleChange(docToRichText(restored.doc), true)
        })
        return true
      }

      function finishComposition(view: EditorView) {
        const base = compositionBase
        if (!base || composingRef.current || view.composing) return
        compositionBase = undefined
        const pending = deferredCompositionDoc === view.state.doc
        deferredCompositionDoc = undefined
        if (base.doc.eq(view.state.doc)) return
        if (convertPrefix(view, base)) return
        if (!inlineMarkdownTransaction(base) && applyInlineMarkdown(view)) return
        if (pending) scheduleChange(docToRichText(view.state.doc), true)
        detectTriggers(view, true)
      }

      function copySelection(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
        flushPendingChange()
        const selection = view.dom.ownerDocument.getSelection()
        if (!event.clipboardData || !selection?.rangeCount || selection.isCollapsed) return false
        const range = selection.getRangeAt(0)
        if (!view.dom.contains(range.commonAncestorContainer)) return false
        const from = view.posAtDOM(range.startContainer, range.startOffset)
        const to = view.posAtDOM(range.endContainer, range.endOffset)
        if (from === to) return false
        event.preventDefault()
        writeRichClipboard(event.clipboardData, [{ type: 'text', title: docToRichText(view.state.doc.cut(from, to)) }])
        if (cut && view.editable && !view.composing && !composingRef.current) {
          view.dispatch(view.state.tr.delete(from, to).setMeta('uiEvent', 'cut').scrollIntoView())
        }
        return true
      }

      function activateLink(view: EditorView, event: MouseEvent): boolean {
        if (event.button > 1) return false
        const { onOpenWorkspaceLink, onMentionClick, onOpenExternalLink } = propsRef.current
        const dateElement = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-ln-date]')
        if (event.button === 0 && dateElement && isEditable() && propsRef.current.onDateClick && window.getSelection()?.isCollapsed) {
          const date = readDateMention(dateElement.dataset.lnDate)
          if (date) {
            const fromPos = view.posAtDOM(dateElement, 0)
            const toPos = view.posAtDOM(dateElement, dateElement.childNodes.length)
            propsRef.current.onDateClick({ blockId: propsRef.current.blockId, date, fromPos, toPos,
              anchor: () => dateElement.getBoundingClientRect(), expected: view.state.doc.textBetween(fromPos, toPos, '', '\n') })
            event.preventDefault()
            return true
          }
        }
        const link = workspaceLinkAt(event.target)
        if (link && onOpenWorkspaceLink) {
          event.preventDefault()
          onOpenWorkspaceLink(link, requestsNewTab(event))
          return true
        }
        const href = externalLinkAt(event.target)
        if (href && onOpenExternalLink) {
          event.preventDefault()
          onOpenExternalLink(href)
          return true
        }
        const pageId = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-ln-mention-page]')?.dataset.lnMentionPage
        if (!pageId || !onMentionClick) return false
        event.preventDefault()
        onMentionClick(pageId, requestsNewTab(event))
        return true
      }

      const view = new EditorView({ mount }, {
        state,
        editable: isEditable,
        attributes: () => {
          const attrs: Record<string, string> = {
            class: 'ln-pm-editor selectable-text focus:outline-none',
            'data-placeholder': propsRef.current.placeholder ?? ''
          }
          if (!isEditable()) attrs.tabindex = '-1'
          return attrs
        },
        handlePaste: (view, event) => {
          const clip = event.clipboardData
          if (!clip) return false

          if (propsRef.current.readOnly || composingRef.current || view.composing) return true
          const plain = propsRef.current.consumePlainPaste?.(event.target) ?? false
          const image = firstTransferredImage(clip, plain)
          if (image && propsRef.current.onPasteImageFile) {
            event.preventDefault()
            flushPendingChange()
            propsRef.current.onPasteImageFile(image)
            return true
          }

          const { from, to } = view.state.selection
          const text = clip.getData('text/plain')
          if (!plain && propsRef.current.blockType === 'text' && from === 0 && to === view.state.doc.content.size &&
              !clip.getData('text/html') && displayEquationSource(text)) {
            event.preventDefault()
            flushPendingChange()
            view.dispatch(view.state.tr.insertText(text.replace(/\r\n?/g, '\n'), from, to).setMeta('uiEvent', 'paste'))
            return true
          }
          if (!plain && pasteWorkspaceLink(view, text, propsRef.current.resolveWorkspaceLink,
            () => !propsRef.current.readOnly && !composingRef.current && !view.composing)) {
            flushPendingChange()
            return true
          }
          const href = !plain && from !== to ? pastedLinkTarget(text) : undefined
          if (href) {
            flushPendingChange()
            applyLink(from, to, href)
            event.preventDefault()
            return true
          }
          const inserted = readEditorPaste(clip, plain)
          if (inserted === undefined) return plain || clip.types.includes('text/html')
          const pastedUrl = !plain && typeof inserted === 'string' && inserted === inserted.trim() && webBookmarkUrl(inserted)
          if (pastedUrl && typeof inserted === 'string') {
            const offerFormats = !view.state.doc.content.size && propsRef.current.blockType === 'text' && propsRef.current.onPasteMultiLine
            const end = from + inserted.length
            const mark = richTextSchema.marks.link.create({ href: inserted })
            const tr = view.state.tr.replaceWith(from, to, richTextSchema.text(inserted, mark.addToSet(view.state.selection.$from.marks())))
            tr.setSelection(TextSelection.create(tr.doc, end)).setStoredMarks([])
            flushPendingChange()
            view.dispatch(tr.setMeta('literalClipboardText', true).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
            if (offerFormats) setPastedLink({ href: pastedUrl, view, doc: view.state.doc, anchor: selectionAnchor(view, from, from) })
            event.preventDefault()
            return true
          }
          const structural = typeof inserted === 'string'
            ? /[\r\n\u2029]/.test(inserted) : inserted.length > 1 || inserted[0]?.type !== 'text' || Boolean(inserted[0]?.format)
          if (structural && propsRef.current.onPasteMultiLine) {
            event.preventDefault()
            propsRef.current.onPasteMultiLine(inserted, from, to)
            return true
          }
          if (structural) return false
          flushPendingChange()
          const tr = typeof inserted === 'string'
            ? (!plain && inlineMarkdownPaste(view.state, inserted)) || view.state.tr.insertText(inserted, from, to)
            : view.state.tr.replaceWith(from, to, richTextToDoc(inserted[0].title).content)
          // Formatted clipboard content and explicit paste-as-text are literal.
          // Ordinary text paste follows the same Markdown shortcuts as typing.
          tr.setMeta('literalClipboardText', plain || typeof inserted !== 'string')
          view.dispatch(tr.setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
          event.preventDefault()
          return true
        },
        handleDOMEvents: {
          keydown: (view, event) => {
            if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape'].includes(event.key)) {
              prefixStart.current = null
            }
            if (creatingMention.current) { event.preventDefault(); return true }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
              if (event.isComposing || event.keyCode === 229 || composingRef.current || view.composing) return false
              const props = propsRef.current
              if (isToggleBlock(propsRef.current.blockType) || (propsRef.current.blockType === 'to_do' && !propsRef.current.readOnly)) {
                event.preventDefault()
                if (!event.repeat) {
                  flushPendingChange()
                  propsRef.current.onActivateBlock?.()
                }
                return true
              }
            }
            return extendAtBoundary(view, event, composingRef.current, verticalGoal, propsRef.current.onExtendSelection)
          },
          pointerdown: () => { prefixStart.current = null; verticalGoal.current = null; return false },
          copy: (view, event) => copySelection(view, event, false),
          cut: (view, event) => copySelection(view, event, true),
          compositionstart: view => {
            setPastedLink(null)
            finishComposition(view)
            flushPendingChange()
            deferredCompositionDoc = undefined
            compositionBase = view.state
            composingRef.current = true
            return false
          },
          compositionend: () => {
            composingRef.current = false
            const base = compositionBase
            requestAnimationFrame(() => {
              if (compositionBase === base && viewRef.current === view) finishComposition(view)
            })
            return false
          },
          click: activateLink,
          auxclick: activateLink,
          focus: () => {
            propsRef.current.onFocusBlock?.(propsRef.current.blockId)
            return false
          },
          blur: (view, event) => {
            finishComposition(view)
            verticalGoal.current = null
            flushPendingChange()
            const next = event.relatedTarget
            if (!(next instanceof Element && next.closest('[data-editor-menu="pasted-link"]'))) setPastedLink(null)
            if (!(next instanceof Element && next.closest('[data-editor-menu="bubble"], [data-editor-menu="link"]'))) {
              propsRef.current.onSelectionBubble(null)
            }
            propsRef.current.onSlashChange(null)
            closeMention(true)
            return false
          }
        },
        dispatchTransaction(tr) {
          const previousState = view.state
          const nextState = previousState.apply(tr)
          view.updateState(nextState)
          if (tr.docChanged || !previousState.selection.eq(nextState.selection)) setPastedLink(null)

          if (tr.docChanged && tr.getMeta('literalClipboardText')) {
            scheduleChange(docToRichText(nextState.doc), true)
            closeMention()
            detectTriggers(view)
            emitBubbleState(view)
            return
          }
          if (tr.docChanged) {
            // Candidate text can stay on screen much longer than the save debounce.
            // Keep it inside the EditorView until the IME commits or cancels it.
            if (composingRef.current || view.composing) {
              deferredCompositionDoc = nextState.doc
              return
            }
            if (convertPrefix(view, previousState)) return
            if (!tr.getMeta('inlineMarkdownParsed') && applyInlineMarkdown(view, tr)) return

            const nextRich = docToRichText(nextState.doc)
            scheduleChange(nextRich, false)
            let insertedAtCaret = false
            tr.mapping.maps.at(-1)?.forEach((_from, _to, start, end) => {
              if (start < end && end === nextState.selection.from) insertedAtCaret = true
            })
            detectTriggers(view, insertedAtCaret)
          }

          if (tr.selectionSet && !tr.docChanged) {
            if (activeMention.current?.toPos !== nextState.selection.from) closeMention()
            detectTriggers(view)
          }

          if (tr.selectionSet || tr.docChanged) {
            emitBubbleState(view)
          }
        }
      })

      viewRef.current = view
      settleCompositionRef.current = () => finishComposition(view)
      view.dom.addEventListener('topia:flush-edit', flushPendingChange)
      editEquationOnActivation(view, event)
      return () => {
        view.dom.removeEventListener('topia:flush-edit', flushPendingChange)
        flushPendingChange()
        settleCompositionRef.current = null
        view.destroy()
        viewRef.current = null
      }
    }

    useLayoutEffect(() => {
      const element = mountRef.current!
      return activateOnApproach(element, event => mountEditor(element, event))
    }, [props.blockId])

    useLayoutEffect(() => {
      updateEditorPreview(mountRef.current!, props.value)
    }, [props.blockType, props.value, props.blockId])

    useLayoutEffect(() => {
      if (prefixStart.current?.type !== props.blockType) return
      // The disclosure button and heading margins can move DOM selection during the type refresh.
      restorePrefixStart()
      prefixStart.current = null
    }, [props.blockType])

    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      view.dom.setAttribute('data-placeholder', props.placeholder ?? '')
      view.setProps({ editable: isEditable })
    }, [props.placeholder, props.readOnly])

    // Sync external value updates (Undo/Redo, Synced Block, MCP) without clobbering active typing or IME
    function syncSavedTitle() {
      const view = viewRef.current
      // Markdown conversion writes the literal text for undo, then the formatted text.
      // An intermediate workspace snapshot must not replace the live draft.
      if (!view || prefixWritePending.current || composingRef.current || inFlightTitleWrites.current.size ||
          pendingRichTextRef.current !== null) return
      const incoming = propsRef.current.value ?? []
      const incomingVersion = propsRef.current.blockVersion ?? 0
      if (incomingVersion > 0 && incomingVersion < lastSyncedVersionRef.current) {
        return
      }
      if (richTextEquals(incoming, lastEmittedRef.current)) {
        lastSyncedVersionRef.current = Math.max(lastSyncedVersionRef.current, incomingVersion)
        return
      }
      if (
        view.hasFocus() &&
        Date.now() - lastLocalEditTimeRef.current < 400 &&
        incomingVersion <= lastSyncedVersionRef.current
      ) {
        return
      }
      const currentDocRt = docToRichText(view.state.doc)
      if (richTextEquals(incoming, currentDocRt)) {
        lastEmittedRef.current = incoming
        lastSyncedVersionRef.current = Math.max(lastSyncedVersionRef.current, incomingVersion)
        return
      }
      const nextDoc = richTextToDoc(incoming)
      const prevPos = Math.min(view.state.selection.from, nextDoc.content.size)
      const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, nextDoc.content)
      tr.setSelection(TextSelection.create(tr.doc, Math.min(prevPos, tr.doc.content.size)))
      closeMention()
      setPastedLink(null)
      view.updateState(view.state.apply(tr))
      lastEmittedRef.current = incoming
      lastSyncedVersionRef.current = Math.max(lastSyncedVersionRef.current, incomingVersion)
    }
    useEffect(syncSavedTitle, [props.value, props.blockVersion])

    const closeLinkFormats = (restoreFocus: boolean) => {
      setPastedLink(null)
      if (restoreFocus && pastedLink && !pastedLink.view.isDestroyed) pastedLink.view.focus()
    }

    const chooseLinkFormat = (format: PastedLinkFormat) => {
      if (!pastedLink) return
      closeLinkFormats(true)
      const { href, view, doc } = pastedLink
      if (view.isDestroyed || !view.editable || !view.state.doc.eq(doc)) return
      const end = doc.content.size
      if (format === 'text') applyLink(0, end, null)
      if (format === 'bookmark') propsRef.current.onPasteMultiLine?.([{ type: 'bookmark',
        title: [[new URL(href).hostname, [['a', href]]]] }], 0, end)
    }

    return <>
      <div className={props.className}>
        <div ref={mountRef} tabIndex={props.readOnly ? -1 : 0} data-placeholder={props.placeholder}
          className="ln-pm-editor selectable-text focus:outline-none" />
      </div>
      {pastedLink && !props.readOnly && props.blockType === 'text' && <PastedLinkMenu editor={pastedLink.view.dom}
        anchor={pastedLink.anchor} onSelect={chooseLinkFormat} onClose={closeLinkFormats} />}
    </>
  }
)
