const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function timelineWorkflowInteractions({ win, command, evaluate, until, point, click, key, escape, delay }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '时间线回归' })
    const { block, collection } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: 'Timeline workflow',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        due: { id: 'due', name: 'Due', type: 'date' }
      }
    })
    const view = await api.createDatabaseView(collection.id, block.id, 'Roadmap', 'timeline')
    const now = new Date()
    const local = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const day = n => new Date(local + n * 86400000).toISOString().slice(0, 10)
    const due = { start: day(2) + 'T09:12:02+08:00', end: day(4) + 'T17:45:08+08:00', time_zone: 'Asia/Shanghai' }
    const row = await api.createDatabaseRow(collection.id, { due }, 'Launch')
    const future = await api.createDatabaseRow(collection.id, { due: { start: day(72), end: day(83) } }, 'Future project')
    const undated = await api.createDatabaseRow(collection.id, {}, 'Unscheduled')
    return { page: page.id, block: block.id, collection: collection.id, row: row.id, future: future.id, undated: undated.id,
      view: view.id, due, today: day(0), days: [day(1), day(2), day(3), day(4)], futureStart: day(72) }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"]'
  const el = selector => find(scope + ' ' + selector)
  const tab = el('[data-view-tab="' + seed.view + '"]')
  const timeline = el('[data-timeline-view]')
  const pane = el('[data-timeline-scroll]')
  const list = el('[data-timeline-task-list]')
  const scale = el('select[aria-label="Timeline scale"]')
  const row = id => el('[data-timeline-row="' + id + '"]')
  const left = row(seed.row) + '?.querySelector("[data-timeline-resize-start]")'
  const preview = row(seed.row) + '?.querySelector("[data-timeline-preview]")'
  const liveDate = id => 'window.topia.getBlockSubtree(' + q(id) + ').then(s => s.root.properties.due)'
  const count = timeline + '?.querySelectorAll("[data-timeline-tick]").length'
  const today = 'Array.from(' + timeline + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === "Today")'
  const saved = 'window.topia.getKvState("desktop_tab_session_v1")'
  const storedView = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.find(v => v.id === ' + q(seed.view) + '))'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function selectScale(value, initial, columns) {
    // Chromium groups characters typed into a focused native select within one second.
    await delay(1050)
    await evaluate(scale + '.focus()')
    await command('Input.dispatchKeyEvent', {type: 'char', text: initial, key: initial})
    await until(timeline + '?.dataset.timelineScale === ' + q(value) + ' && ' + count + ' === ' + columns)
    await until(storedView + '.then(v => v.format.timeline_scale === ' + q(value) + ')')
  }
  async function stretchStart(cancel) {
    const start = await point(left)
    const target = { x: start.x - 36, y: start.y }
    const mouse = (type, p, buttons) => command('Input.dispatchMouseEvent', { type, ...p, buttons, button: 'left', clickCount: 1 })
    const head = 'window.topia.getRecentTransactions(1).then(items => items[0].id)'
    const before = await evaluate(head)
    await mouse('mousePressed', start, 1)
    try {
      await mouse('mouseMoved', target, 1)
      await until(preview + '?.textContent === ' + q(seed.days[0] + ' — ' + seed.days[3]))
      assert.equal(await evaluate(head), before)
      if (cancel) await escape()
    } finally {
      await mouse('mouseReleased', target, 0)
    }
    await until('!' + preview)
    if (cancel) assert.equal(await evaluate(head), before)
    else {
      const next = { ...seed.due, start: seed.days[0] + seed.due.start.slice(10) }
      await until(liveDate(seed.row) + '.then(d => d.start === ' + q(next.start) + ')')
      assert.deepEqual(await evaluate(liveDate(seed.row)), next)
    }
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(tab)
  await until(timeline + '?.dataset.timelineScale === "day" && ' + count + ' === 28')
  assert.ok(!await evaluate(row(seed.future)), 'Out-of-range bars must not stretch the scroll area')
  const jump = el('[data-timeline-task="' + seed.future + '"] [data-timeline-jump="after"]')
  await press(jump)
  await until(timeline + '.dataset.timelineAnchor === ' + q(seed.futureStart))
  await until('Boolean(' + row(seed.future) + ')')
  assert.equal(await evaluate(`(() => {
    const bar = ${row(seed.future)}.getBoundingClientRect(), scroller = ${pane}.getBoundingClientRect()
    return bar.left >= scroller.left && bar.left < scroller.right
  })()`), true)
  await press(today)
  await until(timeline + '.dataset.timelineAnchor === ' + q(seed.today))
  await stretchStart(true)
  await stretchStart(false)
  await evaluate('window.topia.undo()')
  await until(liveDate(seed.row) + '.then(d => d.start === ' + q(seed.due.start) + ')')
  await until('Boolean(' + left + ')')
  await evaluate(left + '.focus()')
  await key('ArrowRight', 'ArrowRight', 39)
  await until(liveDate(seed.row) + '.then(d => d.start === ' + q(seed.days[2] + seed.due.start.slice(10)) + ')')

  const lane = el('[data-timeline-lane="' + seed.undated + '"]')
  const tick = el('[data-timeline-tick="' + seed.today + '"]')
  const p = await evaluate(`(() => {
    const row = ${lane}.getBoundingClientRect(), day = ${tick}.getBoundingClientRect()
    return { x: day.left + day.width / 2, y: row.top + row.height / 2 }
  })()`)
  for (const clickCount of [1, 2]) {
    for (const type of ['mousePressed', 'mouseReleased']) await command('Input.dispatchMouseEvent', {type, ...p, button: 'left', clickCount})
  }
  await until(liveDate(seed.undated) + '.then(d => d?.start === ' + q(seed.today) + ')')
  await selectScale('week', 'w', 12)
  await selectScale('biweek', '2', 12)
  await selectScale('month', 'm', 7)
  await selectScale('quarter', 'q', 6)
  await selectScale('year', 'y', 4)
  await until('Boolean(' + row(seed.future) + ')')
  await press(el('button[aria-label="Hide timeline task list"]'))
  await until('!' + list)
  await until(storedView + '.then(v => v.format.timeline_show_task_list === false)')
  await press(el('button[aria-label="Next timeline period"]'))
  await until(timeline + '.dataset.timelineAnchor !== ' + q(seed.today))
  const next = await evaluate(timeline + '.dataset.timelineAnchor')
  await until(saved + '.then(s => s.dateViewAnchors?.[' + q(seed.view) + '] === ' + q(next) +
    ' && s.selectedDatabaseViews?.[' + q(seed.block) + '] === ' + q(seed.view) + ')')
  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until(timeline + '?.dataset.timelineScale === "year" && ' + timeline + '?.dataset.timelineAnchor === ' + q(next) + ' && !' + list)
  await press(el('button[aria-label="Show timeline task list"]'))
  await until('Boolean(' + list + ')')
}
