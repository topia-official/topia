const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function chartViewInteractions({ win, command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '图表明细回归' })
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '月度收支',
      schema: { title: { id: 'title', name: 'Name', type: 'title' }, at: { id: 'at', name: 'Date', type: 'date' },
        gain: { id: 'gain', name: 'Gain', type: 'number' } } })
    const chart = await api.createDatabaseView(collection.id, block.id, '月度图表', 'chart')
    const loss = await api.createDatabaseRow(collection.id, { at: { start: '2028-07-03' }, gain: -8 }, '设备支出')
    const missing = await api.createDatabaseRow(collection.id, { at: { start: '2028-07-13' } }, '待对账')
    const zero = await api.createDatabaseRow(collection.id, { at: { start: '2028-07-27' }, gain: 0 }, '无变动')
    const profit = await api.createDatabaseRow(collection.id, { at: { start: '2028-08-12' }, gain: 20 }, '项目回款')
    return { page: page.id, block: block.id, collection: collection.id, chart: chart.id,
      loss: loss.id, missing: missing.id, zero: zero.id, profit: profit.id }
  }).toString() + ')()')
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const view = find(scope + '[data-chart-view]')
  const settingsButton = find(scope + 'button[aria-label="Chart settings"]')
  const settings = find('[data-db-popup="chartSettings"]:popover-open')
  const detailSelector = '[data-db-popup="chartRecords"]:popover-open'
  const detail = find(detailSelector)
  const bucketSelector = id => scope + '[data-chart-bucket="' + id + '"]'
  const bucket = id => find(bucketSelector(id))
  const mark = id => find(bucketSelector(id) + ' [data-chart-mark]')
  const record = id => find(detailSelector + ' [data-chart-row="' + id + '"]')
  const negative = 'date:2028-07', positive = 'date:2028-08'

  async function press(target) {
    await until('Boolean(' + target + ')')
    const p = await point(target)
    assert.ok(await evaluate(target + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'), 'Control must be reachable: ' + target)
    await click(p)
  }
  async function select(label, value) {
    const control = 'Array.from(' + settings + '?.querySelectorAll("select") ?? []).find(select => select.labels?.[0]?.firstChild?.textContent.trim() === ' + q(label) + ')'
    await until('Boolean(' + control + ')')
    await evaluate(`(() => {
      const element = ${control}
      element.value = ${q(value)}
      element.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(control + '?.value === ' + q(value) + ' && ' + settings + '?.getAttribute("aria-busy") === "false"')
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(find(scope + '[data-view-tab="' + seed.chart + '"]'))
  await press(settingsButton)
  await select('Category property', 'at')
  await select('Measurement', 'average')
  await select('Chart type', 'horizontal_bar')
  await select('Sort categories', 'value_desc')
  await until(view + '?.dataset.chartView === "horizontal_bar"')
  assert.deepEqual(await evaluate('Array.from(' + view + '.querySelectorAll("[data-chart-bucket]"), node => node.dataset.chartBucket)'), [positive, negative])
  const baseline = find(scope + '[data-chart-zero]')
  assert.ok(await evaluate('Number(' + mark(negative) + '.getAttribute("x")) < Number(' + baseline + '.getAttribute("x1"))'))
  assert.equal(await evaluate(bucket(negative) + '.getAttribute("aria-label").endsWith(", -4")'), true)

  const hide = find('[data-db-popup="chartSettings"]:popover-open [data-chart-category="' + positive + '"]')
  await press(hide)
  await until('!' + bucket(positive))
  await press(hide)
  await until('Boolean(' + bucket(positive) + ')')
  await escape()
  await until('!' + settings)
  await press(mark(negative))
  await until('Boolean(' + record(seed.loss) + ') && Boolean(' + record(seed.zero) + ') && Boolean(' + record(seed.missing) + ')')
  assert.equal(await evaluate('Boolean(' + record(seed.profit) + ')'), false)
  await escape()
  await until('!' + detail + ' && document.activeElement === ' + bucket(negative))
  await key('Enter', 'Enter', 13)
  await press(record(seed.loss))
  await until('Boolean(' + find('[data-record-peek="side"] [data-page-header="' + seed.loss + '"]') + ')')
  await escape()
  await until('!' + find('[data-record-peek="side"]'))

  await press(settingsButton)
  await select('Chart type', 'donut')
  await until(view + '?.textContent.includes("Donut slices require nonnegative values")')
  await select('Chart type', 'line')
  await select('Date interval', 'day')
  await until('Boolean(' + bucket('date:2028-07-03') + ')')
  await select('Chart type', 'number')
  await escape()
  await until(bucket('overall') + '?.textContent.trim() === "4"')
  await press(find(scope + 'button[title="搜索数据库"]'))
  await command('Input.insertText', { text: '项目回款' })
  await until(bucket('overall') + '?.textContent.trim() === "20"')
  await escape()
  await until(bucket('overall') + '?.textContent.trim() === "4"')
  const load = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await load
  await until(view + '?.dataset.chartView === "number" && ' + bucket('overall') + '?.textContent.trim() === "4"')
}
