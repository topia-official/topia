import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TopiaEngine } from '@topia/core'
import type { InstalledPluginRecord, PluginListResult, PluginManifest } from '../shared/ipc'

const ENABLED_PLUGINS_KV_KEY = 'enabled_plugins_v1'
const SAFE_MODE_KV_KEY = 'plugins_safe_mode_v1'
const MAX_PLUGIN_FILE_BYTES = 512 * 1024

export function getPluginsDir(core: TopiaEngine): string {
  return join(core.workspaceDir, 'plugins')
}

function readEnabledSet(core: TopiaEngine): Set<string> {
  const raw = core.getKvState<string[]>(ENABLED_PLUGINS_KV_KEY)
  return new Set(Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [])
}

function writeEnabledSet(core: TopiaEngine, set: Set<string>): void {
  core.setKvState(ENABLED_PLUGINS_KV_KEY, [...set].sort())
}

function readSafeMode(core: TopiaEngine): boolean {
  return Boolean(core.getKvState<boolean>(SAFE_MODE_KV_KEY))
}

function safeReadText(filePath: string): string {
  if (!existsSync(filePath)) return ''
  const st = statSync(filePath)
  if (!st.isFile() || st.size > MAX_PLUGIN_FILE_BYTES) return ''
  return readFileSync(filePath, 'utf8')
}

export function listPlugins(core: TopiaEngine): PluginListResult {
  const dir = getPluginsDir(core)
  const safeMode = readSafeMode(core)
  if (!existsSync(dir)) {
    return { dir, safeMode, plugins: [] }
  }

  const enabledSet = readEnabledSet(core)
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))

  const plugins: InstalledPluginRecord[] = []

  for (const entry of entries) {
    const pluginDir = join(dir, entry.name)
    const manifestPath = join(pluginDir, 'manifest.json')
    if (!existsSync(manifestPath)) continue

    try {
      const rawManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Partial<PluginManifest>
      const id =
        typeof rawManifest.id === 'string' && rawManifest.id.trim()
          ? rawManifest.id.trim()
          : entry.name
      const manifest: PluginManifest = {
        id,
        name: typeof rawManifest.name === 'string' && rawManifest.name.trim() ? rawManifest.name.trim() : id,
        version: typeof rawManifest.version === 'string' && rawManifest.version.trim() ? rawManifest.version.trim() : '1.0.0',
        author: typeof rawManifest.author === 'string' ? rawManifest.author.trim() : undefined,
        description: typeof rawManifest.description === 'string' ? rawManifest.description.trim() : undefined,
        main: typeof rawManifest.main === 'string' && rawManifest.main.trim() ? rawManifest.main.trim() : 'main.js'
      }

      const mainRel = manifest.main!.replace(/^[/\\]+/, '')
      if (mainRel.includes('..')) {
        plugins.push({
          id,
          dirName: entry.name,
          manifest,
          enabled: false,
          code: '',
          css: '',
          error: 'Invalid entry path in manifest.json'
        })
        continue
      }

      const code = safeReadText(join(pluginDir, mainRel))
      const css = safeReadText(join(pluginDir, 'styles.css'))

      plugins.push({
        id,
        dirName: entry.name,
        manifest,
        enabled: !safeMode && enabledSet.has(id),
        code,
        css,
        error: code ? undefined : `Entry file not found: ${mainRel}`
      })
    } catch (err) {
      plugins.push({
        id: entry.name,
        dirName: entry.name,
        manifest: { id: entry.name, name: entry.name, version: '0.0.0' },
        enabled: false,
        code: '',
        css: '',
        error: err instanceof Error ? err.message : 'Invalid manifest.json'
      })
    }
  }

  return { dir, safeMode, plugins }
}

export function setPluginsSafeMode(core: TopiaEngine, safeMode: boolean): PluginListResult {
  core.setKvState(SAFE_MODE_KV_KEY, Boolean(safeMode))
  return listPlugins(core)
}

export function setPluginEnabled(
  core: TopiaEngine,
  pluginId: string,
  enabled: boolean
): PluginListResult {
  const set = readEnabledSet(core)
  if (enabled) set.add(pluginId)
  else set.delete(pluginId)
  writeEnabledSet(core, set)
  return listPlugins(core)
}

export function deletePlugin(core: TopiaEngine, pluginId: string): PluginListResult {
  const current = listPlugins(core)
  const target = current.plugins.find((p) => p.id === pluginId)
  if (target && !target.dirName.includes('..')) {
    const folder = join(current.dir, target.dirName)
    if (existsSync(folder)) {
      rmSync(folder, { recursive: true, force: true })
    }
  }
  const set = readEnabledSet(core)
  set.delete(pluginId)
  writeEnabledSet(core, set)
  return listPlugins(core)
}

