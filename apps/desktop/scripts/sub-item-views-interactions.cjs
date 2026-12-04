const assert = require('node:assert/strict')

module.exports = async function subItemViewsInteractions({ command, evaluate, until, point, click, escape }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '跨视图子任务回归' })
    const { block, collection } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: '发布计划',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        due: { id: 'due', name: 'Due', type: 'date' }
      }
    })
    await api.setDatabaseSubItems(collection.id, true)
    const views = {}
    for (const type of ['timeline', 'board', 'gallery', 'calendar']) {
      views[type] = (await api.createDatabaseView(collection.id, block.id, type, type)).id
    }
    const now = new Date()
    const base = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const day = offset => new Date(base + offset * 86400000).toISOString().slice(0, 10)
    const due = { start: day(-1), end: day(1) }
    const parent = await api.createDatabaseRow(collection.id, { due }, '准备发布')
    const unrelated = await api.createDatabaseRow(collection.id, { due: { start: day(0) } }, '整理资料')
    const child = await api.createDatabaseRowForView(views.timeline, {
      parentRowId: parent.id, initialProperties: { title: [['审稿']], due: { start: day(0) } }
    })
    const grandchild = await api.createDatabaseRowForView(views.timeline, {
      parentRowId: child.id, initialProperties: { title: [['校对译文']], due: { start: day(0) } }
    })
    return { page: page.id, database: collection.id, block: block.id, views, due,
      parent: parent.id, child: child.id, grandchild: grandchild.id, unrelated: unrelated.id }
  }).toString() + ')()')

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const el = selector => find(scope + selector)
  const row = (attribute, id) => el('[' + attribute + '="' + id + '"]')
  const label = text => 'button[aria-label="' + text + '"]'
  const task = id => row('data-timeline-task', id)
  const lane = id => row('data-timeline-lane', id)
  const board = id => row('data-board-row', id)
  const gallery = id => row('data-gallery-card', id)
  const event = id => row('data-calendar-event', id)
  const cardChild = id => '[data-card-sub-item="' + id + '"]'
  const tab = type => row('data-view-tab', seed.views[type])
  const viewMenu = '[data-db-popup="viewTab"]:popover-open'
  const settings = find(viewMenu + ' [data-sub-item-settings]')
  const peek = find('[data-record-peek="side"]')
  const peekHeader = peek + '?.querySelector("[data-page-header]")'
  const calendarPopup = '[data-db-popup="calendarSubItems"]:popover-open'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const location = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + location.x + ', ' + location.y + '))'),
      'Control must be reachable: ' + expr)
    await click(location)
  }

  async function selectView(type) {
    const selected = tab(type) + '?.getAttribute("aria-selected") === "true"'
    if (!await evaluate(selected)) await press(tab(type))
    await until(selected)
  }

  async function showFlat(type) {
    await press(tab(type))
    await press(find(viewMenu + ' [data-sub-item-settings-trigger]'))
    const display = settings + '?.querySelector(\'select[aria-label="Sub-item display"]\')'
    await until(display + '?.value === "card"')
    await evaluate(`(() => {
      const control = ${display}
      control.value = 'flat'
      control.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(settings + '?.getAttribute("aria-busy") === "false" && ' + display + '?.value === "flat"')
    await escape()
    await until('!' + settings)
    await escape()
    await until('!' + find(viewMenu))
  }

  async function closeRecord(id, mode = 'side') {
    const pane = mode === 'side' ? peek : find('dialog[data-record-peek="center"]:modal')
    await until(pane + '?.querySelector("[data-page-header]")?.dataset.pageHeader === ' + q(id))
    await escape()
    await until('!' + pane)
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await selectView('timeline')
  await until(task(seed.grandchild) + '?.dataset.subItemDepth === "2" && Boolean(' + lane(seed.grandchild) + ')')
  await press(task(seed.parent) + '?.querySelector(' + q(label('Collapse sub-items')) + ')')
  await until('!' + task(seed.child) + ' && !' + lane(seed.grandchild))
  await press(el(label('Hide timeline task list')))
  await until('!' + el('[data-timeline-task-list]'))
  await press(el('[data-timeline-sub-item-rail] ' + label('Expand sub-items of 准备发布')))
  await until('Boolean(' + lane(seed.child) + ') && Boolean(' + lane(seed.grandchild) + ')')
  await press(el(label('Show timeline task list')))
  await press(task(seed.child) + '?.querySelector(\'button[title="审稿"]\')')
  await closeRecord(seed.child)
  await press(task(seed.parent) + '?.querySelector(' + q(label('Add sub-item')) + ')')
  await until('Boolean(' + peekHeader + ')')
  const addedId = await evaluate(peekHeader + '.dataset.pageHeader')
  assert.ok(![seed.parent, seed.child, seed.grandchild].includes(addedId))
  const added = await evaluate('window.topia.getDatabaseBundle(' + q(seed.database) + ').then(bundle => ({ ' +
    'parent: bundle.collection.format.sub_items.parent_property, row: bundle.rows.find(row => row.id === ' + q(addedId) + ') }))')
  assert.deepEqual(added.row.properties[added.parent], [seed.parent])
  assert.deepEqual(added.row.properties.due, seed.due)
  await closeRecord(addedId)

  await selectView('board')
  await until('Boolean(' + board(seed.parent) + ') && !' + board(seed.child))
  await press(el('button[title="搜索数据库"]'))
  const search = el('input[aria-label="Search database"]')
  await until('document.activeElement === ' + search)
  await command('Input.insertText', { text: '校对译文' })
  await until('!' + board(seed.unrelated) + ' && Boolean(' + el(cardChild(seed.grandchild)) + ')')
  await press(el(cardChild(seed.grandchild)))
  await closeRecord(seed.grandchild)
  await press(el('button[aria-label="Clear search"]'))
  await showFlat('board')
  await until('Boolean(' + board(seed.child) + ') && !' + el(cardChild(seed.child)))

  await selectView('gallery')
  await until('Boolean(' + gallery(seed.parent) + ') && !' + gallery(seed.child))
  await press(el(cardChild(seed.child)))
  await closeRecord(seed.child, 'center')
  await showFlat('gallery')
  await until('Boolean(' + gallery(seed.grandchild) + ') && !' + el(cardChild(seed.grandchild)))

  await selectView('calendar')
  await until('Boolean(' + event(seed.parent) + ') && !' + event(seed.child))
  const calendarToggle = event(seed.parent) + '?.querySelector("[data-calendar-sub-items]")'
  await press(calendarToggle)
  await until(calendarToggle + '?.getAttribute("aria-expanded") === "true"')
  await escape()
  await until('!' + find(calendarPopup) + ' && document.activeElement === ' + calendarToggle)
  await press(calendarToggle)
  await press(find(calendarPopup + ' ' + cardChild(seed.grandchild)))
  await closeRecord(seed.grandchild, 'center')
  await showFlat('calendar')
  await until('Boolean(' + event(seed.grandchild) + ') && !' + calendarToggle)
}
