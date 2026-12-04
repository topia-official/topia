const assert = require('node:assert/strict')

module.exports = async function timelineDependencyDrag({ win, command, evaluate, until, point, move, click, escape, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '拖动连接任务回归' })
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true,
      name: '排期', schema: { title: { id: 'title', name: 'Name', type: 'title' }, due: { id: 'due', name: 'Due', type: 'date' } } })
    const view = await api.createDatabaseView(collection.id, block.id, '时间线', 'timeline')
    await api.setDatabaseDependencies(collection.id, true)
    await api.updateDatabaseDependencyScheduling(collection.id, { mode: 'keep_gap', date_property: 'due', avoid_weekends: false })
    const now = new Date()
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const day = offset => new Date(today + offset * 86400000).toISOString().slice(0, 10)
    const rows = []
    for (const [title, offset] of [['拟稿', 0], ['审核', 3], ['上线', 18]]) {
      const due = { start: day(offset), end: day(offset + 1) }
      rows.push({ id: (await api.createDatabaseRow(collection.id, { due }, title)).id, due })
    }
    return { page: page.id, block: block.id, collection: collection.id, view: view.id, rows }
  }).toString() + ')()')

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const tab = find(scope + '[data-view-tab="' + seed.view + '"]')
  const pane = find(scope + '[data-timeline-scroll]')
  const taskSelector = index => scope + '[data-timeline-row="' + seed.rows[index].id + '"]'
  const bar = index => find(taskSelector(index))
  const handle = index => find(taskSelector(index) + ' [data-timeline-link-handle]')
  const path = (from, to) => find(scope + '[data-dependency-from="' + seed.rows[from].id + '"][data-dependency-to="' + seed.rows[to].id + '"]')
  const preview = find(scope + '[data-timeline-connection-preview]')
  const popupSelector = '[data-db-popup="taskDependencies"]:popover-open'
  const popup = find(popupSelector)
  const outgoingSearch = find(popupSelector + ' input[aria-label="Search Blocking"]')
  const tx = 'window.topia.getRecentTransactions(1).then(items => items[0].id)'
  const storedDates = 'Promise.all(' + q(seed.rows.map(row => row.id)) + '.map(id => window.topia.getBlockSubtree(id).then(s => s.root.properties.due)))'
  const mouse = (type, p, buttons) => command('Input.dispatchMouseEvent', { type, ...p, button: 'left', buttons, clickCount: 1 })

  async function hoverHandle(index) {
    const from = await point(bar(index))
    await move(from)
    const to = await point(handle(index))
    await until('getComputedStyle(' + handle(index) + ').opacity === "1"')
    for (let step = 1; step <= 6; step++) await move({ x: from.x + (to.x - from.x) * step / 6, y: to.y })
    assert.ok(await evaluate(handle(index) + '.contains(document.elementFromPoint(' + to.x + ', ' + to.y + '))'))
    return to
  }

  async function drag(from, to, state, cancel = false) {
    const p = await point(bar(to))
    const start = await hoverHandle(from)
    const previous = await evaluate(tx)
    await mouse('mousePressed', start, 1)
    try {
      await mouse('mouseMoved', p, 1)
      await until(preview + '?.dataset.linkTargetState === ' + q(state) + ' && ' + bar(to) + '?.dataset.timelineLinkTarget === ' + q(state))
      assert.equal(await evaluate(tx), previous)
      assert.equal(await evaluate('Boolean(document.querySelector("[data-timeline-preview]"))'), false)
      if (cancel) await escape()
    } finally { await mouse('mouseReleased', p, 0) }
    await until('!' + preview + ' && !' + popup)
    if (cancel || state !== 'available') assert.equal(await evaluate(tx), previous)
    else await until('Boolean(' + path(from, to) + ')')
  }

  await until('Boolean(' + find('[data-sidebar-page-id="' + seed.page + '"]') + ')')
  await click(await point(find('[data-sidebar-page-id="' + seed.page + '"]')))
  await until('Boolean(' + tab + ')')
  await click(await point(tab))
  await until('Boolean(' + bar(0) + ')')
  await move(await point(tab))
  await until('getComputedStyle(' + handle(0) + ').opacity === "0"')

  await drag(0, 1, 'available', true)
  assert.equal(await evaluate(path(0, 1)), null)
  await drag(0, 1, 'available')
  await drag(0, 1, 'linked')
  await drag(1, 0, 'cycle')
  await until(find(scope + '[role="alert"]') + '?.textContent.includes("circular")')
  assert.equal(await evaluate(path(1, 0)), null)

  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until('!' + path(0, 1))
  await key('Z', 'KeyZ', 90, mod | 8)
  await until('Boolean(' + path(0, 1) + ')')

  const [originalWidth, originalHeight] = win.getContentSize()
  const narrowWidth = Math.min(originalWidth, 1010)
  try {
    win.setContentSize(narrowWidth, originalHeight)
    await until('innerWidth === ' + narrowWidth)
    await evaluate(pane + '.scrollLeft = 0')
    await until(bar(2) + '.getBoundingClientRect().left >= ' + pane + '.getBoundingClientRect().right')
    const start = await hoverHandle(0)
    const edge = await evaluate(`(() => {
      const viewport = ${pane}.getBoundingClientRect()
      const row = ${bar(2)}.getBoundingClientRect()
      return { x: Math.min(viewport.right, innerWidth) - 3, y: row.top + row.height / 2 }
    })()`)
    await mouse('mousePressed', start, 1)
    let drop = edge
    try {
      await mouse('mouseMoved', edge, 1)
      await until(pane + '.scrollLeft > 0 && ' + bar(2) + '.getBoundingClientRect().right < ' + pane + '.getBoundingClientRect().right - 32')
      drop = await evaluate(`(() => {
        const hit = ${bar(2)}.getBoundingClientRect()
        return { x: hit.left + hit.width / 2, y: hit.top + hit.height / 2 }
      })()`)
      await mouse('mouseMoved', drop, 1)
      await until(bar(2) + '?.dataset.timelineLinkTarget === "available"')
    } finally { await mouse('mouseReleased', drop, 0) }
    await until('Boolean(' + path(0, 2) + ') && !' + preview)
  } finally {
    win.setContentSize(originalWidth, originalHeight)
    await until('innerWidth === ' + originalWidth)
  }

  await click(await hoverHandle(0))
  await until('document.activeElement === ' + outgoingSearch)
  await escape()
  await until('!' + popup + ' && document.activeElement === ' + handle(0))
  await key('Enter', 'Enter', 13)
  await until('document.activeElement === ' + outgoingSearch)
  await click(await point(find(popupSelector + ' button[aria-label="Remove 上线"]')))
  await until('!' + path(0, 2) + ' && Boolean(' + path(0, 1) + ')')
  const relationships = await evaluate('window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => ({ ' +
    'rows: b.rows, config: b.collection.format.dependencies }))')
  assert.deepEqual(relationships.rows.find(row => row.id === seed.rows[0].id).properties[relationships.config.successor_property], [seed.rows[1].id])
  assert.deepEqual(relationships.rows.find(row => row.id === seed.rows[1].id).properties[relationships.config.predecessor_property], [seed.rows[0].id])
  assert.deepEqual(await evaluate(storedDates), seed.rows.map(row => row.due))
  await escape()
}
