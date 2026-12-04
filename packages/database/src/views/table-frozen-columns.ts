export interface FrozenColumn {
  left: number
  edge: boolean
}

export function frozenCellProps(column?: FrozenColumn) {
  if (!column) return {}
  return {
    'data-frozen-column': '',
    'data-frozen-edge': column.edge || undefined,
    style: { left: column.left }
  }
}

