export function verticalScrollPane(element: HTMLElement): HTMLElement | undefined {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.scrollHeight > parent.clientHeight && /^(auto|scroll|overlay)$/.test(getComputedStyle(parent).overflowY)) return parent
  }
  const root = document.scrollingElement
  if (root instanceof HTMLElement && root.scrollHeight > root.clientHeight) return root
}

export function dragEdgeSpeed(point: number, start: number, end: number) {
  const edge = Math.min(28, (end - start) / 2)
  if (edge <= 0 || point < start - edge || point > end + edge) return 0
  if (point < start + edge) return -Math.min(18, 2 + Math.round((start + edge - point) / 2))
  if (point > end - edge) return Math.min(18, 2 + Math.round((point - end + edge) / 2))
  return 0
}

export function pinnedTableHeaderBottom(table: HTMLTableElement | null): number | undefined {
  const header = table?.tHead
  return header?.hasAttribute('data-table-header-pinned') ? header.getBoundingClientRect().bottom : undefined
}

export function revealTableCell(cell: HTMLTableCellElement) {
  const scroller = cell.closest<HTMLElement>('[data-table-scroll]')
  const previous = scroller?.scrollLeft
  // Horizontal scroll padding keeps a regular cell outside the frozen prefix.
  cell.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  if (scroller && previous !== undefined && cell.hasAttribute('data-frozen-column')) scroller.scrollLeft = previous

  const toolbar = cell.closest('[data-database-view]')?.querySelector<HTMLElement>('[data-database-toolbar]')
  const header = cell.closest<HTMLTableElement>('table')?.tHead
  const pane = toolbar && verticalScrollPane(toolbar)
  if (!toolbar || !header || !pane) return
  // Native focus scrolling accounts for the viewport edges but misses the pinned table chrome.
  const firstVisibleY = toolbar.getBoundingClientRect().bottom + header.getBoundingClientRect().height
  const covered = firstVisibleY - cell.getBoundingClientRect().top
  if (covered > 0) pane.scrollTop -= Math.ceil(covered)
}
