const REPO = 'topia-official/topia'
const FALLBACK_VERSION = 'v0.1.0'

const I18N = {
  en: {
    pageTitle: 'Topia (桃源) — Local-First Knowledge Base, Multi-View Database & AI Workspace',
    langToggle: '中文',
    brandSub: '桃源',
    navFeatures: 'Features',
    navCompare: 'Compare',
    navDownload: 'Download',
    navGetTopia: 'Download',
    heroBadgePrefix: 'Open Source · ',
    heroBadgeSuffix: ' · AGPL-3.0',
    heroTitle: 'Your knowledge, locally owned.<br />Built for thinking, databases &amp; AI.',
    heroLead: 'Topia combines block-based editing and 8-view databases with 100% local SQLite storage, optional cloud sync, third-party plugins, and built-in BYOK AI + MCP.',
    heroDownloadDefault: 'Download Latest Release',
    heroDownloadMacArm: 'Download for macOS (Apple Silicon)',
    heroDownloadMacIntel: 'Download for macOS (Intel)',
    heroDownloadWin: 'Download for Windows (x64)',
    heroDownloadLinux: 'Download for Linux (AppImage)',
    heroGithub: 'View on GitHub',
    heroPlatforms: 'Free & open-source for macOS (Apple Silicon & Intel), Windows, and Linux. Zero block or upload limits.',
    tabAi: 'Built-in AI & MCP',
    tabWorkspace: 'Home & Workspace',
    tabDatabase: '8-View Databases',
    tabPlugins: 'Plugins & Safe Mode',
    tabSync: 'Local & Cloud Sync',
    featuresEyebrow: 'Built for Speed & Ownership',
    featuresTitle: 'Everything you love, without the lock-in.',
    feat1Title: '100% Local-First SQLite',
    feat1Desc: 'Powered by built-in node:sqlite (WAL + FTS5) and SHA-256 deduplicated attachments. Instant offline launch with zero block, row, or file-size limits.',
    feat2Title: 'Fluid Block Editor',
    feat2Desc: 'Slash commands, four-zone multi-column drag layouts, CJK IME protection, KaTeX math, synced blocks, floating page outline, and clean Markdown import/export.',
    feat3Title: '8 Native Database Views',
    feat3Desc: 'Table, Board, Timeline (Gantt), Calendar, List, Gallery, Chart, and Form—backed by bidirectional Relations, Rollups, Formula 2.0, and Side Peek drawers.',
    feat4Title: 'Built-in BYOK AI & MCP',
    feat4Desc: 'Bring your own DeepSeek, OpenAI, SiliconFlow, or local Ollama key. Multi-tab AI sidebar with page citations and a unified local MCP server for Claude, Cursor & Codex.',
    feat5Title: 'Plugins & CSS Snippets',
    feat5Desc: 'Extend Topia with local plugins (topbar buttons, side panels, dedicated settings tabs, Safe Mode) and live custom CSS snippets for full visual control.',
    feat6Title: 'Bring Your Own Sync',
    feat6Desc: 'Sync safely across devices via OneDrive, iCloud Drive, or Dropbox using immutable snapshots—or connect your own WebDAV, NAS, or private HTTP server.',
    compareEyebrow: 'Why Topia?',
    compareTitle: 'Smoothness of cloud workspaces. Freedom of local vaults.',
    compareCaption: 'Comparison between Topia, cloud workspaces, and plain Markdown vaults',
    colCapability: 'Capability',
    colTopia: 'Topia (桃源)',
    colCloud: 'Cloud Workspaces',
    colMarkdown: 'Plain Markdown Vaults',
    row1Head: 'Data Ownership',
    row1Topia: '100% local SQLite + deduplicated attachments',
    row1Cloud: 'Cloud-hosted only',
    row1Md: 'Local .md files',
    row2Head: 'Usage Limits',
    row2Topia: 'Zero limits (blocks, rows, file size)',
    row2Cloud: 'Block & 5 MB upload limits on free tier',
    row2Md: 'No limits',
    row3Head: 'Multi-View Databases',
    row3Topia: 'Native 8 views + Relations + Formula 2.0',
    row3Cloud: 'Native',
    row3Md: 'Requires stitching community plugins',
    row4Head: 'Built-in AI',
    row4Topia: 'BYOK (DeepSeek / OpenAI / Ollama / custom)',
    row4Cloud: 'Paid monthly add-on',
    row4Md: 'Requires third-party plugins',
    row5Head: 'Agent MCP Access',
    row5Topia: 'Built-in local MCP server (read & write)',
    row5Cloud: 'Rate-limited cloud API',
    row5Md: 'External bridge tools',
    row6Head: 'Offline Experience',
    row6Topia: 'Full functionality offline',
    row6Cloud: 'Limited offline cache',
    row6Md: 'Full functionality offline',
    downloadEyebrow: 'Download Topia',
    downloadTitle: 'Install on macOS, Windows, or Linux.',
    downloadLatestPrefix: 'Latest release:',
    downloadAllAssets: 'View release notes & all assets on GitHub',
    dlMacArm: 'Apple Silicon (M1–M4)',
    dlMacIntel: 'Intel (x64)',
    dlBtnDmg: 'Download .dmg',
    dlBtnExe: 'Download .exe',
    dlBtnAppImage: 'Download .AppImage',
    dlZipAlt: 'Or download .zip',
    dlDebAlt: 'Or Debian / Ubuntu .deb',
    dlWinNote: 'SmartScreen: More info → Run anyway',
    macTipTitle: 'macOS First-Launch Guide',
    macTipDesc: 'Community builds use free ad-hoc signing (not yet Apple-notarized). After dragging Topia.app to Applications, either open <strong>System Settings → Privacy &amp; Security → Open Anyway</strong>, or run once in Terminal:',
    copyBtn: 'Copy',
    copiedBtn: 'Copied!',
    licenseTitle: 'Dual-Licensed: AGPL-3.0 + Commercial',
    licenseDesc: '100% free and open-source for personal use and AGPL-3.0 open-source derivatives. Need closed-source customization, OEM embedding, or enterprise support? Commercial licensing is available.',
    licenseAgpl: 'GNU AGPL-3.0',
    licenseCommercial: 'Commercial License',
    footerReleases: 'Releases',
    footerIssues: 'Issues',
    footerContact: 'Contact'
  },
  zh: {
    pageTitle: 'Topia（桃源）— 100% 本地优先的开源知识库、多视图数据库与 AI 工作空间',
    langToggle: 'English',
    brandSub: '桃源',
    navFeatures: '核心特性',
    navCompare: '方案对比',
    navDownload: '下载安装',
    navGetTopia: '立即下载',
    heroBadgePrefix: '完全开源 · ',
    heroBadgeSuffix: ' · AGPL-3.0',
    heroTitle: '你的知识，真正属于本地。<br />集块级编辑、多视图数据库与 AI 于一体。',
    heroLead: 'Topia（桃源）兼具云端笔记的丝滑体验与本地工具的数据自由：100% 本地 SQLite 存储、零额度限制、自由云同步、第三方插件、内置自带 Key 的 AI 侧边栏与原生 MCP。',
    heroDownloadDefault: '下载最新版本',
    heroDownloadMacArm: '下载 macOS 版（Apple Silicon）',
    heroDownloadMacIntel: '下载 macOS 版（Intel）',
    heroDownloadWin: '下载 Windows 安装包（x64）',
    heroDownloadLinux: '下载 Linux 版（AppImage）',
    heroGithub: '访问 GitHub 仓库',
    heroPlatforms: '免费开源，支持 macOS（M 芯片 / Intel）、Windows 与 Linux。无块数与附件大小限制。',
    tabAi: '内置 AI 与 MCP',
    tabWorkspace: '主页与工作区',
    tabDatabase: '8 视图数据库',
    tabPlugins: '插件与安全模式',
    tabSync: '本地与云盘同步',
    featuresEyebrow: '本地优先 · 数据主权',
    featuresTitle: '把你喜欢的能力揉在一起，拒绝平台锁定。',
    feat1Title: '100% 本地优先 SQLite 内核',
    feat1Desc: '基于运行时内置 node:sqlite（WAL + FTS5 中英文全文检索）与 SHA-256 去重附件库，断网秒开，彻底告别块数与 5MB 附件限制。',
    feat2Title: '丝滑块级富文本编辑器',
    feat2Desc: '斜杠命令、四区拖拽多列排版、中文 IME 保护、KaTeX 公式、同步块、右侧悬浮大纲以及干净的 Markdown 导入导出。',
    feat3Title: '原生 8 种多视图数据库',
    feat3Desc: '表格、看板、甘特图、日历、列表、画廊、图表、本地表单一站配齐，支持双向关联、Rollup、Formula 2.0 与 Side Peek 抽屉。',
    feat4Title: '内置 BYOK AI 侧边栏与 MCP',
    feat4Desc: '自带 DeepSeek / OpenAI / 硅基流动 / 本地 Ollama Key，不交平台月费；支持页面引用跳转与直接改笔记，一键接入 Claude / Cursor / Codex。',
    feat5Title: '第三方插件与 CSS 样式片段',
    feat5Desc: '支持本地 plugins/ 扩展运行时（顶栏按钮、侧边面板、专属设置页、安全模式）及 snippets/ 自定义 CSS 实时生效。',
    feat6Title: '自由云盘与自建同步',
    feat6Desc: '支持 OneDrive / iCloud Drive / Dropbox 安全快照同步（不损坏 SQLite），也支持连接自己的 WebDAV、NAS 或私有 HTTP 服务器。',
    compareEyebrow: '为什么选择 Topia？',
    compareTitle: '云端知识库的开箱即用，本地笔记库的数据自由。',
    compareCaption: 'Topia 与传统云端知识库、纯 Markdown 笔记对比',
    colCapability: '能力维度',
    colTopia: 'Topia（桃源）',
    colCloud: '传统云端知识库',
    colMarkdown: '纯 Markdown 笔记',
    row1Head: '数据主权',
    row1Topia: '100% 本地 SQLite + 去重附件库',
    row1Cloud: '仅云端托管',
    row1Md: '本地 .md 文件',
    row2Head: '使用额度',
    row2Topia: '零限制（不限块数、条数与文件大小）',
    row2Cloud: '免费版常限块数 / 5MB 上传',
    row2Md: '无限制',
    row3Head: '多视图数据库',
    row3Topia: '原生 8 种视图 + 双向关联 + Formula 2.0',
    row3Cloud: '原生支持',
    row3Md: '需依赖社区插件拼接',
    row4Head: '内置 AI',
    row4Topia: '自带 Key（DeepSeek / OpenAI / Ollama / 中转）',
    row4Cloud: '需额外按月付费订阅',
    row4Md: '需安装第三方插件',
    row5Head: 'AI Agent 接入（MCP）',
    row5Topia: '内置本地 MCP Server（支持安全读写）',
    row5Cloud: '云端 API / 有频控限制',
    row5Md: '需外部工具桥接',
    row6Head: '离线体验',
    row6Topia: '完整功能离线可用',
    row6Cloud: '离线缓存受限',
    row6Md: '完整功能离线可用',
    downloadEyebrow: '下载 Topia',
    downloadTitle: '支持 macOS、Windows 与 Linux 桌面端。',
    downloadLatestPrefix: '当前最新版本：',
    downloadAllAssets: '在 GitHub 查看更新日志与全部安装包',
    dlMacArm: 'Apple Silicon（M1–M4）',
    dlMacIntel: 'Intel 芯片（x64）',
    dlBtnDmg: '下载 .dmg 安装包',
    dlBtnExe: '下载 .exe 安装包',
    dlBtnAppImage: '下载 .AppImage',
    dlZipAlt: '或下载 .zip 压缩包',
    dlDebAlt: '或下载 Debian / Ubuntu .deb',
    dlWinNote: 'SmartScreen 提示时点「更多信息 → 仍要运行」',
    macTipTitle: 'macOS 首次打开说明',
    macTipDesc: '开源社区版采用免费 ad-hoc 签名（暂未购买 Apple 公证）。将 Topia.app 拖入「应用程序」后，打开 <strong>系统设置 → 隐私与安全性 → 仍要打开</strong>，或在终端执行一次以下命令：',
    copyBtn: '复制命令',
    copiedBtn: '已复制',
    licenseTitle: '双协议开源：AGPL-3.0 + 商业授权',
    licenseDesc: '个人日常使用与遵循 AGPL-3.0 的开源衍生完全免费。若企业需要闭源定制、白标分发或 OEM 嵌入式集成，可联系获取商业授权。',
    licenseAgpl: 'GNU AGPL-3.0 协议',
    licenseCommercial: '商业授权说明',
    footerReleases: '版本发布',
    footerIssues: '问题反馈',
    footerContact: '联系我们'
  }
}

