const assert = require('node:assert/strict')

module.exports = async function timelineSchedulingInteractions({ command, evaluate, until, point, click, escape, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const root = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: root.id, parentTable: 'space', title: '依赖改期回归' })
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true,
      name: '改期计划', schema: { title: { id: 'title', name: 'Name', type: 'title' }, due: { id: 'due', name: 'Due', type: 'date' } } })
    const view = await api.createDatabaseView(collection.id, block.id, '排期', 'timeline')
    await api.setDatabaseDependencies(collection.id, true)
    const { predecessor_property: predecessor } = (await api.getDatabaseBundle(collection.id)).collection.format.dependencies
    const now = new Date()
    const base = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const dates = offset => ({
      start: new Date(base + offset * 86400000).toISOString().slice(0, 10),
      end: new Date(base + (offset + 1) * 86400000).toISOString().slice(0, 10)
    })
    const originals = [0, 2, 4].map(dates)
    const ids = []
    for (const [index, title] of ['拟稿', '复核', '发布'].entries()) {
      ids.push((await api.createDatabaseRow(collection.id, { due: originals[index] }, title)).id)
    }
    await api.setDatabaseRelationLink(ids[1], predecessor, ids[0], true)
    await api.setDatabaseRelationLink(ids[2], predecessor, ids[1], true)
    return { page: page.id, block: block.id, collection: collection.id, view: view.id, ids, originals, shifted: [3, 5, 7].map(dates) }
  }).toString() + ')()')

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const tab = find(scope + '[data-view-tab="' + seed.view + '"]')
  const menu = '[data-db-popup="viewTab"]:popover-open'
  const settings = menu + ' [data-dependency-scheduling]'
  const rule = find(settings + ' select[name="rule"]')
  const weekends = find(settings + ' input[name="weekends"]')
  const bar = index => find(scope + '[data-timeline-row="' + seed.ids[index] + '"]')
  const line = find(scope + '[data-dependency-from="' + seed.ids[0] + '"][data-dependency-to="' + seed.ids[1] + '"]')
  const values = 'Promise.all(' + q(seed.ids) + '.map(id => window.topia.getBlockSubtree(id).then(value => value.root.properties.due)))'
  const transaction = 'window.topia.getRecentTransactions(1).then(values => values[0].id)'
  const datesAre = expected => values + '.then(d => JSON.stringify(d) === ' + q(JSON.stringify(expected)) + ')'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr)
    assert.equal(await evaluate(expr + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'), true)
    await click(p)
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(tab)
  await until(tab + '?.getAttribute("aria-selected") === "true"')
  await press(tab)
  await press(find(menu + ' [data-dependency-scheduling-trigger]'))
  await until(rule + '?.value === "manual"')
  await evaluate(rule + '.focus()')
  await command('Input.dispatchKeyEvent', { type: 'char', key: 's', text: 's' })
  await until(rule + '?.value === "overlap"')
  await press(weekends)
  await until(weekends + '?.checked')
  await press(weekends)
  await press(find(settings + ' button[type="submit"]'))
  await until('!' + find(menu))
  const collection = await evaluate('window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(bundle => bundle.collection)')
  assert.deepEqual(collection.format.dependencies.scheduling, { mode: 'overlap', date_property: 'due', avoid_weekends: false })

  async function drag(cancel) {
    const originalTx = await evaluate(transaction)
    const originalLine = await evaluate(line + '.getAttribute("d")')
    const p = await point(find(scope + '[data-timeline-row="' + seed.ids[0] + '"] button[aria-label="Open 拟稿"]'))
    const first = find(scope + '[data-timeline-tick]')
    const delta = 3 * await evaluate(first + '.getBoundingClientRect().width')
    const target = { x: p.x + delta, y: p.y }
    const mouse = (type, location, buttons) => command('Input.dispatchMouseEvent', { type, ...location, button: 'left', buttons, clickCount: 1 })
    await mouse('mousePressed', p, 1)
    try {
      await mouse('mouseMoved', target, 1)
      for (const index of [1, 2]) {
        const predicted = seed.shifted[index]
        await until(bar(index) + '?.hasAttribute("data-timeline-shifted-preview") && ' + bar(index) +
          '.querySelector("output")?.textContent.trim() === ' + q(predicted.start + ' — ' + predicted.end))
      }
      assert.notEqual(await evaluate(line + '.getAttribute("d")'), originalLine)
      assert.equal(await evaluate(transaction), originalTx)
      assert.deepEqual(await evaluate(values), seed.originals)
      if (cancel) await escape()
    } finally {
      await mouse('mouseReleased', target, 0)
    }
    await until('!document.querySelector("[data-timeline-shifted-preview]")')
    if (cancel) {
      assert.equal(await evaluate(transaction), originalTx)
      assert.equal(await evaluate(line + '.getAttribute("d")'), originalLine)
    } else {
      await until(datesAre(seed.shifted))
      assert.equal(await evaluate('window.topia.getRecentTransactions(2).then(values => values[1].id)'), originalTx)
    }
  }

  await drag(true)
  await drag(false)
  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until(datesAre(seed.originals))
  await key('Z', 'KeyZ', 90, mod | 8)
  await until(datesAre(seed.shifted))
}
