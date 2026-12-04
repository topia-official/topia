const assert = require('node:assert/strict')

module.exports = async function simpleTableInteractions({ command, evaluate, until, point, click, key }) {
  const pageId = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    return (await api.createPage({ parentId: space.id, parentTable: 'space', title: '简单表格回归' })).id
  })()`)
  const page = '[data-editor-page-id="' + pageId + '"]'
  const table = page + ' [data-simple-table]'
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  async function press(selector) {
    const element = find(selector)
    await until('Boolean(' + element + ')')
    await click(await point(element))
  }
  const cell = (r, c) => table + ' [data-simple-table-text][aria-label="Row ' + r + ', column ' + c + '"]'
  const focus = (r, c) => until('document.activeElement === ' + find(cell(r, c)))
  const options = table + ' summary'
  await press('[data-sidebar-page-id="' + pageId + '"]')
  await press(page + ' [class*="min-h-[180px]"]')
  // Clicking a blank page creates its first editor through IPC. Send input once
  // the visible paragraph owns the caret.
  await until('document.activeElement === ' + find(page + ' .ln-pm-editor') + ' && getSelection().isCollapsed')
  await command('Input.insertText', { text: '/table' })
  await until('Boolean(' + find(page + ' [data-command="table"]') + ')')
  assert.equal(await evaluate(find(page + ' [data-command="inline_db_table"]') + '.textContent.includes("Table view")'), true)
  await key('Enter', 'Enter', 13)
  await focus(1, 1)
  await command('Input.imeSetComposition', { text: '列名', selectionStart: 2, selectionEnd: 2 })
  await command('Input.insertText', { text: '列名' })
  await key('Tab', 'Tab', 9)
  await focus(1, 2)
  await command('Input.insertText', { text: '数量' })
  await key('Enter', 'Enter', 13)
  await focus(2, 2)
  await key('Tab', 'Tab', 9, 8)
  await focus(2, 1)
  await command('Input.insertText', { text: '存储验证' })

  const graph = 'window.topia.getBlockSubtree(' + JSON.stringify(pageId) + ').then(s => {' +
    'const t = s.root.content.map(id => s.blocks[id]).find(b => b?.type === "table" && b.alive);' +
    'const columns = t.format.table_block_column_order; const rows = t.content.map(id => s.blocks[id]).filter(r => r?.alive);' +
    'return {columns, rows: rows.map(r => columns.map(k => (r.properties[k] || []).map(v => v[0]).join(""))),' +
    'valid: rows.every(r => r.type === "table_row" && r.parent_id === t.id), format: t.format} })'
  await until(graph + '.then(t => t.valid && t.rows[1][0] === "存储验证")')
  assert.deepEqual((await evaluate(graph)).rows[0], ['列名', '数量', ''])
  await press(table + ' [aria-label="Add column"]')
  await focus(2, 4)
  await press(table + ' [aria-label="Add row"]')
  await focus(4, 4)

  async function choose(label) {
    await press(options)
    const item = 'Array.from(' + find(table) + '.querySelectorAll("details button")).find(b => b.textContent.startsWith(' + JSON.stringify(label) + '))'
    await click(await point(item))
  }
  await choose('Header row')
  await until('Boolean(' + find(table + ' th[scope="col"]') + ')')
  await choose('Header column')
  await until('Boolean(' + find(table + ' th[scope="row"]') + ')')
  await choose('Delete row')
  await focus(3, 4)
  await choose('Delete column')
  await focus(3, 3)
  const saved = await evaluate(graph)
  assert.equal(saved.rows.length, 3)
  assert.equal(saved.columns.length, 3)
  assert.equal(saved.rows[1][0], '存储验证')
  assert.equal(saved.format.table_block_header_row && saved.format.table_block_header_column, true)
}
