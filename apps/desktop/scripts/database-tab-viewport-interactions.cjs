const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function databaseTabViewport({ win, command, evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const notes = await api.createPage({ parentId: space.id, parentTable: 'space', title: '交付备忘' })
    const schema = { title: { id: 'title', name: '名称', type: 'title' }, due: { id: 'due', name: '日期', type: 'date' } }
    schema.lane = { id: 'lane', name: '阶段', type: 'select',
      options: Array.from({ length: 7 }, (_, i) => ({ id: 'lane' + i, value: '阶段 ' + i, color: 'gray' })) }
    for (let i = 0; i < 7; i++) schema['column' + i] = { id: 'column' + i, name: '属性 ' + (i + 1), type: 'text' }
    const { block, collection, view } = await api.createDatabase({ parentId: space.id, parentTable: 'space', name: '产品计划', schema })
    const calendar = await api.createDatabaseView(collection.id, block.id, '发布日期', 'calendar')
    const timeline = await api.createDatabaseView(collection.id, block.id, '交付时间线', 'timeline')
    const board = await api.createDatabaseView(collection.id, block.id, '优先待办', 'board')
    const now = new Date()
    const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-')
    for (let i = 0; i < 30; i++) await api.createDatabaseRow(collection.id, { due: { start: day } }, '事项 ' + (i + 1))
    return { block: block.id, notes: notes.id, table: view.id, calendar: calendar.id, timeline: timeline.id, board: board.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const active = find('header [role="tab"][aria-selected="true"]')
  const tab = id => find('[data-tab-id="' + id + '"]')
  const shortcut = id => find('[data-sidebar-view-id="' + id + '"]')
  const table = find('main [data-table-scroll]')
  const timeline = find('main [data-timeline-scroll]')
  const board = find('main [data-board]')
  const page = find('main [data-page-find-scope="page"]')
  const calendar = find('main [data-calendar-view]')
  const anchor = calendar + '.dataset.calendarAnchor'
  const mod = process.platform === 'darwin' ? 4 : 2
  async function press(expr, modifiers = 0) {
    await until('Boolean(' + expr + ')')
    const pos = await point(expr)
    if (!modifiers) return click(pos)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...pos, button: 'left', clickCount: 1, modifiers })
    }
  }
  const isActive = id => until('Boolean(' + tab(id) + ') && ' + active + '.dataset.tabId === ' + q(id))
  const activeView = id => until('Boolean(' + find('main [data-record-navigation-view="' + id + '"]') + ')')
  async function scroll(expr, axis, value) {
    await evaluate(`(async () => {
      const element = ${expr}
      element[${q(axis)}] = ${value}
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })()`)
    await position(expr, axis, value)
  }
  async function position(expr, axis, at) {
    try {
      await until('Math.abs((' + expr + '?.[' + q(axis) + '] ?? -1000) - ' + at + ') < 2')
    } catch (cause) {
      const metrics = await evaluate(`(() => {
        const el = ${expr}
        return el && { scrollLeft: el.scrollLeft, scrollTop: el.scrollTop,
          scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
      })()`)
      throw new Error('Expected ' + axis + ' at ' + at + ', measured ' + JSON.stringify(metrics), { cause })
    }
  }

  await press(find('[data-sidebar-page-id="' + seed.block + '"] button[aria-expanded]'))
  await press(shortcut(seed.table))
  await activeView(seed.table)
  const first = await evaluate(active + '.dataset.tabId')
  await scroll(page, 'scrollTop', 380)
  await scroll(table, 'scrollLeft', 240)

  await press(shortcut(seed.table), mod)
  await activeView(seed.table)
  const second = await evaluate(active + '.dataset.tabId')
  assert.notEqual(second, first)
  await position(page, 'scrollTop', 0)
  await position(table, 'scrollLeft', 0)
  await scroll(page, 'scrollTop', 160)
  await scroll(table, 'scrollLeft', 90)

  await press(tab(first))
  await isActive(first)
  await activeView(seed.table)
  await position(page, 'scrollTop', 380)
  await position(table, 'scrollLeft', 240)
  await press(tab(second))
  await isActive(second)
  await activeView(seed.table)
  await position(page, 'scrollTop', 160)
  await position(table, 'scrollLeft', 90)

  await press(find('[data-sidebar-page-id="' + seed.notes + '"]'))
  await until(active + '.dataset.tabPageId === ' + q(seed.notes))
  await press(find('header button[title="后退"]'))
  await activeView(seed.table)
  await position(page, 'scrollTop', 160)
  await position(table, 'scrollLeft', 90)

  await press(shortcut(seed.board))
  await activeView(seed.board)
  await scroll(board, 'scrollLeft', 120)
  await press(shortcut(seed.timeline))
  await activeView(seed.timeline)
  const timelineOffset = await evaluate('Math.min(240, ' + timeline + '.scrollWidth - ' + timeline + '.clientWidth)')
  assert.ok(timelineOffset >= 60, 'Timeline fixture must have room to scroll')
  await scroll(timeline, 'scrollLeft', timelineOffset)
  await press(shortcut(seed.board))
  await activeView(seed.board)
  await position(board, 'scrollLeft', 120)
  await press(shortcut(seed.timeline))
  await activeView(seed.timeline)
  await position(timeline, 'scrollLeft', timelineOffset)
  await press(shortcut(seed.table))
  await activeView(seed.table)
  await position(page, 'scrollTop', 160)
  await position(table, 'scrollLeft', 90)

  await key('w', 'KeyW', 87, mod)
  await until('!' + tab(second) + ' && ' + active + '?.dataset.tabId !== ' + q(second))
  await key('t', 'KeyT', 84, mod | 8)
  await isActive(second)
  await activeView(seed.table)
  await position(page, 'scrollTop', 160)
  await position(table, 'scrollLeft', 90)

  await press(shortcut(seed.calendar))
  await activeView(seed.calendar)
  const today = await evaluate(anchor)
  const nextMonth = find('main button[aria-label="Next month"]')
  await press(nextMonth)
  await until(anchor + ' !== ' + q(today))
  const later = await evaluate(anchor)
  assert.equal(await evaluate(tab(second) + '.getAttribute("aria-label")'), '产品计划 · 发布日期')
  assert.equal(await evaluate(tab(first) + '.getAttribute("aria-label")'), '产品计划 · Table')
  assert.equal(await evaluate(tab(second) + '.querySelector("[data-tab-view-name]").textContent'), '发布日期')

  await press(shortcut(seed.calendar), mod)
  await activeView(seed.calendar)
  const third = await evaluate(active + '.dataset.tabId')
  await until(anchor + ' === ' + q(today))
  await press(find('main button[aria-label="Previous month"]'))
  await until(anchor + ' !== ' + q(today))
  const earlier = await evaluate(anchor)
  assert.notEqual(earlier, later)

  await press(tab(second))
  await activeView(seed.calendar)
  await until(anchor + ' === ' + q(later))
  await press(tab(third))
  await activeView(seed.calendar)
  await until(anchor + ' === ' + q(earlier))

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await activeView(seed.calendar)
  await until(anchor + ' === ' + q(earlier))
  await press(tab(second))
  await activeView(seed.calendar)
  await until(anchor + ' === ' + q(later))
}
