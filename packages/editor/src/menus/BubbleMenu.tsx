import { selectionScrollPane, useMenuPosition, useMenuDismiss, type MenuAnchor } from './menu-hooks.js'
import { useLayoutEffect, useRef, useState } from 'react'
import type { InlineFontId } from '@topia/core/shared'
import { FontPicker } from './FontPicker.js'
import {
  Bold,
  Code,
  Italic,
  Link2,
  Palette,
  Sparkles,
  Strikethrough,
  Type,
  Underline
} from 'lucide-react'
import { EDITOR_BACKGROUND_COLORS, EDITOR_TEXT_COLORS, type EditorColor } from '../rich-text/schema.js'
import type { SelectionBubbleInfo } from '../rich-text/RichTextEditor.js'

import type { MixedMarks } from '../rich-text/range-format.js'

interface BubbleMenuProps {
  mixed?: MixedMarks
  selectionOwner?: HTMLElement | null
  info: SelectionBubbleInfo
  onClose: (reason: 'outside' | 'escape') => void
  onToggleMark: (mark: 'bold' | 'italic' | 'underline' | 'strike' | 'code') => void
  onSetLink: (href: string | null) => void
  onSetColor: (color: EditorColor) => void
  onSetFont: (font: InlineFontId | null) => void
  onAskAi?: () => void
}

