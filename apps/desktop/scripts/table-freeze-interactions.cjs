const assert = require('node:assert/strict')

module.exports = async function tableFreezeInteractions({ evaluate, until, point, move, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '冻结宽表回归' })
    const schema = { title: { id: 'title', name: '项目', type: 'title' }, owner: { id: 'owner', name: '负责人', type: 'text' } }
    for (let i = 1; i <= 8; i++) schema['field' + i] = { id: 'field' + i, name: '字段 ' + i, type: 'text' }
    const { collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '宽表与冻结列', schema })
    const row = await api.createDatabaseRow(collection.id, { owner: '测试员', field1: '左侧', field8: '右侧' }, '冻结定位')
    await api.createDatabaseRow(collection.id, {}, '第二行')
    await api.updateDatabaseView(view.id, { format: { ...view.format, properties: Object.keys(schema).map(property => ({
      property, visible: true, width: property === 'title' ? 154 : property === 'owner' ? 106 : 135
    })) } })
    return { page: page.id, collection: collection.id, view: view.id, row: row.id }
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const grid = find('table[aria-label="宽表与冻结列"]')
  const scroller = grid + '.parentElement'
  const header = id => grid + '.querySelector(' + q('th[data-column-id="' + id + '"]') + ')'
  const cell = id => grid + '.tBodies[0].rows[0].querySelector(' + q('[data-property-id="' + id + '"]') + ')'
  const footer = id => grid + '.tFoot.querySelector(' + q('[data-calculate-property="' + id + '"]') + ')'
  const menu = grid + '.querySelector(\'[data-db-popup="column"]:popover-open\')'
  const boundary = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.find(v => v.id === ' + q(seed.view) + ').format.frozen_through)'
  const mod = process.platform === 'darwin' ? 4 : 2
  async function choose(id, name) {
    await click(await point(header(id) + '.querySelector("button[data-layer-trigger]")'))
    await until('Boolean(' + menu + ')')
    await click(await point('Array.from(' + menu + '.querySelectorAll("button")).find(b => b.textContent.trim() === ' + q(name) + ')'))
    await until('!' + menu)
  }
  const position = expr => evaluate(expr + '.getBoundingClientRect().left - ' + scroller + '.getBoundingClientRect().left')
  const frozen = expr => expr + '.hasAttribute("data-frozen-column")'
  const center = expr => evaluate(`(() => { const r = ${expr}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
  const visible = expr => `(() => {
    const r = ${expr}.getBoundingClientRect()
    const s = ${scroller}.getBoundingClientRect()
    const edge = ${cell('owner')}.getBoundingClientRect().right
    return Math.min(s.right, r.right) - Math.max(edge, r.left) > 40
  })()`

  await click(await point(find('[data-sidebar-page-id="' + seed.page + '"]')))
  await until('Boolean(' + grid + ')')
  assert.equal(await evaluate(frozen(header('title'))), false)
  await choose('owner', 'Freeze up to column')
  await until(boundary + '.then(id => id === "owner")')
  await until(frozen(header('owner')))
  assert.equal(await evaluate(frozen(footer('owner'))), true)
  const initialTitle = await position(header('title'))
  const initialOwner = await position(header('owner'))
  const initialField = await position(header('field1'))
  await evaluate(scroller + '.scrollLeft = 540')
  await until(scroller + '.scrollLeft >= 500')
  assert.ok(Math.abs(await position(header('title')) - initialTitle) < 2)
  assert.ok(Math.abs(await position(cell('owner')) - initialOwner) < 2)
  assert.ok(Math.abs(await position(footer('owner')) - initialOwner) < 2)
  assert.ok(await position(header('field1')) < initialField - 450)

  // The row selector and record opener still receive pointer events in the pinned region.
  await move(await center(cell('title')))
  const selector = cell('title') + '.querySelector("input[aria-label=\\"Select row 冻结定位\\"]")'
  const rowBox = await center(selector)
  await click(rowBox)
  await until(selector + '.checked')
  assert.deepEqual(await center(selector), rowBox)
  await click(rowBox)
  await until('!' + selector + '.checked')
  const opener = cell('title') + '.querySelector(\'button[aria-label="Open record"]\')'
  await move(await center(cell('title')))
  await click(await center(opener))
  const drawer = find('main aside [data-page-header="' + seed.row + '"]')
  await until('Boolean(' + drawer + ')')
  await escape()
  await until('!' + drawer)

  // Navigating right must bring the next column out from under the frozen region.
  await evaluate(scroller + '.scrollLeft = 540')
  await click(await center(cell('owner')))
  await key('ArrowRight', 'ArrowRight', 39)
  await until(cell('field1') + '.contains(document.activeElement) && ' + visible(cell('field1')))
  await key('ArrowRight', 'ArrowRight', 39, mod)
  await until(cell('field8') + '.contains(document.activeElement) && ' + visible(cell('field8')))
  const farRight = await evaluate(scroller + '.scrollLeft')
  await key('Home', 'Home', 36)
  await until(cell('title') + '.contains(document.activeElement)')
  assert.equal(await evaluate(scroller + '.scrollLeft'), farRight)

  // Narrow tables keep the remaining content reachable and restore the prefix when space returns.
  await evaluate(scroller + '.style.width = "330px"')
  await until(frozen(header('title')) + ' && !' + frozen(header('owner')))
  assert.equal(await evaluate(boundary), 'owner')
  await evaluate(scroller + '.style.width = ""')
  await until(frozen(header('owner')))

  await choose('owner', 'Unfreeze columns')
  await until(boundary + '.then(id => id === undefined)')
  await until('!' + frozen(header('title')))
  await key('z', 'KeyZ', 90, mod)
  await until(frozen(header('owner')))
  await key('z', 'KeyZ', 90, mod | 8)
  await until('!' + frozen(header('title')))
}
