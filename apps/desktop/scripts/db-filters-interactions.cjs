const assert = require('node:assert/strict')

module.exports = async function dbFilters({command, evaluate, until, point, click, key, escape}) {
  const q = JSON.stringify
  const day = '2028-02-29'
  const records = [
    // title, score, color, checked, date, tags
    ['01 发布', 11, '蓝', false, '2028-03-01', ['重点']],
    ['02 发布', 4, '红', true, day, []],
    ['03 发布', 10, '蓝', true, day, ['重点']],
    ['04 归档', 15, '红', true, day, ['重点']],
    ['05 发布', 4, '红', false, day, []],
    ['06 发布', 4, '红', true, '2028-03-01', []]
  ]
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentTable:'space', parentId:space.id, title:'筛选交互回归'})
    const db = await api.createDatabase({parentTable:'block', parentId:page.id, inline:true, name:'筛选记录',
      schema:{
        title:{id:'title',name:'名称',type:'title'}, score:{id:'score',name:'分数',type:'number'},
        color:{id:'color',name:'颜色',type:'select',options:[{id:'red',value:'红',color:'red'},{id:'blue',value:'蓝',color:'blue'}]},
        done:{id:'done',name:'完成',type:'checkbox'}, due:{id:'due',name:'排期',type:'date'},
        tags:{id:'tags',name:'标签',type:'multi_select',options:[{id:'urgent',value:'重点',color:'green'}]}
      }})
    const ids = []
    for (const [title, score, color, done, start, tags] of ${q(records)}) {
      ids.push((await api.createDatabaseRow(db.collection.id, {score,color,done,due:{start},tags}, title)).id)
    }
    await api.updateDatabaseView(db.view.id, {query:{...db.view.query,sorts:[{property:'title',direction:'ascending'}]}})
    return {page:page.id,block:db.block.id,view:db.view.id,collection:db.collection.id,ids}
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const el = selector => find(scope + selector)
  const panel = el('[data-db-popup="filter"]:popover-open')
  const trigger = el('button[title="Filter"]')
  const query = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.find(v => v.id === ' + q(seed.view) + ').query)'
  const recent = 'window.topia.getRecentTransactions(2)'
  const head = () => evaluate(recent + '.then(tx => tx[0].id)')
  const root = panel + '?.querySelector("[data-filter-group]")'
  function childOf(group, selector, index) {
    return `Array.from(${group}?.querySelectorAll(${q(selector)}) ?? []).filter(node =>
      node.parentElement.closest('[data-filter-group]') === ${group})[${index}]`
  }
  const subgroup = group => childOf(group, '[data-filter-group]', 0)
  const rule = (group, index) => childOf(group, '[data-filter-rule]', index)
  const field = (parent, label) => parent + '?.querySelector(' + q('[aria-label="' + label + '"]') + ')'
  function button(parent, label, ownGroup = false) {
    return `Array.from(${parent}?.querySelectorAll('button') ?? []).find(b =>
      (b.getAttribute('aria-label') === ${q(label)} || b.textContent.trim() === ${q(label)})
      ${ownGroup ? `&& b.closest('[data-filter-group]') === ${parent}` : ''})`
  }
  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    let pos = await point(expr, edge)
    const hit = () => evaluate(`${expr}.contains(document.elementFromPoint(${pos.x},${pos.y}))`)
    if (!await hit()) {
      // A nested group's controls can be just inside the panel but under its sticky footer.
      await evaluate(expr + '.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"})')
      pos = await point(expr, edge)
    }
    assert.ok(await hit(), 'Unreachable control: ' + expr)
    await click(pos)
  }
  const open = () => press(trigger)
  const closed = () => until('!' + panel)
  function visible(indices) {
    const ids = indices.map(i => seed.ids[i])
    return until(`JSON.stringify(Array.from(document.querySelectorAll(${q(scope + 'tbody tr[data-table-row-id]')}), tr => tr.dataset.tableRowId)) === ${q(q(ids))}`)
  }
  async function choose(expr, value) {
    await until('Boolean(' + expr + ')')
    await evaluate(`(() => {
      const select = ${expr}
      if (!(select instanceof HTMLSelectElement) || ![...select.options].some(o => o.value === ${q(value)})) {
        throw new Error('Missing native select choice ' + ${q(value)} + ' in ' + select.outerHTML)
      }
      select.focus()
      select.value = ${q(value)}
      select.dispatchEvent(new Event('change', {bubbles:true}))
    })()`)
    await until(`${expr}?.value === ${q(value)}`)
  }
  async function enterValue(row, value, type) {
    const input = field(row, 'Filter value')
    if (type === 'select') return choose(input, value)
    await until('Boolean(' + input + ')')
    assert.equal(await evaluate(input + '.type'), type)
    if (type === 'date') {
      // Write through Chromium's native date input independently of its locale-specific segments.
      await evaluate(`(() => {
        const input = ${input}
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${q(value)})
        input.dispatchEvent(new Event('input',{bubbles:true}))
        input.dispatchEvent(new Event('change',{bubbles:true}))
      })()`)
    } else {
      await press(input, 'left')
      await evaluate(input + '.select()')
      await command('Input.insertText', {text:String(value)})
    }
    await until(`${input}?.value === ${q(String(value))}`)
  }
  async function configure(row, property, operator, value, type) {
    await choose(field(row, 'Filter property'), property)
    await choose(field(row, 'Filter operator'), operator)
    if (type) await enterValue(row, value, type)
    else assert.equal(await evaluate('Boolean(' + field(row, 'Filter value') + ')'), false)
  }
  async function addRule(group, index, ...args) {
    await press(button(group, 'Add rule', true))
    await configure(rule(group, index), ...args)
  }
  const apply = () => press(button(panel, 'Apply'))
  const historyKey = redo => key('z','KeyZ',90,(process.platform === 'darwin' ? 4 : 2) | (redo ? 8 : 0))
  async function columnFilter(id) {
    const header = el('th[data-column-id="' + id + '"]')
    await press(header + '.querySelector("button[data-layer-trigger]")')
    await press(button(header + '.querySelector("[data-db-popup=column]:popover-open")', 'Filter by this property'))
    await until('Boolean(' + root + ')')
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  const all = [0,1,2,3,4,5]
  await visible(all)
  const initial = await evaluate(query)
  const baseline = await head()
  assert.equal(await evaluate(el('[aria-label="Active filters"]')), null)
  for (const dismiss of ['Cancel','outside','Escape']) {
    await open()
    await addRule(root, 0, 'title', 'contains', '归档', 'text')
    await visible([3])
    assert.deepEqual(await evaluate(query), initial)
    if (dismiss === 'outside') await press(find('[data-page-header="' + seed.page + '"] textarea[aria-label="Page title"]'), 'left')
    else if (dismiss === 'Escape') await escape()
    else await press(button(panel, 'Cancel'))
    await closed()
    await visible(all)
    assert.equal(await head(), baseline, 'Preview and ' + dismiss + ' must not write')
  }

  // title AND (score > 10 OR (color is red AND checked AND due on leap day)).
  await open()
  await addRule(root, 0, 'title', 'contains', '发布', 'text')
  await press(button(root, 'Add group', true))
  const either = subgroup(root)
  await choose(field(either, 'Group operator'), 'or')
  await addRule(either, 0, 'score', 'gt', 10, 'number')
  await press(button(either, 'Add group', true))
  const every = subgroup(either)
  await choose(field(every, 'Group operator'), 'and')
  await addRule(every, 0, 'color', 'is', '红', 'select')
  await addRule(every, 1, 'done', 'checked')
  await addRule(every, 2, 'due', 'date_on', day, 'date')
  await visible([0,1])
  assert.deepEqual(await evaluate(query), initial)
  assert.equal(await head(), baseline)
  await apply()
  await closed()
  const tree = {operator:'and', filters:[
    {property:'title',operator:'contains',value:'发布'},
    {operator:'or',filters:[{property:'score',operator:'gt',value:10}, {operator:'and', filters:[
      {property:'color',operator:'is',value:'红'}, {property:'done',operator:'checked'},
      {property:'due',operator:'date_on',value:day}
    ]}]}
  ]}
  assert.deepEqual(await evaluate(query), {...initial,filter:tree})
  assert.equal(await evaluate(recent + '.then(tx => tx[1].id)'), baseline, 'Apply must write exactly one transaction')
  await evaluate(trigger + '.focus()')
  await historyKey(false)
  await visible(all)
  assert.deepEqual(await evaluate(query), initial)
  await historyKey(true)
  await visible([0,1])
  assert.deepEqual(await evaluate(query), {...initial,filter:tree})

  // Editing only the nested comparison must retain the group operator, siblings and their order.
  await open()
  await choose(field(rule(either,0), 'Filter operator'), 'gte')
  await visible([0,1,2])
  await apply()
  await closed()
  const edited = structuredClone(tree)
  edited.filters[1].filters[0].operator = 'gte'
  assert.deepEqual(await evaluate(query), {...initial,filter:edited})

  // The header opens an uncommitted, property-specific rule in the existing tree.
  const beforeHeader = await head()
  await columnFilter('tags')
  const tags = rule(root, 1)
  await until(field(tags, 'Filter property') + '?.value === "tags"')
  assert.equal(await evaluate(field(tags, 'Filter operator') + '.value'), 'has')
  assert.ok(await evaluate(button(panel, 'Apply') + '.disabled'), 'A new tag rule needs an operand')
  await enterValue(tags, '重点', 'select')
  await visible([0,2])
  assert.equal(await head(), beforeHeader)
  assert.deepEqual(await evaluate(query), {...initial,filter:edited})
  await apply()
  await closed()
  edited.filters.push({property:'tags',operator:'has',value:'重点'})
  assert.deepEqual(await evaluate(query), {...initial,filter:edited})

  // Seed a future operator among supported nested siblings, then edit through the UI.
  async function externalFilter(filter) {
    await evaluate('window.topia.updateDatabaseView(' + q(seed.view) + ', {query:' + q({...initial,filter}) + '})')
  }
  const opaque = {property:'title', operator:'future_text_match', value:{pattern:'原样保留', flags:['i']}}
  const legacy = structuredClone(edited)
  legacy.filters[1].filters.splice(1, 0, opaque)
  await externalFilter(legacy)
  await until(trigger + '?.textContent.trim() === "Filter (7)"')
  await open()
  await choose(field(rule(either,0), 'Filter operator'), 'gt')
  await apply()
  await closed()
  legacy.filters[1].filters[0].operator = 'gt'
  assert.deepEqual(await evaluate(query), {...initial,filter:legacy})

  // An external edit to the same view while the draft is open must win the conflict.
  await open()
  await enterValue(rule(root,0), '归档', 'text')
  const external = {operator:'and', filters:[{property:'title',operator:'contains',value:'03'}]}
  await externalFilter(external)
  const externalHead = await head()
  await apply()
  await until('Boolean(' + panel + '?.querySelector("[role=alert]"))')
  assert.equal(await evaluate(field(rule(root,0), 'Filter value') + '.value'), '归档')
  assert.deepEqual(await evaluate(query), {...initial,filter:external})
  assert.equal(await head(), externalHead, 'Rejected Apply must not add a transaction')
  await press(button(panel, 'Reload filter'))
  await until(field(rule(root,0), 'Filter value') + '?.value === "03"')
  await press(button(panel, 'Cancel'))
  await closed()
  await visible([2])

  // Two title rules at different depths must remain independently addressable.
  const strip = el('[aria-label="Active filters"]')
  const chip = path => el('[aria-label="Active filters"] [data-filter-chip="' + path + '"]')
  const labels = () => evaluate(`Array.from(${strip}.querySelectorAll('[data-filter-chip]'),
    b => [b.dataset.filterChip,b.innerText.trim()])`)
  const focused = expr => until('document.activeElement === ' + expr)
  const leaf = panel + '?.querySelector("[data-filter-rule]")'
  async function openChip(path, name) {
    await press(chip(path))
    await focused(field(leaf, name))
    assert.equal(await evaluate(panel + '.querySelectorAll("[data-filter-rule]").length'), 1, 'Chip should open only its target rule')
  }
  const duplicate = structuredClone(tree)
  duplicate.filters[1].filters[1].filters[0] = {property:'title',operator:'contains',value:'02'}
  await externalFilter(duplicate)
  await until('Boolean(' + chip('1.1.2') + ')')
  await visible([0,1])
  const savedLabels = await labels()
  assert.deepEqual(savedLabels.map(([path]) => path), ['0','1.0','1.1.0','1.1.1','1.1.2'])
  for (const [i, tokens] of [['名称','contains','发布'], ['分数','>','10'], ['名称','contains','02'], ['完成','checked'], ['排期',day]].entries()) {
    for (const token of tokens) assert.ok(savedLabels[i][1].includes(token), 'Unreadable filter chip: ' + savedLabels[i][1])
  }
  const summary = await evaluate(strip + '.innerText')
  assert.match(summary, /AND/i)
  assert.match(summary, /OR/i)
  const beforeChipEdit = await head()
  await openChip('0','Filter value')
  assert.equal(await evaluate(field(leaf,'Filter value') + '.value'), '发布')
  await escape()
  await focused(chip('0'))
  await openChip('1.1.1','Filter operator')
  assert.equal(await evaluate(field(leaf,'Filter operator') + '.value'), 'checked')
  await escape()
  await focused(chip('1.1.1'))

  for (const action of ['Cancel','Escape','Apply']) {
    await openChip('1.1.0','Filter value')
    assert.equal(await evaluate(field(leaf,'Filter value') + '.value'), '02')
    await enterValue(leaf, '03', 'text')
    if (action === 'Cancel') {
      await press(button(panel,'Edit all filters'))
      await until(field(rule(every,0),'Filter value') + '?.value === "03"')
      assert.equal(await evaluate(field(rule(root,0),'Filter value') + '.value'), '发布')
    }
    await visible([0,2])
    assert.deepEqual(await labels(), savedLabels, 'Only saved rules should appear in the strip')
    assert.deepEqual((await evaluate(query)).filter, duplicate)
    if (action === 'Escape') await escape()
    else await press(button(panel, action))
    await closed()
    if (action !== 'Apply') {
      await visible([0,1])
      if (action === 'Escape') await focused(chip('1.1.0'))
      assert.equal(await head(), beforeChipEdit)
    }
  }
  duplicate.filters[1].filters[1].filters[0].value = '03'
  await until(chip('1.1.0') + '?.innerText.includes("03")')
  assert.deepEqual((await evaluate(query)).filter, duplicate)
  const afterEdit = await labels()
  assert.deepEqual(afterEdit.filter(([path]) => path !== '1.1.0'), savedLabels.filter(([path]) => path !== '1.1.0'))
  await openChip('1.1.0','Filter value')
  await press(button(panel,'Remove filter'))
  await until(field(rule(every,0),'Filter property') + '?.value === "done"')
  assert.deepEqual(await labels(), afterEdit)
  await apply()
  await closed()
  await focused(trigger)
  duplicate.filters[1].filters[1].filters.shift()
  assert.deepEqual((await evaluate(query)).filter, duplicate)
  // The checkbox now occupies the old title rule's path.
  assert.ok(await evaluate(chip('1.1.0') + '.innerText.includes("完成")'))

  await openChip('0','Filter value')
  await press(button(panel,'Edit all filters'))
  await press(button(panel,'Clear'))
  assert.ok(await evaluate('Boolean(' + chip('0') + ')'))
  await visible(all)
  await apply()
  await closed()
  await until('!' + strip)
  await focused(trigger)
  assert.equal((await evaluate(query)).filter ?? null, null)
}
