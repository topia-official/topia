const assert = require('node:assert/strict')

module.exports = async function simpleTableSizing({ command, evaluate, until, point, click, move, key }) {
  const { pageId, tableId } = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '简单表格尺寸回归' })
    const table = await api.createSimpleTable({ parentId: page.id })
    return { pageId: page.id, tableId: table.id }
  })()`)
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const root = find('[data-block-id="' + tableId + '"] [data-simple-table]')
  const element = selector => root + '.querySelector(' + JSON.stringify(selector) + ')'
  const rect = selector => element(selector) + '.getBoundingClientRect()'
  const width = index => rect('tr:first-child > :nth-child(' + index + ')') + '.width'
  const subtree = 'window.topia.getBlockSubtree(' + JSON.stringify(pageId) + ')'
  const format = subtree + '.then(s => s.blocks[' + JSON.stringify(tableId) + '].format)'
  const sidebar = find('[data-sidebar-page-id="' + pageId + '"]')
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  await until('Boolean(' + root + ')')

  const addRow = '[aria-label="Add row"]'
  const addColumn = '[aria-label="Add column"]'
  const grid = rect('table')
  await until('Math.ceil(' + rect('summary[aria-label="Table options"]') + '.bottom) <= Math.ceil(' + grid + '.top)')
  await until('Math.abs(' + rect(addRow) + '.top - ' + grid + '.bottom) < 2 && Math.abs(' +
    rect(addColumn) + '.left - ' + grid + '.right) < 2')
  // Approach the rail from the grid, including a move inside its hover target.
  const rail = await point(element(addRow))
  await move({ x: rail.x - 4, y: rail.y - 15 })
  await move({ x: rail.x - 2, y: rail.y })
  await move(rail)
  await until('Number(getComputedStyle(' + element(addRow) + ').opacity) > 0.9')
  await click(await point(element(addRow)))
  await until(root + '.querySelectorAll("tr").length === 4')
  await click(await point(element(addColumn)))
  await until(root + '.querySelectorAll("col").length === 4')

  const originalFormat = await evaluate(format)
  const column = originalFormat.table_block_column_order[1]
  const original = await evaluate(width(2))
  const handle = await point(element('[aria-label="Resize column 2"]'))
  assert.equal(await evaluate('document.elementFromPoint(' + handle.x + ',' + handle.y + ')?.getAttribute("aria-label")'), 'Resize column 2')
  const mouse = (type, x, buttons) => command('Input.dispatchMouseEvent', {
    type, x, y: handle.y, buttons, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1
  })
  await mouse('mousePressed', handle.x, 1)
  await mouse('mouseMoved', handle.x - 16, 1)
  await until('Math.abs(' + width(2) + ' - ' + (original - 16) + ') < 2')
  await key('Escape', 'Escape', 27)
  await mouse('mouseReleased', handle.x - 16, 0)
  await until('Math.abs(' + width(2) + ' - ' + original + ') < 2')
  assert.deepEqual((await evaluate(format)).table_block_column_widths, originalFormat.table_block_column_widths)
  await mouse('mousePressed', handle.x, 1)
  for (const delta of [8, 16, 24, 32]) await mouse('mouseMoved', handle.x - delta, 1)
  await until('Math.abs(' + width(2) + ' - ' + (original - 32) + ') < 2')
  assert.deepEqual((await evaluate(format)).table_block_column_widths, originalFormat.table_block_column_widths)
  await mouse('mouseReleased', handle.x - 32, 0)
  await until(format + '.then(f => Math.abs(f.table_block_column_widths?.[' + JSON.stringify(column) + '] - ' + (original - 32) + ') < 2)')
  await evaluate('window.topia.undo()')
  await until('Math.abs(' + width(2) + ' - ' + original + ') < 2')
  assert.deepEqual((await evaluate(format)).table_block_column_widths, originalFormat.table_block_column_widths)
  await evaluate('window.topia.redo()')
  await until('Math.abs(' + width(2) + ' - ' + (original - 32) + ') < 2')

  async function option(label) {
    await click(await point(element('summary')))
    const item = 'Array.from(' + root + '.querySelectorAll("details button")).find(b => b.textContent === ' + JSON.stringify(label) + ')'
    await click(await point(item))
  }
  await click(await point(element('tr:first-child [data-simple-table-text]')))
  await option('Delete column')
  await until(root + '.querySelectorAll("col").length === 3 && Math.abs(' + width(1) + ' - ' + (original - 32) + ') < 2')
  assert.equal((await evaluate(format)).table_block_column_order[0], column)

  await option('Fit to page width')
  await until(format + '.then(f => f.table_block_fit_to_page === true)')
  const host = root + '.parentElement'
  // Exercise the same container resize a nested page column produces, independent
  // of the user's display and the BrowserWindow's minimum supported size.
  const previousStyle = await evaluate(host + '.style.width')
  try {
    for (const size of [410, 280]) {
      await evaluate(host + '.style.width = "' + size + 'px"')
      await until('Math.abs(' + grid + '.width + ' + rect(addColumn) + '.width - ' + size + ') < 2')
    }
    await evaluate(host + '.style.width = "140px"')
    await until(element('[data-table-scroll]') + '.scrollWidth > 140 && ' + root + '.clientWidth === 140')
    assert.ok(await evaluate(width(1)) >= 63)
  } finally {
    await evaluate(host + '.style.width = ' + JSON.stringify(previousStyle))
  }
  const toolbar = element('summary[aria-label="Table options"]')
  await evaluate(toolbar + '.focus()')
  await key('Enter', 'Enter', 13)
  await until(element('details') + '.open')
  await key('Escape', 'Escape', 27)
  await until('!' + element('details') + '.open && document.activeElement === ' + toolbar)

}
