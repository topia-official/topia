const assert = require('node:assert/strict')

module.exports = async function relationsRollupsInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '关联与汇总回归' })
    const source = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name: 'Orders' })
    const target = await api.createDatabase({ parentTable: 'space', parentId: space.id, name: 'Items', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      'amount-private-id': { id: 'amount-private-id', name: 'Amount', type: 'number' },
      paid: { id: 'paid', name: 'Paid', type: 'checkbox' }
    } })
    const col = await api.createRelationProperty(source.collection.id, target.collection.id, 'Order items', true)
    const relation = Object.values(col.schema).find(p => p.type === 'relation')
    const order = await api.createDatabaseRow(source.collection.id, {}, 'Order A')
    const items = []
    for (const [name, amount] of [['Alpha', 10], ['Beta', 20], ['Gamma', 25]]) {
      items.push((await api.createDatabaseRow(target.collection.id, { 'amount-private-id': amount }, name)).id)
    }
    return { page: page.id, block: source.block.id, source: source.collection.id, row: order.id, items,
      relation: relation.id, backlink: relation.relation.synced_property_id }
  })()`)
  const [a, b, c] = seed.items
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const root = '[data-block-id="' + seed.block + '"]'
  const el = selector => find(root + ' ' + selector)
  const cell = id => el('[role="gridcell"][data-row-id="' + seed.row + '"][data-property-id="' + id + '"]')
  const related = '[data-db-popup="relation"]:popover-open'
  const relatedPanel = find(related)
  const search = find(related + ' input[role="combobox"]')
  const linked = id => find(related + ' [data-related-record="' + id + '"]')
  const addPanel = '[data-db-popup="addProperty"]:popover-open'
  const rollupPanel = '[data-db-popup="rollup"]:popover-open'
  const drawer = '[data-record-peek="side"]'
  const showing = id => find(drawer + ' [data-page-header="' + id + '"]')
  const value = (row, property) => 'window.topia.getBlockSubtree(' + q(row) + ').then(s => s.root.properties[' + q(property) + '])'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.source) + ')'
  const rollup = bundle + '.then(b => Object.values(b.collection.schema).find(p => p.name === "Item total"))'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr)
    const hit = await evaluate(`(() => {
      const wanted = ${expr}
      const hit = document.elementFromPoint(${position.x}, ${position.y})
      return { matches: wanted.contains(hit), wanted: wanted.getBoundingClientRect().toJSON(),
        target: hit?.outerHTML.slice(0, 350), popup: wanted.closest(':popover-open')?.getBoundingClientRect().toJSON() }
    })()`)
    assert.ok(hit.matches, 'Click must reach ' + expr + ' at ' + q(position) + ': ' + q(hit))
    await click(position)
  }
  async function select(expr, selected) {
    await until('Boolean(' + expr + ')')
    await evaluate(`(() => {
      const select = ${expr}
      if (![...select.options].some(option => option.value === ${q(selected)})) throw new Error('Option unavailable')
      select.value = ${q(selected)}
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(expr + '?.value === ' + q(selected))
  }
  async function chooseNamed(name) {
    await until('document.activeElement === ' + search)
    await command('Input.insertText', { text: name })
    await until(relatedPanel + '.querySelectorAll("[role=option]").length === 1')
    await key('Enter', 'Enter', 13)
    await until(search + '?.value === ""')
  }
  const expecting = (expr, ids) => until(expr + '.then(value => JSON.stringify(value) === ' + q(q(ids)) + ')')

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(cell(seed.relation))
  await chooseNamed('Alpha')
  await until('Boolean(' + linked(a) + ')')
  const beta = find(related + ' [data-choice="option:' + b + '"]')
  const gamma = find(related + ' [data-choice="option:' + c + '"]')
  await until('Boolean(' + beta + ') && Boolean(' + gamma + ')')
  // Submit two choices in one renderer turn before either response can update the cell.
  await evaluate(`(() => { ${beta}.click(); ${gamma}.click() })()`)
  await expecting(value(seed.row, seed.relation), [a, b, c])
  await expecting(value(b, seed.backlink), [seed.row])
  await press(linked(c) + '?.querySelector(\'button[aria-label="Remove Gamma"]\')')
  await expecting(value(seed.row, seed.relation), [a, b])
  await expecting(value(c, seed.backlink), [])
  await press(linked(a) + '?.querySelector(\'button[aria-label="Open Alpha"]\')')
  await until('Boolean(' + showing(a) + ')')
  await escape()
  await until('!' + showing(a))

  await press(el('button[title="新增属性列"]'))
  const name = find(addPanel + ' input[aria-label="Property name"]')
  await until('document.activeElement === ' + name)
  await command('Input.insertText', { text: 'Item total' })
  await select(find(addPanel + ' select[aria-label="Property type"]'), 'rollup')
  const target = find(addPanel + ' select[aria-label="Rollup target property"]')
  const calculate = find(addPanel + ' select[aria-label="Rollup calculation"]')
  await until(calculate + '?.value === "count_all"')
  assert.equal(await evaluate('Array.from(' + calculate + '.options).some(option => option.value === "sum")'), false)
  assert.equal(await evaluate('Array.from(' + target + '.options).find(option => option.value === "amount-private-id").textContent'), 'Amount')
  await select(target, 'amount-private-id')
  await select(calculate, 'sum')
  await press(find(addPanel + ' button[type="submit"]'))
  await until(rollup + '.then(p => p?.rollup?.aggregation === "sum")')
  const id = (await evaluate(rollup)).id
  await until(cell(id) + '?.textContent.trim() === "30"')

  await evaluate(cell(id) + '.focus()')
  await key('F2', 'F2', 113)
  const rollupSelect = find(rollupPanel + ' select[aria-label="Rollup calculation"]')
  await select(rollupSelect, 'average')
  await press(find(rollupPanel + ' button[type="submit"]'))
  await until(cell(id) + '?.textContent.trim() === "15" && !' + find(rollupPanel))
  await until('document.activeElement === ' + cell(id))
  await key('F2', 'F2', 113)
  await select(rollupSelect, 'median')
  await escape()
  await until('!' + find(rollupPanel) + ' && document.activeElement === ' + cell(id))
  assert.equal((await evaluate(rollup)).rollup.aggregation, 'average')

  await press(cell('title') + '?.querySelector(\'button[aria-label="Open record"]\')')
  await until('Boolean(' + showing(seed.row) + ')')
  const rollupValue = find(drawer + ' [data-record-property="' + id + '"] button[data-layer-trigger]')
  await press(rollupValue)
  await select(rollupSelect, 'sum')
  await press(find(rollupPanel + ' button[type="submit"]'))
  await until(rollupValue + '?.textContent.trim() === "30"')
  const relationTrigger = find(drawer + ' [data-record-property="' + seed.relation + '"] button[data-layer-trigger]')
  await press(relationTrigger)
  await press(linked(b) + '?.querySelector(\'button[aria-label="Remove Beta"]\')')
  await expecting(value(seed.row, seed.relation), [a])
  await expecting(value(b, seed.backlink), [])
  await until(rollupValue + '?.textContent.trim() === "10"')
  await escape()
  await until('!' + relatedPanel + ' && Boolean(' + showing(seed.row) + ')')
  await escape()
  await until('!' + showing(seed.row))
}