const PLUGIN_API_DOC = `# Topia Plugin API (v1)

Place each plugin in its own subfolder inside \`plugins/<plugin-id>/\`:

- \`manifest.json\` — metadata (\`id\`, \`name\`, \`version\`, \`author\`, \`description\`, \`main\`)
- \`main.js\` — exports \`onload(api)\` and optional \`onunload()\`
- \`styles.css\` — optional CSS injected while the plugin is enabled

## Available \`api\` methods

\`\`\`js
module.exports = {
  onload(api) {
    // 1. Add a button to the page topbar
    api.addTopbarButton({
      id: 'hello-btn',
      label: 'Hello',
      title: 'Open plugin panel',
      onClick: () => api.togglePanel('hello-panel')
    })

    // 2. Register a right-hand drawer panel
    api.registerPanel({
      id: 'hello-panel',
      title: 'My Plugin',
      render(container) {
        container.innerHTML = '<div style="padding:12px">Hello Topia!</div>'
        return () => { /* optional cleanup */ }
      }
    })

    // 3. Register a Settings tab (shown under Settings -> Plugins -> ... -> Settings)
    api.registerSettingsTab({
      render(container) {
        container.innerHTML = '<div style="padding:12px">Plugin settings here</div>'
        return () => { /* optional cleanup */ }
      }
    })

    // 4. Toast notification
    api.showToast('Plugin loaded!')

    // 4. Workspace helpers (async)
    // api.workspace.getPageTree()
    // api.workspace.search(query)
    // api.workspace.getActivePageId()
    // api.workspace.appendText(pageId, text)

    // 5. Plugin-scoped persistent storage (async)
    // await api.storage.get('count')
    // await api.storage.set('count', 1)
  },
  onunload() {}
}
\`\`\`
`

const STARTER_MANIFEST = {
  id: 'pomodoro-focus',
  name: '番茄专注 · Pomodoro Focus',
  version: '1.0.0',
  author: 'Topia',
  description: '轻量番茄钟插件：在顶栏一键打开右侧专注计时器，并可将专注记录一键写入当前笔记。',
  main: 'main.js'
}

const STARTER_CSS = `
.topia-pomo-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
}
.topia-pomo-clock {
  font-variant-numeric: tabular-nums;
  font-size: 42px;
  font-weight: 600;
  letter-spacing: -0.02em;
  text-align: center;
  padding: 20px 12px;
  border-radius: 14px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-canvas);
  color: var(--text-primary);
}
.topia-pomo-row {
  display: flex;
  gap: 8px;
}
.topia-pomo-btn {
  flex: 1;
  padding: 7px 12px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--bg-canvas);
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}
.topia-pomo-btn-primary {
  background: var(--accent-blue);
  border-color: var(--accent-blue);
  color: #fff;
}
.topia-pomo-meta {
  font-size: 12px;
  color: var(--text-secondary);
  text-align: center;
}
`

