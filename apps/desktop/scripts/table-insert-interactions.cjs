const assert = require('node:assert/strict')

module.exports = async function tableInsertInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '表头插入回归' })
    const input = { parentId: page.id, parentTable: 'block', inline: true }
    const { block, collection, view } = await api.createDatabase({ ...input, name: '插入列测试', schema: {
      title: { id: 'title', name: '记录', type: 'title' },
      effort: { id: 'effort', name: '工时', type: 'number' },
      notes: { id: 'notes', name: '笔记', type: 'text' }
    } })
    await api.createDatabaseRow(collection.id, { effort: 12, notes: '保留内容' }, '第一条')
    await api.updateDatabaseView(view.id, { format: { ...view.format, properties: [
      { property: 'title', visible: true, width: 181 },
      { property: 'effort', visible: true, width: 94 },
      { property: 'notes', visible: false, width: 200, wrap: true }
    ] } })
    const other = await api.createDatabaseView(collection.id, block.id, '独立列序', 'table')
    const target = await api.createDatabase({ ...input, name: '关系对端' })
    return { page: page.id, id: collection.id, view: view.id, other: other.id, target: target.collection.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const grid = find('table[aria-label="插入列测试"]')
  const header = prop => grid + '.querySelector(' + q('th[data-column-id="' + prop + '"]') + ')'
  const trigger = prop => header(prop) + '.querySelector("button[data-layer-trigger]")'
  const panel = grid + '.querySelector(\'[data-db-popup=addProperty]:popover-open\')'
  const name = panel + '.querySelector(\'[aria-label="Property name"]\')'
  const type = panel + '.querySelector(\'[aria-label="Property type"]\')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.id) + ')'
  const targetBundle = 'window.topia.getDatabaseBundle(' + q(seed.target) + ')'
  const visible = grid + ' && Array.from(' + grid + '.tHead.querySelectorAll("th[data-column-id]"), th => th.dataset.columnId)'
  const mod = process.platform === 'darwin' ? 4 : 2
  async function open(prop, label) {
    await click(await point(trigger(prop)))
    const button = 'Array.from(' + header(prop) + '.querySelectorAll("[data-db-popup=column]:popover-open button")).find(b => b.textContent.trim() === ' + q(label) + ')'
    await click(await point(button))
    await until('Boolean(' + panel + ') && document.activeElement === ' + name)
  }
  const expectVisible = ids => until('JSON.stringify(' + visible + ') === ' + q(q(ids)))
  const findProperty = async label => (await evaluate(bundle + '.then(b => Object.values(b.collection.schema).find(p => p.name === ' + q(label) + '))'))
  const mainView = snapshot => snapshot.views.find(view => view.id === seed.view)
  const leftLabel = '优先级'
  const rightLabel = '关联事项'

  await click(await point(find('[data-sidebar-page-id="' + seed.page + '"]')))
  await expectVisible(['title', 'effort'])
  const original = await evaluate(bundle)

  await open('effort', 'Insert left')
  const rects = await evaluate('[' + panel + '.getBoundingClientRect().left, ' + trigger('effort') + '.getBoundingClientRect().left]')
  assert.ok(Math.abs(rects[0] - rects[1]) < 3, 'the form should use the selected column as its anchor')
  await command('Input.insertText', { text: '取消的列' })
  await escape()
  await until('!' + panel + ' && document.activeElement === ' + trigger('effort'))
  assert.deepEqual((await evaluate(bundle)).collection.schema, original.collection.schema)

  await open('effort', 'Insert left')
  assert.equal(await evaluate(name + '.value'), '')
  await command('Input.insertText', { text: leftLabel })
  await key('Enter', 'Enter', 13)
  await until(bundle + '.then(b => Object.values(b.collection.schema).some(p => p.name === ' + q(leftLabel) + '))')
  const left = await findProperty(leftLabel)
  await expectVisible(['title', left.id, 'effort'])
  assert.deepEqual(mainView(await evaluate(bundle)).format.properties.filter(c => c.property !== left.id), mainView(original).format.properties)
  assert.deepEqual((await evaluate(bundle)).views.find(v => v.id === seed.other).format, original.views.find(v => v.id === seed.other).format)
  await key('z', 'KeyZ', 90, mod)
  await expectVisible(['title', 'effort'])
  assert.deepEqual((await evaluate(bundle)).collection.schema, original.collection.schema)
  assert.deepEqual(mainView(await evaluate(bundle)).format, mainView(original).format)
  await key('z', 'KeyZ', 90, mod | 8)
  await expectVisible(['title', left.id, 'effort'])

  await open('effort', 'Insert right')
  await command('Input.insertText', { text: rightLabel })
  await evaluate('(() => { const select = ' + type + '; select.value = "relation"; select.dispatchEvent(new Event("change", { bubbles: true })) })()')
  await until('Boolean(' + panel + '.querySelectorAll("select")[1])')
  await evaluate('(() => { const select = ' + panel + '.querySelectorAll("select")[1]; select.value = ' + q(seed.target) + '; select.dispatchEvent(new Event("change", { bubbles: true })) })()')
  const submit = panel + '.querySelector(\'button[type="submit"]\')'
  await click(await point(submit))
  await until(bundle + '.then(b => Object.values(b.collection.schema).some(p => p.name === ' + q(rightLabel) + '))')
  const right = await findProperty(rightLabel)
  await expectVisible(['title', left.id, 'effort', right.id])
  assert.equal(right.relation.collection_id, seed.target)
  const mirror = right.relation.synced_property_id
  assert.equal((await evaluate(targetBundle)).collection.schema[mirror].relation.synced_property_id, right.id)
  await key('z', 'KeyZ', 90, mod)
  await expectVisible(['title', left.id, 'effort'])
  assert.equal((await evaluate(targetBundle)).collection.schema[mirror], undefined)
  assert.equal(await findProperty(rightLabel), undefined)
  await key('z', 'KeyZ', 90, mod | 8)
  await expectVisible(['title', left.id, 'effort', right.id])
  assert.equal((await evaluate(targetBundle)).collection.schema[mirror].relation.synced_property_id, right.id)
}
