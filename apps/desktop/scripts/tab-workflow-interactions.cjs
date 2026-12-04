const assert = require('node:assert/strict')
const { once } = require('node:events')
const { Menu } = require('electron')

module.exports = async function tabWorkflow({ win, command, evaluate, until, point, click, key, drag }) {
  const pages = await evaluate(`(async () => {
    const api = window.topia, space = (await api.getSnapshot()).spaces[0]
    const make = (title, icon) => api.createPage({parentId: space.id, parentTable: 'space', title, icon})
    const first = await make('标签工作流首页', '🍒'), reading = await make('长篇阅读'), forward = await make('浏览历史后续页'), moved = await make('要重排的标签')
    const block = await api.createBlock({parentId: reading.id, type: 'text'})
    await api.replaceTextRange([block.id], 0, 0, Array.from({length: 55}, (_, index) => '内容段落 ' + index).join('\\n'))
    return {first: first.id, reading: reading.id, forward: forward.id, moved: moved.id}
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const sidebar = id => el(`[data-sidebar-page-id="${id}"]`)
  const header = id => el(`main [data-page-header="${id}"]`)
  const tab = id => el(`[data-tab-id="${id}"]`)
  const active = el('header [role=tab][aria-selected=true]')
  const order = '[...document.querySelectorAll("header [role=tab]")].map(tab => tab.dataset.tabId)'
  const scroll = el('[data-page-find-scope="page"]')
  const session = 'window.topia.getKvState("desktop_tab_session_v1")'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(selector) {
    await until('Boolean(' + selector + ')')
    await click(await point(selector))
  }

  async function open(pageId, newTab = false) {
    await until('Boolean(' + sidebar(pageId) + ')')
    const position = await point(sidebar(pageId))
    if (newTab) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await command('Input.dispatchMouseEvent', { type, ...position, button: 'left', clickCount: 1, modifiers: mod })
      }
    } else await click(position)
    await until(`${active}?.dataset.tabPageId === ${q(pageId)} && Boolean(${header(pageId)})`)
    return evaluate(active + '.dataset.tabId')
  }

  await open(pages.first)
  const sidebarFrame = el('[data-desktop-sidebar]')
  const tabStrip = el('[data-tab-strip]')
  const shellAligned = `(() => {
    const sidebar = ${sidebarFrame}, tabs = ${tabStrip}, page = document.querySelector('[data-page-navigation]')
    const workspace = sidebar?.querySelector('[data-sidebar-workspace-row]')
    const avatar = workspace?.querySelector('[data-workspace-avatar-preview]')
    const name = workspace?.querySelector('[data-workspace-name]')
    const create = workspace?.querySelector('[data-sidebar-create-page]')
    const search = sidebar?.querySelector('[data-sidebar-search]')
    const searchText = search?.querySelector('span.truncate')
    const tabIcon = tabs?.querySelector('[role="tab"] [data-tab-icon]')
    const pageIcon = page?.querySelector('[aria-current="page"] [aria-hidden="true"]')
    if (![sidebar, tabs, page, workspace, avatar, name, create, search, searchText, tabIcon, pageIcon].every(Boolean)) return false
    const near = (a, b) => Math.abs(a - b) <= 1
    const box = node => node.getBoundingClientRect()
    return near(box(sidebar).right, box(tabs).left) &&
      near(box(tabs).left, box(page).left) &&
      near(box(workspace).top, box(page).top) &&
      near(box(workspace).height, box(page).height) &&
      near(box(avatar).left, box(search).left) &&
      near(box(name).left, box(searchText).left) &&
      near(box(create).right, box(search).right) &&
      near(box(tabIcon).left, box(pageIcon).left)
  })()`
  await until(shellAligned)

  const originalWidth = await evaluate(sidebarFrame + '.getBoundingClientRect().width')
  const grip = el('[data-desktop-sidebar] > [role="separator"]')
  async function resizeSidebar(width) {
    const origin = await point(grip)
    for (const [type, x, buttons] of [['mousePressed', origin.x, 1], ['mouseMoved', width, 1], ['mouseReleased', width, 0]]) {
      await command('Input.dispatchMouseEvent', { type, x, y: origin.y, buttons, button: 'left', clickCount: 1 })
    }
    await until(`Math.abs(${sidebarFrame}.getBoundingClientRect().width - ${width}) <= 1 && ${shellAligned}`)
  }
  await resizeSidebar(originalWidth < 350 ? 360 : 230)
  const toggleSidebar = el('header > div button[aria-expanded]')
  const expandedStart = await evaluate(tabStrip + '.getBoundingClientRect().left')
  await press(toggleSidebar)
  await until(`!${sidebarFrame} && ${tabStrip}.getBoundingClientRect().left < ${expandedStart}`)
  await press(toggleSidebar)
  await until(shellAligned)
  await resizeSidebar(originalWidth)

  if (process.platform === 'darwin') {
    const controlsLeft = toggleSidebar + '.getBoundingClientRect().left'
    const windowedControlsLeft = await evaluate(controlsLeft)
    async function setFullScreen(fullScreen) {
      const event = fullScreen ? 'enter-full-screen' : 'leave-full-screen'
      const transitioned = once(win, event, { signal: AbortSignal.timeout(8000) })
      win.setFullScreen(fullScreen)
      await transitioned
    }
    try {
      await setFullScreen(true)
      await until(`${controlsLeft} < ${windowedControlsLeft} && ${shellAligned} && (() => {
        const control = ${toggleSidebar}.getBoundingClientRect()
        const avatar = ${sidebarFrame}.querySelector('[data-workspace-avatar-preview]').getBoundingClientRect()
        return Math.abs(control.left + control.width / 2 - avatar.left - avatar.width / 2) <= 1
      })()`)
      await press(toggleSidebar)
      await until(`!${sidebarFrame} && ${tabStrip}.getBoundingClientRect().left < ${expandedStart}`)
      await press(toggleSidebar)
      await until(shellAligned)
    } finally {
      if (win.isFullScreen()) await setFullScreen(false)
    }
    await until(`Math.abs(${controlsLeft} - ${windowedControlsLeft}) <= 1 && ${shellAligned}`)
    console.log('PASS: macOS fullscreen navigation aligns with the sidebar and restores windowed spacing')
  }

  // Include a horizontally scrolled tab strip, as in a real writing session.
  for (let index = 0; index < 8; index++) await open(pages.first, true)
  const readingTab = await open(pages.reading, true)
  assert.equal(await open(pages.forward), readingTab)
  const back = el('header [title="后退"]'), forward = el('header [title="前进"]')
  await press(back)
  await until(`Boolean(${header(pages.reading)}) && !${forward}.disabled`)
  const movedTab = await open(pages.moved, true)

  await drag(await point(tab(movedTab)), await point(tab(readingTab), 'left'))
  await until(`${order}.indexOf(${q(movedTab)}) + 1 === ${order}.indexOf(${q(readingTab)})`)
  assert.equal(await evaluate(active + '.dataset.tabId'), movedTab)
  await evaluate(tab(movedTab) + '.focus()')
  await key('ArrowRight', 'ArrowRight', 39, 1)
  await until(`${order}.indexOf(${q(readingTab)}) + 1 === ${order}.indexOf(${q(movedTab)})`)
  assert.equal(await evaluate(active + '.dataset.tabId'), movedTab)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await until(`${active}?.dataset.tabId === ${q(readingTab)} && Boolean(${header(pages.reading)})`)

  await evaluate(`new Promise(resolve => {
    ${scroll}.scrollTop = 460
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  })`)
  await key('w', 'KeyW', 87, mod)
  await until('!(' + tab(readingTab) + ')')
  await until(session + `.then(s => s.closedTabs.at(-1)?.tab.id === ${q(readingTab)} && s.closedTabs.at(-1)?.scrollTop === 460)`)
  await key('T', 'KeyT', 84, mod | 8)
  await until(`${active}?.dataset.tabId === ${q(readingTab)} && Boolean(${header(pages.reading)}) && ${scroll}.scrollTop === 460`)
  await until(`${order}.indexOf(${q(readingTab)}) + 1 === ${order}.indexOf(${q(movedTab)})`)
  await press(forward)
  await until('Boolean(' + header(pages.forward) + ')')
  await press(back)
  await until(`Boolean(${header(pages.reading)}) && ${scroll}.scrollTop === 460`)
  await press(el(`[data-tab-id="${readingTab}"] button`))
  await until('!(' + tab(readingTab) + ')')
  await press(tab(movedTab))
  await press(el(`[data-tab-id="${movedTab}"] button`))
  await until('!(' + tab(movedTab) + ')')
  await evaluate(`window.topia.trashBlock(${q(pages.moved)})`)
  await until(session + `.then(s => JSON.stringify(s.closedTabs.slice(-2).map(e => e.tab.id)) === ${q(q([readingTab, movedTab]))})`)

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until(`Boolean(${active}) && Boolean(document.querySelector('main [data-page-header]'))`)
  const reopenMenu = Menu.getApplicationMenu().items.find(item => item.label === 'File').submenu.items.find(item => item.label === 'Reopen Closed Tab')
  assert.equal(reopenMenu.accelerator, 'CmdOrCtrl+Shift+T')
  reopenMenu.click(null, win, null)
  await until(`${active}?.dataset.tabId === ${q(readingTab)} && Boolean(${header(pages.reading)}) && ${scroll}.scrollTop === 460`)
  assert.equal(await evaluate('Boolean(' + tab(movedTab) + ')'), false)
  assert.equal(await evaluate(forward + '.disabled'), false)
}
