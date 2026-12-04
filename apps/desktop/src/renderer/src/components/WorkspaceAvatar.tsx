import { lazy, Suspense, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'
import type { SpaceRecord } from '@topia/core'
import { PageIcon } from '@topia/core/page-icon'
import { registerDismissibleLayer } from '@topia/core/overlay'
import { useUiText } from '@topia/core/ui-language'
import { useMenuPosition } from '@topia/editor'

const PageIconPicker = lazy(() => import('./PageIconPicker'))
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function AvatarPicker({ id, spaceId, current, anchor, onClose }: {
  id: string
  spaceId: string
  current?: string
  anchor: HTMLButtonElement
  onClose: () => void
}) {
  const t = useUiText()
  const panel = useMenuPosition<HTMLDivElement>(() => anchor.getBoundingClientRect(), 'below', 450)
  const saving = useRef(false)
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const root = panel.current
    if (!root) return
    root.showPopover()
    const first = root.querySelector<HTMLElement>('[data-icon-initial-focus], [role="tabpanel"] button') ?? root
    first.focus({ preventScroll: true })
    const unregister = registerDismissibleLayer(root, {
      contains: target => anchor.contains(target),
      onDismiss: reason => {
        onClose()
        if (reason === 'escape') anchor.focus({ preventScroll: true })
      }
    })
    return () => {
      unregister()
      if (root.matches(':popover-open')) root.hidePopover()
    }
  }, [anchor, onClose, panel])

  async function select(value: string, keepOpen?: boolean) {
    if (!panel.current?.isConnected || saving.current) return
    saving.current = true
    setError('')
    try {
      await window.topia.setSpaceIcon(spaceId, value)
      if (!keepOpen && panel.current?.isConnected) {
        onClose()
        anchor.focus({ preventScroll: true })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      saving.current = false
    }
  }

  return <div ref={panel} id={id} popover="manual" role="dialog" tabIndex={-1} data-workspace-avatar-picker=""
    aria-label={t('选择工作区头像', 'Choose workspace icon')}
    className="topia-scroller fixed inset-auto m-0 w-[400px] overflow-auto rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-0 text-sm text-[var(--text-primary)] shadow-xl outline-none">
    <Suspense fallback={<p role="status" className="p-3 text-[var(--text-secondary)]">{t('正在加载图标…', 'Loading icons…')}</p>}>
      <PageIconPicker current={current} onSelect={(value, keepOpen) => void select(value, keepOpen)} />
    </Suspense>
    {error && <p role="alert" className="border-t border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--accent-red)]">{error}</p>}
  </div>
}

export function WorkspaceAvatar({ space, variant = 'sidebar' }: { space: SpaceRecord; variant?: 'sidebar' | 'settings' }) {
  const t = useUiText()
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null)
  const close = useCallback(() => setOpener(null), [])
  const pickerId = useId()
  // Older workspaces used a fixed "N" as the default icon.
  const icon = space.icon === 'N' ? undefined : space.icon
  const initial = graphemes.segment(space.name.trim())[Symbol.iterator]().next().value?.segment ?? 'W'
  const label = t('更换工作区头像', 'Change workspace icon')
  const large = variant === 'settings'

  return <>
    <button type="button" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={Boolean(opener)}
      aria-controls={opener ? pickerId : undefined} data-workspace-avatar={variant}
      onClick={event => setOpener(opener ? null : event.currentTarget)}
      className="group relative inline-flex shrink-0 items-center gap-2 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-blue)]">
      <span className={`grid shrink-0 place-items-center overflow-hidden rounded-[7px] bg-[var(--bg-badge)] text-[var(--text-primary)]
        group-hover:ring-1 group-hover:ring-[var(--border-strong)] ${large ? 'size-11 text-[25px]' : 'size-6 text-[16px]'}`}
        aria-hidden data-workspace-avatar-preview="">
        <PageIcon value={icon} fallback={<span className={`font-semibold ${large ? 'text-lg' : 'text-xs'}`}>{initial}</span>} />
      </span>
      {large && <span className="text-sm font-medium">{label}</span>}
      {!large && <span aria-hidden className="pointer-events-none absolute -right-1 -bottom-1 grid size-3.5 place-items-center
        rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] opacity-0
        transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        <Pencil size={8} strokeWidth={2} />
      </span>}
    </button>
    {opener && <AvatarPicker id={pickerId} spaceId={space.id} current={icon} anchor={opener} onClose={close} />}
  </>
}
