const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function chartSeriesInteractions({ win, evaluate, until, point, click, escape }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '多系列图表回归' })
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '项目对比', schema: {
      title: { id: 'title', name: 'Name', type: 'title' }, date: { id: 'date', name: 'Date', type: 'date' },
      gain: { id: 'gain', name: 'Gain', type: 'number' }, project: { id: 'project', name: 'Project', type: 'select', options: [
        { id: 'a', value: '甲', color: 'green' }, { id: 'b', value: '乙', color: 'red' }, { id: 'c', value: '丙', color: 'blue' }
      ] }
    } })
    const chart = await api.createDatabaseView(collection.id, block.id, '项目走势', 'chart')
    const ids = []
    for (const [month, project, gain, name] of [
      ['01', '甲', 5, '一月甲'], ['01', '乙', -3, '一月乙'], ['01', '丙', 7, '一月丙'], ['02', '甲', 8, '二月甲'], ['03', '乙', -4, '三月乙']
    ]) ids.push((await api.createDatabaseRow(collection.id, { date: { start: '2028-' + month + '-01' }, project, gain }, name)).id)
    return { page: page.id, block: block.id, chart: chart.id, ids }
  }).toString() + ')()')
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const settingsButton = find(scope + 'button[aria-label="Chart settings"]')
  const settings = find('[data-db-popup="chartSettings"]:popover-open')
  const mode = find(scope + '[data-chart-bar-mode]')
  const baseline = find(scope + 'svg [data-chart-zero]')
  const mark = (month, id) => find(scope + 'svg [data-chart-category="date:2028-' + month + '"][data-chart-series="option:' + id + '"] [data-chart-mark]')
  const legend = id => find(scope + 'button[data-chart-series-toggle="option:' + id + '"]')
  const line = id => find(scope + 'svg path[data-chart-line-series="option:' + id + '"]')
  const detail = '[data-db-popup="chartRecords"]:popover-open'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'), 'Control must be reachable: ' + expr)
    await click(p)
  }
  const list = label => 'Array.from(' + settings + '?.querySelectorAll("select") ?? []).find(select => select.labels?.[0]?.firstChild?.textContent.trim() === ' + q(label) + ')'
  async function select(label, value) {
    const control = list(label)
    await until('Boolean(' + control + ')')
    await evaluate(`(() => {
      const field = ${control}
      field.value = ${q(value)}
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(control + '?.value === ' + q(value) + ' && ' + settings + '?.getAttribute("aria-busy") === "false"')
  }
  const attr = (expr, name) => 'Number(' + expr + '.getAttribute(' + q(name) + '))'

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(find(scope + '[data-view-tab="' + seed.chart + '"]'))
  await press(settingsButton)
  await select('Category property', 'date')
  await select('Break down by', 'project')
  await select('Measurement', 'sum')
  const a = mark('01', 'a'), b = mark('01', 'b'), c = mark('01', 'c')
  await until(mode + '?.dataset.chartBarMode === "grouped" && Boolean(' + a + ') && Boolean(' + c + ')')
  assert.notEqual(await evaluate(attr(a, 'x')), await evaluate(attr(c, 'x')))
  await select('Bar arrangement', 'stacked')
  await until(mode + '?.dataset.chartBarMode === "stacked"')
  assert.equal(await evaluate(attr(a, 'x')), await evaluate(attr(c, 'x')))
  assert.ok(Math.abs(await evaluate(attr(c, 'y') + '+' + attr(c, 'height') + '-' + attr(a, 'y'))) < 0.01)
  assert.ok(Math.abs(await evaluate(attr(b, 'y') + '-' + attr(baseline, 'y1'))) < 0.01)
  await select('Measurement', 'average')
  await until(mode + '?.dataset.chartBarMode === "grouped" && !' + list('Bar arrangement'))
  await select('Measurement', 'sum')
  await escape()
  await until('!' + settings)

  await press(a)
  await until('Boolean(' + find(detail + ' [data-chart-row="' + seed.ids[0] + '"]') + ')')
  assert.equal(await evaluate(find(detail) + '.querySelectorAll("[data-chart-row]").length'), 1)
  await escape()
  await until('!' + find(detail))
  await press(legend('b'))
  await until(legend('b') + '?.getAttribute("aria-pressed") === "false" && !' + b)
  await press(settingsButton)
  await select('Chart type', 'line')
  await escape()
  await until('Boolean(' + line('a') + ') && !' + line('b'))
  await press(legend('b'))
  await until('Boolean(' + line('b') + ')')
  assert.match(await evaluate(line('a') + '.getAttribute("d")'), / L /)
  assert.match(await evaluate(line('b') + '.getAttribute("d")'), /^M [^ ]+ M /)
  await press(legend('b'))
  await until('!' + line('b'))
  const reload = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await reload
  await until('Boolean(' + line('a') + ') && !' + line('b') + ' && ' + legend('b') + '?.getAttribute("aria-pressed") === "false"')
}
