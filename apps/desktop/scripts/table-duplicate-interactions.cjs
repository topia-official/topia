const assert = require('node:assert/strict')

module.exports = async function tableDuplicateInteractions({ evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '复制表格属性' })
    const { collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      name: '复制列演练', inline: true, schema: {
        title: { id: 'title', type: 'title', name: '项目' },
        phase: { id: 'phase', type: 'select', name: '阶段', options: [
          { id: 'draft', value: '构思', color: 'blue' }, { id: 'review', value: '复核', color: 'green' }
        ] },
        notes: { id: 'notes', type: 'text', name: '备注' }
      }
    })
    const row = await api.createDatabaseRow(collection.id, { phase: '构思', notes: '原备注' }, '当前条目')
    const hidden = await api.createDatabaseRow(collection.id, { phase: '复核' }, '被筛选条目')
    await api.updateDatabaseView(view.id, { format: { ...view.format, properties: [
      { property: 'title', visible: true, width: 150 },
      { property: 'phase', visible: true, width: 122, wrap: true },
      { property: 'notes', visible: true, width: 120 }
    ] }, query: { filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: '当前' }] } } })
    return { page: page.id, collection: collection.id, row: row.id, hidden: hidden.id }
  })()`)
  const grid = 'document.querySelector(\'table[aria-label="复制列演练"]\')'
  const header = prop => grid + '.querySelector(' + q('th[data-column-id="' + prop + '"]') + ')'
  const trigger = prop => header(prop) + '.querySelector("button[data-layer-trigger]")'
  const columnMenu = grid + '.querySelector(\'[data-db-popup=column]:popover-open\')'
  const duplicate = 'Array.from(' + columnMenu + '.querySelectorAll("button")).find(b => b.textContent.trim() === "Duplicate property")'
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const copied = bundle + '.then(b => Object.values(b.collection.schema).find(p => p.name === "阶段 copy"))'
  const order = grid + ' && Array.from(' + grid + '.tHead.querySelectorAll("[data-column-id]"), col => col.dataset.columnId)'
  const mod = process.platform === 'darwin' ? 4 : 2
  const expectOrder = ids => until('JSON.stringify(' + order + ') === ' + q(q(ids)))

  await click(await point('document.querySelector(' + q('[data-sidebar-page-id="' + fixture.page + '"]') + ')'))
  await expectOrder(['title', 'phase', 'notes'])
  await until(grid + '.tBodies[0].rows.length === 1')
  await click(await point(trigger('title')))
  await until('Boolean(' + columnMenu + ')')
  assert.ok(await evaluate('!' + duplicate))
  await escape()
  await until('!' + columnMenu)

  await click(await point(trigger('phase')))
  await click(await point(duplicate))
  await until(copied + '.then(Boolean)')
  const clone = await evaluate(copied)
  await expectOrder(['title', 'phase', clone.id, 'notes'])
  await until('!' + columnMenu + ' && document.activeElement === ' + trigger('phase'))
  const loaded = await evaluate(bundle)
  assert.deepEqual(loaded.views[0].format.properties[2], { property: clone.id, visible: true, width: 122, wrap: true })
  assert.deepEqual(loaded.rows.map(r => r.properties[clone.id]), ['构思', '复核'])
  assert.notEqual(clone.options[0].id, 'draft')

  const copyCell = grid + '.tBodies[0].querySelector(' + q('[data-property-id="' + clone.id + '"]') + ')'
  const picker = copyCell + '.querySelector(\'[data-db-popup=select]:popover-open\')'
  const option = picker + '.querySelector(' + q('[data-choice="option:' + clone.options[1].id + '"]') + ')'
  await click(await point(copyCell, 'left'))
  await until('Boolean(' + picker + ')')
  await click(await point(option))
  const matches = (source, copy) => bundle + '.then(b => { const row = b.rows.find(r => r.id === ' + q(fixture.row) + '); ' +
    'return row.properties.phase === ' + q(source) + ' && row.properties[' + q(clone.id) + '] === ' + q(copy) + ' })'
  await until(matches('构思', '复核'))
  await until('!' + picker + ' && document.activeElement === ' + copyCell)
  await key('z', 'KeyZ', 90, mod)
  await until(matches('构思', '构思'))
  await key('z', 'KeyZ', 90, mod)
  await expectOrder(['title', 'phase', 'notes'])
  assert.equal(await evaluate(copied), undefined)
  await key('z', 'KeyZ', 90, mod | 8)
  await expectOrder(['title', 'phase', clone.id, 'notes'])
  assert.deepEqual(await evaluate(copied), clone)
  assert.deepEqual((await evaluate(bundle)).rows.map(r => r.properties[clone.id]), ['构思', '复核'])
}