let currentLang = detectInitialLang()
let latestVersion = FALLBACK_VERSION
let detectedPlatform = detectPlatform()
let releaseAssets = buildFallbackAssets(FALLBACK_VERSION)

function detectInitialLang() {
  const saved = localStorage.getItem('topia_web_lang')
  if (saved === 'zh' || saved === 'en') return saved
  return (navigator.language || '').toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

function detectPlatform() {
  const ua = navigator.userAgent || ''
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ''
  if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'win'
  if (/Linux/i.test(platform) && !/Android/i.test(ua)) return 'linux'
  if (/Mac/i.test(platform) || /Macintosh/i.test(ua)) {
    // Most modern Macs are Apple Silicon; default macOS recommendation to arm64
    return 'mac-arm'
  }
  return 'default'
}

function buildFallbackAssets(tag) {
  const ver = tag.replace(/^v/, '')
  const base = `https://github.com/${REPO}/releases/download/${tag}`
  return {
    macArmDmg: `${base}/Topia-${ver}-arm64.dmg`,
    macArmZip: `${base}/Topia-${ver}-arm64.zip`,
    macX64Dmg: `${base}/Topia-${ver}-x64.dmg`,
    macX64Zip: `${base}/Topia-${ver}-x64.zip`,
    winExe: `${base}/Topia-Setup-${ver}-x64.exe`,
    linuxAppImage: `${base}/Topia-${ver}-x86_64.AppImage`,
    linuxDeb: `${base}/Topia-${ver}-amd64.deb`,
    releaseUrl: `https://github.com/${REPO}/releases/tag/${tag}`
  }
}

function applyLanguage(lang) {
  currentLang = lang
  localStorage.setItem('topia_web_lang', lang)
  const dict = I18N[lang]
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  document.title = dict.pageTitle

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n')
    if (!key || !(key in dict)) return
    if (key === 'heroTitle' || key === 'macTipDesc') {
      el.innerHTML = dict[key]
    } else {
      el.textContent = dict[key]
    }
  })

  const langBtn = document.getElementById('lang-toggle')
  if (langBtn) langBtn.textContent = dict.langToggle

  const table = document.getElementById('compare-table')
  if (table) {
    table.style.setProperty('--label-2', JSON.stringify(dict.colTopia))
    table.style.setProperty('--label-3', JSON.stringify(dict.colCloud))
    table.style.setProperty('--label-4', JSON.stringify(dict.colMarkdown))
  }

  updateReleaseUI()
}

