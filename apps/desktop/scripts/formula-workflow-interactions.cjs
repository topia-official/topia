const assert = require('node:assert/strict')

module.exports = async function formulaWorkflowInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const amountName = '实际 "金额"'
  const reference = 'prop(' + q(amountName) + ')'
  const seed = await evaluate('(' + (async name => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '公式编辑回归' })
    const schema = {
      title: { id: 'title', name: 'Name', type: 'title' },
      amount: { id: 'amount', name, type: 'number' },
      score: { id: 'score', name: 'Score', type: 'formula', formula: { expression: '1' } }
    }
    const database = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name: 'Invoices', schema })
    const empty = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name: 'Empty', schema })
    const row = await api.createDatabaseRow(database.collection.id, { amount: 12.5 }, 'April invoice')
    return { page: page.id, block: database.block.id, collection: database.collection.id,
      empty: empty.collection.id, emptyBlock: empty.block.id }
  }).toString() + ')(' + q(amountName) + ')')
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const database = '[data-block-id="' + seed.block + '"]'
  const cell = find(database + ' [role="gridcell"][data-property-id="score"]')
  const popup = '[data-db-popup="formula"]:popover-open'
  const add = '[data-db-popup="addProperty"]:popover-open'
  const fieldSelector = ' textarea[aria-label="Formula expression"]'
  const field = find(popup + fieldSelector)
  const preview = panel => find(panel + ' [data-formula-preview] output')
  const search = find(popup + ' input[type=search]')
  const save = find(popup + ' button[type=submit]')
  const drawer = '[data-record-peek="side"]'
  const recordValue = find(drawer + ' [data-record-property="score"] button[aria-label="Score"]')
  const bundle = id => 'window.topia.getDatabaseBundle(' + q(id) + ')'
  const stored = id => bundle(id) + '.then(b => b.collection.schema.score.formula.expression)'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const at = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + at.x + ', ' + at.y + '))'),
      'Click must reach ' + expr)
    await click(at)
  }

  async function write(expr, text) {
    await until('Boolean(' + expr + ')')
    await evaluate(expr + '.select()')
    if (text) await command('Input.insertText', { text })
    else await key('Backspace', 'Backspace', 8)
    await until(expr + '?.value === ' + q(text))
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await until(cell + '?.textContent.trim() === "1"')
  await evaluate(cell + '.focus()')
  await key('F2', 'F2', 113)
  await until('document.activeElement === ' + field)
  await write(field, '\n  prop("Missing")')
  await until(find(popup + ' [data-formula-diagnostic]') + '?.textContent.includes("Line 2, column 3")')
  assert.equal(await evaluate(save + '.disabled'), true)
  await key('Enter', 'Enter', 13, mod)
  assert.equal(await evaluate(stored(seed.collection)), '1')
  await key('Tab', 'Tab', 9)
  await until('document.activeElement === ' + search)
  await write(field, '')
  await write(search, 'round')
  await press(find(popup + ' [data-formula-insert-function="round"]'))
  await until('document.activeElement === ' + field + ' && ' + field + '.value === "round()" && ' + field + '.selectionStart === 6')
  await write(search, '金额')
  await press(find(popup + ' [data-formula-insert-property="amount"]'))
  const rounded = 'round(' + reference + ')'
  await until('document.activeElement === ' + field + ' && ' + field + '.value === ' + q(rounded))
  await until(preview(popup) + '?.textContent.trim() === "13"')
  await key('Enter', 'Enter', 13, mod)
  await until(cell + '?.textContent.trim() === "13" && !' + find(popup))
  await until('document.activeElement === ' + cell)

  await key('F2', 'F2', 113)
  await write(field, '99')
  await evaluate('window.topia.updateDatabaseFormula(' + [seed.collection, 'score', '2', rounded].map(q).join(', ') + ')')
  await press(save)
  await until(find(popup + ' [role=alert]') + '?.textContent.includes("Formula changed")')
  assert.equal(await evaluate(field + '.value'), '99')
  assert.equal(await evaluate(stored(seed.collection)), '2')
  await escape()
  await until(cell + '?.textContent.trim() === "2" && !' + find(popup))

  await press(find(database + ' button[aria-label="Open record"]'))
  await press(recordValue)
  const total = reference + ' * 2'
  await write(field, total)
  await until(preview(popup) + '?.textContent.trim() === "25"')
  await press(save)
  await until(recordValue + '?.textContent.trim() === "25" && !' + find(popup))
  await until(cell + '?.textContent.trim() === "25"')
  await escape()
  await until('!' + find(drawer))

  await press(find(database + ' button[title="新增属性列"]'))
  await write(find(add + ' input[aria-label="Property name"]'), 'Tax')
  const type = find(add + ' select[aria-label="Property type"]')
  await evaluate('(' + (select => {
    select.value = 'formula'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }).toString() + ')(' + type + ')')
  const creationField = find(add + fieldSelector)
  const submit = find(add + ' button[type=submit]')
  await until(creationField + '?.value === ""')
  await write(creationField, 'round()')
  assert.equal(await evaluate(submit + '.disabled'), true)
  await write(creationField, reference + ' * 0.2')
  await until(preview(add) + '?.textContent.trim() === "2.5"')
  await press(submit)
  await until(bundle(seed.collection) + '.then(b => Object.values(b.collection.schema).some(p => p.name === "Tax" && p.type === "formula"))')
  await until('!' + find(add))

  const emptyColumn = find('[data-block-id="' + seed.emptyBlock + '"] button[aria-label="Score column options"]')
  await press(emptyColumn)
  await press('[...document.querySelectorAll(\'[data-db-popup="column"]:popover-open button\')].find(button => button.textContent.trim() === "Edit formula")')
  await until('document.activeElement === ' + field)
  assert.equal(await evaluate('Boolean(' + preview(popup) + ')'), false)
  await write(field, '7')
  await press(save)
  await until(stored(seed.empty) + '.then(expression => expression === "7")')
  await until('document.activeElement === ' + emptyColumn + ' && !' + find(popup))

  const newName = '本月支出 "含税"'
  const header = find(database + ' [data-column-id="amount"] button[data-layer-trigger]')
  await press(header)
  await write(find('[data-db-popup="column"]:popover-open input[aria-label="Column name"]'), newName)
  await key('Enter', 'Enter', 13)
  const updated = bundle(seed.collection) + '.then(b => b.collection.schema.amount.name === ' + q(newName) + ')'
  await until(updated)
  assert.equal(await evaluate(stored(seed.collection)), 'prop(' + q(newName) + ') * 2')
  await until(cell + '?.textContent.trim() === "25" && ' + header + '?.getAttribute("aria-label") === ' + q(newName + ' column options'))
  await until('document.activeElement === ' + header)
  await key('z', 'KeyZ', 90, mod)
  await until(stored(seed.collection) + '.then(expression => expression === ' + q(total) + ')')
  await until(cell + '?.textContent.trim() === "25" && ' + header + '?.getAttribute("aria-label") === ' + q(amountName + ' column options'))
  await key('z', 'KeyZ', 90, mod | 8)
  await until(updated)
  assert.equal(await evaluate(stored(seed.collection)), 'prop(' + q(newName) + ') * 2')
  await until(cell + '?.textContent.trim() === "25" && ' + header + '?.getAttribute("aria-label") === ' + q(newName + ' column options'))
}
