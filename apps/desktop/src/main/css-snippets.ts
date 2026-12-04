import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TopiaEngine } from '@topia/core'
import type { CssSnippetListResult, CssSnippetRecord } from '../shared/ipc'

const ENABLED_SNIPPETS_KV_KEY = 'enabled_css_snippets_v1'
const MAX_SNIPPET_BYTES = 256 * 1024

const STARTER_SNIPPET_CONTENT = `/*
 * Topia · 桃源 — Custom CSS Snippet Example
 * Edit this file and click "Refresh" in Settings -> Preferences -> CSS Snippets.
 *
 * Common CSS variables you can override:
 *   --bg-canvas      Main document canvas background
 *   --bg-sidebar     Left sidebar background
 *   --text-primary   Primary text color
 *   --accent-blue    Primary accent color (buttons, focus rings, highlights)
 */

/* Example: Slightly wider document line height & softer heading accent */
/*
:root,
:root [data-desktop-appearance] {
  --accent-blue: #c8644e;
}
*/
`

export function getSnippetsDir(core: TopiaEngine): string {
  return join(core.workspaceDir, 'snippets')
}

function readEnabledSet(core: TopiaEngine): Set<string> {
  const raw = core.getKvState<string[]>(ENABLED_SNIPPETS_KV_KEY)
  return new Set(Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : [])
}

function writeEnabledSet(core: TopiaEngine, set: Set<string>): void {
  core.setKvState(ENABLED_SNIPPETS_KV_KEY, [...set])
}

export function listCssSnippets(core: TopiaEngine): CssSnippetListResult {
  const dir = getSnippetsDir(core)
  const enabledSet = readEnabledSet(core)
  const snippets: CssSnippetRecord[] = []

  if (existsSync(dir)) {
    const files = readdirSync(dir)
      .filter((name) => name.toLowerCase().endsWith('.css') && !name.startsWith('.'))
      .sort((a, b) => a.localeCompare(b))

    for (const filename of files) {
      const fullPath = join(dir, filename)
      try {
        const st = statSync(fullPath)
        if (!st.isFile() || st.size > MAX_SNIPPET_BYTES) continue
        const css = readFileSync(fullPath, 'utf8')
        snippets.push({
          filename,
          enabled: enabledSet.has(filename),
          css,
          sizeBytes: st.size
        })
      } catch {
        // Skip unreadable files
      }
    }
  }

  return { dir, snippets }
}

export function setCssSnippetEnabled(
  core: TopiaEngine,
  filename: string,
  enabled: boolean
): CssSnippetListResult {
  const enabledSet = readEnabledSet(core)
  if (enabled) enabledSet.add(filename)
  else enabledSet.delete(filename)
  writeEnabledSet(core, enabledSet)
  return listCssSnippets(core)
}

export function createStarterCssSnippet(core: TopiaEngine): CssSnippetListResult {
  const dir = getSnippetsDir(core)
  mkdirSync(dir, { recursive: true })
  let filename = 'custom-theme.css'
  let index = 2
  while (existsSync(join(dir, filename))) {
    filename = `custom-theme-${index}.css`
    index += 1
  }
  writeFileSync(join(dir, filename), STARTER_SNIPPET_CONTENT, 'utf8')
  return setCssSnippetEnabled(core, filename, true)
}
