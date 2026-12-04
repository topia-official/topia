const assert = require('node:assert/strict')

module.exports = async function databaseViewReorderInteractions({ evaluate, until, point, click, drag, key }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '拖动视图标签' })
    const other = await api.createPage({ parentTable: 'space', parentId: space.id, title: '暂离视图' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '重排视图测试' })
    const board = await api.createDatabaseView(collection.id, block.id, '看板', 'board')
    const list = await api.createDatabaseView(collection.id, block.id, '列表', 'list')
    const gallery = await api.createDatabaseView(collection.id, block.id, '画廊', 'gallery')
    return { page: page.id, other: other.id, collection: collection.id, block: block.id, ids: [view.id, board.id, list.id, gallery.id] }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const home = id => find('[data-sidebar-page-id="' + id + '"]')
  const root = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const tab = id => root + '.querySelector(' + q('[data-view-tab="' + id + '"]') + ')'
  const active = root + '.querySelector("[data-view-tab][aria-selected=true]")'
  const menu = root + '.querySelector(\'[data-db-popup=viewTab]:popover-open\')'
  const button = label => 'Array.from(' + menu + '.querySelectorAll("button")).find(b => b.textContent.trim() === ' + q(label) + ')'
  const tabs = 'Array.from(' + root + '.querySelectorAll("[data-view-tab]"), tab => tab.dataset.viewTab)'
  const order = ids => until('JSON.stringify(' + tabs + ') === ' + q(q(ids)))
  const checkActive = id => until(active + ' === ' + tab(id))
  const mod = process.platform === 'darwin' ? 4 : 2
  async function drop(from, onto, fraction) {
    const start = await point(tab(from), 'left')
    const dest = await evaluate(`(() => {
      const r = ${tab(onto)}.getBoundingClientRect()
      return { x: r.left + r.width * ${fraction}, y: r.top + r.height / 2 }
    })()`)
    await drag(start, dest)
  }

  const [table, board, list, gallery] = seed.ids
  await click(await point(home(seed.page)))
  await until('Boolean(' + root + ')')
  await order(seed.ids)
  await checkActive(table)

  // Reordering a different tab does not switch the current view.
  await drop(gallery, board, 0.2)
  await order([table, gallery, board, list])
  await checkActive(table)

  // Dragging the active tab preserves the active view and restores its keyboard focus.
  await drop(table, list, 0.8)
  const finalDrag = [gallery, board, list, table]
  await order(finalDrag)
  await checkActive(table)
  await until('document.activeElement === ' + tab(table))

  // Keyboard move and menu move both use the same persisted insertion rules.
  await key('ArrowLeft', 'ArrowLeft', 37, 1)
  await order([gallery, board, table, list])
  await checkActive(table)
  await until('document.activeElement === ' + tab(table))
  await key('ArrowDown', 'ArrowDown', 40)
  await until('Boolean(' + menu + ')')
  await click(await point(button('Move view right')))
  await order(finalDrag)
  await until('!' + menu + ' && document.activeElement === ' + tab(table))
  await key('z', 'KeyZ', 90, mod)
  await order([gallery, board, table, list])
  await until('document.activeElement === ' + tab(table))
  await key('z', 'KeyZ', 90, mod | 8)
  await order(finalDrag)
  await checkActive(table)
  await until('document.activeElement === ' + tab(table))

  // Reopen the page and reload a bundle using an obsolete requested order.
  const read = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ',' + q(seed.ids) + ',' + q(seed.block) + ').then(b => b.views.map(v => v.id))'
  assert.deepEqual(await evaluate(read), finalDrag)
  await click(await point(home(seed.other)))
  await until('!' + root)
  await click(await point(home(seed.page)))
  await until('Boolean(' + root + ')')
  await order(finalDrag)
  await checkActive(table)
}
