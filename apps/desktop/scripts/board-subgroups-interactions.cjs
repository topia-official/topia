const assert = require('node:assert/strict')

module.exports = async function boardSubgroups({ command, evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '看板二级分组回归' })
    const options = values => values.map(([id, value, color]) => ({ id, value, color }))
    const { block, collection, view } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: 'Project stages',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: { id: 'status', name: 'Status', type: 'status', options: options([['planned', 'Planned', 'blue'], ['doing', 'Doing', 'green']]) },
        priority: { id: 'priority', name: 'Priority', type: 'select', options: options([['high', 'High', 'red'], ['normal', 'Normal', 'yellow'], ['low', 'Low', 'gray']]) }
      }
    })
    const board = await api.createDatabaseView(collection.id, block.id, 'Prioritized board', 'board')
    await api.updateBoardSettings(board.id, { kind: 'size', size: 'small' })
    const a = await api.createDatabaseRow(collection.id, { status: 'Planned', priority: 'High' }, 'Outline')
    const b = await api.createDatabaseRow(collection.id, { status: 'Doing', priority: 'Normal' }, 'Review')
    return { page: page.id, block: block.id, collection: collection.id, table: view.id, board: board.id, a: a.id, b: b.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const el = selector => find('[data-block-id="' + seed.block + '"] ' + selector)
  const board = el('[data-board]')
  const panelSelector = '[data-db-popup="boardSettings"]:popover-open'
  const panel = el(panelSelector)
  const by = el(panelSelector + ' [aria-label="Sub-group board by"]')
  const hide = el(panelSelector + ' [aria-label="Hide empty sub-groups"]')
  const tab = id => el('[data-view-tab="' + id + '"]')
  const lane = id => '[data-board-subgroup-id="' + id + '"]'
  const column = id => '[data-board-group-id="' + id + '"]'
  const cell = (laneId, groupId) => el(lane(laneId) + ' ' + column(groupId))
  const card = (laneId, groupId, id) => el(lane(laneId) + ' ' + column(groupId) + ' [data-board-row="' + id + '"]')
  const collapse = laneId => el(lane(laneId) + ' > button')
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const saved = bundle + '.then(b => b.views.find(v => v.id === ' + q(seed.board) + '))'
  const row = id => bundle + '.then(b => b.rows.find(row => row.id === ' + q(id) + '))'
  const high = 'option:high', normal = 'option:normal', low = 'option:low'
  const planned = 'option:planned', doing = 'option:doing'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr)
    assert.ok(await evaluate('(' + expr + ').contains(document.elementFromPoint(' + position.x + ',' + position.y + '))'), expr)
    await click(position)
  }

  async function settings() {
    if (!await evaluate('Boolean(' + panel + ')')) await press(el('button[aria-label="Board settings"]'))
    await until(panel + '?.querySelector("[aria-busy]")?.getAttribute("aria-busy") === "false"')
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(tab(seed.board))
  await settings()
  await evaluate(by + '.focus()')
  await command('Input.dispatchKeyEvent', { type: 'char', key: 'p', text: 'p' })
  await until(saved + '.then(view => view.query.sub_group_by?.property === "priority")')
  await until('Boolean(' + card(high, planned, seed.a) + ' && ' + card(normal, doing, seed.b) + ')')
  assert.deepEqual(await evaluate(by + ' && Array.from(' + by + '.options).map(option => option.value)'), ['', 'priority'])
  await settings()
  await press(hide)
  await until('!' + el(lane(low)) + ' && !' + el(lane('unassigned')))
  await escape()
  await until('!' + panel)

  await press(collapse(high))
  await until(collapse(high) + '?.getAttribute("aria-expanded") === "false"')
  assert.equal(await evaluate('Boolean(' + card(high, planned, seed.a) + ')'), false)
  await press(tab(seed.table))
  await press(tab(seed.board))
  await until(collapse(high) + '?.getAttribute("aria-expanded") === "false"')
  await press(collapse(high))
  await until('Boolean(' + card(high, planned, seed.a) + ')')

  const source = await point(card(high, planned, seed.a))
  const target = await point(card(normal, doing, seed.b))
  await drag(source, target, 0, async () => {
    await until(card(normal, doing, seed.b) + '?.dataset.dropBefore === "true"')
    await until('Boolean(' + el(lane(low)) + ')')
    return target
  })
  await until(row(seed.a) + '.then(row => row.properties.status === "Doing" && row.properties.priority === "Normal")')
  await until('Boolean(' + card(normal, doing, seed.a) + ') && !' + el(lane(high)))
  const order = await evaluate('Array.from(' + cell(normal, doing) + '.querySelectorAll("[data-board-row]"), card => card.dataset.boardRow)')
  assert.deepEqual(order, [seed.a, seed.b])
  await evaluate(board + '.querySelector("button").focus()')
  await key('z', 'KeyZ', 90, mod)
  await until(row(seed.a) + '.then(row => row.properties.status === "Planned" && row.properties.priority === "High")')
  await until('Boolean(' + card(high, planned, seed.a) + ')')

  await press(cell(normal, planned) + '?.querySelector("button[aria-label=\\"New card in Planned, Normal\\"]")')
  await until(bundle + '.then(b => b.rows.length === 3)')
  const created = (await evaluate(bundle)).rows.at(-1)
  assert.equal(created.properties.status, 'Planned')
  assert.equal(created.properties.priority, 'Normal')
  await until('Boolean(' + card(normal, planned, created.id) + ')')

  await settings()
  await evaluate(by + '.focus()')
  await command('Input.dispatchKeyEvent', { type: 'char', key: 'n', text: 'n' })
  await until(saved + '.then(view => view.query.sub_group_by === undefined)')
  await until('!' + el('[data-board-subgroups]') + ' && Boolean(' + el(column(planned) + ' [data-board-row="' + seed.a + '"]') + ')')
  await escape()
}
