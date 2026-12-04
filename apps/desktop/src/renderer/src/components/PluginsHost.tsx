import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import type { InstalledPluginRecord, PluginListResult } from '../../../shared/ipc'

export const PLUGINS_UPDATED_EVENT = 'topia:plugins-updated'

export interface PluginTopbarButton {
  pluginId: string
  id: string
  label: string
  title?: string
  onClick: () => void
}

export interface PluginPanelSpec {
  pluginId: string
  id: string
  title: string
  render: (container: HTMLElement) => void | (() => void)
}

export interface PluginSettingsSpec {
  pluginId: string
  render: (container: HTMLElement) => void | (() => void)
}

interface LoadedPluginHandle {
  id: string
  onunload?: () => void
}

interface PluginUiSnapshot {
  topbarButtons: PluginTopbarButton[]
  panels: PluginPanelSpec[]
  settingsTabs: Record<string, PluginSettingsSpec>
  activePanelId: string | null
  runtimeErrors: Record<string, string>
  toast: string | null
}

let activePageIdRef: string | null = null
let loadedHandles: LoadedPluginHandle[] = []
let toastTimer: ReturnType<typeof setTimeout> | null = null

let state: PluginUiSnapshot = {
  topbarButtons: [],
  panels: [],
  settingsTabs: {},
  activePanelId: null,
  runtimeErrors: {},
  toast: null
}

const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function setActivePluginPageId(pageId: string | null): void {
  activePageIdRef = pageId
}

export function closeActivePluginPanel(): void {
  if (state.activePanelId !== null) {
    state = { ...state, activePanelId: null }
    emit()
  }
}

function showPluginToast(message: string): void {
  if (toastTimer) clearTimeout(toastTimer)
  state = { ...state, toast: String(message) }
  emit()
  toastTimer = setTimeout(() => {
    state = { ...state, toast: null }
    emit()
  }, 2400)
}

function applyPluginStyles(plugins: InstalledPluginRecord[], safeMode: boolean): void {
  const existing = Array.from(document.head.querySelectorAll<HTMLStyleElement>('style[data-topia-plugin]'))
  const byId = new Map(existing.map((el) => [el.dataset.topiaPlugin ?? '', el]))
  const activeIds = new Set<string>()

  if (!safeMode) {
    for (const p of plugins) {
      if (!p.enabled || !p.css.trim()) continue
      activeIds.add(p.id)
      let el = byId.get(p.id)
      if (!el) {
        el = document.createElement('style')
        el.dataset.topiaPlugin = p.id
        document.head.appendChild(el)
      }
      if (el.textContent !== p.css) el.textContent = p.css
    }
  }

  for (const [id, el] of byId) {
    if (!activeIds.has(id)) el.remove()
  }
}

function unloadAllPlugins(): void {
  for (const handle of loadedHandles) {
    try {
      handle.onunload?.()
    } catch {
      // Isolate plugin unload errors
    }
  }
  loadedHandles = []
}

function createPluginApi(
  pluginId: string,
  buttons: PluginTopbarButton[],
  panels: PluginPanelSpec[],
  settingsTabs: Record<string, PluginSettingsSpec>
) {
  const scopedId = (raw: string) => `${pluginId}:${raw}`
  return {
    pluginId,
    addTopbarButton(btn: { id: string; label: string; title?: string; onClick: () => void }) {
      const fullId = scopedId(btn.id)
      const next: PluginTopbarButton = {
        pluginId,
        id: fullId,
        label: String(btn.label ?? ''),
        title: btn.title ? String(btn.title) : undefined,
        onClick: () => {
          try {
            btn.onClick()
          } catch (err) {
            showPluginToast(`${pluginId}: ${err instanceof Error ? err.message : String(err)}`)
          }
        }
      }
      const idx = buttons.findIndex((b) => b.id === fullId)
      if (idx >= 0) buttons[idx] = next
      else buttons.push(next)
    },
    registerPanel(panel: { id: string; title: string; render: (container: HTMLElement) => void | (() => void) }) {
      const fullId = scopedId(panel.id)
      const next: PluginPanelSpec = {
        pluginId,
        id: fullId,
        title: String(panel.title ?? pluginId),
        render: panel.render
      }
      const idx = panels.findIndex((p) => p.id === fullId)
      if (idx >= 0) panels[idx] = next
      else panels.push(next)
    },
    registerSettingsTab(tab: { render: (container: HTMLElement) => void | (() => void) }) {
      settingsTabs[pluginId] = { pluginId, render: tab.render }
    },
    openPanel(id: string) {
      const fullId = scopedId(id)
      state = { ...state, activePanelId: fullId }
      emit()
    },
    closePanel() {
      closeActivePluginPanel()
    },
    togglePanel(id: string) {
      const fullId = scopedId(id)
      state = { ...state, activePanelId: state.activePanelId === fullId ? null : fullId }
      emit()
    },
    showToast(message: string) {
      showPluginToast(message)
    },
    workspace: {
      getActivePageId: () => activePageIdRef,
      getPageTree: () => window.topia.getPageTree(),
      search: (query: string) => window.topia.search(query),
      appendText: async (pageId: string, text: string) => {
        await window.topia.createBlock({
          parentId: pageId,
          type: 'text',
          title: text
        })
      }
    },
    storage: {
      get: <T,>(key: string) => window.topia.getKvState<T>(`plugin_kv:${pluginId}:${key}`),
      set: (key: string, value: unknown) => window.topia.setKvState(`plugin_kv:${pluginId}:${key}`, value)
    }
  }
}

