const assert = require('node:assert/strict')

module.exports = async function databaseColors({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '条件着色回归' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '发布排期', schema: {
      title: { id: 'title', name: '名称', type: 'title' },
      phase: { id: 'phase', name: '阶段', type: 'select', options: [
        { id: 'risk', value: '待确认', color: 'red' }, { id: 'ready', value: '就绪', color: 'green' }
      ] },
      score: { id: 'score', name: '分数', type: 'number' },
      date: { id: 'date', name: '日期', type: 'date' }
    } })
    const now = new Date()
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
    const first = await api.createDatabaseRow(db.collection.id, { phase: '待确认', score: 8, date: { start: today } }, '第一项')
    const second = await api.createDatabaseRow(db.collection.id, { phase: '就绪', score: 3, date: { start: today } }, '第二项')
    const views = { table: db.view.id }
    for (const type of ['board', 'list', 'calendar', 'timeline']) views[type] =
      (await api.createDatabaseView(db.collection.id, db.block.id, type, type)).id
    return { page: page.id, block: db.block.id, collection: db.collection.id, first: first.id, second: second.id, views }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const inDb = selector => find('[data-block-id="' + fixture.block + '"] ' + selector)
  const trigger = inDb('[data-view-tab][aria-selected="true"]')
  const menu = find('[data-db-popup="viewTab"]:popover-open')
  const panel = find('[data-db-popup="viewTab"]:popover-open [data-conditional-color-editor]')
  const namedButton = (root, label) => `Array.from(${root}?.querySelectorAll('button') ?? []).find(b =>
    (b.getAttribute('aria-label') || b.textContent.trim()) === ${q(label)})`
  const rule = index => panel + '?.querySelectorAll("[data-color-rule]")[' + index + ']'
  const field = (index, label) => rule(index) + '?.querySelector(' + q('[aria-label="' + label + '"]') + ')'
  const cell = (rowId, property) => inDb('td[data-row-id="' + rowId + '"][data-property-id="' + property + '"]')
  const color = (expr, value) => until('(' + expr + ')?.getAttribute("data-conditional-color") === ' + q(value))
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const pos = await point('(' + expr + ')')
    assert.ok(await evaluate('(' + expr + ').contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), expr)
    await click(pos)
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
  async function openView(type) {
    const id = fixture.views[type]
    const tab = inDb('[data-view-tab="' + id + '"]')
    if (await evaluate('Boolean(' + tab + ')')) await press(tab)
    else {
      await press(inDb('[data-view-overflow]'))
      await press(find('[data-view-list-select="' + id + '"]'))
    }
    await until(trigger + '?.dataset.viewTab === ' + q(id))
  }
  async function openColorSettings() {
    await press(trigger)
    await press(namedButton(menu, 'Conditional color'))
    await until('Boolean(' + panel + ')')
  }
  async function addOptionRule() {
    await press(namedButton(panel, 'New color rule'))
    await choose(field(0, 'Color property'), 'phase')
  }
  async function save() {
    await press(namedButton(panel, 'Save rules'))
    await until('!' + panel)
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await openColorSettings()
  await addOptionRule()
  await press(namedButton(panel, 'New color rule'))
  await choose(field(1, 'Color property'), 'score')
  await choose(field(1, 'Filter operator'), 'gt')
  await press(field(1, 'Filter value'))
  await command('Input.insertText', { text: '5' })
  await choose(field(1, 'Background color'), 'yellow')
  await choose(field(1, 'Apply color to'), 'property')
  await save()
  const title = cell(fixture.first, 'title')
  const score = cell(fixture.first, 'score')
  await color(title, 'red')
  await color(score, 'yellow')
  await color(cell(fixture.second, 'score'), 'green')
  assert.notEqual(await evaluate('getComputedStyle(' + title + ').backgroundColor'),
    await evaluate('getComputedStyle(' + score + ').backgroundColor'))

  await openColorSettings()
  await press(namedButton(panel, 'Remove color rule'))
  await escape()
  await until('Boolean(' + menu + ') && !' + panel)
  await escape()
  await color(title, 'red')
  await evaluate(trigger + '.focus()')
  await key('z', 'KeyZ', 90, mod)
  await color(title, null)
  await key('z', 'KeyZ', 90, mod | 8)
  await color(score, 'yellow')

  for (const [type, attribute] of [
    ['board', 'data-board-row'], ['list', 'data-list-row'], ['calendar', 'data-calendar-row'], ['timeline', 'data-timeline-row']
  ]) {
    await openView(type)
    const card = inDb('[' + attribute + '="' + fixture.first + '"]')
    await color(card, null)
    await openColorSettings()
    await addOptionRule()
    await save()
    await color(card, 'red')
  }

  await openView('table')
  await color(score, 'yellow')
  await evaluate(`window.topia.updateDatabaseRowProperty(${q(fixture.first)}, 'score', 2)`)
  await color(score, 'red')
}