export function BubbleMenu({ info, mixed, selectionOwner, onToggleMark, onSetLink, onSetColor, onSetFont, onAskAi, onClose }: BubbleMenuProps) {
  const [linkMode, setLinkMode] = useState(false)
  const [linkDraft, setLinkDraft] = useState(info.activeMarks.link ?? '')
  const [colorMode, setColorMode] = useState(false)
  const [fontMode, setFontMode] = useState(false)
  const fontButton = useRef<HTMLButtonElement>(null)
  const fontSelection = useRef<Range | null>(null)
  useLayoutEffect(() => {
    const range = fontSelection.current
    if (!fontMode || !range || typeof Highlight !== 'function' || !CSS.highlights) return
    const highlight = new Highlight(range)
    CSS.highlights.set('ln-font-selection', highlight)
    return () => {
      if (CSS.highlights.get('ln-font-selection') === highlight) CSS.highlights.delete('ln-font-selection')
    }
  }, [fontMode])

  const boundary = selectionScrollPane(info.anchorElement ?? selectionOwner)
  const panel = useMenuPosition<HTMLDivElement>(info.anchor, 'above', undefined, boundary)
  useMenuDismiss(panel, reason => {
    if (reason === 'escape' && fontMode) {
      fontButton.current?.focus({ preventScroll: true })
      setFontMode(false)
      return
    }
    if (selectionOwner && reason === 'escape' && (linkMode || colorMode)) {
      setLinkMode(false)
      setColorMode(false)
      selectionOwner.focus({ preventScroll: true })
      return
    }
    onClose(reason)
  })
  return (
    <div ref={panel} data-editor-menu="bubble" data-range-format={mixed && true} data-block-owner={info.blockId} role="toolbar" aria-label="Text formatting"
      onBlur={event => {
        if (fontMode && !event.relatedTarget) return
        if (event.relatedTarget !== selectionOwner && !event.currentTarget.contains(event.relatedTarget)) onClose('outside')
      }}
      onMouseDown={(e) => {
        const target = e.target as Element
        if (target instanceof HTMLInputElement) return
        if (document.activeElement instanceof HTMLInputElement) {
          target.closest('button')?.focus({ preventScroll: true })
        }
        e.preventDefault()
      }}
      className="fixed z-50 flex flex-col gap-1 overflow-auto"
    >
      <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-1 shadow-lg">
        {onAskAi && (
          <>
            <button
              type="button"
              data-bubble-ask-ai=""
              title="Ask AI (⌘J)"
              onClick={onAskAi}
              className="flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-[var(--accent-blue)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Sparkles size={13} />
              <span>AI</span>
            </button>
            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
          </>
        )}
        {(
          [
            { key: 'bold', icon: Bold, label: 'Bold (⌘B)', active: info.activeMarks.bold },
            { key: 'italic', icon: Italic, label: 'Italic (⌘I)', active: info.activeMarks.italic },
            {
              key: 'underline',
              icon: Underline,
              label: 'Underline (⌘U)',
              active: info.activeMarks.underline
            },
            {
              key: 'strike',
              icon: Strikethrough,
              label: 'Strike (⌘⇧S)',
              active: info.activeMarks.strike
            },
            { key: 'code', icon: Code, label: 'Inline code (⌘E)', active: info.activeMarks.code }
          ] as const
        ).map((btn) => {
          const Icon = btn.icon
          return (
            <button
              key={btn.key}
              type="button"
              title={btn.label}
              aria-pressed={mixed?.[btn.key] ? 'mixed' : btn.active}
              onClick={() => onToggleMark(btn.key)}
              className={`flex h-7 w-7 items-center justify-center rounded text-[13px] transition-colors ${
                btn.active
                  ? 'bg-[var(--bg-active)] text-[var(--accent-blue)]'
                  : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Icon size={14} />
            </button>
          )
        })}

        <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />

        <button
          type="button"
          title="Link"
          aria-pressed={mixed?.link ? 'mixed' : Boolean(info.activeMarks.link)}
          onClick={() => {
            setFontMode(false)
            setColorMode(false)
            setLinkDraft(info.activeMarks.link ?? '')
            setLinkMode((v) => !v)
          }}
          className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
            info.activeMarks.link || linkMode
              ? 'bg-[var(--bg-active)] text-[var(--accent-blue)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Link2 size={14} />
        </button>

        <button
          type="button"
          title="Text & Highlight color"
          aria-pressed={mixed?.color ? 'mixed' : Boolean(info.activeMarks.color)}
          onClick={() => {
            setFontMode(false)
            setLinkMode(false)
            setColorMode((v) => !v)
          }}
          className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${
            info.activeMarks.color || colorMode
              ? 'bg-[var(--bg-active)] text-[var(--accent-blue)]'
              : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <Palette size={14} />
        </button>
        <button ref={fontButton} type="button" title="字体" aria-label="字体" aria-expanded={fontMode} aria-haspopup="listbox"
          onClick={() => {
            setLinkMode(false)
            setColorMode(false)
            if (!fontMode) {
              const owner = info.anchorElement
              const selection = owner?.ownerDocument.getSelection()
              const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined
              fontSelection.current = range && !range.collapsed && owner?.contains(range.commonAncestorContainer)
                ? range.cloneRange() : null
            }
            setFontMode(!fontMode)
          }} className={`flex h-7 w-7 items-center justify-center rounded transition-colors ${info.activeMarks.font || fontMode
            ? 'bg-[var(--bg-active)] text-[var(--accent-blue)]'
            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'}`}>
          <Type size={14} aria-hidden />
        </button>
      </div>

      {fontMode && <FontPicker current={info.activeMarks.font} mixed={Boolean(mixed?.font || info.mixedFont)}
        onChoose={font => {
          onSetFont(font)
          setFontMode(false)
        }} />}

      {linkMode && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            onSetLink(linkDraft.trim() || null)
            setLinkMode(false)
          }}
          className="flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-lg"
        >
          <input
            type="url"
            value={linkDraft}
            onChange={(e) => setLinkDraft(e.target.value)}
            placeholder="https://..."
            autoFocus
            className="selectable-text min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-[12px] text-[var(--text-primary)] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[var(--accent-blue)] px-2.5 py-1 text-[12px] font-medium text-white"
          >
            Apply
          </button>
          {(info.activeMarks.link || mixed?.link) && (
            <button
              type="button"
              onClick={() => {
                onSetLink(null)
                setLinkMode(false)
              }}
              className="rounded px-2 py-1 text-[12px] text-[var(--accent-red)] hover:bg-[var(--bg-hover)]"
            >
              Remove
            </button>
          )}
        </form>
      )}

      {colorMode && (
        <div className="topia-scroller max-h-[260px] w-[220px] overflow-y-auto rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-2 shadow-lg">
          <div className="mb-1 text-[10.5px] font-semibold text-[var(--text-muted)]">TEXT COLOR</div>
          <div className="mb-2 grid grid-cols-2 gap-1">
            {EDITOR_TEXT_COLORS.map((c) => (
              <button
                key={c.id}
                data-color-id={c.id}
                type="button"
                onClick={() => {
                  onSetColor(c.id)
                  setColorMode(false)
                }}
                className="flex items-center gap-1.5 rounded px-1.5 py-1 text-left text-[12px] hover:bg-[var(--bg-hover)]"
              >
                <span className={`ln-color-${c.id} font-semibold`}>A</span>
                <span className="truncate text-[var(--text-primary)]">{c.label}</span>
              </button>
            ))}
          </div>

          <div className="mb-1 text-[10.5px] font-semibold text-[var(--text-muted)]">
            BACKGROUND
          </div>
          <div className="grid grid-cols-2 gap-1">
            {EDITOR_BACKGROUND_COLORS.map((c) => (
              <button
                key={c.id}
                data-color-id={c.id}
                type="button"
                onClick={() => {
                  onSetColor(c.id)
                  setColorMode(false)
                }}
                className="flex items-center gap-1.5 rounded px-1.5 py-1 text-left text-[12px] hover:bg-[var(--bg-hover)]"
              >
                <span
                  className={`ln-color-${c.id} inline-flex h-4 w-4 items-center justify-center rounded border border-[var(--border-subtle)] text-[10px]`}
                >
                  A
                </span>
                <span className="truncate text-[var(--text-primary)]">
                  {c.label.replace(' background', '')}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function SelectionLinkMenu({ anchor, href, onSubmit, onClose }: {
  anchor: MenuAnchor
  href: string
  onSubmit: (value: string) => void
  onClose: (reason: 'outside' | 'escape') => void
}) {
  const [value, setValue] = useState(href)
  const panel = useMenuPosition<HTMLFormElement>(anchor, 'above')
  useMenuDismiss(panel, onClose)
  return (
    <form ref={panel} data-editor-menu="link" className="fixed z-50 flex w-64 gap-2 overflow-auto rounded border bg-[var(--bg-elevated)] p-2 shadow-lg"
      onSubmit={event => { event.preventDefault(); onSubmit(value.trim()) }}>
      <input autoFocus type="url" aria-label="链接地址" placeholder="https://..." value={value}
        className="min-w-0 flex-1" onChange={event => setValue(event.target.value)} />
      <button type="submit">Apply</button>
    </form>
  )
}
