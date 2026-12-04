const assert = require('node:assert/strict')

module.exports = async function recordPeekNavigation({ win, command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '相邻记录导航' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true,
      name: '预览顺序', schema: {
        title: { id: 'title', name: '名称', type: 'title' },
        rank: { id: 'rank', name: '顺序', type: 'number' },
        tag: { id: 'tag', name: '标签', type: 'select', options: [{ id: 'tag-1', value: '草稿', color: 'blue' }] }
      }
    })
    const other = await api.createDatabaseView(collection.id, block.id, '独立列表', 'list')
    const rows = {}
    for (const [label, rank, title] of [['d', 40, '项目 丁'], ['b', 20, '隐藏记录'], ['c', 30, '项目 丙'], ['a', 10, '项目 甲']]) {
      const row = await api.createDatabaseRow(collection.id, { rank, tag: '草稿' }, title)
      const body = await api.createBlock({ parentId: row.id, type: 'text', title: '记录正文' })
      rows[label] = { id: row.id, body: body.id }
    }
    await api.updateDatabaseView(view.id, { query: { sorts: [{ property: 'rank', direction: 'ascending' }] } })
    return { page: page.id, block: block.id, view: view.id, other: other.id, ...rows }
  })()`)
  const scope = '[data-block-id="' + seed.block + '"] [data-database-view]'
  const sideSelector = 'aside[data-record-peek="side"]'
  const centerSelector = 'dialog[data-record-peek="center"]:modal'
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const opener = row => find(scope + ' [data-table-row-id="' + row.id + '"] button[aria-label="Open record"]')
  const tab = view => find(scope + ' [data-view-tab="' + view + '"]')
  const arrow = (pane, direction) => find(pane + ' button[aria-label="' + direction + ' record"]')
  const disabled = (pane, direction) => arrow(pane, direction) + '?.getAttribute("aria-disabled") === "true"'
  const rowOpen = (pane, row) => until('Boolean(' + find(pane + ' [data-page-header="' + row.id + '"]') + ')')
  const navigate = letter => key(letter, 'Key' + letter.toUpperCase(), letter.toUpperCase().charCodeAt(0), process.platform === 'darwin' ? 10 : 2)
  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(find(scope + ' button[title="搜索数据库"]'))
  await command('Input.insertText', { text: '项目' })
  const order = '[...document.querySelectorAll(' + q(scope + ' [data-table-row-id]') + ')].map(row => row.dataset.tableRowId)'
  await until('JSON.stringify(' + order + ') === ' + q(q([seed.a.id, seed.c.id, seed.d.id])))
  await press(opener(seed.c))
  await rowOpen(sideSelector, seed.c)

  // The same drawer and width should survive record changes.
  await evaluate(find(sideSelector) + '.dataset.navigationTest = "same-drawer"')
  const width = await evaluate(find(sideSelector) + '.getBoundingClientRect().width')
  await press(arrow(sideSelector, 'Next'))
  await rowOpen(sideSelector, seed.d)
  assert.equal(await evaluate(find(sideSelector) + '.dataset.navigationTest'), 'same-drawer')
  assert.equal(await evaluate(find(sideSelector) + '.getBoundingClientRect().width'), width)
  await until(disabled(sideSelector, 'Next'))
  await navigate('j')
  await rowOpen(sideSelector, seed.d)

  const [windowWidth, windowHeight] = win.getContentSize()
  try {
    win.setContentSize(820, windowHeight)
    win.webContents.setZoomFactor(2)
    await until('innerWidth === 410')
    const previous = arrow(sideSelector, 'Previous')
    const hit = await point(previous)
    assert.equal(await evaluate(`document.elementFromPoint(${hit.x}, ${hit.y})?.closest('button') === ${previous}`), true)
    assert.ok(await evaluate(previous + '.getBoundingClientRect().right <= innerWidth'))
  } finally {
    win.webContents.setZoomFactor(1)
    win.setContentSize(windowWidth, windowHeight)
    await until('innerWidth === ' + windowWidth)
  }

  const body = find(sideSelector + ' [data-block-id="' + seed.d.body + '"] .ln-pm-editor')
  await press(body)
  await command('Input.insertText', { text: '刚写的草稿' })
  await navigate('k')
  await rowOpen(sideSelector, seed.c)
  await until('window.topia.getBlockSubtree(' + q(seed.d.id) + ').then(s => s.blocks[' + q(seed.d.body) +
    '].properties.title.some(([text]) => text.includes("刚写的草稿")))')
  await navigate('k')
  await rowOpen(sideSelector, seed.a)
  await until(disabled(sideSelector, 'Previous'))

  // Switching the source view pauses the existing sequence. Returning restores it.
  await press(tab(seed.other))
  await until('!' + arrow(sideSelector, 'Next'))
  await press(tab(seed.view))
  await until('Boolean(' + arrow(sideSelector, 'Next') + ')')
  await press(arrow(sideSelector, 'Next'))
  await rowOpen(sideSelector, seed.c)

  // Editing the underlying database search updates neighbors in the open preview.
  const search = find(scope + ' input[placeholder="Type to search..."]')
  await press(search)
  await command('Input.insertText', { text: ' 丙' })
  await until('JSON.stringify(' + order + ') === ' + q(q([seed.c.id])))
  await until('!' + arrow(sideSelector, 'Next'))
  await press(find(sideSelector + ' button[aria-label="Close record"]'))
  await until('!' + find(sideSelector))
  await press(search)
  await escape()

  const viewMenu = scope + ' [data-db-popup="viewTab"]:popover-open'
  const menuButton = label => '[...document.querySelectorAll(' + q(viewMenu + ' button') + ')].find(b => b.textContent.trim() === ' + q(label) + ')'
  await press(tab(seed.view))
  await press(menuButton('Open pages in'))
  await press(menuButton('Center peek'))
  await until('!' + find(viewMenu))
  await press(opener(seed.c))
  await rowOpen(centerSelector, seed.c)
  await evaluate(find(centerSelector) + '.dataset.navigationTest = "same-modal"')
  const picker = find(centerSelector + ' [data-db-popup="select"]:popover-open')
  await press(find(centerSelector + ' button[aria-label="标签"]'))
  await until('Boolean(' + picker + ')')
  await navigate('j')
  await until('Boolean(' + picker + ')')
  await rowOpen(centerSelector, seed.c)
  await escape()
  await until('!' + picker)
  await navigate('j')
  await rowOpen(centerSelector, seed.d)
  assert.equal(await evaluate(find(centerSelector) + '.dataset.navigationTest'), 'same-modal')
  const title = find(centerSelector + ' textarea[aria-label="Page title"]')
  await press(title)
  await command('Input.insertText', { text: '补充' })
  await navigate('k')
  await rowOpen(centerSelector, seed.c)
  await until('window.topia.getBlockSubtree(' + q(seed.d.id) + ').then(s => s.root.properties.title.some(([text]) => text.includes("补充")))')
  await escape()
  await until('!' + find(centerSelector) + ' && document.activeElement === ' + opener(seed.c))

  await press(tab(seed.other))
  await press(find(scope + ' [data-list-row="' + seed.c.id + '"] button'))
  await rowOpen(sideSelector, seed.c)
  await press(arrow(sideSelector, 'Next'))
  await rowOpen(sideSelector, seed.a)
  await escape()
  await until('!' + find(sideSelector))
}
