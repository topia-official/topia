import { BarChart3, Calendar, ClipboardList, GanttChart, Kanban, LayoutGrid, List, Table2 } from 'lucide-react'
import type { ViewType } from '@topia/core/shared'

export const VIEW_TYPES: Array<{ type: ViewType; label: string; icon: typeof Table2 }> = [
  { type: 'table', label: 'Table', icon: Table2 },
  { type: 'board', label: 'Board', icon: Kanban },
  { type: 'timeline', label: 'Timeline', icon: GanttChart },
  { type: 'calendar', label: 'Calendar', icon: Calendar },
  { type: 'list', label: 'List', icon: List },
  { type: 'gallery', label: 'Gallery', icon: LayoutGrid },
  { type: 'chart', label: 'Chart', icon: BarChart3 },
  { type: 'form', label: 'Form', icon: ClipboardList }
]
