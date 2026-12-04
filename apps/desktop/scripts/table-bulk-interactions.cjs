const assert = require('node:assert/strict')

module.exports = async function tableBulkInteractions({ command, evaluate, until, point, move, click, key, escape }) {
  const titles = ['01 本周', '02 归档', '03 本周', '04 归档', '05 本周']
  const original = ['初稿', '复查', '待讨论', '待签字', '已记录']
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '批量选行回归' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '批量选行',
      schema: { title: { id: 'title', type: 'title', name: 'Name' }, note: { id: 'note', type: 'text', name: 'Notes' } } })
    const ids = []
    const titles = ${q(titles)}
    const notes = ${q(original)}
    for (const [index, title] of titles.entries()) {
      ids.push((await api.createDatabaseRow(db.collection.id, { note: notes[index] }, title)).id)
    }
    await api.updateDatabaseView(db.view.id, { query: { sorts: [{ property: 'title', direction: 'ascending' }] } })
    return { page: page.id, block: db.block.id, view: db.view.id, collection: db.collection.id, ids }
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + fixture.block + '"] '
  const el = selector => find(scope + selector)
  const grid = el('table[role="grid"]')
  const toolbar = el('[role="toolbar"][aria-label="Selected rows"]')
  const panel = el('[data-db-popup="bulkEdit"]')
  const allRows = el('input[type="checkbox"][aria-label="Select all rows"]')
  const rowCheckbox = index => el('input[type="checkbox"][aria-label="Select row ' + titles[index] + '"]')
  const selectedCells = grid + '.querySelectorAll(\'[role="gridcell"][aria-selected="true"]\')'
  const rows = 'Array.from(' + grid + '.tBodies[0].rows)'
  const selectedIds = rows + '.filter(tr => tr.querySelector("input[aria-label^=\'Select row \']").checked).map(tr => tr.dataset.tableRowId)'
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const persisted = bundle + '.then(b => ' + q(fixture.ids) + '.map(id => {const row = b.rows.find(r => r.id === id); return row ? row.properties.note : null}))'
  const undo = () => key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
  const ids = indices => indices.map(i => fixture.ids[i])

  async function press(expr, shift = false) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr)
    await move(position)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + position.x + ',' + position.y + '))'), 'Control must be reachable: ' + expr)
    if (!shift) return click(position)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...position, button: 'left', clickCount: 1, modifiers: 8 })
    }
  }
  function expectRows(indices) {
    return until(grid + ' && JSON.stringify(' + rows + '.map(tr => tr.dataset.tableRowId)) === ' + q(q(ids(indices))))
  }
  function expectValues(notes) {
    return until(persisted + '.then(notes => JSON.stringify(notes) === ' + q(q(notes)) + ')')
  }
  async function expectSelection(indices, visibleCount) {
    await until('JSON.stringify(' + selectedIds + ') === ' + q(q(ids(indices))) +
      ' && ' + allRows + '.indeterminate === ' + (indices.length > 0 && indices.length < visibleCount) +
      ' && ' + allRows + '.checked === ' + (indices.length > 0 && indices.length === visibleCount))
    await until('Boolean(' + toolbar + ') === ' + Boolean(indices.length))
    if (indices.length) await until(toolbar + '.querySelector("[role=status]").textContent === ' + q(indices.length + ' selected'))
  }
  const button = (parent, name) => 'Array.from(' + parent + '.querySelectorAll("button")).find(b => (b.getAttribute("aria-label") || b.textContent.trim()) === ' + q(name) + ')'

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await expectRows([0, 1, 2, 3, 4])
  await expectSelection([], 5)
  await press(rowCheckbox(3))
  await expectSelection([3], 5)
  await press(rowCheckbox(1), true)
  await expectSelection([1, 2, 3], 5)
  assert.equal(await evaluate(selectedCells + '.length'), 0)

  // The selected records have three different initial values. Opening and
  // dismissing the editor must leave every record untouched.
  async function editNotes() {
    await press(button(toolbar, 'Edit property'))
    const property = panel + '.querySelector(\'select[aria-label="Property"]\')'
    await until('Boolean(' + panel + '?.querySelector(\'select[aria-label="Property"]\'))')
    // The native macOS select popup is outside the renderer's CDP target.
    await evaluate(`(() => { const select = ${property}; select.value = 'note';
      if (select.value !== 'note') throw new Error('Missing Notes property');
      select.dispatchEvent(new Event('change', { bubbles: true })) })()`)
  }
  const input = panel + '.querySelector("[data-bulk-value=text] textarea[aria-label=Notes]")'
  await editNotes()
  await until('Boolean(' + input + ') && ' + input + '.value === "" && ' + button(panel, 'Apply') + '.disabled')
  await press(input)
  await command('Input.insertText', { text: '取消的草稿' })
  await escape()
  await until('!' + panel)
  await expectValues(original)
  await expectSelection([1, 2, 3], 5)
  await editNotes()
  await press(input)
  await command('Input.insertText', { text: '已复核' })
  await until('!' + button(panel, 'Apply') + '.disabled')
  await press(button(panel, 'Apply'))
  await until('!' + panel)
  await expectValues([original[0], '已复核', '已复核', '已复核', original[4]])
  await undo()
  await expectValues(original)

  // Switching directly from row selection to a grid cell must leave the
  // keyboard free to extend a cell range without selecting entire records.
  if (!await evaluate('Boolean(' + toolbar + ')')) await press(rowCheckbox(1))
  const titleCell = el('[role="gridcell"][data-row-id="' + fixture.ids[0] + '"][data-property-id="title"]')
  await press(titleCell)
  await expectSelection([], 5)
  await key('ArrowRight', 'ArrowRight', 39, 8)
  await until(selectedCells + '.length === 2')
  assert.deepEqual(await evaluate('Array.from(' + selectedCells + ').map(td => [td.dataset.rowId, td.dataset.propertyId])'),
    [[fixture.ids[0], 'title'], [fixture.ids[0], 'note']])

  await press(rowCheckbox(1))
  await press(rowCheckbox(3), true)
  await expectSelection([1, 2, 3], 5)
  assert.equal(await evaluate(selectedCells + '.length'), 0)
  const query = { sorts: [{property: 'title', direction: 'ascending'}],
    filter: {operator: 'and', filters: [{property: 'title', operator: 'contains', value: '本周'}]} }
  await evaluate('window.topia.updateDatabaseView(' + q(fixture.view) + ', {query:' + q(query) + '})')
  await expectRows([0, 2, 4])
  await expectSelection([2], 3)
  await press(allRows)
  await expectSelection([0, 2, 4], 3)
  await press(allRows)
  await expectSelection([], 3)
  await press(allRows)
  await expectSelection([0, 2, 4], 3)

  await press(button(toolbar, 'Delete rows'))
  await expectValues([null, original[1], null, original[3], null])
  await expectRows([])
  await expectSelection([], 0)
  await undo()
  await expectValues(original)
  await expectRows([0, 2, 4])
  assert.deepEqual(await evaluate(bundle + '.then(b => b.views.find(v => v.id === ' + q(fixture.view) + ').query.filter)'), query.filter)

  // Select the last and first visible records in reverse order. The middle
  // visible record and the two filtered-out records must not enter the TSV.
  async function selectOuterRows() {
    await press(rowCheckbox(4))
    await press(rowCheckbox(0))
    await expectSelection([0, 4], 3)
    await until('document.activeElement === ' + rowCheckbox(0))
  }
  await selectOuterRows()
  const copied = await evaluate(`(() => {
    const data = new DataTransfer()
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data })
    document.activeElement.dispatchEvent(event)
    return { handled: event.defaultPrevented, text: data.getData('text/plain') }
  })()`)
  assert.deepEqual(copied, {
    handled: true,
    text: [0, 4].map(i => [titles[i], original[i]].join('\t')).join('\n')
  })
  await key('Delete', 'Delete', 46)
  await expectRows([2])
  await expectSelection([], 1)
  await expectValues([null, original[1], original[2], original[3], null])

  await undo()
  await expectValues(original)
  await expectRows([0, 2, 4])
  await selectOuterRows()
  await escape()
  await expectSelection([], 3)
  await expectValues(original)

  await selectOuterRows()
  const clearSelection = button(toolbar, 'Clear selection')
  await evaluate(clearSelection + '.focus()')
  await until('document.activeElement === ' + clearSelection)
  await escape()
  await expectSelection([], 3)

  await selectOuterRows()
  const pageTitle = find('[data-page-header="' + fixture.page + '"] textarea[aria-label="Page title"]')
  await press(pageTitle)
  await until('document.activeElement === ' + pageTitle)
  await expectSelection([], 3)
}
