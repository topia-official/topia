const assert = require('node:assert/strict')

module.exports = async function databaseForm({ command, evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '表单回归' })
    const slashPage = await api.createPage({ parentId: space.id, parentTable: 'space', title: '创建独立表单' })
    const slashBlock = await api.createBlock({ parentId: slashPage.id, type: 'text' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '需求收集', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      budget: { id: 'budget', name: 'Budget', type: 'number' },
      urgency: { id: 'urgency', name: 'Urgency', type: 'select', options: [{ id: 'urgent', value: 'Urgent', color: 'red' }] },
      confirm: { id: 'confirm', name: 'Confirmed', type: 'checkbox' },
      context: { id: 'context', name: 'Context', type: 'text' }
    } })
    return { page: page.id, slashPage: slashPage.id, slashBlock: slashBlock.id, block: db.block.id, collection: db.collection.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + fixture.block + '"] '
  const element = selector => find(scope + selector)
  const root = element('[data-database-form]')
  const edit = element('[data-database-form-builder]')
  const response = element('[data-database-form-response]')
  const button = (parent, label) => `Array.from(${parent}?.querySelectorAll('button') ?? []).find(item =>
    (item.getAttribute('aria-label') || item.textContent.trim()) === ${q(label)})`
  const field = (selector, label) => element(selector + ' [aria-label="' + label + '"]')
  const formInput = label => 'Array.from(' + edit + '?.querySelectorAll("label") ?? []).find(el => el.firstChild?.textContent.trim() === ' + q(label) + ')?.querySelector("input,textarea")'
  const data = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const pos = await point('(' + expr + ')')
    assert.ok(await evaluate('(' + expr + ').contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), expr)
    await click(pos)
  }
  async function type(field, text) {
    await press(field)
    await command('Input.insertText', { text })
    assert.equal(await evaluate('(' + field + ').value'), text)
  }
  async function choose(expr, value) {
    await until('Boolean(' + expr + ')')
    assert.ok(await evaluate(`(() => {
      const select = ${expr}
      select.value = ${q(value)}
      if (select.value !== ${q(value)}) return false
      select.dispatchEvent(new Event('change', { bubbles: true }))
      return true
    })()`))
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await press(element('[title="新增视图"]'))
  await press(button(element('[data-db-popup="addView"]'), 'Form'))
  await press(button(response, 'Submit'))
  await until(response + '?.textContent.includes("This question is required.")')
  assert.equal(await evaluate(data + '.then(bundle => bundle.rows.length)'), 0)

  await press(button(root, 'Edit form'))
  await type(formInput('Form title'), '提交需求')
  await type(formInput('Confirmation message'), '需求已登记')
  await type(field('[data-database-form-builder]', 'Question label: Name'), '需求标题')
  await press(field('[data-database-form-builder]', 'Required: Budget'))
  await press(button(edit, 'Move question up: Budget'))
  await until(edit + '?.querySelector("[data-form-question-editor]").dataset.formQuestionEditor === "budget"')
  await press(button(edit, 'Remove question: Context'))
  await choose(field('[data-database-form-builder]', 'Property to add'), 'context')
  await press(button(edit, 'Add question'))
  await press(button(edit, 'New question and property'))
  await type(field('[data-database-form-builder]', 'New question name'), '来源')
  await choose(field('[data-database-form-builder]', 'New question type'), 'select')
  await type(field('[data-database-form-builder]', 'New question choices'), '内部\n外部')
  await press(button(edit, 'Add new question'))
  assert.equal(await evaluate(data + '.then(bundle => Object.values(bundle.collection.schema).some(property => property.name === "来源"))'), false)
  await press(button(edit, 'Save form'))
  await until(root + '?.querySelector("h2")?.textContent === "提交需求"')

  await type(field('[data-database-form-response]', 'Budget'), '0')
  await type(field('[data-database-form-response]', '需求标题'), '修整首页')
  await choose(field('[data-database-form-response]', 'Urgency'), 'Urgent')
  await choose(field('[data-database-form-response]', '来源'), '内部')
  await press(field('[data-database-form-response]', 'Confirmed'))
  await type(field('[data-database-form-response]', 'Context'), '附上中文说明')
  await press(button(response, 'Submit'))
  await until(root + '?.querySelector("[role=status]")?.textContent.includes("需求已登记")')
  const saved = await evaluate(data + '.then(bundle => bundle.rows[0])')
  assert.deepEqual(saved.properties.title, [['修整首页']])
  assert.equal(saved.properties.budget, 0)
  assert.equal(saved.properties.urgency, 'Urgent')
  assert.equal(saved.properties.confirm, true)
  assert.equal(saved.properties.context, '附上中文说明')
  const createdProperty = await evaluate(data + '.then(bundle => Object.values(bundle.collection.schema).find(property => property.name === "来源"))')
  assert.deepEqual(createdProperty.options.map(option => option.value), ['内部', '外部'])
  assert.equal(saved.properties[createdProperty.id], '内部')

  await press(button(root, 'Responses'))
  const cell = element('[data-row-id="' + saved.id + '"][data-property-id="title"]')
  await until('Boolean(' + cell + ')')
  await evaluate(element('[data-view-tab][aria-selected="true"]') + '.focus()')
  await key('z', 'KeyZ', 90, mod)
  await until('!' + cell)
  await key('z', 'KeyZ', 90, mod | 8)
  await until('Boolean(' + cell + ')')

  await press(find('[data-sidebar-page-id="' + fixture.slashPage + '"]'))
  await press(find('[data-block-id="' + fixture.slashBlock + '"] .ln-pm-editor'))
  await command('Input.insertText', { text: '/form' })
  await press(find('[data-editor-menu="slash"] [data-command="inline_db_form"]'))
  await until('Boolean(' + find('[data-database-form-response]') + ') && Boolean(' + find('[data-view-tab][title="Responses"]') + ')')
}