function updateReleaseUI() {
  const dict = I18N[currentLang]
  const badge = document.getElementById('hero-version-text')
  if (badge) badge.textContent = `${dict.heroBadgePrefix}${latestVersion}${dict.heroBadgeSuffix}`

  const releaseTag = document.getElementById('release-tag-badge')
  if (releaseTag) releaseTag.textContent = latestVersion

  const releaseLink = document.getElementById('release-notes-link')
  if (releaseLink) releaseLink.href = releaseAssets.releaseUrl

  const primaryBtn = document.getElementById('primary-download-btn')
  const primaryLabel = document.getElementById('primary-download-label')
  const primaryMeta = document.getElementById('primary-download-meta')
  if (primaryMeta) primaryMeta.textContent = latestVersion

  const map = {
    'mac-arm': { url: releaseAssets.macArmDmg, label: dict.heroDownloadMacArm, cardId: 'card-mac-arm' },
    'mac-x64': { url: releaseAssets.macX64Dmg, label: dict.heroDownloadMacIntel, cardId: 'card-mac-x64' },
    win: { url: releaseAssets.winExe, label: dict.heroDownloadWin, cardId: 'card-win' },
    linux: { url: releaseAssets.linuxAppImage, label: dict.heroDownloadLinux, cardId: 'card-linux' },
    default: { url: releaseAssets.releaseUrl, label: dict.heroDownloadDefault, cardId: 'card-mac-arm' }
  }
  const chosen = map[detectedPlatform] || map.default
  if (primaryBtn) primaryBtn.href = chosen.url
  if (primaryLabel) primaryLabel.textContent = chosen.label

  document.querySelectorAll('.download-card').forEach((card) => {
    const isRec = card.id === chosen.cardId
    card.classList.toggle('is-recommended', isRec)
    const mainBtn = card.querySelector('a.btn-full')
    if (mainBtn) {
      mainBtn.classList.toggle('btn-primary', isRec)
      mainBtn.classList.toggle('btn-secondary', !isRec)
    }
  })

  const setHref = (id, url) => {
    const el = document.getElementById(id)
    if (el && url) el.href = url
  }
  setHref('dl-mac-arm', releaseAssets.macArmDmg)
  setHref('dl-mac-arm-zip', releaseAssets.macArmZip)
  setHref('dl-mac-x64', releaseAssets.macX64Dmg)
  setHref('dl-mac-x64-zip', releaseAssets.macX64Zip)
  setHref('dl-win', releaseAssets.winExe)
  setHref('dl-linux-appimage', releaseAssets.linuxAppImage)
  setHref('dl-linux-deb', releaseAssets.linuxDeb)
}

