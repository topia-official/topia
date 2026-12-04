const assert = require('node:assert/strict')

module.exports = async function formulaRelationInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '关联公式实窗回归' })
    const name = { id: 'title', name: '名称', type: 'title' }
    const items = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name: '明细表', schema: {
      title: name, amount: { id: 'amount', name: '金额', type: 'number' },
      state: { id: 'state', name: '状态', type: 'select', options: [
        { id: 'valid', value: '确认', color: 'green' }, { id: 'void', value: '取消', color: 'red' }
      ] }
    } })
    const orders = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name: '订单表', schema: {
      title: name,
      items: { id: 'items', name: '明细', type: 'relation', relation: { collection_id: items.collection.id } },
      total: { id: 'total', name: '合计', type: 'formula', formula: { expression: '' } }
    } })
    const valid = await api.createDatabaseRow(items.collection.id, { amount: 13, state: '确认' }, '确认明细')
    const canceled = await api.createDatabaseRow(items.collection.id, { amount: 50, state: '取消' }, '取消明细')
    const order = await api.createDatabaseRow(orders.collection.id, { items: [valid.id, canceled.id] }, '订单一')
    return { page: page.id, items: items.block.id, orders: orders.block.id, collection: orders.collection.id, order: order.id, valid: valid.id }
  }).toString() + ')()')
  const find = css => 'document.querySelector(' + q(css) + ')'
  const block = id => '[data-block-id="' + id + '"] '
  const cell = (view, row, id) => find(block(view) + '[role="gridcell"][data-row-id="' + row + '"][data-property-id="' + id + '"]')
  const total = cell(seed.orders, seed.order, 'total')
  const amount = cell(seed.items, seed.valid, 'amount')
  const expression = 'prop("明细").filter(current.prop("状态") !== "取消").map(current.prop("金额")).sum()'
  const formula = '[data-db-popup="formula"]:popover-open '
  const input = find(formula + 'textarea')
  const preview = find(formula + '[data-formula-preview] output')
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'), 'Control must be reachable: ' + expr)
    await click(p)
  }
  async function write(field, text) {
    await until('Boolean(' + field + ')')
    await evaluate(field + '.select()')
    await command('Input.insertText', { text })
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await until('Boolean(' + total + ')')
  await evaluate(total + '.focus()')
  await key('F2', 'F2', 113)
  await until('document.activeElement === ' + input)
  await write(input, 'prop("明细").map(current.prop("不存在"))')
  await until(find(formula + '[data-formula-diagnostic]') + '?.textContent.includes("Unknown property in 明细表")')
  assert.equal(await evaluate(find(formula + 'button[type=submit]') + '.disabled'), true)

  await write(input, expression)
  await until(preview + '?.textContent.trim() === "13"')
  await key('Enter', 'Enter', 13, mod)
  await until('!' + input + ' && ' + total + '?.textContent.trim() === "13"')

  await press(find(block(seed.items) + '[data-column-id="amount"] button[data-layer-trigger]'))
  const columnName = find('[data-db-popup="column"]:popover-open input[aria-label="Column name"]')
  await write(columnName, '成交金额')
  await key('Enter', 'Enter', 13)
  const stored = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.collection.schema.total.formula.expression)'
  await until(stored + '.then(value => value === ' + q(expression.replace('"金额"', '"成交金额"')) + ')')
  await until('!' + columnName + ' && ' + total + '?.textContent.trim() === "13"')

  await evaluate(amount + '.focus()')
  await key('F2', 'F2', 113)
  const numberInput = amount + '?.querySelector("input")'
  await until(amount + '?.dataset.editing === "true" && document.activeElement === ' + numberInput)
  await write(numberInput, '22')
  await key('Enter', 'Enter', 13)
  await until(total + '?.textContent.trim() === "22"')

  await press(find(block(seed.orders) + '[data-table-row-id="' + seed.order + '"] button[aria-label="Open record"]'))
  const detail = find('[data-record-peek="side"] [data-record-property="total"] button')
  await until(detail + '?.textContent.trim() === "22"')
  await press(detail)
  await until(preview + '?.textContent.trim() === "22"')
  await escape()
  await escape()
}
