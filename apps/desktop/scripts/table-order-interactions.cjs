const assert = require('node:assert/strict')

module.exports = async function tableOrder({ command, escape, evaluate, until, point, move, click, drag, key }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentId:space.id,parentTable:'space',title:'表格行顺序'})
    const db = await api.createDatabase({ parentId: page.id, parentTable:'block', inline:true, name:'待办事项' })
    for (const title of ['项目·确认需求', '绘制草图', '项目·复查细节', '记录反馈']) await api.createDatabaseRow(db.collection.id, {}, title)
    await api.createDatabaseView(db.collection.id, db.block.id, '独立视图', 'table')
    return {page:page.id, block:db.block.id, collection:db.collection.id, view:db.view.id}
  })()`)
  const q = JSON.stringify
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  async function press(expr) { await until('Boolean('+expr+')'); await click(await point(expr)) }
  await press(find('[data-sidebar-page-id="'+fixture.page+'"]'))
  const grid = find('[data-block-id="'+fixture.block+'"] table[role=grid]')
  await until(grid+'?.tBodies[0].rows.length === 4')
  const order = '[...'+grid+'.tBodies[0].rows].map(r=>r.dataset.tableRowId)'
  const [a,b,c,d] = await evaluate(order)
  const expectOrder = ids => until('JSON.stringify('+order+') === '+q(q(ids)))
  const row = id => find('[data-table-row-id="'+id+'"]')
  const grip = id => row(id)+'.querySelector("[draggable=true]")'
  async function drop(id, target, fraction) {
    await move(await point(row(id)+'.cells[0]'))
    const from = await point(grip(id))
    assert.ok(await evaluate(grip(id)+'.contains(document.elementFromPoint('+from.x+','+from.y+'))'))
    const to = await evaluate('(() => {const r='+row(target)+'.cells[0].getBoundingClientRect(); return {x:r.left+20, y:r.top+r.height*'+fraction+'} })()')
    await drag(from, to)
  }
  await drop(a,c,0.8)
  await expectOrder([b,c,a,d])
  const load = 'window.topia.getDatabaseBundle('+q(fixture.collection)+')'
  assert.deepEqual(await evaluate(load+'.then(v=>v.views[0].format.table_order)'), [b,c,a,d])
  await drop(d,b,0.2)
  await expectOrder([d,b,c,a])
  await key('z','KeyZ',90,process.platform === 'darwin' ? 4 : 2)
  await expectOrder([b,c,a,d])
  await evaluate(grip(a)+'.focus()')
  await key('ArrowUp','ArrowUp',38)
  await expectOrder([b,a,c,d])
  const sort = [{property:'title',direction:'ascending'}]
  await evaluate('window.topia.updateDatabaseView('+q(fixture.view)+',{query:{sorts:'+q(sort)+'}})')
  await until('!'+grip(b))
  await evaluate('window.topia.undo()')
  await expectOrder([b,a,c,d])
  const scope = '[data-block-id="'+fixture.block+'"] '
  await press(find(scope+'[title="搜索数据库"]'))
  await command('Input.insertText',{text:'项目'})
  await expectOrder([a,c])
  await drop(c,a,0.2)
  await expectOrder([c,a])
  await press(find(scope+'input[placeholder="Type to search..."]'))
  await escape()
  await expectOrder([b,c,a,d])
  await press(find(scope+'[role=tab][title="独立视图"]'))
  await expectOrder([a,b,c,d])
  await press(find(scope+'[role=tab][title="Table"]'))
  await expectOrder([b,c,a,d])
  await press(find('[data-block-id="'+fixture.block+'"] [aria-label="Open as full page"]'))
  const full = find('main table[role=grid]')
  await until('Boolean('+find('[data-page-header="'+fixture.block+'"]')+') && '+full+'?.tBodies[0].rows.length === 4')
  assert.deepEqual(await evaluate('[...'+full+'.tBodies[0].rows].map(row=>row.dataset.tableRowId)'),[b,c,a,d])
}
