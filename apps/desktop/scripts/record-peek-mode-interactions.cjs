const assert = require('node:assert/strict')

module.exports = async function recordPeekModeInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '预览模式回归' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true,
      name: '记录显示方式', schema: {
        title: { id: 'title', name: '项目', type: 'title' },
        tag: { id: 'tag', name: '标签', type: 'select', options: [{ id: 'one', value: '草稿', color: 'blue' }] }
      }
    })
    const row = await api.createDatabaseRow(collection.id, { tag: '草稿' }, '演练记录')
    await api.createBlock({ type: 'text', parentTable: 'block', parentId: row.id, title: '专注预览正文' })
    const board = await api.createDatabaseView(collection.id, block.id, '看板', 'board')
    return { page: page.id, block: block.id, collection: collection.id, row: row.id, table: view.id, board: board.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const side = find('aside[data-record-peek="side"]')
  const center = find('dialog[data-record-peek="center"]:modal')
  const rowTitle = '[data-page-header="' + seed.row + '"]'
  const section = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const tab = view => section + '.querySelector(' + q('[data-view-tab="' + view + '"]') + ')'
  const opener = section + '.querySelector(\'[data-table-row-id="' + seed.row + '"] button[aria-label="Open record"]\')'
  const menu = section + '.querySelector(\'[data-db-popup="viewTab"]:popover-open\')'
  const entry = label => 'Array.from(' + menu + '.querySelectorAll("button")).find(b => b.textContent.trim() === ' + q(label) + ')'
  const saved = view => 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.find(v => v.id === ' + q(view) + ').format.peek_mode ?? "side")'
  const page = find('[data-sidebar-page-id="' + seed.page + '"]')
  const mod = process.platform === 'darwin' ? 4 : 2
  async function press(expr) { await until('Boolean(' + expr + ')'); await click(await point(expr)) }
  async function setMode(view, previous, label) {
    await until(tab(view) + '?.getAttribute("aria-selected") === "true"')
    await press(tab(view))
    await press(entry('Open pages in'))
    assert.equal(await evaluate(entry(previous) + '.getAttribute("aria-pressed")'), 'true')
    await press(entry(label))
    await until('!' + menu)
  }

  await press(page)
  await until('Boolean(' + section + ')')
  await press(opener)
  await until('Boolean(' + side + '?.querySelector(' + q(rowTitle) + '))')
  assert.equal(await evaluate('Boolean(' + center + ')'), false)
  await escape()
  await until('!' + side)

  await setMode(seed.table, 'Side peek', 'Center peek')
  await until(saved(seed.table) + '.then(mode => mode === "center")')
  assert.equal(await evaluate(saved(seed.board)), 'side')
  await press(opener)
  await until('Boolean(' + center + '?.querySelector(' + q(rowTitle) + '))')
  assert.equal(await evaluate('Boolean(' + side + ')'), false)

  const property = center + '.querySelector(\'button[aria-label="标签"]\')'
  await press(property)
  const picker = center + '.querySelector(\'[data-db-popup="select"]:popover-open\')'
  await until('Boolean(' + picker + ')')
  await escape()
  await until('!' + picker + ' && Boolean(' + center + ')')

  const body = center + '.querySelector(".ln-pm-editor")'
  await press(body)
  await command('Input.insertText', { text: '已编辑记录' })
  await until('window.topia.getBlockSubtree(' + q(seed.row) + ').then(s => Object.values(s.blocks).some(b => ' +
    '(b.properties.title ?? []).some(part => part[0].includes("已编辑记录"))))')
  const recordHeading = center + '.querySelector(\'textarea[aria-label="Page title"]\')'
  await press(recordHeading)
  await key('f', 'KeyF', 70, mod)
  const search = center + '.querySelector("[data-page-find] input")'
  await until('document.activeElement === ' + search)
  await command('Input.insertText', { text: '已编辑记录' })
  await until(center + '.querySelector("[data-find-count]")?.textContent === "1/1"')
  await escape()
  await until('!' + search + ' && Boolean(' + center + ')')
  await escape()
  await until('!' + center + ' && document.activeElement === ' + opener)

  // Clicking the backdrop closes center peek and leaves the underlying page in place.
  await press(opener)
  await until('Boolean(' + center + ')')
  const backdrop = await evaluate(`(() => { const rect = ${center}.getBoundingClientRect(); return {x: rect.left - 12, y: rect.top + 70} })()`)
  await click(backdrop)
  await until('!' + center + ' && document.activeElement === ' + opener)

  const newRow = 'Array.from(' + section + '.querySelectorAll("button")).find(b => b.textContent.trim() === "New")'
  await press(newRow)
  await until(center + '?.querySelector("[data-page-header]")?.dataset.pageHeader && ' + center +
    '.querySelector("[data-page-header]").dataset.pageHeader !== ' + q(seed.row))
  await escape()
  await until('!' + center)

  await press(tab(seed.board))
  await setMode(seed.board, 'Side peek', 'Full page')
  await until(saved(seed.board) + '.then(mode => mode === "full")')
  await press(section + '.querySelector(' + q('[data-board-row="' + seed.row + '"]') + ')')
  await until('Boolean(' + find('main ' + rowTitle) + ') && !' + side + ' && !' + center)
  assert.equal(await evaluate(saved(seed.table)), 'center')
}
