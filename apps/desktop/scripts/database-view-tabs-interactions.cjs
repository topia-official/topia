const assert = require('node:assert/strict')

module.exports = async function databaseViewTabsInteractions({ command, evaluate, until, point, click, escape, key }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '数据库视图标签回归' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '视图标签测试', schema: {
        title: { id: 'title', type: 'title', name: '项目' }, rank: { id: 'rank', type: 'number', name: '优先级' }
      } })
    const alt = await api.createDatabaseView(collection.id, block.id, '源视图', 'table')
    const last = await api.createDatabaseView(collection.id, block.id, '列表', 'list')
    const rows = []
    for (const [title, rank] of [['当前 A', 1], ['当前 B', 2], ['隐藏 C', 3]]) {
      rows.push((await api.createDatabaseRow(collection.id, { rank }, title)).id)
    }
    const source = await api.updateDatabaseView(alt.id, {
      query: { filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: '当前' }] },
        sorts: [{ property: 'rank', direction: 'descending' }], aggregations: { rank: 'sum' } },
      format: { ...alt.format, frozen_through: 'title',
        properties: [{ property: 'title', width: 185, visible: true }, { property: 'rank', visible: false }] }
    })
    return { page: page.id, collection: collection.id, block: block.id, first: view.id, source, last: last.id, rows }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const root = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const tab = id => root + '.querySelector(' + q('[data-view-tab="' + id + '"]') + ')'
  const active = root + '.querySelector("[data-view-tab][aria-selected=true]")'
  const menu = root + '.querySelector(\'[data-db-popup="viewTab"]:popover-open\')'
  const grid = root + '.querySelector("table")'
  const name = menu + '.querySelector(\'input[aria-label="View name"]\')'
  const mod = process.platform === 'darwin' ? 4 : 2
  const button = label => 'Array.from(' + menu + '.querySelectorAll("button")).find(b => b.textContent.trim() === ' + q(label) + ')'
  const tabs = 'Array.from(' + root + '.querySelectorAll("[data-view-tab]"), tab => tab.dataset.viewTab)'
  const order = ids => until('JSON.stringify(' + tabs + ') === ' + q(q(ids)))
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const sourceTab = tab(seed.source.id)

  await click(await point(find('[data-sidebar-page-id="' + seed.page + '"]')))
  await until('Boolean(' + root + ')')
  await click(await point(sourceTab))
  await until(active + ' === ' + sourceTab)
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement === ' + button('Rename view'))
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement === ' + button('Duplicate view'))
  await key('Enter', 'Enter', 13)
  await until('!' + menu + ' && ' + active + '.title === "源视图 copy"')
  const id = await evaluate(active + '.dataset.viewTab')
  const copyTab = tab(id)
  await until('document.activeElement === ' + copyTab)
  await order([seed.first, seed.source.id, id, seed.last])
  const clone = (await evaluate(bundle)).views.find(view => view.id === id)
  assert.deepEqual(clone.query, seed.source.query)
  assert.deepEqual(clone.format, seed.source.format)
  const sameRows = grid + ' && JSON.stringify(Array.from(' + grid + '.querySelectorAll("[data-table-row-id]"), r => r.dataset.tableRowId)) === ' + q(q([seed.rows[1], seed.rows[0]]))
  await until(sameRows)

  await key('z', 'KeyZ', 90, mod)
  await order([seed.first, seed.source.id, seed.last])
  await until(active + ' === ' + sourceTab)
  await key('z', 'KeyZ', 90, mod | 8)
  await order([seed.first, seed.source.id, id, seed.last])
  await click(await point(copyTab))
  await click(await point(copyTab))
  await click(await point(button('Rename view')))
  await until('document.activeElement === ' + name)
  await command('Input.insertText', { text: '放弃此名称' })
  await escape()
  await until('document.activeElement === ' + button('Rename view'))
  await click(await point(button('Rename view')))
  assert.equal(await evaluate(name + '.value'), '源视图 copy')
  await command('Input.insertText', { text: '独立视图' })
  await key('Enter', 'Enter', 13)
  await until(copyTab + '.title === "独立视图" && !' + menu)
  assert.equal(await evaluate(sourceTab + '.title'), seed.source.name)

  await click(await point(copyTab))
  await click(await point(button('Delete view')))
  await until('document.activeElement === ' + button('Cancel'))
  await click(await point(button('Delete view')))
  await order([seed.first, seed.source.id, seed.last])
  await until('document.activeElement === ' + sourceTab)
  assert.equal((await evaluate(bundle)).rows.length, 3)
  await key('z', 'KeyZ', 90, mod)
  await order([seed.first, seed.source.id, id, seed.last])
  assert.equal(await evaluate(copyTab + '.title'), '独立视图')

  // The active tab also cancels on an outside click.
  await click(await point(sourceTab))
  await until('Boolean(' + menu + ')')
  await click(await point(find('[data-page-header="' + seed.page + '"] textarea[aria-label="Page title"]')))
  await until('!' + menu)
}
