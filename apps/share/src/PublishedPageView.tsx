import { createElement, Fragment, useEffect, useMemo, useRef, useState } from 'react'
import katex from 'katex'
import type { PublishedPage, PublishedNode } from '@topia/core'

const tags = new Set(['p', 'b', 'i', 'u', 's', 'code', 'small', 'section', 'blockquote', 'details', 'summary', 'h1', 'h2', 'h3', 'h4', 'tr', 'th', 'td'])

interface PageEntry {
  title: string
  icon?: string
  body: PublishedNode[]
  parent?: string
}

interface HeadingItem {
  id: string
  level: number
  text: string
}

type DbViewMode = 'table' | 'board' | 'gallery' | 'list'

function indexPages(page: PublishedPage) {
  const entries = new Map<string, PageEntry>([['', page]])
  function visit(nodes: PublishedNode[], parent: string) {
    for (const node of nodes) {
      const anchor = node.kind === 'subpage' ? node.href : undefined
      if (anchor && /^#page-[a-f0-9]{24}$/.test(anchor) && !entries.has(anchor)) {
        entries.set(anchor, { title: node.text || 'Untitled', body: node.children ?? [], parent })
        visit(node.children ?? [], anchor)
      } else if (node.children) {
        visit(node.children, parent)
      }
    }
  }
  visit(page.body, '')
  return entries
}

function cellLabel(node?: PublishedNode): string {
  return node?.text ?? node?.children?.map(cellLabel).join(' ') ?? ''
}

function extractHeadings(nodes: PublishedNode[]): HeadingItem[] {
  const items: HeadingItem[] = []
  function walk(list: PublishedNode[]) {
    for (const node of list) {
      if (node.kind === 'subpage' || node.kind === 'databaseTable') continue
      if (node.kind === 'h1' || node.kind === 'h2' || node.kind === 'h3' || node.kind === 'h4') {
        const label = cellLabel(node).trim()
        if (label) {
          items.push({ id: `topia-h-${items.length}`, level: Number(node.kind[1]), text: label })
        }
      }
      if (node.children) walk(node.children)
    }
  }
  walk(nodes)
  return items
}

function collectRowTags(row: PublishedNode): Array<{ text: string; color?: string }> {
  const found: Array<{ text: string; color?: string }> = []
  function walk(node: PublishedNode) {
    if (node.kind === 'tag' && node.text) {
      found.push({ text: node.text, color: node.color })
      return
    }
    if (node.children) node.children.forEach(walk)
  }
  walk(row)
  return found
}

function findGroupColumnIndex(heading: PublishedNode | undefined, rows: PublishedNode[]): number {
  const colCount = heading?.children?.length ?? 0
  for (let i = 1; i < colCount; i++) {
    if (rows.some((r) => r.children?.[i]?.children?.some((c) => c.kind === 'tag'))) return i
  }
  for (let i = 1; i < colCount; i++) {
    if (rows.some((r) => r.children?.[i]?.children?.some((c) => c.kind === 'checkbox'))) return i
  }
  return colCount > 1 ? 1 : 0
}

function initialDbView(view?: string): DbViewMode {
  if (view === 'board' || view === 'gallery' || view === 'list') return view
  return 'table'
}

function CodeBlock({ text, language }: { text: string; language?: string }) {
  const [copied, setCopied] = useState(false)
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch { /* clipboard unavailable */ }
  }
  return (
    <div className="share-code-block">
      <div className="share-code-bar">
        <span className="share-code-lang">{language || 'code'}</span>
        <button type="button" className="share-code-copy" onClick={() => void handleCopy()}>
          {copied ? '已复制' : '复制'}
        </button>
      </div>
      <pre><code>{text}</code></pre>
    </div>
  )
}

