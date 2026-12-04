const assert = require('node:assert/strict')

module.exports = async function databaseButtons({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '数据库按钮回归' })
    const title = { id: 'title', name: 'Name', type: 'title' }
    const source = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '工作项',
      schema: { title, done: { id: 'done', name: 'Done', type: 'checkbox' }, submit: { id: 'submit', name: 'Submit', type: 'button' } } })
    const target = await api.createDatabase({ parentId: space.id, parentTable: 'space', name: '交付日志', schema: { title } })
    const row = await api.createDatabaseRow(source.collection.id, { done: false }, '第一条')
    return { page: page.id, block: source.block.id, source: source.collection.id, target: target.collection.id, row: row.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const inBlock = selector => find('[data-block-id="' + fixture.block + '"] ' + selector)
  const header = inBlock('th[data-column-id="submit"] button[data-layer-trigger]')
  const cell = inBlock('[data-row-id="' + fixture.row + '"][data-property-id="submit"]')
  const trigger = cell + '.querySelector("[data-database-button]")'
  const menu = '[data-db-popup="column"]:popover-open'
  const config = '[data-db-popup="buttonConfig"]:popover-open'
  const confirmation = '[data-db-popup="buttonConfirmation"]:popover-open'
  const button = (selector, label) => 'Array.from(' + find(selector) + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === ' + q(label) + ')'
  const lastAction = config + ' fieldset:last-of-type'
  const label = name => find(config) + ' && Array.from(' + find(config) + '.querySelectorAll("label")).find(l => l.firstChild?.textContent.trim() === ' + q(name) + ')?.querySelector("input")'
  const mod = process.platform === 'darwin' ? 4 : 2
  const read = `Promise.all([window.topia.getBlock(${q(fixture.row)}), window.topia.getDatabaseBundle(${q(fixture.target)})])`
  const expectRows = (checked, count) => until(read + `.then(([row, db]) => row.properties.done === ${checked} && db.rows.length === ${count})`)

  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    await evaluate('(' + expr + ').scrollIntoView({block:"nearest", inline:"nearest"})')
    const pos = await point('(' + expr + ')', edge)
    assert.ok(await evaluate('(' + expr + ').contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), expr)
    await click(pos)
  }

  async function write(expr, value) {
    await press(expr)
    await evaluate('(' + expr + ').select()')
    await command('Input.insertText', { text: value })
    assert.equal(await evaluate('(' + expr + ').value'), value)
  }

  async function choose(expr, value) {
    await until('Boolean(' + expr + ')')
    // The native menu is outside the renderer. Dispatch its selected value.
    assert.ok(await evaluate(`(() => {
      const select = ${expr}
      const option = Array.from(select.options).find(candidate => candidate.value === ${q(value)})
      if (!option || option.disabled) return false
      select.value = option.value
      select.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`))
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await press(header)
  await press(button(menu, 'Edit button'))
  await write(label('Button label'), '完成并归档')
  await write(label('Confirmation message'), '现在归档？')
  await press(button(config, 'Update this record'))
  await press(button(config, 'Add property'))
  const sourceField = find(config + ' fieldset select[aria-label="Property to set"]')
  await choose(sourceField, 'done')
  await until(sourceField + '.value === "done"')
  await press(find(config + ' input[aria-label="Done value"]'))
  await press(button(config, 'Create a record'))
  const database = find(config + ' fieldset select[required]:not([aria-label])')
  await choose(database, fixture.target)
  await until(database + '.value === ' + q(fixture.target))
  await press(button(lastAction, 'Add property'))
  const destinationField = find(lastAction + ' select[aria-label="Property to set"]')
  await choose(destinationField, 'title')
  await write(find(config + ' input[aria-label="Name value"]'), '已归档')
  await press(button(config, 'Save button'))
  await until('!' + find(config))
  assert.equal(await evaluate(trigger + '.textContent.trim()'), '完成并归档')

  await press(trigger)
  await until(find(confirmation) + '?.textContent.includes("现在归档？")')
  await escape()
  await until('!' + find(confirmation))
  await expectRows(false, 0)

  await press(cell, 'right')
  await until('document.activeElement === ' + cell)
  await key('Enter', 'Enter', 13)
  await press(button(confirmation, 'Run button'))
  await expectRows(true, 1)
  assert.equal(await evaluate(read + '.then(([, db]) => db.rows[0].properties.title[0][0])'), '已归档')
  await until('Boolean(' + header + ')')
  await evaluate(header + '.focus()')
  await key('z', 'KeyZ', 90, mod)
  await expectRows(false, 0)
}
