const assert = require('node:assert/strict')

module.exports = async function boardSettingsInteractions({ command, evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '看板分组回归' })
    const option = (id, value, color) => ({ id, value, color })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: 'Board settings regression',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: { id: 'status', name: 'Status', type: 'status', options: [
          option('planned', 'Planned', 'blue'), option('doing', 'Doing', 'yellow'), option('done', 'Done', 'green')
        ] },
        priority: { id: 'priority', name: 'Priority', type: 'select', options: [
          option('high', 'High', 'red'), option('low', '__none__', 'gray')
        ] }
      }
    })
    const board = await api.createDatabaseView(collection.id, block.id, 'Workflow board', 'board')
    const list = await api.createDatabaseView(collection.id, block.id, 'Grouped list', 'list')
    const a = await api.createDatabaseRow(collection.id, { status: 'Planned', priority: '__none__' }, 'Draft')
    const b = await api.createDatabaseRow(collection.id, { status: 'Doing', priority: 'legacy option' }, 'Review')
    return { page: page.id, block: block.id, collection: collection.id, view: board.id, list: list.id, a: a.id, b: b.id }
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const el = selector => find(scope + selector)
  const board = el('[data-board]')
  const group = id => el('[data-board-group-id="' + id + '"]')
  const handle = id => group(id) + '?.querySelector("[data-board-column-handle]")'
  const cardIn = (id, rowId) => group(id) + '?.querySelector(' + q('[data-board-row="' + rowId + '"]') + ')'
  const trigger = el('button[aria-label="Board settings"]')
  const popup = '[data-db-popup="boardSettings"]:popover-open'
  const panel = el(popup)
  const fields = el(popup + ' select[aria-label="Group board by"]')
  const size = el(popup + ' select[aria-label="Card size"]')
  const hide = el(popup + ' input[aria-label="Hide empty groups"]')
  const color = el(popup + ' input[aria-label="Color columns"]')
  const visible = label => el(popup + ' input[aria-label="Show ' + label + ' group"]')
  const saved = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.find(v => v.id === ' + q(seed.view) + '))'
  const columns = 'Array.from(' + board + '?.querySelectorAll("[data-board-group-id]") ?? [], e => e.dataset.boardGroupId)'
  const order = (...ids) => until('JSON.stringify(' + columns + ') === ' + q(q(ids)))
  const planned = 'option:planned'
  const doing = 'option:doing'
  const done = 'option:done'
  const none = 'unassigned'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function openSettings() {
    if (!await evaluate('Boolean(' + panel + ')')) await press(trigger)
    await until(panel + '?.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false"')
  }
  async function select(expr, initial) {
    await openSettings()
    await evaluate(expr + '.focus()')
    // Use Chromium's native type-ahead without opening the OS-owned select menu.
    await command('Input.dispatchKeyEvent', { type: 'char', text: initial, key: initial })
  }
  async function closeSettings() {
    await escape()
    await until('!' + panel)
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  const boardTab = 'Array.from(' + find(scope.trim()) + '?.querySelectorAll("[role=tab]") ?? []).find(button => button.textContent.trim() === "Workflow board")'
  await press(boardTab)
  await order(planned, doing, done, none)

  await openSettings()
  await press(hide)
  await order(planned, doing)
  await openSettings()
  await press(visible('Doing'))
  await order(planned)
  await openSettings()
  await press(visible('Doing'))
  await order(planned, doing)
  await closeSettings()
  await until('document.activeElement === ' + trigger)

  const rowSource = await point(cardIn(doing, seed.b))
  const emptyTarget = await evaluate(`(() => {
    const populated = ${group(doing)}.getBoundingClientRect()
    const frame = ${board}.getBoundingClientRect()
    return { x: Math.min(populated.right + 34, frame.right - 4), y: populated.top + 90 }
  })()`)
  await drag(rowSource, emptyTarget)
  await order(planned, done)
  await until('Boolean(' + cardIn(done, seed.b) + ')')
  await evaluate('window.topia.undo()')
  await order(planned, doing)

  const source = await point(handle(doing))
  const target = await point(group(planned), 'left')
  await drag(source, target)
  await order(doing, planned)
  await until(saved + '.then(v => v.format.board_group_order?.[0] === "option:doing")')
  await press(handle(planned))
  await key('ArrowLeft', 'ArrowLeft', 37)
  await order(planned, doing)
  await until('document.activeElement === ' + handle(planned))
  await evaluate('window.topia.undo()')
  await order(doing, planned)

  await select(size, 'l')
  await until(saved + '.then(v => v.format.card_size === "large")')
  await until(group(doing) + '?.getBoundingClientRect().width === 328')
  await openSettings()
  await press(color)
  await until(group(doing) + ' && !' + group(doing) + '.hasAttribute("data-column-color")')
  await select(fields, 'p')
  await until(saved + '.then(v => v.query.group_by?.property === "priority" && v.format.board_color_columns === false)')
  await order('option:low', none)
  await closeSettings()
  assert.ok(await evaluate('Boolean(' + cardIn('option:low', seed.a) + ')'), 'A literal __none__ option is its own group')
  assert.ok(await evaluate('Boolean(' + cardIn(none, seed.b) + ')'), 'Old values still display as unassigned')
  await press(cardIn(none, seed.b) + '?.querySelector("button")')
  await until('Boolean(document.querySelector(' + q('[data-record-peek] [data-page-header="' + seed.b + '"]') + '))')
  await escape()
  await until('!document.querySelector("[data-record-peek]")')

  await evaluate(`(async () => {
    const api = window.topia
    await api.updateDatabaseView(${q(seed.list)}, {
      query: { group_by: { property: 'status', hide_empty: true } }
    })
    await api.addDatabaseProperty(${q(seed.collection)}, {
      id: 'tags', name: 'Tags', type: 'multi_select',
      options: ['First', 'Second', 'Third'].map(value => ({ id: value, value, color: 'blue' }))
    })
    await api.updateDatabaseRowProperty(${q(seed.a)}, 'tags', ['First', 'Second'])
    await api.updateBoardSettings(${q(seed.view)}, { kind: 'property', propertyId: 'tags' })
    await api.updateBoardSettings(${q(seed.view)}, { kind: 'size', size: 'small' })
  })()`)
  await order('option:First', 'option:Second', none)
  await until('Boolean(' + cardIn('option:First', seed.a) + ' && ' + cardIn('option:Second', seed.a) + ')')
  await drag(await point(cardIn('option:First', seed.a)), await point(group('option:Second'), 'left'))
  await until('!' + cardIn('option:First', seed.a) + ' && Boolean(' + cardIn('option:Second', seed.a) + ')')
  await evaluate('window.topia.undo()')
  await until('Boolean(' + cardIn('option:First', seed.a) + ' && ' + cardIn('option:Second', seed.a) + ')')

  const listTab = boardTab.replace('Workflow board', 'Grouped list')
  await press(listTab)
  const section = el('[data-list-group="option:planned"]')
  const withinList = section + '?.querySelector(' + q('[data-list-row="' + seed.a + '"]') + ')'
  await until('Boolean(' + withinList + ')')
  await press(section + '?.querySelector("button")')
  await until(section + '?.querySelector("button")?.getAttribute("aria-expanded") === "false" && !' + withinList)
  await press(section + '?.querySelector("button")')
  await until('Boolean(' + withinList + ')')
}
