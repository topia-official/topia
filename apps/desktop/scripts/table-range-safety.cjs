const assert = require('node:assert/strict')

module.exports = async function tableRangeSafety({ evaluate, until, point, click, key }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Range safety' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: 'Range safety',
      schema: { title: {id:'title',name:'Name',type:'title'}, note: {id:'note',name:'Note',type:'text'},
        extra: {id:'extra',name:'Extra',type:'text'} } })
    const ids = []
    for (const title of ['A','B','C','D']) {
      ids.push((await api.createDatabaseRow(db.collection.id, {note:'note '+title, extra:'extra '+title}, title)).id)
    }
    await api.updateBlockProperties(ids[0], {title:[['A',[['b']]]]})
    await api.createDatabaseView(db.collection.id, db.block.id, 'Second table', 'table')
    return { page: page.id, block: db.block.id, db: db.collection.id, view: db.view.id, ids }
  })()`)
  const q = JSON.stringify
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const section = '[data-block-id="' + fixture.block + '"] '
  const grid = find(section + 'table[role=grid]')
  const cell = (row, col) => find(section + '[role=gridcell][data-row-id="' + fixture.ids[row] + '"][data-property-id="' + col + '"]')
  const clickEl = async expr => { await until('Boolean(' + expr + ')'); await click(await point(expr, 'left')) }
  const selected = '[...' + grid + '.querySelectorAll(\'[role=gridcell][aria-selected="true"]\')].map(td => [' +
    q(fixture.ids) + '.indexOf(td.dataset.rowId),td.dataset.propertyId])'
  const expectCells = cells => until('JSON.stringify(' + selected + ') === ' + q(q(cells)))
  const patch = update => evaluate('window.topia.updateDatabaseView(' + q(fixture.view) + ',' + q(update) + ')')
  function visibility(hidden) {
    return patch({format: {properties: ['title','note','extra'].map(property => ({ property, visible: !hidden.includes(property) }))}})
  }
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.db) + ')'
  const saved = bundle + '.then(b => ' + q(fixture.ids) + '.map(id => { const p = b.rows.find(row => row.id === id).properties; return [p.title[0]?.[0],p.note,p.extra] }))'
  function clipboard(type, target, value) {
    return evaluate(`(() => {const d = new DataTransfer();
      if (${q(type)} === 'paste') d.setData('text/plain',${q(value || '')});
      ${target}.dispatchEvent(new ClipboardEvent(${q(type)}, {bubbles:true,cancelable:true,clipboardData:d}));
      return d.getData('text/plain')})()`)
  }
  const press = (name, vk, shift = false) => key(name, name, vk, shift ? 8 : 0)
  const sorted = [{property:'title',direction:'descending'}]
  await clickEl(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  // Reverse selection still fills from the visible top row / left column.
  const mod = process.platform === 'darwin' ? 4 : 2
  const recent = 'window.topia.getRecentTransactions(2)'
  const latest = recent + '.then(t => t[0].id)'
  const rowProperties = bundle + '.then(b => ' + q(fixture.ids) + '.map(id => b.rows.find(r => r.id === id).properties))'
  const originalProperties = await evaluate(rowProperties)
  await clickEl(cell(1,'note'))
  await press('ArrowUp',38,true)
  await press('ArrowLeft',37,true)
  await expectCells([[0,'title'],[0,'note'],[1,'title'],[1,'note']])
  const beforeFill = await evaluate(latest)
  await key('d','KeyD',68,mod)
  await until(rowProperties + '.then(p => p[1].note === p[0].note && JSON.stringify(p[1].title) === JSON.stringify(p[0].title))')
  assert.equal(await evaluate(recent+'.then(t => t[1].id)'),beforeFill)
  assert.deepEqual((await evaluate(rowProperties))[1].title,[['A',[['b']]]])
  await key('z','KeyZ',90,mod)
  await until(rowProperties + '.then(p => JSON.stringify(p) === ' + q(q(originalProperties)) + ')')
  await clickEl(cell(1,'extra'))
  await press('ArrowUp',38,true)
  await press('ArrowLeft',37,true)
  await expectCells([[0,'note'],[0,'extra'],[1,'note'],[1,'extra']])
  const beforeRight = await evaluate(latest)
  await key('r','KeyR',82,mod)
  await until(rowProperties + '.then(p => p[0].extra === "note A" && p[1].extra === "note B" && p[2].extra === "extra C")')
  assert.equal(await evaluate(recent+'.then(t => t[1].id)'),beforeRight)
  await key('z','KeyZ',90,mod)
  await until(rowProperties + '.then(p => JSON.stringify(p) === ' + q(q(originalProperties)) + ')')
  console.log('PASS: fill down and right preserve formatted titles, visible range, and one-step Undo')
  await clickEl(cell(1,'note'))
  await press('ArrowDown',40,true)
  await press('ArrowRight',39,true)
  await expectCells([[1,'note'],[1,'extra'],[2,'note'],[2,'extra']])
  await patch({query:{sorts:sorted}})
  await expectCells([[2,'note'],[2,'extra'],[1,'note'],[1,'extra']])
  assert.equal(await clipboard('copy',cell(2,'extra')), 'note C\textra C\nnote B\textra B')

  // Lose the anchor, then extend the surviving endpoint using the keyboard.
  await patch({query:{sorts:sorted,filter:{operator:'and',filters:[{property:'title',operator:'is_not',value:'B'}]}}})
  await expectCells([[2,'extra']])
  await evaluate(cell(2,'extra')+'.focus()')
  await press('ArrowLeft',37,true)
  await expectCells([[2,'note'],[2,'extra']])
  await visibility(['extra'])
  await expectCells([[2,'note']])
  await press('Delete',46)
  const original = ['A','B','C','D'].map(title => [title,'note '+title,'extra '+title])
  const cleared = original.map(row => [...row])
  cleared[2][1] = null
  await until(saved + '.then(rows => JSON.stringify(rows) === ' + q(q(cleared)) + ')')
  await visibility(['note','extra'])
  await expectCells([])
  // Dispatch directly to the first cell without selecting it, simulating a
  // queued grid command. Neither the native clipboard nor SQLite may receive it.
  const first = cell(3,'title')
  assert.equal(await clipboard('copy',first), '')
  await clipboard('paste',first,'UNINTENDED')
  for (const name of ['Delete','Backspace']) {
    await evaluate(first + '.dispatchEvent(new KeyboardEvent("keydown",{key:' + q(name) + ',bubbles:true,cancelable:true}))')
  }
  await visibility([])
  await patch({query:{}})
  await until('Boolean('+cell(1,'note')+')')
  await expectCells([])
  assert.deepEqual(await evaluate(saved),cleared)

  // With no range, the tabbable entry is an entry point, not a selected cell.
  await evaluate(cell(0,'title')+'.focus()')
  await expectCells([[0,'title']])
  await press('ArrowRight',39,true)
  await expectCells([[0,'title'],[0,'note']])
  await clickEl(cell(2,'note'))
  await press('ArrowRight',39,true)
  await evaluate('window.topia.deleteDatabaseProperty('+q(fixture.db)+',"extra")')
  await expectCells([[2,'note']])
  await clipboard('paste',cell(2,'note'),'reviewed')
  await until(saved + '.then(rows => rows[2][1] === "reviewed")')
  assert.deepEqual((await evaluate(saved)).map(row => row[0]),['A','B','C','D'])

  await patch({query:{filter:{operator:'and',filters:[{property:'title',operator:'is',value:'missing'}]}}})
  await until(grid+'.tBodies[0].rows.length === 0')
  await patch({query:{}})
  await until(grid+'.tBodies[0].rows.length === 4')
  await expectCells([])

  // A freshly created row has a one-shot request to focus its title. Bringing
  // it back through a filter must not replay that request over a live selection.
  await clickEl(find(section+'[data-add-table-row]'))
  await until(grid+'.tBodies[0].rows.length === 5 && document.activeElement.closest("td")?.dataset.editing === "true"')
  await clickEl(cell(0,'note'))
  await patch({query:{filter:{operator:'and',filters:[{property:'title',operator:'is',value:'A'}]}}})
  await until(grid+'.tBodies[0].rows.length === 1')
  await patch({query:{}})
  await until(grid+'.tBodies[0].rows.length === 5')
  await expectCells([[0,'note']])

  await clickEl(find(section+'[role=tab][title="Second table"]'))
  await expectCells([])
  await clickEl(find(section+'[role=tab][title="Table"]'))
  await expectCells([])
  console.log('PASS: range endpoints after sort, filter, visibility, deletion and view switch')
}