function DatabaseView({ node, render }: { node: PublishedNode; render: (node: PublishedNode, key: number) => React.ReactNode }) {
  const [viewMode, setViewMode] = useState<DbViewMode>(() => initialDbView(node.view))
  const [query, setQuery] = useState('')
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [sort, setSort] = useState<{ column: number; descending: boolean }>()

  const [heading, ...rows] = node.children ?? []
  const columns = heading?.children ?? []

  const allTags = useMemo(() => {
    const map = new Map<string, string | undefined>()
    for (const row of rows) {
      for (const tag of collectRowTags(row)) {
        if (!map.has(tag.text)) map.set(tag.text, tag.color)
      }
    }
    return Array.from(map.entries()).slice(0, 12)
  }, [rows])

  const term = query.trim().toLocaleLowerCase()
  const matched = useMemo(() => {
    const filtered = rows.filter((row) => {
      if (term && !cellLabel(row).toLocaleLowerCase().includes(term)) return false
      if (selectedTag) {
        const rowTags = collectRowTags(row)
        if (!rowTags.some((t) => t.text === selectedTag)) return false
      }
      return true
    })
    if (sort) {
      const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
      filtered.sort((a, b) => (sort.descending ? -1 : 1) * order.compare(
        cellLabel(a.children?.[sort.column]),
        cellLabel(b.children?.[sort.column])
      ))
    }
    return filtered
  }, [rows, term, selectedTag, sort])

  const groupColIdx = useMemo(() => findGroupColumnIndex(heading, rows), [heading, rows])
  const boardGroups = useMemo(() => {
    if (viewMode !== 'board') return []
    const groups = new Map<string, { label: string; color?: string; rows: PublishedNode[] }>()
    for (const row of matched) {
      const cell = row.children?.[groupColIdx]
      const firstTag = cell?.children?.find((c) => c.kind === 'tag')
      const rawLabel = firstTag?.text || cellLabel(cell).trim() || '未分类'
      if (!groups.has(rawLabel)) {
        groups.set(rawLabel, { label: rawLabel, color: firstTag?.color, rows: [] })
      }
      groups.get(rawLabel)!.rows.push(row)
    }
    return Array.from(groups.values())
  }, [viewMode, matched, groupColIdx])

  return (
    <div className="share-database">
      <div className="share-db-header">
        <div className="share-db-title-row">
          {node.text && <strong className="share-db-title">{node.text}</strong>}
          <span className="share-db-count">{matched.length} / {rows.length}</span>
        </div>

        <div className="share-db-controls">
          <div className="share-db-views" role="tablist" aria-label="数据库视图">
            {([
              ['table', '表格'],
              ['board', '看板'],
              ['gallery', '画廊'],
              ['list', '列表']
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={viewMode === mode}
                className="share-db-view-btn"
                onClick={() => setViewMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="search"
            className="share-db-search"
            aria-label="搜索表格"
            placeholder="搜索记录…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {allTags.length > 0 && (
        <div className="share-db-filters" aria-label="按标签筛选">
          <button
            type="button"
            className={`share-filter-chip${selectedTag === null ? ' is-active' : ''}`}
            onClick={() => setSelectedTag(null)}
          >
            全部
          </button>
          {allTags.map(([label, color]) => (
            <button
              key={label}
              type="button"
              data-color={color}
              className={`share-filter-chip${selectedTag === label ? ' is-active' : ''}`}
              onClick={() => setSelectedTag((prev) => (prev === label ? null : label))}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {matched.length === 0 ? (
        <p className="share-db-empty">{term || selectedTag ? '没有匹配的记录' : '暂无记录'}</p>
      ) : viewMode === 'table' ? (
        <div className="topia-share-table">
          <table>
            <thead>
              <tr>
                {columns.map((column, i) => (
                  <th
                    key={i}
                    style={{ minWidth: column.width }}
                    aria-sort={sort?.column === i ? (sort.descending ? 'descending' : 'ascending') : 'none'}
                  >
                    <button
                      type="button"
                      title="排序"
                      onClick={() =>
                        setSort((previous) =>
                          previous?.column !== i
                            ? { column: i, descending: false }
                            : previous.descending
                              ? undefined
                              : { column: i, descending: true }
                        )
                      }
                    >
                      {cellLabel(column)} {sort?.column === i ? (sort.descending ? '↓' : '↑') : '↕'}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>{matched.map(render)}</tbody>
          </table>
        </div>
      ) : viewMode === 'board' ? (
        <div className="share-board">
          {boardGroups.map((group) => (
            <div key={group.label} className="share-board-col">
              <div className="share-board-col-head">
                <span className="share-tag" data-color={group.color}>{group.label}</span>
                <span className="share-board-col-count">{group.rows.length}</span>
              </div>
              <div className="share-board-cards">
                {group.rows.map((row, idx) => {
                  const cells = row.children ?? []
                  return (
                    <div key={idx} className="share-board-card">
                      <div className="share-card-title">{cells[0] ? render(cells[0], 0) : 'Untitled'}</div>
                      <div className="share-card-props">
                        {cells.slice(1).map((cell, ci) => {
                          const colIdx = ci + 1
                          if (colIdx === groupColIdx) return null
                          const txt = cellLabel(cell).trim()
                          if (!txt || txt === '—') return null
                          return (
                            <div key={colIdx} className="share-card-prop">
                              <span className="share-card-prop-key">{cellLabel(columns[colIdx])}</span>
                              <span className="share-card-prop-val">{cell.children?.map(render) ?? cell.text}</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      ) : viewMode === 'gallery' ? (
        <div className="share-gallery">
          {matched.map((row, idx) => {
            const cells = row.children ?? []
            return (
              <div key={idx} className="share-gallery-card">
                <div className="share-card-title">{cells[0] ? (cells[0].children?.map(render) ?? cells[0].text) : 'Untitled'}</div>
                <div className="share-card-props">
                  {cells.slice(1).map((cell, ci) => {
                    const colIdx = ci + 1
                    const txt = cellLabel(cell).trim()
                    if (!txt || txt === '—') return null
                    return (
                      <div key={colIdx} className="share-card-prop">
                        <span className="share-card-prop-key">{cellLabel(columns[colIdx])}</span>
                        <span className="share-card-prop-val">{cell.children?.map(render) ?? cell.text}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="share-list">
          {matched.map((row, idx) => {
            const cells = row.children ?? []
            return (
              <div key={idx} className="share-list-row">
                <div className="share-list-title">{cells[0] ? (cells[0].children?.map(render) ?? cells[0].text) : 'Untitled'}</div>
                <div className="share-list-meta">
                  {cells.slice(1).map((cell, ci) => {
                    const txt = cellLabel(cell).trim()
                    if (!txt || txt === '—') return null
                    return <span key={ci} className="share-list-cell">{cell.children?.map(render) ?? cell.text}</span>
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function PublishedPageView({ page, assetUrl }: { page: PublishedPage; assetUrl: (hash: string) => string }) {
  const pages = useMemo(() => indexPages(page), [page])
  const [hash, setHash] = useState(() => location.hash)
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null)
  const [activeHeading, setActiveHeading] = useState<string>('')
  const articleRef = useRef<HTMLElement>(null)

  useEffect(() => {
    function navigate() {
      setHash(location.hash)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    if (!lightbox) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setLightbox(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox])

  const current = pages.get(hash) ?? page
  useEffect(() => {
    document.title = current.title + ' · Topia'
  }, [current])

  // Split optional Cover image from body
  const firstNode = current.body[0]
  const coverNode = firstNode?.kind === 'image' && firstNode.text === 'Cover' && firstNode.asset && /^[a-f0-9]{64}$/.test(firstNode.asset)
    ? firstNode
    : null
  const bodyNodes = coverNode ? current.body.slice(1) : current.body

  const headings = useMemo(() => extractHeadings(bodyNodes), [bodyNodes])

  useEffect(() => {
    if (headings.length < 2 || !articleRef.current) {
      setActiveHeading('')
      return
    }
    setActiveHeading(headings[0].id)
    const els = headings.map((h) => document.getElementById(h.id)).filter((el): el is HTMLElement => Boolean(el))
    if (!els.length) return
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting)
        if (visible?.target.id) setActiveHeading(visible.target.id)
      },
      { rootMargin: '-72px 0px -70% 0px', threshold: 0 }
    )
    els.forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [headings, hash])

  const ancestors = []
  for (let parent = pages.get(hash)?.parent; parent !== undefined; parent = pages.get(parent)?.parent) {
    ancestors.unshift(<a key={parent} href={parent || '#'}>{pages.get(parent)?.title}</a>)
  }

  let headingCounter = 0

  function render(node: PublishedNode, key: number): React.ReactNode {
    if (node.kind === 'text') return node.text
    if (node.kind === 'hr') return <hr key={key} />
    if (node.kind === 'pre') return <CodeBlock key={key} text={node.text || ''} language={node.language} />
    if (node.kind === 'callout') {
      return (
        <div key={key} className="share-callout">
          {node.text && <span className="share-callout-icon" aria-hidden="true">{node.text}</span>}
          <div className="share-callout-body">{node.children?.map(render)}</div>
        </div>
      )
    }
    if (node.kind === 'math' || node.kind === 'displayMath') {
      const markup = katex.renderToString(node.text || '', {
        throwOnError: false,
        trust: false,
        displayMode: node.kind === 'displayMath',
        maxSize: 20
      })
      return <span key={key} dangerouslySetInnerHTML={{ __html: markup }} />
    }
    if (node.asset && /^[a-f0-9]{64}$/.test(node.asset)) {
      const url = assetUrl(node.asset)
      if (node.kind === 'image') {
        return (
          <figure key={key} className="share-figure">
            <img
              src={url}
              alt={node.text || ''}
              loading="lazy"
              onClick={() => setLightbox({ src: url, alt: node.text || '' })}
            />
            {node.text && node.text !== 'Cover' && <figcaption>{node.text}</figcaption>}
          </figure>
        )
      }
      if (node.kind === 'video') return <video key={key} src={url} controls preload="metadata" />
      if (node.kind === 'audio') return <audio key={key} src={url} controls preload="metadata" />
      return <p key={key}><a className="share-attachment-link" href={url} target="_blank" rel="noopener noreferrer">📎 {node.text || 'Attachment'}</a></p>
    }
    if (node.kind === 'subpage' || node.kind === 'pageMention') {
      const target = node.href && pages.get(node.href)
      return node.href && target
        ? <a className={node.kind === 'subpage' ? 'share-subpage' : 'share-mention'} key={key} href={node.href}>{target.title}</a>
        : node.text
    }
    if (node.kind === 'databaseTable') return <DatabaseView key={key} node={node} render={render} />
    if (node.kind === 'tag') return <span className="share-tag" data-color={node.color} key={key}>{node.text}</span>
    if (node.kind === 'checkbox') return <span className="share-checkbox" role="img" aria-label={node.text} key={key}>{node.text === '已勾选' ? '☑' : '☐'}</span>

    const children = node.children?.map(render) ?? node.text
    if (node.kind === 'h1' || node.kind === 'h2' || node.kind === 'h3' || node.kind === 'h4') {
      const hid = `topia-h-${headingCounter++}`
      return createElement(node.kind, { key, id: hid }, children)
    }
    if (node.kind === 'th' || node.kind === 'td') {
      return createElement(node.kind, {
        key,
        rowSpan: node.rowSpan,
        colSpan: node.colSpan,
        style: { minWidth: node.width, textAlign: node.alignment }
      }, children)
    }
    if (node.kind === 'a' && /^https?:\/\//i.test(node.href || '')) {
      return <a key={key} href={node.href} target="_blank" rel="noopener noreferrer">{children}</a>
    }
    if (node.kind === 'table') {
      return <div className="topia-share-table" key={key}><table><tbody>{children}</tbody></table></div>
    }
    if (tags.has(node.kind)) {
      return createElement(node.kind, { key, open: node.kind === 'details' ? node.open : undefined }, children)
    }
    return <Fragment key={key}>{children}</Fragment>
  }

  return (
    <div className={`share-layout${headings.length >= 2 ? ' has-toc' : ''}`}>
      <article ref={articleRef} className="topia-published-page" key={hash}>
        {coverNode && (
          <div className="share-cover">
            <img
              src={assetUrl(coverNode.asset!)}
              alt="Cover"
              onClick={() => setLightbox({ src: assetUrl(coverNode.asset!), alt: current.title })}
            />
          </div>
        )}
        {!!ancestors.length && (
          <nav className="share-breadcrumbs" aria-label="页面路径">
            {ancestors.map((a) => <Fragment key={a.key}>{a}<span className="share-crumb-sep">›</span></Fragment>)}
            <span>{current.title}</span>
          </nav>
        )}
        <div className="share-page-title-block">
          {current.icon && <div className="share-page-icon" aria-hidden="true">{current.icon}</div>}
          <h1>{current.title}</h1>
        </div>

        {headings.length >= 2 && (
          <details className="share-toc-mobile">
            <summary>页面大纲（{headings.length}）</summary>
            <ul>
              {headings.map((h) => (
                <li key={h.id} data-level={h.level}>
                  <a href={`#${h.id}`}>{h.text}</a>
                </li>
              ))}
            </ul>
          </details>
        )}

        <div className="share-page-content">{bodyNodes.map(render)}</div>
      </article>

      {headings.length >= 2 && (
        <aside className="share-toc-desktop" aria-label="页面大纲">
          <div className="share-toc-title">目录</div>
          <ul>
            {headings.map((h) => (
              <li key={h.id} data-level={h.level}>
                <a
                  href={`#${h.id}`}
                  className={activeHeading === h.id ? 'is-active' : undefined}
                  onClick={(e) => {
                    e.preventDefault()
                    document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    setActiveHeading(h.id)
                  }}
                >
                  {h.text}
                </a>
              </li>
            ))}
          </ul>
        </aside>
      )}

      {lightbox && (
        <div className="share-lightbox" role="dialog" aria-modal="true" onClick={() => setLightbox(null)}>
          <button type="button" className="share-lightbox-close" aria-label="关闭预览" onClick={() => setLightbox(null)}>×</button>
          <img src={lightbox.src} alt={lightbox.alt} onClick={(e) => e.stopPropagation()} />
          {lightbox.alt && <div className="share-lightbox-caption">{lightbox.alt}</div>}
        </div>
      )}
    </div>
  )
}
