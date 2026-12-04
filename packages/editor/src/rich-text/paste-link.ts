import { externalLinkUrl, pageMentionLabel, parseWorkspaceLink, workspaceLink, type ResolvedWorkspaceLink } from '@topia/core/shared'
import { TextSelection } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { richTextSchema } from './schema.js'

// Only a clipboard containing one complete web address turns a selection into a link.
// Keep the written URL so links with Unicode paths or existing escapes round-trip.
export function pastedLinkTarget(text: string): string | undefined {
  if (/[\r\n\u2028\u2029]/u.test(text)) return
  const href = text.trim()
  if (!/^https?:\/\/[^/\\?#]/i.test(href) || /[\s\\\u0000-\u001f\u007f]/u.test(href)) return
  try {
    if (new URL(href).hostname) return href
  } catch {
    // Malformed addresses follow the editor's normal paste behavior.
  }
}

export type ResolveWorkspaceLink = (href: string) => Promise<ResolvedWorkspaceLink | undefined>

export function externalLinkAt(target: EventTarget | null): string | undefined {
  return target instanceof Element ? externalLinkUrl(target.closest('a[href]')?.getAttribute('href')) : undefined
}

export function workspaceLinkAt(target: EventTarget | null): string | undefined {
  if (!(target instanceof Element)) return
  const anchor = parseWorkspaceLink(target.closest('a[href]')?.getAttribute('href'))
  if (anchor) return workspaceLink(anchor)
  const page = target.closest<HTMLElement>('[data-ln-mention-page]')?.dataset.lnMentionPage
  const mention = page && workspaceLink({ pageId: page })
  if (mention && parseWorkspaceLink(mention)) return mention
}

export function pasteWorkspaceLink(view: EditorView, text: string, resolve: ResolveWorkspaceLink | undefined,
  canApply: () => boolean, finished?: () => void): boolean {
  const link = parseWorkspaceLink(text)
  if (!link || !resolve) return false
  const { doc, selection } = view.state
  const { from, to } = selection
  const href = workspaceLink(link)
  void resolve(href).catch(() => undefined).then(target => {
    if (view.isDestroyed || !view.hasFocus() || !canApply() || !view.state.doc.eq(doc) || !view.state.selection.eq(selection)) return
    const marks = richTextSchema.marks
    let tr = view.state.tr
    if (!target) tr = tr.insertText(text)
    else if (from !== to) {
      tr = tr.removeMark(from, to, marks.link).removeMark(from, to, marks.mention)
        .addMark(from, to, marks.link.create({ href: workspaceLink(target) }))
    } else {
      const label = pageMentionLabel(target.title)
      const mark = target.blockId ? marks.link.create({ href: workspaceLink(target) }) :
        marks.mention.create({ pageId: target.pageId, labelSnapshot: label })
      tr = tr.replaceWith(from, to, richTextSchema.text(label, [mark]))
      tr = tr.setSelection(TextSelection.create(tr.doc, from + label.length)).setStoredMarks([])
    }
    view.dispatch(tr.setMeta('literalClipboardText', true).setMeta('paste', true).setMeta('uiEvent', 'paste').scrollIntoView())
    finished?.()
  })
  return true
}
