const assert = require('node:assert/strict')

module.exports = async function simpleTableDimensions({ command, evaluate, until, point, click, move, key, escape }) {
  const seed = await evaluate(String.raw`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '简单表格拖拽行列' })
    const table = await api.createSimpleTable({ parentId: page.id })
    await api.updateBlockProperties(table.content[0], { col_1: [['保留标题']] })
    await api.updateBlockProperties(table.content[2], { col_3: [['被裁掉的正文\n换行后的第二行']] })
    await api.editSimpleTable(table.id, { type: 'merge', range: { rowIds: table.content.slice(0, 2), columnIds: ['col_1', 'col_2'] } })
    return { page: page.id, table: table.id, last: table.content[2] }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const sidebar = el(`[data-sidebar-page-id="${seed.page}"]`)
  const scope = `[data-block-id="${seed.table}"] [data-simple-table]`
  const root = el(scope)
  const table = el(`${scope} table`)
  const resize = el(`${scope} [data-table-resize-corner]`)
  const guide = el(`${scope} [data-table-resize-preview]`)
  const scroller = el(`${scope} [data-table-scroll]`)
  const saved = `window.topia.getBlockSubtree(${q(seed.page)}).then(s => s.blocks[${q(seed.table)}])`
  const latest = 'window.topia.getRecentTransactions(1).then(list => list[0]?.id)'
  const shape = (rows, cols) => `${table}.rows.length === ${rows} && ${table}.querySelectorAll('col').length === ${cols}`
  const preview = (rows, cols) => `${guide}?.dataset.rows === '${rows}' && ${guide}.dataset.columns === '${cols}'`
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  const mouse = (type, p, buttons) => command('Input.dispatchMouseEvent', {
    type, ...p, buttons, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1
  })

  await press(sidebar)
  await until(`Boolean(${resize}) && ${shape(3, 3)}`)
  const start = await point(resize)
  await move(start)
  await until(`Number(getComputedStyle(${resize}).opacity) === 1 && getComputedStyle(${resize}).cursor === 'nwse-resize'`)
  assert.equal(await evaluate(`document.elementFromPoint(${start.x}, ${start.y})?.closest('[data-table-resize-corner]') === ${resize}`), true)
  const initial = await evaluate(saved)
  const initialTxn = await evaluate(latest)
  const target = { x: start.x + 105, y: start.y + 33 }
  await mouse('mousePressed', start, 1)
  await mouse('mouseMoved', target, 1)
  await until(preview(4, 4))
  assert.ok(await evaluate(shape(3, 3)))
  assert.equal(await evaluate(latest), initialTxn)
  await escape()
  await mouse('mouseReleased', target, 0)
  await until(`!${guide} && ${shape(3, 3)}`)
  assert.deepEqual(await evaluate(saved), initial)

  const retry = await point(resize)
  const retryTarget = { x: retry.x + 105, y: retry.y + 33 }
  await mouse('mousePressed', retry, 1)
  await mouse('mouseMoved', retryTarget, 1)
  await until(preview(4, 4))
  await mouse('mouseReleased', retryTarget, 0)
  await until(`!${guide} && ${shape(4, 4)}`)
  const expanded = await evaluate(saved)
  assert.deepEqual(expanded.content.slice(0, 3), initial.content)
  assert.deepEqual(expanded.format.table_block_cell_merges, initial.format.table_block_cell_merges)
  await key('z', 'KeyZ', 90, mod)
  await until(shape(3, 3))
  await key('z', 'KeyZ', 90, mod | 8)
  await until(shape(4, 4))

  const growPoint = await point(resize)
  const cutoff = await evaluate(`(() => {
    const table = ${table}
    const rect = table.getBoundingClientRect()
    return { dx: table.querySelector('col').getBoundingClientRect().right - rect.right,
      dy: table.rows[0].getBoundingClientRect().bottom - rect.bottom }
  })()`)
  const truncate = { x: growPoint.x + cutoff.dx, y: growPoint.y + cutoff.dy }
  const atGrip = `document.elementFromPoint(${growPoint.x}, ${growPoint.y})`
  assert.equal(await evaluate(`${atGrip}?.closest('[data-table-resize-corner]') === ${resize}`), true,
    'The horizontal scrollbar must leave the center of the corner handle reachable')
  await mouse('mousePressed', growPoint, 1)
  assert.ok(await evaluate(`document.activeElement === ${resize}`), 'Starting a new drag must focus the corner')
  await mouse('mouseMoved', truncate, 1)
  await until(preview(1, 1))
  assert.ok(await evaluate(shape(4, 4)))
  await mouse('mouseReleased', truncate, 0)
  await until(shape(1, 1))
  assert.deepEqual((await evaluate(saved)).format.table_block_cell_merges, [])
  await key('z', 'KeyZ', 90, mod)
  await until(shape(4, 4))
  await until(`${el(`${scope} [data-table-row="${seed.last}"] [data-table-column="col_3"] [data-simple-table-text]`)}?.textContent.includes('换行后的第二行')`)
  assert.deepEqual((await evaluate(saved)).format.table_block_cell_merges, expanded.format.table_block_cell_merges)

  await evaluate(`${resize}.focus()`)
  await key('ArrowUp', 'ArrowUp', 38)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await until(preview(3, 3))
  await escape()
  await until(`!${guide} && ${shape(4, 4)}`)
  await key('ArrowUp', 'ArrowUp', 38)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await key('Enter', 'Enter', 13)
  await until(shape(3, 3))

  const host = `${root}.parentElement`
  const previousWidth = await evaluate(`${host}.style.width`)
  try {
    await evaluate(`${host}.style.width = '310px'`)
    await until(`${scroller}.clientWidth === 310`)
    const narrow = await point(resize)
    const previousScroll = await evaluate(`${scroller}.scrollLeft`)
    const atEdge = { x: narrow.x + 5, y: narrow.y }
    await mouse('mousePressed', narrow, 1)
    await mouse('mouseMoved', atEdge, 1)
    await until(`${scroller}.scrollLeft > ${previousScroll + 35} && Number(${guide}?.dataset.columns) > 3`)
    await mouse('mouseReleased', atEdge, 0)
    await until(`!${guide} && ${table}.rows.length === 3 && ${table}.querySelectorAll('col').length > 3 && ${scroller}.scrollLeft > ${previousScroll}`)
    await key('z', 'KeyZ', 90, mod)
    await until(shape(3, 3))
  } finally {
    await evaluate(`${host}.style.width = ${q(previousWidth)}`)
  }

  const menu = el(`${scope} summary[aria-label="Table options"]`)
  const fit = `[...${root}.querySelectorAll('details button')].find(button => button.textContent === 'Fit to page width')`
  const firstWidth = `${table}.querySelector('col').getBoundingClientRect().width`
  await press(menu)
  await press(fit)
  await until(`${saved}.then(b => b.format.table_block_fit_to_page === true && ${firstWidth} > 160)`)
  const fitted = await evaluate(firstWidth)
  await evaluate(`${resize}.focus()`)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(preview(3, 4))
  await key('Enter', 'Enter', 13)
  await until(`${shape(3, 4)} && Math.abs(${firstWidth} - ${fitted}) < 2`)
  assert.equal((await evaluate(saved)).format.table_block_fit_to_page, false)
  await key('z', 'KeyZ', 90, mod)
  await until(shape(3, 3))

  await evaluate(`window.topia.updateBlockFormat(${q(seed.page)}, { page_locked: true })`)
  await until(`!${resize} && ${shape(3, 3)}`)
}
