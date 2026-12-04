const assert = require('node:assert/strict')

module.exports = async function databaseViewLayout({ evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '原地切换布局' })
    const { block, collection, view } = await api.createDatabase({
      name: '计划', inline: true, parentId: page.id, parentTable: 'block',
      schema: { title: { id: 'title', name: 'Name', type: 'title' }, when: { id: 'when', name: '日期', type: 'date' } }
    })
    const calendar = await api.createDatabaseView(collection.id, block.id, '日历预览', 'calendar')
    const now = new Date()
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
    const rows = {}
    for (const title of ['保留 B', '隐藏', '保留 A']) {
      rows[title] = (await api.createDatabaseRow(collection.id, { when: { start: today } }, title)).id
    }
    const query = { sorts: [{ property: 'title', direction: 'ascending' }],
      filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: '保留' }] } }
    await api.updateDatabaseView(view.id, { query })
    return { page: page.id, block: block.id, collection: collection.id, view: view.id,
      calendar: calendar.id, a: rows['保留 A'], b: rows['保留 B'], query }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] [data-database-view]'
  const el = selector => find(scope + ' ' + selector)
  const tab = id => el('[data-view-tab="' + id + '"]')
  const menu = '[data-db-popup="viewTab"]:popover-open'
  const layout = el(menu + ' [data-view-layout-trigger]')
  const layoutType = el(menu + ' [data-current-layout-trigger]')
  const choice = type => el(menu + ' [data-view-layout-type="' + type + '"]')
  const label = name => '[...document.querySelectorAll(' + q(scope + ' ' + menu + ' button') +
    ')].find(button => button.textContent.trim() === ' + q(name) + ')'
  const activeTab = tab(seed.view)
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ', undefined, ' + q(seed.block) + ')'
  const store = bundle + '.then(b => b.views.find(view => view.id === ' + q(seed.view) + '))'
  const center = 'dialog[data-record-peek="center"]:modal'
  const side = 'aside[data-record-peek="side"]'
  const recordIn = pane => find(pane + ' [data-page-header="' + seed.a + '"]')
  const mod = process.platform === 'darwin' ? 4 : 2
  const galleryRecord = el('[data-gallery-card="' + seed.a + '"] [data-gallery-open]')
  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function chooseLayout(from, to, keyboard = false) {
    await press(activeTab)
    await press(layout)
    await press(layoutType)
    await until('document.activeElement === ' + choice(from) + ' && ' + choice(from) + '.getAttribute("aria-pressed") === "true"')
    if (keyboard) {
      await key('ArrowDown', 'ArrowDown', 40)
      await until('document.activeElement === ' + choice(to))
      await key('Enter', 'Enter', 13)
    } else {
      await press(choice(to))
    }
    await until('!' + el(menu) + ' && document.activeElement === ' + activeTab)
    await until(store + '.then(view => view.type === ' + q(to) + ')')
  }
  function checkOrder(attribute) {
    const items = 'Array.from(document.querySelectorAll(' + q(scope + ' [' + attribute + ']') +
      '), item => item.getAttribute(' + q(attribute) + '))'
    return until('JSON.stringify(' + items + ') === ' + q(q([seed.a, seed.b])))
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await checkOrder('data-table-row-id')
  await chooseLayout('table', 'board', true)
  await checkOrder('data-board-row')
  const status = (await evaluate(store)).query.group_by.property
  assert.equal(await evaluate(bundle + '.then(b => b.collection.schema[' + q(status) + '].type)'), 'status')
  assert.deepEqual(await evaluate(bundle + '.then(b => b.views.map(view => view.id))'), [seed.view, seed.calendar])
  const configured = await evaluate(store)
  assert.equal(configured.name, 'Table')
  assert.deepEqual(configured.query.filter, seed.query.filter)
  assert.deepEqual(configured.query.sorts, seed.query.sorts)

  await key('z', 'KeyZ', 90, mod)
  await checkOrder('data-table-row-id')
  assert.equal(await evaluate(bundle + '.then(b => Boolean(b.collection.schema[' + q(status) + ']))'), false)
  await key('z', 'KeyZ', 90, mod | 8)
  await checkOrder('data-board-row')

  await press(activeTab)
  await press(layout)
  await press(layoutType)
  await escape()
  await until('document.activeElement === ' + layoutType + ' && !' + choice('gallery'))
  await escape()
  await until('document.activeElement === ' + layout)
  await escape()
  await until('document.activeElement === ' + activeTab + ' && !' + el(menu))

  await chooseLayout('board', 'gallery')
  await checkOrder('data-gallery-card')
  await press(galleryRecord)
  await until('Boolean(' + recordIn(center) + ')')
  await escape()
  await until('!' + find(center) + ' && document.activeElement === ' + galleryRecord)

  await press(activeTab)
  await press(label('Open pages in'))
  assert.equal(await evaluate(label('Center peek') + '.getAttribute("aria-pressed")'), 'true')
  await press(label('Side peek'))
  await until('!' + el(menu))
  await press(galleryRecord)
  await until('Boolean(' + recordIn(side) + ')')
  await escape()
  await until('!' + find(side))

  await press(tab(seed.calendar))
  const event = el('[data-calendar-row="' + seed.a + '"]')
  await press(event)
  await until('Boolean(' + recordIn(center) + ')')
  await escape()
  await until('!' + find(center) + ' && document.activeElement === ' + event)
}
