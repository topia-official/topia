import { ChevronRight, Plus } from 'lucide-react'
import type { DragEventHandler } from 'react'
import { getOptionColorClass } from '../components/option-colors.js'
import type { TableGroup } from './table-groups.js'

interface Props {
  group: TableGroup
  columnCount: number
  onToggle: () => void
  onCreate: () => void
  dropTarget?: boolean
  onDragOver: DragEventHandler<HTMLTableRowElement>
  onDragLeave: DragEventHandler<HTMLTableRowElement>
  onDrop: DragEventHandler<HTMLTableRowElement>
}

export function TableGroupRow({ group, columnCount, onToggle, onCreate, dropTarget, onDragOver, onDragLeave, onDrop }: Props) {
  return <tr data-table-group={group.key} data-group-drop={dropTarget || undefined}
    onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
    className="bg-[var(--bg-sidebar)] data-[group-drop]:bg-[var(--accent-blue)]/15">
    <td colSpan={columnCount} className="p-0">
      <div className="sticky left-10 inline-flex max-w-full items-center gap-1.5 px-1.5 py-1">
        <button type="button" data-group-toggle aria-expanded={!group.collapsed} onClick={onToggle}
          className="flex min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-[13px] hover:bg-[var(--bg-hover)] focus-visible:outline-[var(--accent-blue)]">
          <ChevronRight aria-hidden size={14} className={'shrink-0 text-[var(--text-muted)] transition-transform motion-reduce:transition-none ' +
            (group.collapsed ? '' : 'rotate-90')} />
          <span className={'max-w-52 truncate rounded px-1.5 ' + (group.color ? getOptionColorClass(group.color) : 'font-medium')}>
            {group.label}
          </span>
          <span className="tabular-nums text-[var(--text-muted)]">{group.rows.length}</span>
        </button>
        {group.initialProperties && <button type="button" data-group-create aria-label={'New record in ' + group.label}
          title={'New record in ' + group.label} onClick={onCreate}
          className="grid size-6 place-items-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] focus-visible:outline-[var(--accent-blue)]">
          <Plus size={14} aria-hidden />
        </button>}
      </div>
    </td>
  </tr>
}
