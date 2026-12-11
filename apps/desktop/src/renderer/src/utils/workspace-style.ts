import { useEffect, useState } from 'react'
import type { PageFont } from '@topia/core/shared'

export const WORKSPACE_STYLE_KV_KEY = 'workspace_style_v1'
export const WORKSPACE_STYLE_EVENT = 'topia:workspace-style-updated'

export interface WorkspacePageStyle {
  font: PageFont
  smallText: boolean
  fullWidth: boolean
  showOutline: boolean
}

export const DEFAULT_WORKSPACE_PAGE_STYLE: WorkspacePageStyle = {
  font: 'default',
  smallText: false,
  fullWidth: false,
  showOutline: true
}

export function normalizeWorkspacePageStyle(raw: unknown): WorkspacePageStyle {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WORKSPACE_PAGE_STYLE }
  const obj = raw as Partial<WorkspacePageStyle>
  const font: PageFont =
    obj.font === 'serif' || obj.font === 'mono' || obj.font === 'default' ? obj.font : 'default'
  return {
    font,
    smallText: Boolean(obj.smallText),
    fullWidth: Boolean(obj.fullWidth),
    showOutline: obj.showOutline !== false
  }
}

export async function loadWorkspacePageStyle(): Promise<WorkspacePageStyle> {
  try {
    const raw = await window.topia.getKvState<Partial<WorkspacePageStyle>>(WORKSPACE_STYLE_KV_KEY)
    return normalizeWorkspacePageStyle(raw)
  } catch {
    return { ...DEFAULT_WORKSPACE_PAGE_STYLE }
  }
}

export async function saveWorkspacePageStyle(
  patch: Partial<WorkspacePageStyle>,
  current?: WorkspacePageStyle
): Promise<WorkspacePageStyle> {
  const base = current ?? (await loadWorkspacePageStyle())
  const next = normalizeWorkspacePageStyle({ ...base, ...patch })
  await window.topia.setKvState(WORKSPACE_STYLE_KV_KEY, next)
  window.dispatchEvent(new CustomEvent(WORKSPACE_STYLE_EVENT, { detail: next }))
  return next
}

export function useWorkspacePageStyle(): WorkspacePageStyle {
  const [style, setStyle] = useState<WorkspacePageStyle>(DEFAULT_WORKSPACE_PAGE_STYLE)

  useEffect(() => {
    let active = true
    const reload = () => {
      void loadWorkspacePageStyle().then((next) => {
        if (active) setStyle(next)
      })
    }
    reload()

    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePageStyle | undefined>).detail
      if (detail) {
        setStyle(normalizeWorkspacePageStyle(detail))
      } else {
        reload()
      }
    }
    window.addEventListener(WORKSPACE_STYLE_EVENT, onUpdated)
    const unsub = window.topia.onWorkspaceChanged(({ toggleChange, blockChange }) => {
      if (!toggleChange && !blockChange) reload()
    })
    return () => {
      active = false
      window.removeEventListener(WORKSPACE_STYLE_EVENT, onUpdated)
      unsub()
    }
  }, [])

  return style
}
