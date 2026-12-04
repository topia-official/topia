const assert = require('node:assert/strict')

module.exports = async function simpleTableTrackMove({ command, evaluate, until, point, click, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '正文表格重排' })
    const table = await api.createSimpleTable({ parentId: page.id })
    const expanded = await api.editSimpleTable(table.id, { type: 'resize', rows: 5, columns: 4, expectedVersion: table.version })
    const columns = expanded.format.table_block_column_order
    await api.updateBlockProperties(expanded.content[0], { col_1: [['合并标题']] })
    await api.updateBlockProperties(expanded.content[2], { col_1: [['第三行第一列']], col_2: [['带颜色的内容']] })
    await api.editSimpleTable(table.id, { type: 'merge', range: { rowIds: expanded.content.slice(0, 2), columnIds: columns.slice(0, 2) } })
    const sized = await api.updateBlockFormat(table.id, {
      table_block_column_widths: Object.fromEntries(columns.map((id, i) => [id, [110, 140, 125, 115][i]])), table_block_header_column: true
    })
    await api.editSimpleTable(table.id, { type: 'colorCells', expectedVersion: sized.version, channel: 'background', color: 'blue',
      range: { rowIds: [expanded.content[2]], columnIds: ['col_2'] } })
    return { page: page.id, table: table.id, rows: expanded.content, columns }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const scope = `[data-block-id="${seed.table}"] [data-simple-table]`
  const root = el(scope), table = el(`${scope} table`), scroller = el(`${scope} [data-table-scroll]`)
  const handle = (axis, id) => el(`${scope} button[data-table-track-axis="${axis}"][data-table-track-id="${id}"]`)
  const guide = el(`${scope} [data-table-track-drag]`)
  const drop = el(`${scope} [data-table-track-drop]`)
  const menu = el(`${scope} [data-table-track-menu]`)
  const cell = (row, col) => el(`${scope} [data-table-row="${row}"] [data-table-column="${col}"]`)
  const tree = `window.topia.getBlockSubtree(${q(seed.page)})`
  const saved = `${tree}.then(s => s.blocks[${q(seed.table)}])`
  const txn = 'window.topia.getRecentTransactions(1).then(list => list[0]?.id)'
  const rowOrder = ids => `JSON.stringify(Array.from(${table}.rows, row => row.dataset.tableRow)) === ${q(JSON.stringify(ids))}`
  const columnOrder = ids => `${saved}.then(s => JSON.stringify(s.format.table_block_column_order) === ${q(JSON.stringify(ids))})`
  const mod = process.platform === 'darwin' ? 4 : 2
  const undo = () => key('z', 'KeyZ', 90, mod)
  const mouse = (type, p, buttons) => command('Input.dispatchMouseEvent', {
    type, ...p, buttons, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1
  })

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  async function begin(axis, id) {
    const expr = handle(axis, id)
    await until(`Boolean(${expr})`)
    const start = await point(expr)
    assert.equal(await evaluate(`document.elementFromPoint(${start.x}, ${start.y})?.closest('[data-table-track-id]') === ${expr}`), true)
    await mouse('mousePressed', start, 1)
    return start
  }

  const [r1, r2, r3, r4, r5] = seed.rows
  const [c1, c2, c3, c4] = seed.columns
  await press(el(`[data-sidebar-page-id="${seed.page}"]`))
  const original = await evaluate(saved)
  const initialTxn = await evaluate(txn)
  let from = await begin('row', r2)
  let to = { x: from.x, y: await evaluate(`${table}.rows[4].getBoundingClientRect().bottom - 5`) }
  await mouse('mouseMoved', to, 1)
  await until(`${drop}?.dataset.target === ${q(r5)} && ${drop}.dataset.side === 'after'`)
  assert.equal(await evaluate(txn), initialTxn)
  assert.ok(await evaluate(rowOrder(seed.rows)))
  await escape()
  await mouse('mouseReleased', to, 0)
  await until(`!${guide} && !${menu} && ${rowOrder(seed.rows)}`)
  assert.equal(await evaluate(txn), initialTxn)

  from = await begin('row', r2)
  to = { x: from.x, y: await evaluate(`${table}.rows[4].getBoundingClientRect().bottom - 5`) }
  await mouse('mouseMoved', to, 1)
  await until(`${drop}?.dataset.target === ${q(r5)}`)
  await mouse('mouseReleased', to, 0)
  await until(`!${guide} && !${menu} && ${rowOrder([r3, r4, r5, r1, r2])}`)
  assert.equal(await evaluate(`${cell(r1, c1)}.rowSpan`), 2)
  assert.deepEqual((await evaluate(saved)).format.table_block_cell_merges, original.format.table_block_cell_merges)
  await undo()
  await until(rowOrder(seed.rows))

  from = await begin('column', c2)
  to = { x: await evaluate(`${table}.getBoundingClientRect().right - 4`), y: from.y }
  await mouse('mouseMoved', to, 1)
  await until(`${drop}?.dataset.target === ${q(c4)} && ${drop}.dataset.side === 'after'`)
  await mouse('mouseReleased', to, 0)
  await until(columnOrder([c3, c4, c1, c2]))
  await until(`${cell(r3, c3)}.matches('th[scope="row"]') && ${cell(r1, c1)}.colSpan === 2`)
  assert.equal(await evaluate(`${cell(r3, c2)}.querySelector('[data-simple-table-text]').textContent`), '带颜色的内容')
  assert.ok(await evaluate(`${cell(r3, c2)}.classList.contains('ln-color-blue_background')`))
  assert.ok(await evaluate(`Math.abs(${cell(r3, c2)}.getBoundingClientRect().width - 140) < 2`))
  await undo()
  await until(columnOrder(seed.columns))

  const thirdColumn = handle('column', c3)
  await until(`${thirdColumn}?.getAttribute('aria-label') === 'Column 3 options'`)
  await evaluate(`${thirdColumn}.focus()`)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await until(`${columnOrder([c3, c1, c2, c4])}`)
  await until(`document.activeElement === ${thirdColumn} && ${thirdColumn}.getAttribute('aria-label') === 'Column 1 options'`)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(columnOrder(seed.columns))
  await until(`${thirdColumn}?.getAttribute('aria-label') === 'Column 3 options'`)
  await press(handle('row', r5))
  await press(`[...${menu}.querySelectorAll('button')].find(button => button.textContent.trim() === 'Move up')`)
  await until(`${rowOrder([r1, r2, r3, r5, r4])} && document.activeElement === ${table}`)
  await undo()
  await until(rowOrder(seed.rows))

  const host = `${root}.parentElement`
  const previousWidth = await evaluate(`${host}.style.width`)
  try {
    await evaluate(`${host}.style.width = '255px'; ${scroller}.scrollLeft = 0`)
    await until(`${scroller}.clientWidth === 255 && ${scroller}.scrollLeft === 0`)
    from = await begin('column', c1)
    to = { x: await evaluate(`${scroller}.getBoundingClientRect().right - 9`), y: from.y }
    await mouse('mouseMoved', to, 1)
    await until(`${scroller}.scrollLeft > 100 && ${drop}?.dataset.target === ${q(c4)} && ${drop}.dataset.side === 'after'`)
    await mouse('mouseReleased', to, 0)
    await until(columnOrder([c3, c4, c1, c2]))
    await undo()
    await until(columnOrder(seed.columns))
  } finally {
    await evaluate(`${host}.style.width = ${q(previousWidth)}`)
  }

  const current = await evaluate(saved)
  await evaluate(`window.topia.editSimpleTable(${q(seed.table)}, {type: 'resize', rows: 34, columns: 4, expectedVersion: ${current.version}})`)
  await until(`${table}.rows.length === 34`)
  const pageScroll = `${root}.closest('.topia-scroller')`
  from = await begin('row', r1)
  const previousScroll = await evaluate(`${pageScroll}.scrollTop`)
  to = { x: from.x, y: await evaluate(`Math.min(innerHeight - 4, ${pageScroll}.getBoundingClientRect().bottom - 10)`) }
  await mouse('mouseMoved', to, 1)
  await until(`${pageScroll}.scrollTop > ${previousScroll + 50} && Boolean(${drop})`)
  await mouse('mouseReleased', to, 0)
  await until(`${table}.rows[0].dataset.tableRow === ${q(r3)} && !${guide}`)
  await undo()
  await until(`${table}.rows[0].dataset.tableRow === ${q(r1)}`)
}