const STARTER_JS = `module.exports = {
  onload(api) {
    let defaultMinutes = 25
    let logPrefix = '🍅 番茄专注记录'
    let remainingSec = defaultMinutes * 60
    let timer = null
    let completedToday = 0

    Promise.all([
      api.storage.get('completed'),
      api.storage.get('defaultMinutes'),
      api.storage.get('logPrefix')
    ]).then(([done, mins, prefix]) => {
      if (typeof done === 'number') completedToday = done
      if (typeof mins === 'number' && mins >= 1 && mins <= 120) {
        defaultMinutes = mins
        if (!timer) remainingSec = defaultMinutes * 60
      }
      if (typeof prefix === 'string' && prefix.trim()) logPrefix = prefix.trim()
    })

    function fmt(sec) {
      const m = String(Math.floor(sec / 60)).padStart(2, '0')
      const s = String(sec % 60).padStart(2, '0')
      return m + ':' + s
    }

    api.addTopbarButton({
      id: 'pomodoro-trigger',
      label: '🍅',
      title: '番茄专注 · Pomodoro Focus',
      onClick: () => api.togglePanel('pomodoro-panel')
    })

    api.registerSettingsTab({
      render(container) {
        const box = document.createElement('div')
        box.style.display = 'flex'
        box.style.flexDirection = 'column'
        box.style.gap = '14px'

        const minsRow = document.createElement('label')
        minsRow.style.display = 'flex'
        minsRow.style.alignItems = 'center'
        minsRow.style.justifyContent = 'space-between'
        minsRow.style.gap = '12px'
        minsRow.innerHTML = '<div><div style="font-size:13px;font-weight:600">默认专注时长（分钟）</div><div style="font-size:11.5px;color:var(--text-secondary)">单个番茄钟的默认倒计时长度（1–120 分钟）</div></div>'
        const minsInput = document.createElement('input')
        minsInput.type = 'number'
        minsInput.min = '1'
        minsInput.max = '120'
        minsInput.value = String(defaultMinutes)
        minsInput.className = 'ln-settings-field'
        minsInput.style.width = '88px'
        minsInput.onchange = () => {
          const val = Math.max(1, Math.min(120, Number(minsInput.value) || 25))
          defaultMinutes = val
          if (!timer) remainingSec = defaultMinutes * 60
          api.storage.set('defaultMinutes', val)
          api.showToast('已保存专注时长：' + val + ' 分钟')
        }
        minsRow.appendChild(minsInput)

        const prefixRow = document.createElement('label')
        prefixRow.style.display = 'flex'
        prefixRow.style.flexDirection = 'column'
        prefixRow.style.gap = '6px'
        prefixRow.innerHTML = '<div style="font-size:13px;font-weight:600">写入笔记前缀</div>'
        const prefixInput = document.createElement('input')
        prefixInput.type = 'text'
        prefixInput.value = logPrefix
        prefixInput.className = 'ln-settings-field'
        prefixInput.onchange = () => {
          logPrefix = prefixInput.value.trim() || '🍅 番茄专注记录'
          api.storage.set('logPrefix', logPrefix)
          api.showToast('已更新记录前缀')
        }
        prefixRow.appendChild(prefixInput)

        const resetRow = document.createElement('div')
        resetRow.style.display = 'flex'
        resetRow.style.alignItems = 'center'
        resetRow.style.justifyContent = 'space-between'
        resetRow.innerHTML = '<div style="font-size:12.5px;color:var(--text-secondary)">当前累计完成：' + completedToday + ' 个番茄</div>'
        const clearBtn = document.createElement('button')
        clearBtn.type = 'button'
        clearBtn.className = 'ln-settings-button'
        clearBtn.textContent = '清零统计'
        clearBtn.onclick = () => {
          completedToday = 0
          api.storage.set('completed', 0)
          resetRow.firstChild.textContent = '当前累计完成：0 个番茄'
          api.showToast('已清零番茄统计')
        }
        resetRow.appendChild(clearBtn)

        box.appendChild(minsRow)
        box.appendChild(prefixRow)
        box.appendChild(resetRow)
        container.appendChild(box)
      }
    })

    api.registerPanel({
      id: 'pomodoro-panel',
      title: '🍅 番茄专注',
      render(container) {
        const wrap = document.createElement('div')
        wrap.className = 'topia-pomo-wrap'

        const clock = document.createElement('div')
        clock.className = 'topia-pomo-clock'

        const controls = document.createElement('div')
        controls.className = 'topia-pomo-row'

        const toggleBtn = document.createElement('button')
        toggleBtn.className = 'topia-pomo-btn topia-pomo-btn-primary'

        const resetBtn = document.createElement('button')
        resetBtn.className = 'topia-pomo-btn'
        resetBtn.textContent = '重置'

        const logBtn = document.createElement('button')
        logBtn.className = 'topia-pomo-btn'
        logBtn.textContent = '写入当前页记录'

        const meta = document.createElement('div')
        meta.className = 'topia-pomo-meta'

        function paint() {
          clock.textContent = fmt(remainingSec)
          toggleBtn.textContent = timer ? '暂停' : '开始专注'
          meta.textContent = '累计完成番茄：' + completedToday + ' 个'
        }

        function stop() {
          if (timer) {
            clearInterval(timer)
            timer = null
          }
        }

        toggleBtn.onclick = () => {
          if (timer) {
            stop()
          } else {
            timer = setInterval(() => {
              remainingSec -= 1
              if (remainingSec <= 0) {
                stop()
                remainingSec = defaultMinutes * 60
                completedToday += 1
                api.storage.set('completed', completedToday)
                api.showToast('🍅 完成 1 个番茄专注！')
              }
              paint()
            }, 1000)
          }
          paint()
        }

        resetBtn.onclick = () => {
          stop()
          remainingSec = defaultMinutes * 60
          paint()
        }

        logBtn.onclick = async () => {
          const pageId = api.workspace.getActivePageId()
          if (!pageId) {
            api.showToast('请先打开一个页面')
            return
          }
          const now = new Date()
          const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0')
          await api.workspace.appendText(pageId, logPrefix + ' (' + hhmm + ') · 剩余 ' + fmt(remainingSec))
          api.showToast('已写入当前页面')
        }

        controls.appendChild(toggleBtn)
        controls.appendChild(resetBtn)
        wrap.appendChild(clock)
        wrap.appendChild(controls)
        wrap.appendChild(logBtn)
        wrap.appendChild(meta)
        container.appendChild(wrap)
        paint()

        return () => {
          stop()
        }
      }
    })
  },

  onunload() {}
}
`

export function createStarterPlugin(core: TopiaEngine): PluginListResult {
  const dir = getPluginsDir(core)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'PLUGIN_API.md'), PLUGIN_API_DOC, 'utf8')

  const starterDir = join(dir, STARTER_MANIFEST.id)
  mkdirSync(starterDir, { recursive: true })
  writeFileSync(join(starterDir, 'manifest.json'), JSON.stringify(STARTER_MANIFEST, null, 2), 'utf8')
  writeFileSync(join(starterDir, 'main.js'), STARTER_JS, 'utf8')
  writeFileSync(join(starterDir, 'styles.css'), STARTER_CSS, 'utf8')

  const set = readEnabledSet(core)
  set.add(STARTER_MANIFEST.id)
  writeEnabledSet(core, set)
  return listPlugins(core)
}
