// Run through the real column settings, renderer, preload and workspace database.
const assert = require('node:assert/strict')

module.exports = async function tableColumnType({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const originals = ['12.5', '等待报价', '42kg', '-7', '0']
  const numbers = [12.5, null, null, -7, 0]
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const makePage = title => api.createPage({ parentId: space.id, parentTable: 'space', title })
    const other = await makePage('属性类型回归 · 切换页')
    const page = await makePage('属性类型回归')
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '材料报价',
      schema: { title: {id: 'title', type: 'title', name: '材料'}, cost: {id: 'cost', type: 'text', name: '报价'} } })
    const ids = []
    for (const [i, cost] of ${q(originals)}.entries()) {
      const row = await api.createDatabaseRow(db.collection.id, { cost }, '材料 ' + (i + 1))
      ids.push(row.id)
    }
    return { page: page.id, other: other.id, block: db.block.id, collection: db.collection.id, ids }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const inside = selector => find('[data-block-id="' + fixture.block + '"] ' + selector)
  const sidebar = id => find('[data-sidebar-page-id="' + id + '"]')
  const grid = inside('table[role="grid"]')
  const trigger = id => inside('th[data-column-id="' + id + '"] button[data-layer-trigger]')
  const menu = inside('[data-db-popup="column"]:popover-open')
  const control = (selector, name) => 'Array.from(' + menu + '?.querySelectorAll(' + q(selector) +
    ') ?? []).find(el => (el.getAttribute("aria-label") || el.textContent.trim()) === ' + q(name) + ')'
  const button = name => control('button', name)
  const choice = name => control('[role="menuitemradio"]', name)
  const change = button('Change type')
  const confirm = button('Change type anyway')
  const cell = i => inside('[data-row-id="' + fixture.ids[i] + '"][data-property-id="cost"]')
  const read = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const values = read + '.then(b => ({ type: b.collection.schema.cost.type, values: ' + q(fixture.ids) +
    '.map(id => {const row = b.rows.find(r => r.id === id); if (!row) throw Error("Missing fixture row " + id); return row.properties.cost ?? null}) }))'
  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    const pos = await point(expr, edge)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), 'Control must be reachable: ' + expr)
    await click(pos)
  }
  const expectState = (type, expected) => until(values + '.then(state => JSON.stringify(state) === ' + q(q({type, values: expected})) + ')')
  async function openPicker() {
    await press(trigger('cost'))
    await press(change)
    await until('Boolean(' + choice('Number') + ' && ' + choice('Text') + ' && ' + choice('Select') + ')')
  }
  async function previewNumber() {
    await openPicker()
    await chooseNumber()
  }
  async function chooseNumber() {
    await press(choice('Number'))
    await until('Boolean(' + confirm + ' && ' + button('Cancel') + ')')
    assert.match(await evaluate(menu + '.querySelector("[role=status]").textContent'), /\b2 cells\b/)
    await expectState('text', originals)
  }
  async function closeColumnMenu() {
    await until('Boolean(' + change + ') && !(' + confirm + ') && !(' + choice('Number') + ')')
    await escape()
    await until('!' + menu)
  }
  async function reopenDatabase() {
    await press(sidebar(fixture.other))
    await until('!' + grid)
    await press(sidebar(fixture.page))
    await until(grid + '?.tBodies[0].rows.length === ' + originals.length)
  }
  async function history(redo = false) {
    // Focus a grid header so the shortcut reaches workspace history.
    await evaluate(trigger('cost') + '.focus()')
    const mod = process.platform === 'darwin' ? 4 : 2
    await key('z', 'KeyZ', 90, mod | (redo ? 8 : 0))
  }
  async function checkEditor(i, selector, expected) {
    await press(cell(i))
    await key('Enter', 'Enter', 13)
    const field = cell(i) + '.querySelector(' + q(selector) + ')'
    await until(cell(i) + '.dataset.editing === "true" && document.activeElement === ' + field)
    assert.equal(await evaluate(field + '.value'), expected)
    await escape()
  }

  await press(sidebar(fixture.page))
  await expectState('text', originals)
  await press(trigger('title'))
  await until('Boolean(' + menu + ')')
  assert.ok(await evaluate('!(' + change + ') || ' + change + '.disabled || ' + change + '.getAttribute("aria-disabled") === "true"'),
    'The title column must not offer an enabled type change')
  await escape()
  await until('!' + menu)

  await openPicker()
  await escape()
  await closeColumnMenu()
  await previewNumber()
  await escape()
  await closeColumnMenu()
  await previewNumber()
  await press(button('Cancel'))
  await until('document.activeElement === ' + change)
  await closeColumnMenu()
  await previewNumber()
  await press(find('[data-page-header="' + fixture.page + '"] textarea[aria-label="Page title"]'), 'left')
  await until('!' + menu)
  await expectState('text', originals)

  // Filter the type list from the search field, then activate the focused result.
  await openPicker()
  const search = menu + '.querySelector(' + q('input[aria-label="Search property types"]') + ')'
  await until('document.activeElement === ' + search)
  await command('Input.insertText', { text: 'sele' })
  await until(search + '.value === "sele" && !(' + choice('Number') + ') && Boolean(' + choice('Select') + ')')
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement === ' + choice('Select'))
  await key('Enter', 'Enter', 13)
  await expectState('select', originals)
  await until('!' + menu)
  await reopenDatabase()
  await press(cell(1))
  const selectPanel = inside('[data-db-popup="select"]:popover-open')
  await until('Boolean(' + selectPanel + ')')
  await until(selectPanel + '.textContent.includes("等待报价")')
  await escape()
  await history()
  await expectState('text', originals)
  await until('Boolean(' + cell(0) + '.querySelector("textarea[data-cell-editor]"))')

  // Invalid numeric inputs stay untouched until confirmed. Undo and redo must
  // restore the schema and all five records together, with number zero intact.
  await previewNumber()
  // Another writer changes which data would be lost without changing the count.
  const updated = [...originals]
  updated[1] = '供应商待核价'
  const updateCost = value => evaluate('window.topia.updateDatabaseRowProperty(' +
    q(fixture.ids[1]) + ', "cost", ' + q(value) + ')')
  await updateCost(updated[1])
  await expectState('text', updated)
  const latestTx = 'window.topia.getRecentTransactions(1).then(records => records[0].id)'
  const externalTx = await evaluate(latestTx)
  await press(confirm)
  const alertText = menu + '?.querySelector("[role=alert]")?.textContent'
  await until('/preview changed/i.test(' + alertText + ')')
  await expectState('text', updated)
  assert.equal(await evaluate(latestTx), externalTx, 'Rejected confirmation must not commit a transaction')
  await until('!(' + confirm + ') && Boolean(' + choice('Number') + ')')

  await updateCost(originals[1])
  await expectState('text', originals)
  await chooseNumber()
  await press(confirm)
  await until('!' + menu)
  await expectState('number', numbers)
  await reopenDatabase()
  const decimal = 'input[data-cell-editor][inputmode="decimal"]'
  await checkEditor(0, decimal, '12.5')
  await checkEditor(1, decimal, '')
  await history()
  await expectState('text', originals)
  await reopenDatabase()
  await checkEditor(1, 'textarea[data-cell-editor]', '等待报价')
  await history(true)
  await expectState('number', numbers)
  await reopenDatabase()
  await checkEditor(4, decimal, '0')
}
