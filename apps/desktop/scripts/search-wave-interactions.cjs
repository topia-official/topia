const assert = require('node:assert/strict')

module.exports = async function ({ evaluate, until, point, click, command, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const { id: parentId } = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId, parentTable: 'space', title: 'Search fixture' })
    const other = await api.createPage({ parentId, parentTable: 'space', title: 'Wave needle elsewhere' })
    const toggle = await api.createBlock({ parentId: page.id, type: 'toggle', title: 'Collapsed' })
    const nested = await api.createBlock({ parentId: toggle.id, type: 'text', title: 'Wave needle here 正式发布后先审核执行方案' })
    const table = await api.createSimpleTable({ parentId: toggle.id })
    const widened = await api.editSimpleTable(table.id, { type: 'resize', expectedVersion: table.version, rows: 3, columns: 8 })
    const lastColumn = widened.format.table_block_column_order[7]
    await api.updateBlockProperties(widened.content[1], { [lastColumn]: [['索引值域', [['b']]], ['核对表']] })
    const subpage = await api.createPage({ parentId: page.id, parentTable: 'block', title: 'Milestone Plan' })
    await api.createBlock({ parentId: other.id, type: 'text', title: 'Milestone planner' })
    await api.updateBlockFormat(toggle.id, {toggle_collapsed: true})
    for (let i = 0; i < 15; i++) {
      await api.createBlock({ parentId: page.id, type: 'text', title: 'Keyboard scroll fixture ' + i })
    }
    const trash = await api.createPage({ parentId: page.id, parentTable: 'block', title: 'Deleted namesake' })
    const trashChild = await api.createPage({ parentId: trash.id, parentTable: 'block', title: 'Trashed child' })
    await api.trashBlock(trashChild.id)
    await api.trashBlock(trash.id)
    return { page: page.id, subpage: subpage.id, nested: nested.id, toggle: toggle.id,
      table: table.id, tableRow: widened.content[1], lastColumn, trash: trash.id, trashChild: trashChild.id }
  })()`)
  const q = JSON.stringify
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const button = (scope, name) => '[...document.querySelectorAll(' + q(scope + ' button') + ')].find(el => el.textContent.includes(' + q(name) + '))'
  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  const options = 'dialog[open] [role=option]'
  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  // Global search remains available while the editing shortcut Cmd+K is scoped to links.
  const body = find('[data-block-id="' + seed.toggle + '"] .ln-pm-editor')
  await press(body)
  const mod = process.platform === 'darwin' ? 4 : 2
  await key('a', 'KeyA', 65, mod)
  await until('getSelection().toString() === "Collapsed"')
  await key('p', 'KeyP', 80, mod)
  await until('Boolean(document.querySelector("dialog[open] input"))')
  await escape()
  await until('!document.querySelector("dialog[open]")')
  await press(button('aside', 'Search or ask'))
  await until(find(options) + '?.textContent.includes("Search fixture")')
  const input = find('dialog[open] input')
  await click(await point(input))
  await command('Input.insertText', { text: 'Keyboard scroll fixture' })
  await until('document.querySelectorAll(' + q(options) + ').length === 15')
  for (let i = 0; i < 14; i++) await key('ArrowDown', 'ArrowDown', 40)
  await until(`(() => {
    const list = document.querySelector('dialog[open] [role=listbox]')
    const selected = list?.querySelector('[aria-selected=true]')
    return selected === list?.lastElementChild && list.scrollTop > 0 &&
      selected.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom + 1
  })()`)
  await evaluate(input + '.select()')
  await command('Input.insertText', { text: 'Wave needle' })
  await until('document.querySelectorAll(' + q(options) + ').length === 2')
  await until('Boolean(' + find(options + ' mark') + ')')
  await press(button('dialog[open]', '当前页下'))
  await until('document.querySelectorAll(' + q(options) + ').length === 1')
  await press(button('dialog[open]', '仅标题'))
  await until('!' + find(options))
  await press(button('dialog[open]', '仅标题'))
  await until('Boolean(' + find(options) + ')')
  await click(await point(input))
  await key('Enter', 'Enter', 13)
  const target = find('main [data-block-id="' + seed.nested + '"].ln-search-hit')
  await until('Boolean(' + target + ')')
  await until(`${target}.contains(document.activeElement) && document.activeElement.tabIndex === -1`)
  assert.equal(await evaluate('window.topia.getBlockSubtree(' + q(seed.toggle) + ').then(s => s.root.format.toggle_collapsed)'), true)
  const history = 'window.topia.getRecentTransactions(1).then(rows => rows[0].id)'
  const transaction = await evaluate(history)
  await press(find('[data-block-id="' + seed.toggle + '"] button[aria-expanded=true]'))
  await until('!' + find('main [data-block-id="' + seed.nested + '"]'))
  assert.equal(await evaluate(history), transaction, 'Closing a search reveal must not add an undo entry')

  const toggleButton = state => find('[data-block-id="' + seed.toggle + '"] [data-toggle-title] button[aria-expanded=' + q(String(state)) + ']')
  const savedCollapse = 'window.topia.getBlock(' + q(seed.toggle) + ').then(block => Boolean(block.format.toggle_collapsed))'
  await press(toggleButton(false))
  await until(`(${savedCollapse}).then(value => !value)`)
  await press(button('aside', 'Search or ask'))
  await command('Input.insertText', { text: '正式发布后先审核执行方案' })
  await until(`Boolean(${find(options)})`)
  await key('Enter', 'Enter', 13)
  await until(`Boolean(${target})`)
  await press(toggleButton(true))
  await until(savedCollapse)
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  assert.equal(await evaluate('Boolean(' + toggleButton(false) + ')'), true, 'Search must respect a saved manual collapse')

  await press(button('aside', 'Search or ask'))
  await command('Input.imeSetComposition', { text: '发布 方案', selectionStart: 5, selectionEnd: 5 })
  await until(`${input}.value === '发布 方案'`)
  assert.equal(await evaluate(`${input}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`), true)
  assert.equal(await evaluate(`${find('dialog[open] [role=listbox]')}.getAttribute('aria-busy')`), 'true')
  await command('Input.insertText', { text: '发布 方案' })
  await until(`document.querySelectorAll(${q(options)}).length === 1 && ${find(options)}.textContent.includes('正式发布后先审核执行方案')`)
  assert.deepEqual(await evaluate(`Array.from(${find(options)}.querySelectorAll('mark'), node => node.textContent)`), ['发布', '方案'])
  assert.equal(await evaluate(`document.getElementById(${input}.getAttribute('aria-activedescendant')) === ${find(options)}`), true)
  await evaluate(`${input}.select()`)
  await command('Input.insertText', { text: '"Milestone Plan"' })
  await until(`document.querySelectorAll(${q(options)}).length === 1 && ${find(options)}.textContent.includes('Milestone Plan')`)
  assert.ok(await evaluate(`${find(options)}.textContent.includes('Search fixture')`), 'Result must show its parent page')
  assert.equal(await evaluate(`${find(options + ' mark')}.textContent`), 'Milestone Plan')

  // Input stays responsive during the debounce. Enter must resolve the newly typed
  // query, even when the previous result was ready to open.
  await evaluate(`${input}.select()`)
  await command('Input.insertText', { text: '发布 方案' })
  await key('Enter', 'Enter', 13)
  await until(`!document.querySelector('dialog[open]') && Boolean(${target})`)
  await until(`${target}.contains(document.activeElement)`)
  assert.equal(await evaluate(`Boolean(${find(`[data-page-header="${seed.subpage}"]`)})`), false)
  await key('p', 'KeyP', 80, mod)
  await until(`document.activeElement === ${input}`)
  await escape()
  await until(`!document.querySelector('dialog[open]') && ${target.replace('.ln-search-hit', '')}.contains(document.activeElement)`)

  await press(find('[data-block-id="' + seed.toggle + '"] button[aria-expanded=true]'))
  const tableRow = `[data-table-row="${seed.tableRow}"]`
  await until(`!${find(tableRow)}`)
  await press(button('aside', 'Search or ask'))
  await command('Input.insertText', { text: '索引 值域' })
  await until(`document.querySelectorAll(${q(options)}).length === 1 && ${find(options)}.textContent.includes('索引值域核对表')`)
  await key('Enter', 'Enter', 13)
  const matchedCell = find(tableRow + ` [data-table-column="${seed.lastColumn}"] [data-simple-table-text]`)
  await until(`${find(tableRow)}?.classList.contains('ln-search-hit') && document.activeElement === ${matchedCell}`)
  const scroller = find(`[data-block-id="${seed.table}"] [data-table-scroll]`)
  assert.ok(await evaluate(`${scroller}.scrollLeft > 0`), 'The table scroller must reveal a hit in the last column')
  assert.equal(await evaluate(`window.topia.getBlockSubtree(${q(seed.toggle)}).then(s => s.root.format.toggle_collapsed)`), true)

  await press(button('aside', 'Trash'))
  await press(find('dialog[open] input[type=search]'))
  await command('Input.insertText', { text: 'Search fixture' })
  await until('document.querySelector("dialog[open]").textContent.includes("Deleted namesake")')
  await command('Input.insertText', { text: 'no match' })
  await until('document.querySelector("dialog[open]").textContent.includes("没有匹配的页面")')
  await press(button('dialog[open]', '清空回收站'))
  await escape()
  await until(`Boolean(${find('dialog[open]')}) && !(${button('dialog[open]', '永久删除全部')})`)
  assert.equal(await evaluate('window.topia.getTrashedPages().then(pages => pages.length)'), 2)
  await press(button('dialog[open]', '清空回收站'))
  await press(button('dialog[open]', '永久删除全部'))
  await until('document.querySelector("dialog[open]").textContent.includes("回收站为空")')
  for (const id of [seed.trash, seed.trashChild]) {
    assert.equal(await evaluate(`window.topia.getBlockSubtree(${q(id)})`), undefined)
  }
  assert.equal(await evaluate(`window.topia.getBlockSubtree(${q(seed.page)}).then(tree => tree.root.alive)`), true)
  await escape()
  await until('!document.querySelector("dialog[open]")')

  const recovery = await evaluate(`(async () => {
    const api = window.topia
    const folder = await api.createPage({ parentId: ${q(seed.page)}, parentTable: 'block', title: 'Restore folder' })
    const db = await api.createDatabase({ parentId: folder.id, parentTable: 'block', inline: true, name: 'Restore database' })
    const row = await api.createDatabaseRow(db.collection.id, {}, 'Restore record')
    await api.batchTrashBlocks([row.id, db.block.id, folder.id])
    return { folder: folder.id, database: db.block.id, collection: db.collection.id, row: row.id }
  })()`)
  await press(button('aside', 'Trash'))
  await until(`${find('dialog[open] h2')}?.textContent === 'Trash (3)' && ${find('dialog[open] input[type=search]')}?.value === ''`)
  await press(find('dialog[open] input[type=search]'))
  await command('Input.insertText', { text: 'Restore record' })
  await press(find('dialog[open] button[title="还原页面"]'))
  await until(`!document.querySelector("dialog[open]") && Boolean(${find('[data-page-header="' + recovery.row + '"]')})`)
  assert.equal(await evaluate(`window.topia.getBlock(${q(recovery.database)}).then(db => db.alive && db.parent_id === ${q(recovery.folder)})`), true)
  assert.deepEqual(await evaluate(`window.topia.getDatabaseBundle(${q(recovery.collection)}).then(bundle => bundle.rows.map(row => row.id))`), [recovery.row])
}
