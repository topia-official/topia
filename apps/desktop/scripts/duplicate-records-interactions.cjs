const assert = require('node:assert/strict')

module.exports = async function duplicateRecordsInteractions({ command, evaluate, until, point, move, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '复制记录回归' })
    const { collection, block, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '复制记录演练', schema: {
        title: { id: 'title', type: 'title', name: '任务' },
        code: { id: 'code', type: 'unique_id', name: '编号', unique_id: { prefix: 'TASK' } }
      }
    })
    const rows = []
    for (const name of ['甲', '乙', '丙']) rows.push(await api.createDatabaseRow(collection.id, {}, name))
    await api.createBlock({ parentId: rows[0].id, type: 'text', title: '甲的正文' })
    return { page: page.id, block: block.id, collection: collection.id, view: view.id, ids: rows.map(r => r.id) }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const root = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const table = root + '?.querySelector("table")'
  const row = id => table + '?.querySelector(' + q('[data-table-row-id="' + id + '"]') + ')'
  const checkbox = id => row(id) + '?.querySelector("[data-row-selector] input")'
  const title = id => row(id) + '?.querySelector(\'td[data-property-id="title"]\')'
  const menu = root + '?.querySelector(\'[data-db-popup="recordActions"]:popover-open\')'
  const toolbar = root + '?.querySelector(\'[aria-label="Selected rows"]\')'
  const byLabel = (container, text) => 'Array.from(' + container + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === ' + q(text) + ')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const mod = process.platform === 'darwin' ? 4 : 2
  async function press(expr) { await until('Boolean(' + expr + ')'); await click(await point(expr)) }
  async function check(id) {
    await move(await point(title(id)))
    await press(checkbox(id))
    await until(checkbox(id) + '?.checked === true')
  }
  const order = ids => until('JSON.stringify(Array.from(' + table + '?.tBodies[0]?.rows ?? [], r => r.dataset.tableRowId)) === ' + q(q(ids)))
  const [a, b, c] = seed.ids
  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await order(seed.ids)

  const position = await point(title(a), 'left')
  for (const type of ['mousePressed', 'mouseReleased']) {
    await command('Input.dispatchMouseEvent', { type, ...position, button: 'right', clickCount: 1 })
  }
  await press(byLabel(menu, 'Duplicate'))
  await until(bundle + '.then(b => b.rows.length === 4)')
  const copy = (await evaluate(bundle)).rows.at(-1)
  await order([a, copy.id, b, c])
  await until('!' + menu)
  assert.equal(copy.properties.code, 'TASK-4')
  assert.notEqual(copy.content[0], (await evaluate(bundle)).rows[0].content[0])
  assert.equal(await evaluate('window.topia.getBlockSubtree(' + q(copy.id) + ').then(s => s.blocks[s.root.content[0]].properties.title[0][0])'), '甲的正文')
  await key('z', 'KeyZ', 90, mod)
  await order(seed.ids)

  await check(a)
  await check(c)
  await press(toolbar + '?.querySelector(\'button[aria-label="More row actions"]\')')
  await press('Array.from(' + toolbar + '?.querySelectorAll(\'[data-db-popup="bulkActions"]:popover-open button\') ?? []).find(button => button.textContent.trim() === "Duplicate rows")')
  await until(bundle + '.then(b => b.rows.length === 5)')
  const copies = (await evaluate(bundle)).rows.slice(-2)
  assert.deepEqual(copies.map(r => r.properties.code), ['TASK-4', 'TASK-5'])
  await order([a, copies[0].id, b, c, copies[1].id])
  await until(checkbox(copies[0].id) + '?.checked && ' + checkbox(copies[1].id) + '?.checked')
  await key('z', 'KeyZ', 90, mod)
  await order(seed.ids)
  await until('!' + toolbar)
  await check(b)
  await key('d', 'KeyD', 68, mod)
  await until(bundle + '.then(b => b.rows.length === 4)')
  const last = (await evaluate(bundle)).rows.at(-1)
  await order([a, b, last.id, c])
  await key('z', 'KeyZ', 90, mod)
  await order(seed.ids)
  await key('z', 'KeyZ', 90, mod | 8)
  await order([a, b, last.id, c])
  await escape()

  await press(title(a) + '?.querySelector(' + q('button[aria-label="Open record"]') + ')')
  const expand = find('aside[data-record-peek="side"] button[title="全屏打开为页面"]')
  await press(expand)
  await until('Boolean(' + find('main [data-page-header="' + a + '"]') + ') && !' + expand)
  await press(find('main button[title="页面样式与设置"]'))
  await press(byLabel(find('main'), 'Duplicate record'))
  await until(bundle + '.then(b => b.rows.length === 5)')
  const pageCopy = (await evaluate(bundle)).rows.at(-1)
  assert.equal(pageCopy.properties.code, 'TASK-5')
  await until('Boolean(' + find('main [data-page-header="' + pageCopy.id + '"]') + ')')
}
