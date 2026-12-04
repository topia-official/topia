const assert = require('node:assert/strict')

module.exports = async function tableStickyHeaderInteractions({ command, evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '表头随页面滚动回归' })
    const schema = {
      title: { id: 'title', name: '项目', type: 'title' },
      owner: { id: 'owner', name: '负责人', type: 'text' }
    }
    for (let i = 1; i <= 7; i++) schema['field' + i] = { id: 'field' + i, name: '字段 ' + i, type: 'text' }
    const first = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '滚动宽表', schema })
    await api.updateDatabaseView(first.view.id, { format: { ...first.view.format, properties: Object.keys(schema).map(property => ({
      property, visible: true, width: property === 'title' ? 170 : 118
    })) } })
    await api.setTableFrozenColumn(first.view.id, 'owner')
    const list = await api.createDatabaseView(first.collection.id, first.block.id, '筛选后列表', 'list')
    await api.updateDatabaseView(list.id, { query: { filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: '不存在' }] } } })
    for (let i = 0; i < 34; i++) await api.createDatabaseRow(first.collection.id, { owner: '成员 ' + i }, '项目 ' + i)
    await api.createBlock({ parentId: page.id, type: 'text', title: '此处开始是另一张表' })
    const second = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '下一张表' })
    for (let i = 0; i < 27; i++) await api.createDatabaseRow(second.collection.id, {}, '后续 ' + i)
    return { page: page.id, block: first.block.id, list: list.id, firstView: first.view.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const pane = find('[data-page-find-scope="page"]')
  const table = find('table[aria-label="滚动宽表"]')
  const nextTable = find('table[aria-label="下一张表"]')
  const section = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const toolbar = section + '.querySelector("[data-database-toolbar]")'
  const head = table + '.tHead'
  const scroller = table + '.parentElement'
  const rect = expr => '(' + expr + ').getBoundingClientRect()'
  const near = (a, b) => 'Math.abs(' + a + ' - ' + b + ') < 2'
  const column = id => head + '.querySelector(' + q('[data-column-id="' + id + '"]') + ')'
  const cell = (row, index) => table + '.tBodies[0].rows[' + row + '].cells[' + index + ']'
  const center = expr => evaluate(`(() => { const r = ${rect(expr)}; return {x:r.left+r.width/2,y:r.top+r.height/2} })()`)
  const tab = id => section + '.querySelector(' + q('[data-view-tab="' + id + '"]') + ')'

  await click(await point(find('[data-sidebar-page-id="' + seed.page + '"]')))
  await until(table + '?.tBodies[0].rows.length === 34 && Boolean(' + nextTable + ')')
  await evaluate(pane + '.scrollTop = 610')
  // Both the toolbar and the original table header should be reachable deep into the page.
  await until(rect(head) + '.top >= ' + rect(pane) + '.top')
  await until(near(rect(toolbar) + '.top', rect(pane) + '.top') + ' && ' + near(rect(head) + '.top', rect(toolbar) + '.bottom'))
  const firstVisibleRow = await evaluate('Array.from(' + table + '.tBodies[0].rows).findIndex(row => row.getBoundingClientRect().top >= ' + rect(head) + '.bottom)')
  assert.ok(firstVisibleRow > 6)
  const initialTitle = await evaluate(rect(column('title')) + '.left')
  const initialFar = await evaluate(rect(column('field7')) + '.left')
  await evaluate(scroller + '.scrollLeft = 430')
  await until(scroller + '.scrollLeft > 350')
  assert.ok(Math.abs(await evaluate(rect(column('title')) + '.left') - initialTitle) < 2)
  assert.ok(await evaluate(rect(column('field7')) + '.left') < initialFar - 350)
  assert.ok(await evaluate(near(rect(column('owner')) + '.left', rect(cell(firstVisibleRow, 1)) + '.left')))

  const trigger = column('owner') + '.querySelector("button[data-layer-trigger]")'
  const menu = column('owner') + '.querySelector(\'[data-db-popup="column"]:popover-open\')'
  await click(await center(trigger))
  await until('Boolean(' + menu + ')')
  assert.ok(await evaluate(near(rect(menu) + '.top', rect(trigger) + '.bottom')))
  await evaluate(pane + '.scrollTop += 170')
  await until(near(rect(head) + '.top', rect(toolbar) + '.bottom') + ' && ' + near(rect(menu) + '.top', rect(trigger) + '.bottom'))
  await escape()
  await until('!' + menu)

  const resize = column('owner') + '.querySelector(\'[role="separator"]\')'
  const beforeWidth = await evaluate(column('owner') + '.offsetWidth')
  const startResize = await center(resize)
  await drag(startResize, { x: startResize.x + 32, y: startResize.y })
  await until(column('owner') + '.offsetWidth === ' + (beforeWidth + 32))
  assert.ok(await evaluate(near(rect(head) + '.top', rect(toolbar) + '.bottom')))

  const nextVisible = await evaluate('Array.from(' + table + '.tBodies[0].rows).findIndex(row => row.getBoundingClientRect().top >= ' + rect(head) + '.bottom)')
  await click(await center(cell(nextVisible, 1)))
  await key('ArrowUp', 'ArrowUp', 38)
  await until(cell(nextVisible - 1, 1) + '.contains(document.activeElement) && ' + rect(cell(nextVisible - 1, 1)) + '.top >= ' + rect(head) + '.bottom - 1')
  assert.ok(await evaluate(scroller + '.scrollLeft > 350'))

  // The header must begin releasing as the body ends, before footer controls scroll underneath it.
  const addButton = table + '.tFoot.querySelector("button[data-add-table-row] span")'
  await evaluate(pane + '.scrollTop += ' + rect(table + '.tFoot') + '.top - ' + rect(toolbar) + '.bottom - 8')
  await until(rect(head) + '.bottom <= ' + rect(table + '.tFoot') + '.top + 1')
  const addPoint = await center(addButton)
  assert.ok(await evaluate(addButton + '.parentElement.contains(document.elementFromPoint(' + addPoint.x + ',' + addPoint.y + '))'))

  // Reaching the following database releases the first header and pins the second one.
  await evaluate(pane + '.scrollTop += ' + rect(nextTable) + '.top - ' + rect(pane) + '.top + 300')
  const nextHeader = nextTable + '.tHead'
  await until(rect(section) + '.bottom < ' + rect(pane) + '.top && ' + rect(head) + '.bottom < ' + rect(pane) + '.top')
  await until(rect(nextHeader) + '.top >= ' + rect(pane) + '.top && ' + rect(nextHeader) + '.top < ' + rect(pane) + '.top + 80')

  await evaluate(pane + '.scrollTop = 610')
  await until(near(rect(toolbar) + '.top', rect(pane) + '.top'))
  const search = toolbar + '.querySelector(\'button[title="搜索数据库"]\')'
  const searchInput = toolbar + '.querySelector(\'input[aria-label="Search database"]\')'
  await click(await center(search))
  await until('document.activeElement === ' + searchInput)
  await command('Input.insertText', { text: '项目 0' })
  await until(table + '.tBodies[0].rows.length === 1')
  await until(rect(toolbar) + '.top >= ' + rect(pane) + '.top - 1 && ' + rect(toolbar) + '.bottom <= ' + rect(pane) + '.bottom')
  await escape()
  await until(table + '.tBodies[0].rows.length === 34')

  // Switching to a short view while pinned keeps this database in view.
  await evaluate(pane + '.scrollTop = 610')
  await until(near(rect(toolbar) + '.top', rect(pane) + '.top'))
  await click(await center(tab(seed.list)))
  await until(tab(seed.list) + '.ariaSelected === "true" && !' + table)
  await until(rect(toolbar) + '.top >= ' + rect(pane) + '.top - 1 && ' + rect(toolbar) + '.bottom <= ' + rect(pane) + '.bottom')

  await click(await center(tab(seed.firstView)))
  await until('Boolean(' + table + ')')
  const open = toolbar + '.querySelector(\'button[aria-label="Open as full page"]\')'
  await click(await center(open))
  await until('Boolean(' + find('[data-page-header="' + seed.block + '"]') + ') && Boolean(' + table + ')')
  await evaluate(pane + '.scrollTop = 600')
  const fullToolbar = table + '.closest("[data-database-view]").querySelector("[data-database-toolbar]")'
  await until(near(rect(fullToolbar) + '.top', rect(pane) + '.top') + ' && ' + near(rect(head) + '.top', rect(fullToolbar) + '.bottom'))
}
