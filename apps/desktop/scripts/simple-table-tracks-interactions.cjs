const assert = require('node:assert/strict')

module.exports = async function simpleTableTracks({ command, evaluate, until, point, click, move, key, escape }) {
  const seed = await evaluate(String.raw`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '表格行列菜单回归' })
    const table = await api.createSimpleTable({ parentId: page.id })
    await api.updateBlockProperties(table.content[0], { col_1: [['跨行跨列标题']] })
    await api.updateBlockProperties(table.content[1], { col_3: [['保留的内容']] })
    await api.updateBlockProperties(table.content[2], { col_3: [['第一行\n仍在末行']] })
    const range = { rowIds: table.content.slice(0, 2), columnIds: ['col_1', 'col_2'] }
    await api.editSimpleTable(table.id, { type: 'merge', range })
    return { page: page.id, table: table.id, rows: table.content }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const scope = `[data-block-id="${seed.table}"] [data-simple-table]`
  const root = el(scope), table = el(`${scope} table`)
  const scroller = el(`${scope} [data-table-scroll]`)
  const handle = (axis, id) => el(`${scope} button[data-table-track-axis="${axis}"][data-table-track-id="${id}"]`)
  const trackMenu = axis => el(`${scope} [data-table-track-menu="${axis}"]`)
  const cellMenu = el(`${scope} [role="menu"][aria-label="Table cell options"]`)
  const cell = (row, col) => el(`${scope} [data-table-row="${row}"] [data-table-column="${col}"]`)
  const field = (row, col) => `${cell(row, col)}?.querySelector('[data-simple-table-text]')`
  const saved = () => evaluate(`window.topia.getBlockSubtree(${q(seed.page)}).then(s => s.blocks[${q(seed.table)}])`)
  const action = (menu, name) => `[...${menu}.querySelectorAll('button')].find(button => button.textContent.trim() === ${q(name)})`
  const mod = process.platform === 'darwin' ? 4 : 2
  const undo = () => key('z', 'KeyZ', 90, mod)

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  async function menu(axis, id) {
    await press(handle(axis, id))
    await until(`Boolean(${trackMenu(axis)})`)
  }
  async function choose(axis, label) {
    await press(action(trackMenu(axis), label))
    await until(`!${trackMenu(axis)} && document.activeElement === ${table}`)
  }

  const [first, second, last] = seed.rows
  await press(el(`[data-sidebar-page-id="${seed.page}"]`))
  await until(`Boolean(${handle('row', second)}) && Boolean(${handle('column', 'col_2')})`)
  const active = await evaluate(`(() => {
    const row = ${table}.rows[1].getBoundingClientRect()
    const column = ${table}.querySelector('col').getBoundingClientRect()
    return { x: column.left + 24, y: (row.top + row.bottom) / 2 }
  })()`)
  assert.equal(await evaluate(`document.elementFromPoint(${active.x}, ${active.y}).closest('tr').dataset.tableRow`), first,
    'The DOM hit is the merged anchor, while the hovered edge should use the actual second row')
  await move(active)
  await until(`Number(getComputedStyle(${handle('row', second)}).opacity) === 1`)
  const rowGrip = await point(handle('row', second))
  await move({ x: active.x - 20, y: rowGrip.y })
  await move(rowGrip)
  await until(`Number(getComputedStyle(${handle('row', second)}).opacity) === 1`)
  await click(rowGrip)
  await until(`Boolean(${trackMenu('row')})`)
  assert.equal(await evaluate(`${trackMenu('row')}.getAttribute('aria-label')`), 'Row 2 options')
  assert.equal(await evaluate(`${cell(first, 'col_1')}.hasAttribute('data-table-cell-selected')`), true)
  assert.equal(await evaluate(`${cell(last, 'col_3')}.hasAttribute('data-table-cell-selected')`), false)
  await choose('row', 'Insert above')
  await until(`${table}.rows.length === 4 && ${cell(first, 'col_1')}.rowSpan === 3`)
  const row = (await saved()).content[1]
  await until(`${cell(row, 'col_3')}.hasAttribute('data-table-cell-selected') && !${cell(row, 'col_1')}`)
  assert.deepEqual((await saved()).content, [first, row, second, last])
  await undo()
  await until(`${table}.rows.length === 3 && ${cell(first, 'col_1')}.rowSpan === 2`)

  const withinColumn = await evaluate(`(() => {
    const r = ${table}.querySelectorAll('col')[1].getBoundingClientRect()
    const row = ${table}.rows[0].getBoundingClientRect()
    return { x: (r.left + r.right) / 2, y: (row.top + row.bottom) / 2 }
  })()`)
  await move(withinColumn)
  await until(`Number(getComputedStyle(${handle('column', 'col_2')}).opacity) === 1`)
  await menu('column', 'col_2')
  await choose('column', 'Insert left')
  await until(`${table}.querySelectorAll('col').length === 4 && ${cell(first, 'col_1')}.colSpan === 3`)
  const column = (await saved()).format.table_block_column_order[1]
  await until(`${cell(last, column)}.hasAttribute('data-table-cell-selected')`)
  assert.equal(await evaluate(`${field(second, 'col_3')}.textContent`), '保留的内容')
  await undo()
  await until(`${table}.querySelectorAll('col').length === 3 && ${cell(first, 'col_1')}.colSpan === 2`)

  await menu('row', first)
  assert.equal(await evaluate(`${action(trackMenu('row'), 'Header row')}.getAttribute('aria-checked')`), 'false')
  await choose('row', 'Header row')
  await until(`${cell(first, 'col_1')}.matches('th[scope="col"]')`)
  await menu('column', 'col_1')
  await choose('column', 'Header column')
  await until(`${cell(last, 'col_1')}.matches('th[scope="row"]')`)

  await press(field(last, 'col_3'))
  await key('F10', 'F10', 121, 8)
  await until(`Boolean(${cellMenu})`)
  await key('End', 'End', 35)
  await key('Enter', 'Enter', 13)
  await until(`${trackMenu('column')}?.getAttribute('aria-label') === 'Column 3 options'`)
  await escape()
  await until(`Boolean(${cellMenu}) && !${trackMenu('column')}`)
  await escape()
  await until(`!${cellMenu} && document.activeElement === ${table}`)

  await menu('row', last)
  await choose('row', 'Delete row')
  await until(`${table}.rows.length === 2 && !${cell(last, 'col_3')}`)
  await undo()
  await until(`${field(last, 'col_3')}?.textContent.includes('仍在末行')`)

  const host = `${root}.parentElement`
  const previousWidth = await evaluate(`${host}.style.width`)
  try {
    await evaluate(`${host}.style.width = '240px'`)
    await until(`${scroller}.clientWidth === 240`)
    await evaluate(`${scroller}.scrollLeft = 215`)
    await until(`!${handle('column', 'col_1')} && Boolean(${handle('column', 'col_3')})`)
    await menu('column', 'col_3')
    await press(field(first, 'col_3'))
    await until(`!${trackMenu('column')} && document.activeElement === ${field(first, 'col_3')}`)
  } finally {
    await evaluate(`${host}.style.width = ${q(previousWidth)}`)
  }

  await evaluate(`window.topia.updateBlockFormat(${q(seed.page)}, { page_locked: true })`)
  await until(`!${handle('row', first)} && !${handle('column', 'col_1')} && ${field(first, 'col_1')}.getAttribute("aria-readonly") === "true"`)
}
