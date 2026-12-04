import { useLayoutEffect, useRef, type RefObject } from 'react'
import { parseWorkspaceLink, workspaceLink, WORKSPACE_LINK_SCHEMES } from '@topia/core/shared'
import { describePageIcon } from '@topia/core/page-icon'

export type ResolvePageMentionIcons = (pageIds: string[]) => Promise<Record<string, string>>

export function usePageMentionIcons(root: RefObject<HTMLElement | null>, resolve: ResolvePageMentionIcons | undefined,
  pageId: string, pageVersion: number | undefined) {
  const reload = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    if (!root.current || !resolve) return
    const resolveIcons = resolve
    const container = root.current
    const scope = '[data-editor-page-id="' + CSS.escape(pageId) + '"]'
    const style = container.ownerDocument.createElement('style')
    container.ownerDocument.head.append(style)
    let requested: string[] = []
    let frame: number | undefined
    let generation = 0

    function refresh() {
      frame = undefined
      const linkSelectors = WORKSPACE_LINK_SCHEMES.map(scheme => `a[href^="${scheme}://" i]`)
      const links = Array.from(container.querySelectorAll<HTMLElement>(['[data-ln-mention-page]', ...linkSelectors].join(', ')))
      const ids = [...new Set(links.flatMap(node => {
        if (node.dataset.lnMentionPage) return [node.dataset.lnMentionPage]
        const link = parseWorkspaceLink(node.getAttribute('href'))
        return link && !link.blockId ? [link.pageId] : []
      }))].sort()
      if (!ids.length) { generation++; requested = []; style.textContent = ''; return }
      if (ids.length === requested.length && ids.every((id, index) => id === requested[index])) return
      requested = ids
      const request = ++generation
      void resolveIcons(ids).then(result => {
        if (request !== generation) return
        // Keep the icon outside the editable text and the ProseMirror document.
        style.textContent = ids.flatMap(id => {
          const icon = describePageIcon(result[id])
          if (!icon) return []
          const selectors = '[data-ln-mention-page="' + CSS.escape(id) + '"], a[href="' + CSS.escape(workspaceLink({ pageId: id })) + '"]'
          const rule = scope + ' :is(' + selectors + '){'
          if (icon.kind === 'image') {
            return rule + '--ln-mention-icon:"";--ln-mention-icon-size:1em;--ln-mention-image:url("' + CSS.escape(icon.src) + '")}'
          }
          const content = Array.from(icon.text, ch => '\\' + ch.codePointAt(0)!.toString(16) + ' ').join('')
          const symbol = icon.kind === 'symbol' ? ';--ln-mention-font:"Topia Lucide";--ln-mention-color:' + icon.color : ''
          return rule + '--ln-mention-icon:"' + content + '"' + symbol + '}'
        }).join('\n')
      }).catch(() => undefined)
    }

    function schedule() {
      if (frame === undefined) frame = requestAnimationFrame(refresh)
    }

    const observer = new MutationObserver(schedule)
    observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'data-ln-mention-page'] })
    reload.current = () => {
      requested = []
      generation++
      schedule()
    }
    schedule()
    return () => {
      reload.current = null
      generation++
      observer.disconnect()
      style.remove()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [root, resolve, pageId])
  useLayoutEffect(() => { reload.current?.() }, [pageVersion])
}
