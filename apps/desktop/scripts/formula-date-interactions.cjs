const assert = require('node:assert/strict')

module.exports = async function formulaDateInteractions({ command, evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '日期公式实窗回归' })
    const database = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name: '项目排期', schema: {
      title: { id: 'title', name: '项目', type: 'title' },
      due: { id: 'due', name: '排期', type: 'date' },
      next: { id: 'next', name: '下次排期', type: 'formula', formula: { expression: 'dateStart(prop("排期"))' } }
    } })
    const { collection, block } = database
    const later = await api.createDatabaseRow(collection.id, { due: { start: '2026-01-30T15:00Z' } }, '第二项')
    const first = await api.createDatabaseRow(collection.id, {
      due: { start: '2026-01-31T11:00+08:00', end: '2026-02-02T15:30+08:00' }
    }, '第一项')
    const separate = await api.createDatabaseRow(collection.id, { due: { start: '2026-03-02' } }, '第三项')
    const empty = await api.createDatabaseRow(collection.id, {}, '未排期')
    return { page: page.id, block: block.id, first: first.id, later: later.id, separate: separate.id, empty: empty.id }
  }).toString() + ')()')
  const find = css => 'document.querySelector(' + q(css) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const table = css => find(scope + css)
  const cell = table('[role="gridcell"][data-row-id="' + seed.first + '"][data-property-id="next"]')
  const header = table('[data-column-id="next"] button[data-layer-trigger]')
  const column = table('[data-db-popup="column"]:popover-open')
  const editor = find('[data-db-popup="formula"]:popover-open textarea')
  const preview = find('[data-db-popup="formula"]:popover-open [data-formula-preview] output')
  const filter = table('[data-db-popup="filter"]:popover-open')
  const mod = process.platform === 'darwin' ? 4 : 2

  function button(parent, text) {
    return 'Array.from(' + parent + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === ' + q(text) + ')'
  }

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'), 'Control must be reachable: ' + expr)
    await click(p)
  }

  function visible(...rows) {
    const ids = 'Array.from(document.querySelectorAll(' + q(scope + 'tbody tr[data-table-row-id]') + '), tr => tr.dataset.tableRowId)'
    return until('JSON.stringify(' + ids + ') === ' + q(q(rows)))
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await visible(seed.later, seed.first, seed.separate, seed.empty)
  await evaluate(cell + '.focus()')
  await key('F2', 'F2', 113)
  await until('document.activeElement === ' + editor)
  await evaluate(editor + '.select()')
  await command('Input.insertText', { text: 'dateAdd(prop("排期"), 1, "months")' })
  await until(preview + '?.textContent.includes("11:00") && ' + preview + '.textContent.includes("15:30") && ' + preview + '.textContent.includes(" → ")')
  const expected = await evaluate(preview + '.textContent.trim()')
  await key('Enter', 'Enter', 13, mod)
  await until('!' + editor + ' && ' + cell + '?.textContent.trim() === ' + q(expected))

  // Read the app's clipboard payload without changing the system clipboard.
  const copied = await evaluate('(' + (element => {
    const clipboard = new DataTransfer()
    element.dispatchEvent(new ClipboardEvent('copy', { clipboardData: clipboard, bubbles: true, cancelable: true }))
    return clipboard.getData('text/plain')
  }).toString() + ')(' + cell + ')')
  assert.equal(copied, '2026-02-28T11:00+08:00 → 2026-03-02T15:30+08:00')

  await press(header)
  await press(button(column, 'Sort ascending'))
  await visible(seed.first, seed.later, seed.separate, seed.empty)

  await press(header)
  await press(button(column, 'Filter by this property'))
  const operator = filter + '?.querySelector(\'select[aria-label="Filter operator"]\')'
  await until('Boolean(' + operator + ')')
  await evaluate('(' + (select => {
    select.value = 'date_on'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  }).toString() + ')(' + operator + ')')
  const input = filter + '?.querySelector(\'input[type="date"]\')'
  await until('Boolean(' + input + ')')
  await evaluate('(' + (field => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, '2026-02-28')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }).toString() + ')(' + input + ')')
  await visible(seed.first, seed.later)
  await press(button(filter, 'Apply'))
  await until('!' + filter)
  await visible(seed.first, seed.later)
}
