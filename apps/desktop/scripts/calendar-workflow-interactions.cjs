const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function calendarWorkflowInteractions({ win, command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '日历周视图回归' })
    const { block, collection } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: 'Calendar workflow',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        due: { id: 'due', name: 'Due', type: 'date' }
      }
    })
    const view = await api.createDatabaseView(collection.id, block.id, 'Schedule', 'calendar')
    const local = new Date()
    const today = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate())
    const iso = day => new Date(day).toISOString().slice(0, 10)
    const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * 86400000
    const days = Array.from({ length: 7 }, (_, i) => iso(monday + i * 86400000))
    const date = { start: days[1] + 'T09:15:13+08:00', time_zone: 'Asia/Shanghai' }
    const row = await api.createDatabaseRow(collection.id, { due: date }, 'Timed range')
    const twin = await api.createDatabaseRow(collection.id, { due: date }, 'Timed range')
    return { twin: twin.id, collection: collection.id, page: page.id, block: block.id, row: row.id, view: view.id, days, date, today: iso(today), next: iso(today + 7 * 86400000) }
  })()`)
  const [mon, tue, , thu, fri] = seed.days
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"]'
  const el = selector => find(scope + ' ' + selector)
  const tab = el('[data-view-tab="' + seed.view + '"]')
  const calendar = el('[data-calendar-view]')
  const week = el('[data-calendar-week]')
  const popup = '[data-db-popup="viewTab"]:popover-open'
  const settings = el(popup + ' [data-calendar-layout]')
  const mode = el(popup + ' select[aria-label="Show calendar as"]')
  const startOfWeek = el(popup + ' select[aria-label="Start week on"]')
  const event = el('[data-calendar-row="' + seed.row + '"]')
  const handle = edge => el('[data-calendar-event="' + seed.row + '"] [data-calendar-resize="' + edge + '"]')
  const liveValue = 'window.topia.getBlockSubtree(' + q(seed.row) + ').then(s => s.root.properties.due)'
  const savedAnchor = 'window.topia.getKvState("desktop_tab_session_v1").then(s => s.dateViewAnchors?.[' + q(seed.view) + '])'
  const at = (start, end) => event + '?.dataset.segmentStart === ' + q(start) + ' && ' + event + '?.dataset.segmentEnd === ' + q(end)
  const clock = seed.date.start.slice(10)
  const withRange = (start, end) => ({ ...seed.date, start: start + clock, end: end + clock })
  const savedRange = (start, end) => until(liveValue + '.then(d => d.start === ' + q(start + clock) + ' && d.end === ' + q(end + clock) + ')')

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function choose(expr, value, initial) {
    await until(settings + '?.getAttribute("aria-busy") === "false"')
    await evaluate(expr + '.focus()')
    await command('Input.dispatchKeyEvent', { type: 'char', text: initial, key: initial })
    await until(expr + '?.value === ' + q(value))
  }
  async function stretch(edge, day, proposedStart, proposedEnd, cancel = false) {
    await until('Boolean(' + handle(edge) + ')')
    const before = await evaluate(liveValue)
    const source = await point(handle(edge))
    const cell = el('[data-calendar-date="' + day + '"]')
    const target = await evaluate(`(() => {
      const r = ${cell}.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + 66 }
    })()`)
    const mouse = (type, p, buttons) => command('Input.dispatchMouseEvent', {
      type, ...p, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1
    })
    await mouse('mouseMoved', source, 0)
    await mouse('mousePressed', source, 1)
    try {
      await mouse('mouseMoved', target, 1)
      await until(at(proposedStart, proposedEnd) + ' && Boolean(' + el('[data-calendar-preview="true"]') + ')')
      assert.deepEqual(await evaluate(liveValue), before, 'A calendar drag previews dates without committing')
      if (cancel) {
        await escape()
        await until('!' + el('[data-calendar-resizing]'))
      }
    } finally {
      await mouse('mouseReleased', target, 0)
    }
    if (cancel) assert.deepEqual(await evaluate(liveValue), before, 'Escape cancels the resize')
    else {
      await savedRange(proposedStart, proposedEnd)
      assert.deepEqual(await evaluate(liveValue), withRange(proposedStart, proposedEnd))
      await until(at(proposedStart, proposedEnd) + ' && !' + el('[data-calendar-resizing]'))
    }
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(tab)
  await until(calendar + '?.dataset.calendarMode === "month"')
  const twin = el('[data-calendar-row="' + seed.twin + '"]')
  const menu = el('[data-db-popup="recordActions"]:popover-open')
  const trash = `Array.from(${menu}?.querySelectorAll('button') ?? []).find(b => b.textContent === 'Move to Trash')`
  const storedIds = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.rows.map(r => r.id))'
  async function checkTrashed(id, other) {
    await until(storedIds + '.then(ids => !ids.includes(' + q(id) + ') && ids.includes(' + q(other) + '))')
    await until('!' + el('[data-calendar-row="' + id + '"]'))
    await key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
    await until('Boolean(' + event + ' && ' + twin + ')')
  }
  await until('Boolean(' + twin + ')')
  const mouse = await point(twin)
  for (const type of ['mousePressed', 'mouseReleased']) {
    await command('Input.dispatchMouseEvent', { type, ...mouse, button: 'right', clickCount: 1 })
  }
  await press(trash)
  await checkTrashed(seed.twin, seed.row)
  await evaluate(event + '.focus()')
  await key('F10', 'F10', 121, 8)
  await until('Boolean(' + menu + ')')
  await escape()
  await until('!' + menu + ' && document.activeElement === ' + event)
  await key('Backspace', 'Backspace', 8)
  await checkTrashed(seed.row, seed.twin)
  await evaluate(twin + '.focus()')
  await key('F10', 'F10', 121, 8)
  await until(menu + '?.contains(document.activeElement)')
  await key('Delete', 'Delete', 46)
  await checkTrashed(seed.twin, seed.row)

  await press(tab)
  await press(el(popup + ' [data-view-layout-trigger]'))
  await choose(mode, 'week', 'w')
  await choose(startOfWeek, '1', 'm')
  await until(calendar + '?.dataset.calendarMode === "week" && ' + week + '?.dataset.calendarWeek === ' + q(mon))
  await until(el('[data-calendar-weekday]') + '?.textContent.trim() === "Mon"')
  assert.equal(await evaluate(calendar + '.querySelectorAll("[data-calendar-week]").length'), 1)
  await escape()
  await until('!' + settings)
  await escape()
  await until('!' + el(popup))

  await until(at(tue, tue))
  await stretch('end', thu, tue, thu)
  await stretch('start', mon, mon, thu, true)
  await until(at(tue, thu))
  await stretch('start', mon, mon, thu)
  await evaluate('window.topia.undo()')
  await savedRange(tue, thu)
  await until(at(tue, thu))
  await evaluate(handle('end') + '.focus()')
  await key('ArrowRight', 'ArrowRight', 39)
  await savedRange(tue, fri)

  await press(el('button[aria-label="Next week"]'))
  await until(calendar + '?.dataset.calendarAnchor === ' + q(seed.next))
  await until(savedAnchor + '.then(day => day === ' + q(seed.next) + ')')
  const table = 'Array.from(' + find(scope) + '?.querySelectorAll("[role=tab]") ?? []).find(b => b.textContent.trim() === "Table")'
  await press(table)
  await until('!' + calendar)
  await press(tab)
  await until(calendar + '?.dataset.calendarAnchor === ' + q(seed.next))
  await until('window.topia.getKvState("desktop_tab_session_v1").then(s => s.selectedDatabaseViews?.[' +
    q(seed.block) + '] === ' + q(seed.view) + ')')

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until(calendar + '?.dataset.calendarMode === "week" && ' + calendar + '?.dataset.calendarAnchor === ' + q(seed.next))
  const today = 'Array.from(' + calendar + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === "Today")'
  await press(today)
  await until(calendar + '?.dataset.calendarAnchor === ' + q(seed.today) + ' && ' + at(tue, fri))
}
