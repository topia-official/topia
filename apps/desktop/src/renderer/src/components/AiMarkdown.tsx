import { Fragment, useState, type ReactNode } from 'react'
import { Check, Copy, FileText } from 'lucide-react'

interface InlineRenderCtx {
  onNavigatePage?: (pageId: string) => void
  pageTitleMap?: Map<string, string>
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(code).then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
          }}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          {copied ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto px-3 py-2 font-mono text-[12px] leading-relaxed text-[var(--text-primary)]">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function renderPageChip(
  key: string,
  label: string,
  pageId: string | undefined,
  ctx: InlineRenderCtx
): ReactNode {
  if (!pageId || !ctx.onNavigatePage) {
    return (
      <span
        key={key}
        className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-blue)]/10 px-1 font-medium text-[var(--accent-blue)]"
      >
        <FileText size={11} className="shrink-0 opacity-80" aria-hidden />
        <span>{label}</span>
      </span>
    )
  }
  return (
    <button
      key={key}
      type="button"
      onClick={() => ctx.onNavigatePage?.(pageId)}
      title={label}
      className="mx-0.5 inline-flex cursor-pointer items-center gap-0.5 rounded bg-[var(--accent-blue)]/10 px-1.5 py-0 align-baseline text-[0.94em] font-medium text-[var(--accent-blue)] transition-colors hover:bg-[var(--accent-blue)]/20"
    >
      <FileText size={11} className="shrink-0 opacity-85" aria-hidden />
      <span>{label}</span>
    </button>
  )
}

function renderInline(text: string, keyPrefix = '', ctx: InlineRenderCtx = {}): ReactNode[] {
  const nodes: ReactNode[] = []
  // Match inline code, internal page links, wiki-links, external links, bold+italic, bold, italic, strikethrough
  const pattern =
    /(`[^`\n]+`)|(\[([^\]]+)\]\((?:topia:\/\/page\/|localnotion:\/\/page\/|page:\/\/)([^\s)]+)\))|(\[\[([^\]\n]+)\]\])|(\[([^\]]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\))|(\*\*\*([^*\n]+)\*\*\*)|(\*\*([^*\n]+)\*\*)|(__([^_\n]+)__)|(~~([^~\n]+)~~)|(\*([^*\n]+)\*)/g

  let lastIndex = 0
  let match: RegExpExecArray | null
  let idx = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const key = `${keyPrefix}-${idx++}`
    if (match[1]) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[var(--bg-sidebar)] px-1.5 py-0.5 font-mono text-[0.9em] text-[var(--text-primary)]"
        >
          {match[1].slice(1, -1)}
        </code>
      )
    } else if (match[2]) {
      const label = match[3].trim()
      const rawId = match[4].trim()
      const resolvedId = rawId || ctx.pageTitleMap?.get(label.toLowerCase())
      nodes.push(renderPageChip(key, label, resolvedId, ctx))
    } else if (match[5]) {
      const title = match[6].trim()
      const resolvedId = ctx.pageTitleMap?.get(title.toLowerCase())
      nodes.push(renderPageChip(key, title, resolvedId, ctx))
    } else if (match[7]) {
      nodes.push(
        <a
          key={key}
          href={match[9]}
          target="_blank"
          rel="noreferrer"
          className="text-[var(--accent-blue)] underline underline-offset-2 hover:opacity-80"
        >
          {renderInline(match[8], key, ctx)}
        </a>
      )
    } else if (match[10]) {
      nodes.push(
        <strong key={key} className="font-semibold italic">
          {renderInline(match[11], key, ctx)}
        </strong>
      )
    } else if (match[12]) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text-primary)]">
          {renderInline(match[13], key, ctx)}
        </strong>
      )
    } else if (match[14]) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text-primary)]">
          {renderInline(match[15], key, ctx)}
        </strong>
      )
    } else if (match[16]) {
      nodes.push(
        <del key={key} className="text-[var(--text-muted)] line-through">
          {renderInline(match[17], key, ctx)}
        </del>
      )
    } else if (match[18]) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(match[19], key, ctx)}
        </em>
      )
    }
    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/.test(line)
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function isBlockStart(line: string, nextLine?: string): boolean {
  if (/^\s*```/.test(line)) return true
  if (/^\s*#{1,4}\s+/.test(line)) return true
  if (/^\s*([-*_])\1{2,}\s*$/.test(line)) return true
  if (/^\s*>\s?/.test(line)) return true
  if (/^\s*[-*+]\s+/.test(line)) return true
  if (/^\s*\d+\.\s+/.test(line)) return true
  if (line.includes('|') && nextLine && isTableSeparator(nextLine)) return true
  return false
}