async function fetchLatestRelease() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' }
    })
    if (!res.ok) return
    const data = await res.json()
    if (!data || !data.tag_name) return
    latestVersion = data.tag_name
    const assets = Array.isArray(data.assets) ? data.assets : []
    const findUrl = (re) => {
      const hit = assets.find((a) => re.test(a.name))
      return hit ? hit.browser_download_url : null
    }
    const fallback = buildFallbackAssets(latestVersion)
    releaseAssets = {
      macArmDmg: findUrl(/arm64\.dmg$/i) || fallback.macArmDmg,
      macArmZip: findUrl(/arm64\.zip$/i) || fallback.macArmZip,
      macX64Dmg: findUrl(/x64\.dmg$/i) || fallback.macX64Dmg,
      macX64Zip: findUrl(/x64\.zip$/i) || fallback.macX64Zip,
      winExe: findUrl(/\.exe$/i) || fallback.winExe,
      linuxAppImage: findUrl(/\.AppImage$/i) || fallback.linuxAppImage,
      linuxDeb: findUrl(/\.deb$/i) || fallback.linuxDeb,
      releaseUrl: data.html_url || fallback.releaseUrl
    }
    updateReleaseUI()
  } catch {
    // Keep fallback v0.1.0 URLs silently
  }
}

function initTabs() {
  const tablist = document.querySelector('[role="tablist"]')
  if (!tablist) return
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'))
  const panels = tabs.map((tab) => document.getElementById(tab.dataset.panel))

  function selectTab(nextTab, moveFocus = false) {
    tabs.forEach((tab, idx) => {
      const isSelected = tab === nextTab
      tab.setAttribute('aria-selected', String(isSelected))
      tab.tabIndex = isSelected ? 0 : -1
      const panel = panels[idx]
      if (!panel) return
      if (isSelected) {
        panel.removeAttribute('hidden')
        panel.tabIndex = 0
      } else {
        panel.hidden = 'until-found'
        panel.removeAttribute('tabindex')
      }
    })
    nextTab.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (moveFocus) nextTab.focus()
  }

  tabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => selectTab(tab))
    tab.addEventListener('keydown', (e) => {
      let nextIndex = null
      if (e.key === 'ArrowRight') nextIndex = (idx + 1) % tabs.length
      else if (e.key === 'ArrowLeft') nextIndex = (idx - 1 + tabs.length) % tabs.length
      else if (e.key === 'Home') nextIndex = 0
      else if (e.key === 'End') nextIndex = tabs.length - 1
      if (nextIndex !== null) {
        e.preventDefault()
        selectTab(tabs[nextIndex], true)
      }
    })
  })

  panels.forEach((panel, idx) => {
    if (!panel) return
    panel.addEventListener('beforematch', () => selectTab(tabs[idx]))
  })
}

function initCopyButton() {
  const btn = document.getElementById('copy-xattr-btn')
  const code = document.getElementById('xattr-cmd')
  if (!btn || !code) return
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code.textContent.trim())
      btn.textContent = I18N[currentLang].copiedBtn
      setTimeout(() => {
        btn.textContent = I18N[currentLang].copyBtn
      }, 1800)
    } catch {
      // Clipboard blocked
    }
  })
}

document.getElementById('lang-toggle')?.addEventListener('click', () => {
  applyLanguage(currentLang === 'zh' ? 'en' : 'zh')
})

initTabs()
initCopyButton()
applyLanguage(currentLang)
fetchLatestRelease()