export function syncPluginsRuntime(result: PluginListResult): void {
  unloadAllPlugins()
  applyPluginStyles(result.plugins, result.safeMode)

  const buttons: PluginTopbarButton[] = []
  const panels: PluginPanelSpec[] = []
  const settingsTabs: Record<string, PluginSettingsSpec> = {}
  const errors: Record<string, string> = {}

  if (!result.safeMode) {
    for (const plugin of result.plugins) {
      if (!plugin.enabled) continue
      if (plugin.error || !plugin.code) {
        if (plugin.error) errors[plugin.id] = plugin.error
        continue
      }

      try {
        const mod: { exports: { onload?: (api: unknown) => void; onunload?: () => void } } = { exports: {} }
        const runner = new Function('module', 'exports', plugin.code)
        runner(mod, mod.exports)
        const exported = mod.exports
        if (typeof exported?.onload === 'function') {
          const api = createPluginApi(plugin.id, buttons, panels, settingsTabs)
          exported.onload(api)
          loadedHandles.push({
            id: plugin.id,
            onunload: typeof exported.onunload === 'function' ? exported.onunload : undefined
          })
        } else {
          errors[plugin.id] = 'Plugin main.js must export onload(api)'
        }
      } catch (err) {
        errors[plugin.id] = err instanceof Error ? err.message : String(err)
      }
    }
  }

  const stillValidPanel =
    state.activePanelId && panels.some((p) => p.id === state.activePanelId) ? state.activePanelId : null

  state = {
    ...state,
    topbarButtons: buttons,
    panels,
    settingsTabs,
    activePanelId: stillValidPanel,
    runtimeErrors: errors
  }
  emit()
}

export function broadcastPluginsUpdated(result: PluginListResult): void {
  syncPluginsRuntime(result)
  window.dispatchEvent(new CustomEvent(PLUGINS_UPDATED_EVENT, { detail: result }))
}

export function usePluginUi(): PluginUiSnapshot {
  const [snap, setSnap] = useState<PluginUiSnapshot>(state)
  useEffect(() => {
    const sync = () => setSnap(state)
    listeners.add(sync)
    sync()
    return () => {
      listeners.delete(sync)
    }
  }, [])
  return snap
}

export function PluginPanelDrawer({ panel, onClose }: { panel: PluginPanelSpec; onClose: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    el.innerHTML = ''
    let cleanup: void | (() => void)
    try {
      cleanup = panel.render(el)
    } catch (err) {
      el.textContent = `Plugin render error: ${err instanceof Error ? err.message : String(err)}`
    }
    return () => {
      try {
        cleanup?.()
      } catch {
        // Ignore cleanup errors
      }
      el.innerHTML = ''
    }
  }, [panel])

  return (
    <aside
      data-plugin-panel={panel.id}
      className="flex w-[320px] shrink-0 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-sidebar)]"
    >
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3">
        <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">{panel.title}</span>
        <button
          type="button"
          onClick={onClose}
          className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <X size={14} />
        </button>
      </div>
      <div ref={hostRef} className="notion-scroller flex-1 overflow-y-auto" />
    </aside>
  )
}

export function PluginsHost() {
  const { toast } = usePluginUi()

  useEffect(() => {
    let active = true
    void window.topia
      .listPlugins()
      .then((res) => {
        if (active) syncPluginsRuntime(res)
      })
      .catch(() => {})

    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<PluginListResult | undefined>).detail
      if (detail) {
        syncPluginsRuntime(detail)
      } else {
        void window.topia.listPlugins().then((res) => {
          if (active) syncPluginsRuntime(res)
        })
      }
    }
    window.addEventListener(PLUGINS_UPDATED_EVENT, onUpdated)
    return () => {
      active = false
      window.removeEventListener(PLUGINS_UPDATED_EVENT, onUpdated)
      unloadAllPlugins()
    }
  }, [])

  if (!toast) return null
  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-50 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] shadow-xl">
      {toast}
    </div>
  )
}