export function AiMarkdown({
  content,
  onNavigatePage,
  pageTitleMap
}: {
  content: string
  onNavigatePage?: (pageId: string) => void
  pageTitleMap?: Map<string, string>
}) {
  const ctx: InlineRenderCtx = { onNavigatePage, pageTitleMap }
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let keyCounter = 0

  while (i < lines.length) {
    const line = lines[i]

    // Blank lines
    if (!line.trim()) {
      i++
      continue
    }

    // Fenced code block
    const fenceMatch = line.match(/^\s*```([a-zA-Z0-9_-]*)\s*$/)
    if (fenceMatch) {
      const lang = fenceMatch[1] ?? ''
      const codeLines: string[] = []
      i++
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++ // consume closing fence
      blocks.push(<CodeBlock key={`b-${keyCounter++}`} language={lang} code={codeLines.join('\n')} />)
      continue
    }

    // Horizontal rule
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      blocks.push(<hr key={`b-${keyCounter++}`} className="my-3 border-t border-[var(--border-subtle)]" />)
      i++
      continue
    }

    // Headings
    const headingMatch = line.match(/^\s*(#{1,4})\s+(.+)$/)
    if (headingMatch) {
      const level = headingMatch[1].length
      const text = headingMatch[2].trim()
      const cls =
        level === 1
          ? 'mt-3 mb-1.5 text-[15px] font-semibold text-[var(--text-primary)]'
          : level === 2
            ? 'mt-3 mb-1 text-[14px] font-semibold text-[var(--text-primary)]'
            : 'mt-2.5 mb-1 text-[13px] font-semibold text-[var(--text-primary)]'
      const k = `b-${keyCounter++}`
      blocks.push(
        <div key={k} className={cls}>
          {renderInline(text, k, ctx)}
        </div>
      )
      i++
      continue
    }

    // Markdown Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i++
      }
      const k = `b-${keyCounter++}`
      blocks.push(
        <div key={k} className="my-2 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[var(--bg-sidebar)]">
              <tr>
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="border-b border-[var(--border-subtle)] px-2.5 py-1.5 font-semibold text-[var(--text-primary)]"
                  >
                    {renderInline(h, `${k}-h${hi}`, ctx)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-b border-[var(--border-subtle)] last:border-b-0">
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-2.5 py-1.5 text-[var(--text-secondary)]">
                      {renderInline(row[ci] ?? '', `${k}-r${ri}c${ci}`, ctx)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      const k = `b-${keyCounter++}`
      blocks.push(
        <blockquote
          key={k}
          className="my-2 border-l-2 border-[var(--accent-blue)]/55 pl-3 text-[12.5px] leading-relaxed text-[var(--text-secondary)]"
        >
          {quoteLines.map((ql, qi) => (
            <div key={qi}>{renderInline(ql, `${k}-${qi}`, ctx)}</div>
          ))}
        </blockquote>
      )
      continue
    }

    // Unordered list (including task items)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: { text: string; task?: boolean; checked?: boolean; indent: number }[] = []
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)[-*+]\s+(.*)$/)
        if (!m) break
        const indent = Math.min(2, Math.floor(m[1].length / 2))
        const body = m[2]
        const taskMatch = body.match(/^\[([ xX])\]\s+(.*)$/)
        if (taskMatch) {
          items.push({ text: taskMatch[2], task: true, checked: taskMatch[1].toLowerCase() === 'x', indent })
        } else {
          items.push({ text: body, indent })
        }
        i++
      }
      const k = `b-${keyCounter++}`
      blocks.push(
        <ul key={k} className="my-1.5 space-y-1 pl-4">
          {items.map((item, li) => (
            <li
              key={li}
              style={{ marginLeft: item.indent * 12 }}
              className={item.task ? 'list-none -ml-4 flex items-start gap-1.5' : 'list-disc marker:text-[var(--text-muted)]'}
            >
              {item.task && (
                <input
                  type="checkbox"
                  readOnly
                  checked={Boolean(item.checked)}
                  className="mt-1 h-3.5 w-3.5 shrink-0 accent-[var(--accent-blue)]"
                />
              )}
              <span>{renderInline(item.text, `${k}-${li}`, ctx)}</span>
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i++
      }
      const k = `b-${keyCounter++}`
      blocks.push(
        <ol key={k} className="my-1.5 list-decimal space-y-1 pl-4.5 marker:text-[var(--text-muted)]">
          {items.map((item, li) => (
            <li key={li}>{renderInline(item, `${k}-${li}`, ctx)}</li>
          ))}
        </ol>
      )
      continue
    }

    // Paragraph
    const paraLines: string[] = [line]
    i++
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i], lines[i + 1])) {
      paraLines.push(lines[i])
      i++
    }
    const k = `b-${keyCounter++}`
    blocks.push(
      <p key={k} className="my-1.5 leading-relaxed first:mt-0 last:mb-0">
        {paraLines.map((pl, pi) => (
          <Fragment key={pi}>
            {pi > 0 && <br />}
            {renderInline(pl, `${k}-${pi}`, ctx)}
          </Fragment>
        ))}
      </p>
    )
  }

  return <div className="space-y-0.5 text-[13px] leading-relaxed text-[var(--text-primary)]">{blocks}</div>
}
