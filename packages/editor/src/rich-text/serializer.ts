import { Fragment, Mark, Node as PMNode } from 'prosemirror-model'
import { isInlineFont, type RichText, type RichTextDecoration, type RichTextSegment } from '@topia/core/shared'
import { richTextSchema } from './schema.js'

function decorationsToMarks(decorations?: RichTextDecoration[]): Mark[] {
  if (!decorations || decorations.length === 0) return []
  const marks: Mark[] = []
  const annotations: RichTextDecoration[] = []

  for (const deco of decorations) {
    switch (deco[0]) {
      case 'b':
        marks.push(richTextSchema.marks.bold.create())
        break
      case 'i':
        marks.push(richTextSchema.marks.italic.create())
        break
      case '_':
        marks.push(richTextSchema.marks.underline.create())
        break
      case 's':
        marks.push(richTextSchema.marks.strike.create())
        break
      case 'c':
        marks.push(richTextSchema.marks.code.create())
        break
      case 'f':
        if (isInlineFont(deco[1])) marks.push(richTextSchema.marks.font.create({ value: deco[1] }))
        break
      case 'h':
        if (deco[1] && deco[1] !== 'default') {
          marks.push(richTextSchema.marks.color.create({ value: deco[1] }))
        }
        break
      case 'a':
        if (deco[1]) {
          marks.push(richTextSchema.marks.link.create({ href: deco[1] }))
        }
        break
      case 'p':
        if (deco[1]) {
          marks.push(richTextSchema.marks.mention.create({ pageId: deco[1], labelSnapshot: deco[2] ?? null }))
        }
        break
      case 'd':
      case 'e':
      case 'm':
        annotations.push(deco)
        break
    }
  }
  if (annotations.length) marks.push(richTextSchema.marks.storedAnnotation.create({ decorations: annotations }))
  return marks
}

function marksToDecorations(marks: readonly Mark[]): RichTextDecoration[] {
  const out: RichTextDecoration[] = []
  for (const mark of marks) {
    switch (mark.type.name) {
      case 'bold':
        out.push(['b'])
        break
      case 'italic':
        out.push(['i'])
        break
      case 'underline':
        out.push(['_'])
        break
      case 'strike':
        out.push(['s'])
        break
      case 'code':
        out.push(['c'])
        break
      case 'font':
        if (isInlineFont(mark.attrs.value)) out.push(['f', mark.attrs.value])
        break
      case 'color':
        if (mark.attrs.value && mark.attrs.value !== 'default') {
          out.push(['h', String(mark.attrs.value)])
        }
        break
      case 'link':
        if (mark.attrs.href) {
          out.push(['a', String(mark.attrs.href)])
        }
        break
      case 'mention':
        if (mark.attrs.pageId) {
          out.push(mark.attrs.labelSnapshot ? ['p', String(mark.attrs.pageId), String(mark.attrs.labelSnapshot)] : ['p', String(mark.attrs.pageId)])
        }
        break
      case 'storedAnnotation':
        out.push(...mark.attrs.decorations)
        break
    }
  }
  return out
}

export function richTextToDoc(richText?: RichText): PMNode {
  if (!richText || richText.length === 0) {
    return richTextSchema.node('doc')
  }

  const inlineNodes: PMNode[] = []
  for (const segment of richText) {
    const text = segment[0]
    if (!text) continue
    const marks = decorationsToMarks(segment[1])
    const lines = text.split('\n')
    lines.forEach((line, idx) => {
      if (idx > 0) {
        inlineNodes.push(richTextSchema.nodes.hard_break.create())
      }
      if (line.length > 0) {
        inlineNodes.push(richTextSchema.text(line, marks))
      }
    })
  }

  return richTextSchema.node('doc', null, Fragment.fromArray(inlineNodes))
}

export function docToRichText(doc: PMNode): RichText {
  const segments: RichText = []

  const pushSegment = (text: string, decorations: RichTextDecoration[]): void => {
    if (!text) return
    const last = segments[segments.length - 1]
    const decoKey = JSON.stringify(decorations)
    if (last && JSON.stringify(last[1] ?? []) === decoKey) {
      last[0] += text
      return
    }
    const seg: RichTextSegment = decorations.length > 0 ? [text, decorations] : [text]
    segments.push(seg)
  }

  doc.forEach((node) => {
    if (node.isText && node.text) {
      pushSegment(node.text, marksToDecorations(node.marks))
    } else if (node.type.name === 'hard_break') {
      pushSegment('\n', [])
    }
  })

  return segments
}

export function splitDocAtRange(
  doc: PMNode,
  from: number,
  to: number
): { before: RichText; after: RichText } {
  const safeFrom = Math.max(0, Math.min(from, doc.content.size))
  const safeTo = Math.max(safeFrom, Math.min(to, doc.content.size))
  const beforeDoc = richTextSchema.node('doc', null, doc.content.cut(0, safeFrom))
  const afterDoc = richTextSchema.node('doc', null, doc.content.cut(safeTo, doc.content.size))
  return {
    before: docToRichText(beforeDoc),
    after: docToRichText(afterDoc)
  }
}

export function splitDocAtPos(doc: PMNode, pos: number): { before: RichText; after: RichText } {
  return splitDocAtRange(doc, pos, pos)
}

export function concatRichText(a?: RichText, b?: RichText): RichText {
  const docA = richTextToDoc(a)
  const docB = richTextToDoc(b)
  const combined = richTextSchema.node('doc', null, docA.content.append(docB.content))
  return docToRichText(combined)
}

export function richTextEquals(a?: RichText, b?: RichText): boolean {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? [])
}
