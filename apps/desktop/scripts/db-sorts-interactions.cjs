const assert = require('node:assert/strict')

module.exports = async function dbSorts({evaluate, until, point, click, drag, key, escape}) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentTable:'space',parentId:space.id,title:'排序回归'})
    const db = await api.createDatabase({parentTable:'block',parentId:page.id,inline:true,name:'排序记录',
      schema:{title:{id:'title',type:'title',name:'名称'},score:{id:'score',type:'number',name:'分数'}}})
    const ids = []
    for (const [title,score] of [['C',2],['A',1],['B',2],['D',null]]) {
      ids.push((await api.createDatabaseRow(db.collection.id,{score},title)).id)
    }
    await api.updateDatabaseView(db.view.id,{query:{...db.view.query,sorts:[],filter:{
      operator:'and',filters:[{property:'title',operator:'is_not_empty'}]}}})
    const list = await api.createDatabaseView(db.collection.id,db.block.id,'独立列表','list')
    return {block:db.block.id,page:page.id,view:db.view.id,list:list.id,collection:db.collection.id,ids}
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const el = selector => find(scope + selector)
  const trigger = el('button[title="Sort"]')
  const popup = '[data-db-popup="sort"]:popover-open'
  const panel = el(popup)
  const row = id => el(popup + ' [data-sort-row="' + id + '"]')
  const control = (id, label) => row(id) + '?.querySelector(' + q('[aria-label="' + label + '"]') + ')'
  const button = (parent, label) => `Array.from(${parent}?.querySelectorAll('button') ?? []).find(b => b.textContent.trim() === ${q(label)})`
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const query = id => bundle + '.then(b => b.views.find(v => v.id === ' + q(id) + ').query)'
  const recent = 'window.topia.getRecentTransactions(2)'
  const head = () => evaluate(recent + '.then(tx => tx[0].id)')
  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr, edge)
    assert.ok(await evaluate(`${expr}.contains(document.elementFromPoint(${p.x},${p.y}))`), 'Unreachable control: ' + expr)
    await click(p)
  }
  function expectOrder(indices) {
    const ids = indices.map(i => seed.ids[i])
    return until(`JSON.stringify(Array.from(document.querySelectorAll(${q(scope + 'tbody [data-table-row-id]')}),r => r.dataset.tableRowId)) === ${q(q(ids))}`)
  }
  function expectDraft(...properties) {
    return until(`JSON.stringify(Array.from(${panel}.querySelectorAll('[data-sort-row]'),r => r.dataset.sortRow)) === ${q(q(properties))}`)
  }
  async function select(expr, value) {
    await until('Boolean(' + expr + ')')
    await evaluate(`(() => {
      const s = ${expr}
      if (![...s.options].some(o => o.value === ${q(value)} && !o.disabled)) throw new Error('Cannot select ' + ${q(value)} + ' in ' + s.outerHTML)
      s.focus()
      s.value = ${q(value)}
      s.dispatchEvent(new Event('change',{bubbles:true}))
    })()`)
  }
  const open = () => press(trigger)
  const add = () => press(button(panel, 'Add sort'))
  const apply = () => press(button(panel, 'Apply'))
  const closed = () => until('!' + panel)
  const titleAsc = {property:'title',direction:'ascending'}
  const scoreDesc = {property:'score',direction:'descending'}
  const setScoreDesc = async () => {
    await add()
    await select(control('title','Sort property'), 'score')
    await select(control('score','Sort direction'), 'descending')
  }
  const mod = process.platform === 'darwin' ? 4 : 2
  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await expectOrder([0,1,2,3])
  const original = await evaluate(query(seed.view))
  const baseline = await head()

  // C and B tie at 2; keep their insertion order until a secondary sort is added.
  for (const close of ['Escape','outside','Cancel']) {
    await open()
    await setScoreDesc()
    await expectOrder([0,2,1,3])
    assert.deepEqual(await evaluate(query(seed.view)), original)
    if (close === 'Escape') await escape()
    else if (close === 'outside') await press(find('[data-page-header="' + seed.page + '"] textarea[aria-label="Page title"]'), 'left')
    else await press(button(panel,'Cancel'))
    await closed()
    await expectOrder([0,1,2,3])
    assert.equal(await head(), baseline)
  }
  await open()
  await setScoreDesc()
  await add()
  await expectDraft('score','title')
  await expectOrder([2,0,1,3])
  const duplicate = control('title','Sort property') + '.querySelector("option[value=score]")'
  assert.ok(await evaluate(`!${duplicate} || ${duplicate}.disabled`), 'A property already used by another sort must be unavailable')

  // Promote the title with the keyboard, then restore the priority with a native drag.
  const grip = id => control(id,'Move sort')
  await evaluate(grip('title') + '.focus()')
  await key('ArrowUp','ArrowUp',38)
  await expectDraft('title','score')
  await expectOrder([1,2,0,3])
  const from = await point(grip('title'))
  const to = await evaluate(`(() => {const r = ${grip('score')}.getBoundingClientRect()
    return {x:r.left + r.width/2, y:r.bottom - 2}
  })()`)
  assert.ok(await evaluate(`${grip('title')}.contains(document.elementFromPoint(${from.x},${from.y}))`))
  assert.ok(await evaluate(`${row('score')}.contains(document.elementFromPoint(${to.x},${to.y}))`))
  await drag(from,to)
  await expectDraft('score','title')
  await expectOrder([2,0,1,3])
  await press(control('title','Remove sort'))
  await expectDraft('score')
  await expectOrder([0,2,1,3])
  await add()
  await expectOrder([2,0,1,3])
  assert.deepEqual(await evaluate(query(seed.view)), original)
  assert.equal(await head(), baseline)
  await apply()
  await closed()
  const saved = {...original,sorts:[scoreDesc,titleAsc]}
  assert.deepEqual(await evaluate(query(seed.view)), saved)
  assert.equal(await evaluate(recent + '.then(tx => tx[1].id)'), baseline)
  await evaluate(trigger + '.focus()')
  await key('z','KeyZ',90,mod)
  await expectOrder([0,1,2,3])
  assert.deepEqual(await evaluate(query(seed.view)), original)
  await key('z','KeyZ',90,mod|8)
  await expectOrder([2,0,1,3])
  assert.deepEqual(await evaluate(query(seed.view)), saved)

  // A header sort promotes its property immediately, preserving the existing secondary rule and filter.
  const beforeHeader = await head()
  const header = el('th[data-column-id="title"]')
  await press(header + '.querySelector("button[data-layer-trigger]")')
  await press(button(header + '.querySelector("[data-db-popup=column]:popover-open")','Sort descending'))
  await expectOrder([3,0,2,1])
  const titleDesc = {property:'title',direction:'descending'}
  assert.deepEqual(await evaluate(query(seed.view)), {...original,sorts:[titleDesc,scoreDesc]})
  assert.equal(await evaluate(recent + '.then(tx => tx[1].id)'), beforeHeader)

  // Keep the draft and the other writer's saved sorts until explicit conflict recovery.
  await open()
  await press(control('title','Remove sort'))
  await expectOrder([0,2,1,3])
  await evaluate('window.topia.updateDatabaseView(' + q(seed.view) + ', {query:' + q({...original,sorts:[titleAsc]}) + '})')
  const externalHead = await head()
  await apply()
  await until('Boolean(' + panel + '?.querySelector("[role=alert]"))')
  await expectDraft('score')
  assert.deepEqual(await evaluate(query(seed.view)), {...original,sorts:[titleAsc]})
  assert.equal(await head(), externalHead)
  await press(button(panel,'Reload sorts'))
  await expectDraft('title')
  await expectOrder([1,2,0,3])
  await escape()
  await closed()

  // Verify a second layout previews its own draft without changing the saved table view.
  await press(el('[role=tab][title="独立列表"]'))
  const listOrder = `Array.from(document.querySelectorAll(${q(scope + 'span.truncate')}),s => s.innerText).filter(t => ['A','B','C','D'].includes(t)).join('')`
  await until(listOrder + ' === "CABD"')
  const listOriginal = await evaluate(query(seed.list))
  await open()
  await setScoreDesc()
  await until(listOrder + ' === "CBAD"')
  assert.deepEqual(await evaluate(query(seed.list)), listOriginal)
  await escape()
  await closed()
  await until(listOrder + ' === "CABD"')
  assert.deepEqual(await evaluate(query(seed.view)), {...original,sorts:[titleAsc]})
}
