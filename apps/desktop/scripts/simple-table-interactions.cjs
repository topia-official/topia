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
  await command('Input.insertText', { text: '/' })
  const slashTable = find(page + ' [data-command="table"]')
  await until(`Boolean(${slashTable}) && ${slashTable}.getBoundingClientRect().bottom <=
    ${slashTable}.closest('.topia-scroller').getBoundingClientRect().bottom`)
  await command('Input.insertText', { text: 'table' })
  await until('Boolean(' + find(page + ' [data-command="table"]') + ')')
  assert.equal(await evaluate(find(page + ' [data-command="inline_db_table"]') + '.textContent.includes("Table view")'), true)
  assert.equal(await evaluate('Boolean(' + find(page + ' [data-command="table_of_contents"]') + ')'), true)
  await command('Input.insertText', { text: ' of contents' })
  await until(`Boolean(${find(page + ' [data-command="table_of_contents"]')}) && !${slashTable}`)
  for (const character of ' of contents') await key('Backspace', 'Backspace', 8)
  await until('Boolean(' + slashTable + ')')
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
  for (const text of ['*', '*', '存储验证', '*', '*']) await command('Input.insertText', { text })
  await until(find(table + ' tr:nth-child(2) [data-simple-table-text] strong') + '?.textContent === "存储验证"')

  const graph = 'window.topia.getBlockSubtree(' + JSON.stringify(pageId) + ').then(s => {' +
    'const t = s.root.content.map(id => s.blocks[id]).find(b => b?.type === "table" && b.alive);' +
    'const columns = t.format.table_block_column_order; const rows = t.content.map(id => s.blocks[id]).filter(r => r?.alive);' +
    'return {columns, rows: rows.map(r => columns.map(k => (r.properties[k] || []).map(v => v[0]).join(""))),' +
    'bold: rows[1]?.properties[columns[0]]?.[0]?.[1]?.some(([mark]) => mark === "b"),' +
    'valid: rows.every(r => r.type === "table_row" && r.parent_id === t.id), format: t.format} })'
  await until(graph + '.then(t => t.valid && t.bold && t.rows[1][0] === "存储验证")')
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

  const latex = '1^\\circ'
  const source = '$' + latex + '$ / 1%'
  const row = await evaluate(`(async () => {
    const api = window.topia
    const graph = await api.getBlockSubtree(${JSON.stringify(pageId)})
    const table = graph.root.content.map(id => graph.blocks[id]).find(block => block.type === 'table')
    const [angle, code] = table.format.table_block_column_order
    const row = table.content[2]
    await api.updateBlockProperties(row, { [angle]: [[${JSON.stringify(source)}]], [code]: [['$m^2$', [['c']]]] })
    return { id: row, column: angle }
  })()`)
  const angle = find(cell(3, 1))
  const angleMath = cell(3, 1) + ' .ln-inline-equation'
  await until(`${angle}.querySelector('.katex annotation')?.textContent === ${JSON.stringify(latex)}`)
  assert.equal(await evaluate(`${angle}.isContentEditable`), false, 'An existing formula renders before the cell editor mounts')
  assert.equal(await evaluate(`${angle}.lastChild.textContent`), ' / 1%')
  await until(`${find(cell(3, 2) + ' code')}?.textContent === '$m^2$'`)

  await press(angleMath)
  await focus(3, 1)
  await until(`!${angle}.querySelector('.ln-inline-equation') && ${angle}.textContent.includes(${JSON.stringify(source)})`)
  await key('End', 'End', 35)
  await command('Input.insertText', { text: ' 可继续输入' })
  await until(`window.topia.getBlock(${JSON.stringify(row.id)}).then(saved =>
    saved.properties[${JSON.stringify(row.column)}].map(([text]) => text).join('') === ${JSON.stringify(source + ' 可继续输入')})`)
  await until(`${angle}.querySelector('.katex annotation')?.textContent === ${JSON.stringify(latex)}`)

  async function paste(flavors) {
    await press(page + ' [class*="min-h-[180px]"]')
    await until(`document.activeElement.matches(${JSON.stringify(page + ' .ln-pm-editor')})`)
    assert.equal(await evaluate(`(() => {
      const clipboardData = new DataTransfer()
      for (const [type, value] of Object.entries(${JSON.stringify(flavors)})) clipboardData.setData(type, value)
      const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData })
      document.activeElement.dispatchEvent(event)
      return event.defaultPrevented
    })()`), true)
  }
  const pastedTable = index => `window.topia.getBlockSubtree(${JSON.stringify(pageId)}).then(s => {
    const t = s.root.content.map(id => s.blocks[id]).filter(b => b?.type === 'table' && b.alive)[${index}]
    if (!t) return null
    const columns = t.format.table_block_column_order
    return {id: t.id, header: t.format.table_block_header_row, rows: t.content.map(id => columns.map(c => s.blocks[id].properties[c] ?? []))}
  })`
  await paste({
    'text/html': '<p>适用场景</p><table><thead><tr><th>场景</th><th>核心目标</th></tr></thead>' +
      '<tbody><tr><td>学术汇报</td><td><strong>证明研究问题</strong>、方法和贡献</td></tr>' +
      '<tr><td>教学课件</td><td></td></tr></tbody></table><p>表后正文</p>',
    'text/plain': '适用场景\n场景\t核心目标\n学术汇报\t证明研究问题、方法和贡献\n教学课件\t\n表后正文'
  })
  await until(pastedTable(1) + '.then(Boolean)')
  const pasted = await evaluate(pastedTable(1))
  assert.deepEqual(pasted.rows, [
    [[['场景']], [['核心目标']]],
    [[['学术汇报']], [['证明研究问题', [['b']]], ['、方法和贡献']]],
    [[['教学课件']], []]
  ])
  assert.equal(pasted.header, true)
  const grid = `[data-block-id="${pasted.id}"] [data-simple-table]`
  await until(find(grid + ' th[scope="col"]') + '?.textContent === "场景"')
  await until(find(grid + ' td strong') + '?.textContent === "证明研究问题"')
  assert.equal(await evaluate(find(page) + '.textContent.includes("表后正文")'), true)

  await paste({ 'text/plain': '| 场景 | 核心目标 |\n| --- | --- |\n| 小组会议 | **同步进展** |' })
  await until(pastedTable(2) + '.then(Boolean)')
  assert.deepEqual((await evaluate(pastedTable(2))).rows[1], [[['小组会议']], [['同步进展', [['b']]]]])
}
