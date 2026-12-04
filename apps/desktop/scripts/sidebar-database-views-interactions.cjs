const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function sidebarDatabaseViews({ win, command, evaluate, until, point, move, click, key }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '内嵌数据库宿主' })
    const full = await api.createDatabase({ parentId: space.id, parentTable: 'space', name: '项目数据库' })
    const board = await api.createDatabaseView(full.collection.id, full.block.id, '规划看板', 'board')
    const inline = await api.createDatabase({ parentId: page.id, parentTable: 'block', name: '内嵌记录', inline: true })
    return { page: page.id, db: full.block.id, table: full.view.id, board: board.id,
      inline: inline.block.id, inlineView: inline.view.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const page = id => find('[data-sidebar-page-id="' + id + '"]')
  const treeEntry = id => find('[data-sidebar-view-id="' + id + '"]:not([data-sidebar-pinned-view])')
  const pinned = id => find('[data-sidebar-view-id="' + id + '"][data-sidebar-pinned-view]')
  const activeTab = find('header [role="tab"][aria-selected="true"]')
  const tab = id => find('[data-tab-id="' + id + '"]')
  const viewTab = id => find('main [data-view-tab="' + id + '"]')
  const popup = '[data-db-popup="viewTab"]:popover-open'
  const menuButton = name => '[...document.querySelectorAll(' + q(popup + ' button') +
    ')].find(button => button.textContent.trim() === ' + q(name) + ')'
  const activeView = id => until(viewTab(id) + '?.getAttribute("aria-selected") === "true"')
  const mod = process.platform === 'darwin' ? 4 : 2
  async function press(expr, modifiers = 0) {
    await until('Boolean(' + expr + ')')
    const target = await point(expr)
    if (!modifiers) return click(target)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...target, button: 'left', clickCount: 1, modifiers })
    }
  }

  const expand = page(seed.db) + '?.querySelector("button[aria-expanded]")'
  await until(expand + '?.getAttribute("aria-expanded") === "false"')
  assert.equal(await evaluate('Boolean(' + treeEntry(seed.board) + ')'), false)
  await press(expand)
  await until('Boolean(' + treeEntry(seed.board) + ')')
  await move(await point(treeEntry(seed.board)))
  await until('getComputedStyle(' + treeEntry(seed.board) + '.parentElement.querySelector(\'button[aria-label="Pin to sidebar"]\')).opacity === "1"')
  await press(treeEntry(seed.board))
  await activeView(seed.board)
  await until(treeEntry(seed.board) + '?.getAttribute("aria-current") === "page"')
  assert.equal(await evaluate(page(seed.db) + '.getAttribute("aria-current")'), null)
  const primary = await evaluate(activeTab + '.dataset.tabId')

  // A sidebar shortcut can change the current view without remounting its page.
  await press(treeEntry(seed.table))
  await activeView(seed.table)
  assert.equal(await evaluate(activeTab + '.dataset.tabId'), primary)
  await press(treeEntry(seed.board), mod)
  await activeView(seed.board)
  const secondary = await evaluate(activeTab + '.dataset.tabId')
  assert.notEqual(secondary, primary)

  await press(viewTab(seed.board))
  await press(menuButton('Pin to sidebar'))
  await until('Boolean(' + pinned(seed.board) + ')')
  await press(viewTab(seed.board))
  await press(menuButton('Rename view'))
  const name = find(popup + ' input[aria-label="View name"]')
  await until('document.activeElement === ' + name)
  await command('Input.insertText', { text: '本周规划' })
  await key('Enter', 'Enter', 13)
  await until(pinned(seed.board) + '?.textContent.includes("本周规划") && ' + treeEntry(seed.board) + '?.textContent === "本周规划"')
  await until(tab(secondary) + '?.querySelector("[data-tab-view-name]")?.textContent === "本周规划"')

  await press(tab(primary))
  await activeView(seed.table)
  await press(tab(secondary))
  await activeView(seed.board)

  await press(page(seed.page))
  await press(viewTab(seed.inlineView))
  await press(menuButton('Pin to sidebar'))
  await until('Boolean(' + pinned(seed.inlineView) + ')')
  await press(pinned(seed.inlineView))
  await until(activeTab + '?.dataset.tabPageId === ' + q(seed.inline))
  await activeView(seed.inlineView)

  const session = 'window.topia.getKvState("desktop_tab_session_v1")'
  await until(session + '.then(s => s.tabs.find(t => t.id === ' + q(primary) + ')?.selectedDatabaseViews?.[' +
    q(seed.db) + '] === ' + q(seed.table) + ' && s.tabs.find(t => t.id === ' + q(secondary) + ')?.selectedDatabaseViews?.[' +
    q(seed.db) + '] === ' + q(seed.board) + ')')
  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until('Boolean(' + pinned(seed.inlineView) + ') && Boolean(' + pinned(seed.board) + ')')
  await press(tab(primary))
  await activeView(seed.table)
  await press(pinned(seed.board))
  await activeView(seed.board)
  assert.equal(await evaluate(activeTab + '.dataset.tabPageId'), seed.db)

  const unpin = pinned(seed.board) + '.parentElement.querySelector(\'button[aria-label="Unpin from sidebar"]\')'
  await press(unpin)
  await until('!' + pinned(seed.board))
  assert.equal(await evaluate('Boolean(' + pinned(seed.inlineView) + ')'), true)
  await key('z', 'KeyZ', 90, mod)
  await until('Boolean(' + pinned(seed.board) + ')')
}
