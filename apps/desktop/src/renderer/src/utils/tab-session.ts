import type { TabItemState } from '@topia/core/shared'

export interface ClosedTab {
  tab: TabItemState
  index: number
  leftId?: string
  rightId?: string
  scrollTop?: number
}

export interface TabState {
  tabs: TabItemState[]
  activeTabId: string
  closedTabs: ClosedTab[]
}

export const MAX_CLOSED_TABS = 20

export function closeTab(state: TabState, id: string, scrollTop?: number): TabState {
  const index = state.tabs.findIndex(tab => tab.id === id)
  if (index < 0 || state.tabs.length <= 1) return state
  const tabs = state.tabs.filter(tab => tab.id !== id)
  const closed: ClosedTab = {
    tab: state.tabs[index], index, scrollTop,
    leftId: state.tabs[index - 1]?.id, rightId: state.tabs[index + 1]?.id
  }
  return { tabs, activeTabId: state.activeTabId === id ? tabs[Math.max(0, index - 1)].id : state.activeTabId,
    closedTabs: [...state.closedTabs, closed].slice(-MAX_CLOSED_TABS) }
}

export function reopenTab(state: TabState, livePageIds: ReadonlySet<string>): { state: TabState; restored?: ClosedTab } {
  const closedTabs = state.closedTabs.slice()
  while (closedTabs.length) {
    const restored = closedTabs.pop()!
    const original = restored.tab
    if (!livePageIds.has(original.pageId) || state.tabs.some(tab => tab.id === original.id)) continue
    const history = original.history.filter(id => livePageIds.has(id))
    const historyIndex = original.history.slice(0, original.historyIndex + 1).filter(id => livePageIds.has(id)).length - 1
    const tab = { ...original, history, historyIndex }
    const tabs = state.tabs.slice()
    const right = tabs.findIndex(tab => tab.id === restored.rightId)
    const left = tabs.findIndex(tab => tab.id === restored.leftId)
    const index = right >= 0 ? right : left >= 0 ? left + 1 : Math.min(restored.index, tabs.length)
    tabs.splice(index, 0, tab)
    return { state: { tabs, activeTabId: tab.id, closedTabs }, restored }
  }
  return { state: { ...state, closedTabs } }
}

export function reorderTabs(tabs: TabItemState[], sourceId: string, targetId: string, side: 'before' | 'after'): TabItemState[] {
  const source = tabs.findIndex(tab => tab.id === sourceId)
  const target = tabs.findIndex(tab => tab.id === targetId)
  if (source < 0 || target < 0 || source === target) return tabs
  const insertion = target + (side === 'after' ? 1 : 0) - (source < target ? 1 : 0)
  if (insertion === source) return tabs
  const next = tabs.slice()
  next.splice(source, 1)
  next.splice(insertion, 0, tabs[source])
  return next
}
