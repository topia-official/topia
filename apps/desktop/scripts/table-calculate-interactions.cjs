const assert = require('node:assert/strict')

module.exports = async function tableCalculate({command, evaluate, until, point, move, click, key, escape}) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentTable:'space',parentId:space.id,title:'列计算回归'})
    const db = await api.createDatabase({parentTable:'block',parentId:page.id,inline:true,name:'统计表',
      schema:{
        title:{id:'title',name:'名称',type:'title'},score:{id:'score',name:'分数',type:'number'},
        done:{id:'done',name:'完成',type:'checkbox'},due:{id:'due',name:'日期',type:'date'},
        tags:{id:'tags',name:'标签',type:'multi_select',options:['红','蓝','绿'].map((value,i)=>({id:'tag'+i,value,color:'blue'}))}
      }})
    const ids = []
    for (const [title,score,done,start,tags] of [
      ['发布·北京一',0,false,'2030-02-05',['红','蓝']],
      ['发布·北京二',4,true,'2030-02-03',['红']],
      ['发布·上海',12,true,'2030-02-01',['绿']],
      ['暂缓·北京',100,false,'2030-01-01',['红','蓝','绿']]
    ]) ids.push((await api.createDatabaseRow(db.collection.id,{score,done,due:{start},tags},title)).id)
    const other = await api.createDatabaseView(db.collection.id,db.block.id,'独立表格','table')
    return {page:page.id, block:db.block.id, collection:db.collection.id, view:db.view.id, other:other.id, ids}
  })()`)

  const scope = '[data-block-id="' + seed.block + '"] '
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const el = selector => find(scope + selector)
  const title = find('[data-page-header="' + seed.page + '"] textarea[aria-label="Page title"]')
  const footer = id => el('tfoot [data-calculate-property="' + id + '"]')
  const footTrigger = id => footer(id) + '?.querySelector("[data-calculate-trigger=footer]")'
  const headCell = el('th[data-column-id="score"]')
  const columnButton = headCell + '?.querySelector("button[data-layer-trigger]")'
  const column = el('[data-db-popup=column]:popover-open')
  const headerCalc = column + '?.querySelector("[data-calculate-trigger=header]")'
  const panel = el('[data-db-popup=calculate]:popover-open')
  const option = id => panel + '?.querySelector(' + q('[data-aggregation-id="' + id + '"]') + ')'
  const activeId = 'document.activeElement?.closest("[data-aggregation-id]")?.dataset.aggregationId'
  const button = (parent, name) => `Array.from(${parent}?.querySelectorAll('button') ?? []).find(b => b.textContent.trim() === ${q(name)})`
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const readQuery = id => evaluate(bundle + '.then(b => b.views.find(v => v.id === ' + q(id) + ').query)')
  const rows = () => evaluate(bundle + '.then(b => b.rows.map(r => ({id:r.id,version:r.version,properties:r.properties})))')
  const recent = 'window.topia.getRecentTransactions(2)'
  const head = () => evaluate(recent + '.then(t => t[0].id)')
  const mod = process.platform === 'darwin' ? 4 : 2

  async function reachable(expr, edge) {
    await until('Boolean(' + expr + ')')
    let pos = await point(expr,edge)
    const hit = () => evaluate(`${expr}.contains(document.elementFromPoint(${pos.x},${pos.y}))`)
    if (!await hit()) {
      await evaluate(expr + '.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"})')
      pos = await point(expr,edge)
    }
    assert.ok(await hit(), 'Unreachable calculation control: ' + expr)
    return pos
  }
  const press = async (expr, edge) => click(await reachable(expr, edge))
  const gone = () => until('!' + panel)
  const focused = expr => until('document.activeElement === ' + expr)
  const checked = id => until(option(id) + '?.getAttribute("aria-checked") === "true"')
  async function choose(id, mode) {
    await press(footTrigger(id))
    await press(option(mode))
    await gone()
  }
  function result(id, value) {
    return until(`(${footer(id)}?.querySelector('[data-calculate-value]')?.textContent.trim() ?? '') === ${q(value)}`)
  }
  function visible(indices) {
    const ids = indices.map(i => seed.ids[i])
    return until(`JSON.stringify(Array.from(document.querySelectorAll(${q(scope+'tbody tr[data-table-row-id]')}),r=>r.dataset.tableRowId)) === ${q(q(ids))}`)
  }
  async function expectValues(indices, score, done, due, tags) {
    await visible(indices)
    await result('score',score)
    await result('done',done)
    await result('due',due)
    await result('tags',tags)
  }
  async function hoverHeader() {
    await press(columnButton)
    await move(await reachable(headerCalc))
    await until('Boolean(' + panel + ')')
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await visible([0,1,2,3])
  const original = await readQuery(seed.view)
  const otherOriginal = await readQuery(seed.other)
  const originalRows = await rows()
  const baseline = await head()

  // Hover into the nested menu; Left and the first Escape each return to Calculate.
  await hoverHeader()
  await move(await reachable(option('median')))
  // Hover keeps the column menu's original focus. Enter the submenu by keyboard before navigating back.
  await evaluate(headerCalc + '.focus()')
  await key('ArrowRight','ArrowRight',39)
  await focused(option('none'))
  await key('ArrowLeft','ArrowLeft',37)
  await gone()
  await focused(headerCalc)
  await key('ArrowRight','ArrowRight',39)
  await checked('none')
  await escape()
  await gone()
  await focused(headerCalc)
  await escape()
  await until('!' + column)
  await focused(columnButton)
  await hoverHeader()
  await press(title,'left')
  await gone()
  await until('!' + column)

  // Keyboard-only footer opening and selection traversal, followed by cancellation.
  await evaluate(footTrigger('score') + '.focus()')
  await key('Enter','Enter',13)
  await checked('none')
  const choices = await evaluate(`Array.from(${panel}.querySelectorAll('[data-aggregation-id]'),b=>b.dataset.aggregationId)`)
  assert.ok(choices.length > 2 && choices.includes('median'))
  await key('Home','Home',36)
  await until(activeId + ' === ' + q(choices[0]))
  await key('ArrowDown','ArrowDown',40)
  await until(activeId + ' === ' + q(choices[1]))
  await key('End','End',35)
  await until(activeId + ' === ' + q(choices.at(-1)))
  await key('ArrowUp','ArrowUp',38)
  await until(activeId + ' === ' + q(choices.at(-2)))
  await escape()
  await gone()
  await focused(footTrigger('score'))
  assert.equal(await head(), baseline)
  assert.deepEqual(await readQuery(seed.view), original)

  // Keep a non-edge grid cell selected while navigating the parent menu in both directions.
  const gridCell = el('[role=gridcell][data-row-id="' + seed.ids[1] + '"][data-property-id="score"]')
  const cellStillSelected = gridCell + '.matches(\'[aria-selected="true"][tabindex="0"]\')'
  await press(gridCell,'left')
  await until(cellStillSelected)
  await press(columnButton)
  const beforeCalculate = button(column,'Filter by this property')
  const wrapText = column + '?.querySelector(\'input[type="checkbox"]\')'
  await focused(column + '?.querySelector(\'input[aria-label="Column name"]\')')
  const controlCount = await evaluate(column + '.querySelectorAll("input:enabled,button:enabled").length')
  for (let i = 0; i < controlCount && !await evaluate('document.activeElement === ' + beforeCalculate); i++) {
    await key('ArrowDown','ArrowDown',40)
  }
  await focused(beforeCalculate)
  for (const [direction, destination] of [
    ['ArrowDown',headerCalc], ['ArrowDown',wrapText],
    ['ArrowUp',headerCalc], ['ArrowUp',beforeCalculate], ['ArrowDown',headerCalc]
  ]) {
    await key(direction,direction,direction === 'ArrowDown' ? 40 : 38)
    await focused(destination)
    await gone()
    assert.ok(await evaluate(cellStillSelected), direction + ' moved the grid selection')
  }
  await key('ArrowRight','ArrowRight',39)
  await focused(option('none'))
  await checked('none')
  assert.ok(await evaluate(cellStillSelected), 'Opening Calculate moved the grid selection')
  await key('Home','Home',36)
  const medianIndex = choices.indexOf('median')
  for (let i = 1; i <= medianIndex; i++) await key('ArrowDown','ArrowDown',40)
  await focused(option('median'))
  // Starting on Median makes the first letter advance to Min. Only the two-letter prefix brings Median back.
  await key('m','KeyM',77)
  await focused(option('min'))
  await key('e','KeyE',69)
  await focused(option('median'))
  await checked('none')
  assert.deepEqual(await readQuery(seed.view), original)
  assert.equal(await head(), baseline, 'Typeahead must not write until Enter')
  assert.ok(await evaluate(cellStillSelected))
  await key('Enter','Enter',13)
  await gone()
  await until('!' + column)
  await result('score','8')
  const withMedian = {...original,aggregations:{...original.aggregations,score:'median'}}
  assert.deepEqual(await readQuery(seed.view), withMedian)
  assert.equal(await evaluate(recent + '.then(t=>t[1].id)'), baseline)
  const afterMedian = await head()
  await press(footTrigger('score'))
  await checked('median')
  await press(option('median'))
  await gone()
  assert.equal(await head(), afterMedian, 'Re-selecting the active mode must not record a transaction')

  await press(footTrigger('done'))
  await checked('none')
  assert.equal(await evaluate('Boolean(' + option('median') + ')'), false)
  await press(option('percent_checked'))
  await gone()
  await choose('due','earliest_date')
  await choose('tags','count_values')
  await expectValues([0,1,2,3],'8','50%','2030-01-01','7')
  const modes = {...withMedian.aggregations,done:'percent_checked',due:'earliest_date',tags:'count_values'}
  assert.deepEqual(await readQuery(seed.view), {...original,aggregations:modes})
  assert.deepEqual(await readQuery(seed.other), otherOriginal)

  await press(el('[role=tab][title="独立表格"]'))
  await press(footTrigger('score'))
  await checked('none')
  await press(option('max'))
  await gone()
  await result('score','100')
  assert.deepEqual(await readQuery(seed.other), {...otherOriginal,aggregations:{...otherOriginal.aggregations,score:'max'}})
  await press(el('[role=tab][title="Table"]'))
  await expectValues([0,1,2,3],'8','50%','2030-01-01','7')

  // Aggregations follow the filter draft immediately, then the saved filter and transient search together.
  const filter = el('[data-db-popup=filter]:popover-open')
  await press(el('button[title="Filter"]'))
  await press(button(filter,'Add rule'))
  const input = filter + '?.querySelector(' + q('input[aria-label="Filter value"]') + ')'
  await press(input)
  await command('Input.insertText',{text:'发布'})
  await expectValues([0,1,2],'4','67%','2030-02-01','4')
  assert.deepEqual(await readQuery(seed.view), {...original,aggregations:modes})
  await press(button(filter,'Apply'))
  await until('!' + filter)
  await press(el('button[title="搜索数据库"]'))
  const search = el('input[aria-label="Search database"]')
  await focused(search)
  await command('Input.insertText',{text:'北京'})
  await expectValues([0,1],'2','50%','2030-02-03','3')
  const filtered = await readQuery(seed.view)
  assert.deepEqual(filtered.filter, {operator:'and',filters:[{property:'title',operator:'contains',value:'发布'}]})
  const beforeClear = await head()
  await choose('score','none')
  await result('score','')
  assert.equal((await readQuery(seed.view)).aggregations?.score ?? 'none','none')
  assert.equal(await evaluate(recent + '.then(t=>t[1].id)'), beforeClear)
  await evaluate(footTrigger('score') + '.focus()')
  await key('z','KeyZ',90,mod)
  await expectValues([0,1],'2','50%','2030-02-03','3')
  assert.equal(await evaluate(search + '.value'),'北京')
  assert.deepEqual(await readQuery(seed.view), filtered)
  assert.deepEqual(await rows(), originalRows)
  assert.deepEqual(await readQuery(seed.other), {...otherOriginal,aggregations:{...otherOriginal.aggregations,score:'max'}})

  // The open picker still expects median after an external write changes this column.
  await press(footTrigger('score'))
  await checked('median')
  await evaluate(`window.topia.updateDatabaseViewAggregation(${q(seed.view)},"score","min","median")`)
  await result('score','0')
  const externalHead = await head()
  await press(option('sum'))
  await until('Boolean(' + panel + '?.querySelector("[role=alert]"))')
  await checked('min')
  assert.equal(await head(), externalHead, 'A stale calculation must not overwrite the other writer')
  assert.deepEqual(await readQuery(seed.view), {...filtered,aggregations:{...modes,score:'min'}})
  await press(option('sum'))
  await gone()
  await result('score','4')
  assert.equal(await evaluate(recent + '.then(t=>t[1].id)'), externalHead)
  assert.deepEqual(await readQuery(seed.view), {...filtered,aggregations:{...modes,score:'sum'}})
}
