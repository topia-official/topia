const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function linkTabs({ win, command, evaluate, until, point, click }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia, space = (await api.getSnapshot()).spaces[0]
    const root = title => api.createPage({parentId: space.id, parentTable: 'space', title})
    const source = await root('来源标签'), target = await root('链接目标'), moved = await root('块的新位置')
    const first = await api.createBlock({parentId: source.id, type: 'text'})
    await api.replaceTextRange([first.id], 0, 0, Array.from({length: 58}, (_, i) => '滚动位置 ' + i).join('\\n'))
    const fold = await api.createBlock({parentId: moved.id, type: 'toggle', title: '折叠的内容', format: {toggle_collapsed: true}})
    const anchor = await api.createBlock({parentId: target.id, type: 'text', title: '目标段落'})
    const href = 'localnotion://' + target.id + '#' + anchor.id
    await api.moveBlock({blockId: anchor.id, targetParentId: fold.id, targetParentTable: 'block'})
    const mention = await api.createBlock({parentId: source.id, type: 'text', properties: {title: [['链接目标', [['p', target.id]]]]}})
    const link = await api.createBlock({parentId: source.id, type: 'text', properties: {title: [['定位目标段落', [['a', href]]]]}})
    const child = await api.createPage({parentId: source.id, parentTable: 'block', title: '子页面'})
    const database = await api.createDatabase({parentId: source.id, parentTable: 'block', inline: true, name: '标签数据库'})
    const row = await api.createDatabaseRow(database.collection.id, {}, '独立记录标签')
    const table = await api.createSimpleTable({parentId: source.id})
    await api.updateBlockProperties(table.content[0], {col_1: [['链接目标', [['p', target.id]]]]})
    return {source: source.id, target: target.id, moved: moved.id, fold: fold.id, anchor: anchor.id,
      mention: mention.id, link: link.id, row: row.id, child: child.id, cellRow: table.content[0]}
  })()`)
  const mod = process.platform === 'darwin' ? 4 : 2
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const root = id => el(`main [data-page-header="${id}"]`)
  const sidebar = id => el(`[data-sidebar-page-id="${id}"]`)
  const block = (id, suffix = '') => el(`[data-block-id="${id}"]${suffix}`)
  const tab = id => el(`[data-tab-id="${id}"]`)
  const active = el('header [role=tab][aria-selected=true]')
  const count = 'document.querySelectorAll("header [role=tab]").length'
  const session = 'window.topia.getKvState("desktop_tab_session_v1")'
  const scroller = el('[data-page-find-scope="page"]')

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function modifiedClick(expr, middle = false) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...position, button: middle ? 'middle' : 'left', clickCount: 1, modifiers: middle ? 0 : mod })
    }
  }
  async function inNewTab(id, expr, middle = false) {
    const previous = await evaluate(count)
    await modifiedClick(expr, middle)
    await until(`${count} === ${previous + 1} && ${active}?.dataset.tabPageId === ${q(id)} && Boolean(${root(id)})`)
    return evaluate(active + '.dataset.tabId')
  }

  await press(sidebar(fixture.source))
  await until('Boolean(' + root(fixture.source) + ')')
  const sourceTab = await evaluate(active + '.dataset.tabId')
  await until(session + `.then(s => s?.tabs.some(t => t.id === ${q(sourceTab)} && t.pageId === ${q(fixture.source)}))`)
  const sourceBefore = await evaluate(session + `.then(s => s.tabs.find(t => t.id === ${q(sourceTab)}))`)
  async function returnToSource() {
    await press(tab(sourceTab))
    await until('Boolean(' + root(fixture.source) + ')')
  }

  const inlineMention = block(fixture.mention, ' [data-ln-mention-page]')
  await point(inlineMention)
  const savedScroll = await evaluate(scroller + '.scrollTop')
  assert.ok(savedScroll > 250, 'The source page must be scrolled before opening a link')
  await inNewTab(fixture.target, inlineMention)
  await returnToSource()
  await until(`Math.abs(${scroller}.scrollTop - ${savedScroll}) < 2`)
  assert.deepEqual(await evaluate(session + `.then(s => s.tabs.find(t => t.id === ${q(sourceTab)}))`), sourceBefore)

  await inNewTab(fixture.moved, block(fixture.link, ' a'))
  await until('Boolean(' + block(fixture.anchor, '.ln-search-hit') + ')')
  assert.equal(await evaluate(`window.topia.getBlock(${q(fixture.fold)}).then(b => b.format.toggle_collapsed)`), true)
  await returnToSource()

  await inNewTab(fixture.child, block(fixture.child, ' [data-child-page-link]'), true)
  await returnToSource()
  await inNewTab(fixture.target, el(`[data-table-row="${fixture.cellRow}"] [data-ln-mention-page]`))
  await returnToSource()
  await inNewTab(fixture.moved, sidebar(fixture.moved))
  await returnToSource()

  await inNewTab(fixture.row, el(`[data-row-id="${fixture.row}"][data-property-id="title"] [data-cell-value]`))
  await returnToSource()
  const recordTab = await inNewTab(fixture.row, el(`[data-row-id="${fixture.row}"] button[aria-label="Open record"]`))
  await until(`${tab(recordTab)}.textContent.includes('独立记录标签')`)
  assert.equal(await evaluate('Boolean(document.querySelector("[data-record-peek]"))'), false)
  await until(session + `.then(s => s.activeTabId === ${q(recordTab)} && s.tabs.some(t => t.id === ${q(recordTab)}))`)
  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until(`Boolean(${root(fixture.row)}) && ${tab(recordTab)}?.getAttribute('aria-selected') === 'true'`)
  assert.match(await evaluate(tab(recordTab) + '.textContent'), /独立记录标签/)
  await returnToSource()
}
