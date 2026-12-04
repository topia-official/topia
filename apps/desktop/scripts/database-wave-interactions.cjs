const assert = require('node:assert/strict')

module.exports = async function databaseWave({ evaluate, until, point, click, key, escape, drag, command, move }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: 'Database wave ' + crypto.randomUUID() })
    const options = ['A', 'B'].map(value => ({id: value, value, color: 'blue'}))
    const {block, collection} = await api.createDatabase({parentTable:'block', parentId:page.id, inline:true, name:'Wave database',
      schema: {
        title:{id:'title', name:'Name', type:'title'}, status:{id:'status',name:'Status',type:'status',options},
        choice:{id:'choice',name:'Choice',type:'select',options}, tags:{id:'tags',name:'Tags',type:'multi_select',options},
        formula:{id:'formula',name:'Formula',type:'formula',formula:{expression:'42'}},
        due:{id:'due',name:'Due',type:'date'}, planned:{id:'planned',name:'Planned',type:'date'}
      }})
    await api.addDatabaseProperty(collection.id, {id:'link',name:'Related',type:'relation',relation:{collection_id:collection.id}})
    const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0,10)
    const ids = []
    for (const [name, group] of [['A1','A'],['A2','A'],['B1','B'],['B2','B']]) {
      const row = await api.createDatabaseRow(collection.id, {status:group, due:{start:day(-2)},
        planned:{start:day(0)+'T09:00:00Z',end:day(1)+'T17:00:00Z',time_zone:'UTC'}}, name)
      ids.push(row.id)
    }
    const views = {}
    for (const kind of ['board','calendar','timeline']) views[kind] =
      (await api.createDatabaseView(collection.id, block.id, 'Wave ' + kind, kind)).id
    return {page:page.id, block:block.id, collection:collection.id, ids, views,
      dates:[day(-2),day(0),day(1),day(2),day(3)]}
  })()`)
  const q = JSON.stringify
  const scope = '[data-block-id="' + seed.block + '"]'
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const el = selector => find(scope + ' ' + selector)
  const db = find(scope)
  const button = label => '[...' + db + '.querySelectorAll("button")].find(b => b.textContent.trim() === ' + q(label) + ')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const [a1,a2,b1,b2] = seed.ids
  const cell = id => el('[data-row-id="' + a1 + '"][data-property-id="' + id + '"]')
  const outside = el('section input[type="text"]')
  const press = async expr => { await until('Boolean(' + expr + ')'); await click(await point(expr)) }
  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await until('Boolean(' + db + '?.querySelector("table[role=grid]"))')

  async function dismissBoth(name, open, selector = '[data-db-popup="' + name + '"]') {
    const panel = el(selector)
    for (const reason of ['outside','escape']) {
      await open()
      await until('Boolean(' + panel + ')')
      if (reason === 'outside') {
        // A top-layer popover can cover the database title even after scrollIntoView.
        let pressed = false
        for (const target of [outside, button('Table')]) {
          const pos = await point(target)
          const hit = 'document.elementFromPoint(' + pos.x + ',' + pos.y + ')'
          if (!await evaluate(target + '.contains(' + hit + ')')) continue
          await click(pos)
          pressed = true
          break
        }
        assert.ok(pressed, 'No visible outside target for ' + name)
      } else await escape()
      try { await until('!' + panel) }
      catch (error) { throw new Error(name + ' remained open after ' + reason, {cause:error}) }
    }
    await press(outside)
  }
  await dismissBoth('filter', () => press(button('Filter')))
  await dismissBoth('sort', () => press(button('Sort')))
  await press(button('Filter'))
  await press(button('Sort'))
  await until('!' + el('[data-db-popup="filter"]') + ' && Boolean(' + el('[data-db-popup="sort"]') + ')')
  await escape()
  await dismissBoth('addView', () => press(el('button[title="新增视图"]')))
  await dismissBoth('addProperty', () => press(el('button[title="新增属性列"]')))
  await dismissBoth('column', () => press(el('th[data-column-id="title"] button')), '[data-db-popup="column"]:popover-open')
  for (const [id, kind] of [['status','status'],['choice','select'],['tags','multi_select'],['formula','formula'],['link','relation']]) {
    await dismissBoth(kind, async () => {
      await click(await point(cell(id), 'left'))
    })
  }

  // The first Escape belongs only to the picker inside the record drawer.
  await press(cell('title') + '.querySelector("button")')
  const drawer = find('aside fieldset[aria-label="Record properties"]')
  await press(drawer + '?.querySelector("[data-layer-trigger]")')
  await until('Boolean(' + drawer + '?.querySelector("[data-db-popup]"))')
  await escape()
  await until('Boolean(' + drawer + ') && !' + drawer + '.querySelector("[data-db-popup]")')
  await escape()
  await until('!' + drawer)

  await press(button('Wave board'))
  const card = id => el('[data-board-row="' + id + '"]')
  const group = value => el('[data-board-column="' + value + '"]')
  const order = (value, ids) => until('JSON.stringify([...' + group(value) +
    '.querySelectorAll("[data-board-row]")].map(e => e.dataset.boardRow)) === ' + q(JSON.stringify(ids)))
  async function drop(id, target, half) {
    await evaluate(card(target) + '.scrollIntoView({block:"center",inline:"nearest"})')
    const from = await point(card(id))
    const to = await evaluate('(() => { const r = ' + card(target) +
      '.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height*' + half + '} })()')
    await move(from)
    await until(card(id) + '.contains(document.elementFromPoint(' + from.x + ',' + from.y + '))')
    await until(card(target) + '.contains(document.elementFromPoint(' + to.x + ',' + to.y + '))')
    await drag(from, to)
  }
  await until('Boolean(' + card(a1) + ')')
  await order('A', [a1,a2])
  await drop(a1,b1,0.2)
  await order('B',[a1,b1,b2])
  await until(bundle + '.then(b => b.rows.find(r => r.id === ' + q(a1) + ').properties.status === "B")')
  await evaluate('window.topia.undo()')
  await order('A',[a1,a2])
  await order('B',[b1,b2])
  await drop(b2,b1,0.2)
  await order('B',[b2,b1])
  await drop(b2,b1,0.8)
  await order('B',[b1,b2])

  const dateSettings = el('button[aria-label="Choose date property"]')
  const panel = '[data-db-popup="dateViewSettings"]'
  const plannedOption = el(panel + ' [role="menuitemradio"][aria-label="Planned"][data-property-id="planned"]')
  function waitForPlannedSettings() {
    return until('!' + el(panel) + ' && ' + dateSettings + '?.getAttribute("aria-expanded") === "false"' +
      ' && ' + dateSettings + '.title === "Date property · Planned"')
  }
  async function expectPlannedChecked() {
    await press(dateSettings)
    await until(plannedOption + '?.getAttribute("aria-checked") === "true"')
    await escape()
    await waitForPlannedSettings()
  }
  async function choosePlanned(view) {
    await press(button('Wave ' + view))
    await press(dateSettings)
    await press(plannedOption)
    await until(bundle + '.then(b => b.views.find(v => v.id === ' + q(seed.views[view]) + ').format.date_property === "planned")')
    await waitForPlannedSettings()
  }
  await choosePlanned('calendar')
  const plannedDay = el('[data-calendar-date="' + seed.dates[1] + '"]')
  const plannedCard = el('[data-calendar-row="' + a1 + '"][data-segment-start="' + seed.dates[1] + '"]')
  await until(plannedCard + '?.textContent.includes("A1")')
  // Creating an item from a day cell writes only the selected date field.
  await press(plannedDay + '.querySelector("button")')
  await until(bundle + '.then(b => b.rows.some(r => !' + q(seed.ids) +
    '.includes(r.id) && r.properties.planned?.start === ' + q(seed.dates[1]) + ' && !r.properties.due))')
  await choosePlanned('timeline')
  const bar = el('[data-timeline-row="' + a1 + '"]')
  const preview = el('[data-timeline-row="' + a1 + '"] [data-timeline-preview]')
  const latest = 'window.topia.getRecentTransactions(5)'
  const record = bundle + '.then(b => b.rows.find(r => r.id === ' + q(a1) + ').properties)'
  const original = await evaluate(record)
  async function dragTimeline(target, delta, expected, cancel = false) {
    const head = await evaluate(latest + '.then(tx => tx[0].id)')
    const from = await point(target), to = {x:from.x + delta,y:from.y}
    function inspectDrag() {
      return evaluate(`(() => {
        const row = ${bar}
        const grip = row?.querySelector('[data-timeline-resize]')
        const intended = ${target === bar ? 'row' : 'grip'}
        const from = ${q(from)}, to = ${q(to)}
        const hit = document.elementFromPoint(from.x, from.y)
        const describe = node => node?.outerHTML.split('>')[0].slice(0, 350) ?? null
        const rect = node => node?.getBoundingClientRect().toJSON() ?? null
        return {
          hitIntended: Boolean(intended && hit?.closest('[data-timeline-resize], [data-timeline-row]') === intended),
          mode: ${q(target === bar ? 'move' : 'resize')}, from, to,
          hitFrom: describe(hit), hitTo: describe(document.elementFromPoint(to.x, to.y)),
          barRect: rect(row), resizeRect: rect(grip), viewport: [innerWidth, innerHeight],
          focused: describe(document.activeElement), settings: ${dateSettings}?.title,
          openPopups: [...document.querySelectorAll(':popover-open')].map(describe),
          preview: ${preview}?.textContent ?? null
        }
      })()`)
    }
    await move(from)
    const beforePress = await inspectDrag()
    assert.ok(beforePress.hitIntended, 'Timeline mousedown would miss its target: ' + q(beforePress))
    await command('Input.dispatchMouseEvent',{type:'mousePressed', ...from,button:'left',clickCount:1})
    try {
      await command('Input.dispatchMouseEvent',{type:'mouseMoved', ...to,buttons:1})
      try {
        await until(preview + '?.textContent === ' + q(expected))
      } catch (cause) {
        // Mouseup clears the preview; collect live geometry while the button is still down.
        const duringDrag = await inspectDrag()
        throw new Error('Timeline preview expected ' + q(expected) +
          ', before press ' + q(beforePress) + ', during drag ' + q(duringDrag), {cause})
      }
      assert.equal(await evaluate(latest + '.then(tx => tx[0].id)'), head, 'preview must not write to SQLite')
      if (cancel) await escape()
    } finally {
      await command('Input.dispatchMouseEvent',{type:'mouseReleased', ...to,button:'left',clickCount:1})
    }
    await until('!' + preview)
    if (cancel) assert.equal(await evaluate(latest + '.then(tx => tx[0].id)'), head)
    else {
      await until(latest + '.then(tx => tx[0].id !== ' + q(head) + ')')
      assert.equal(await evaluate(latest + '.then(tx => tx[1].id)'), head, 'one gesture must commit exactly once')
    }
  }
  const [due,today,tomorrow,after,next] = seed.dates
  await until('Boolean(' + bar + ')')
  await dragTimeline(bar,36,tomorrow + ' — ' + after,true)
  assert.deepEqual(await evaluate(record),original)
  await dragTimeline(bar,36,tomorrow + ' — ' + after)
  await until(record + '.then(p => p.planned.start === ' + q(tomorrow + 'T09:00:00Z') + ')')
  await dragTimeline(bar + '.querySelector("[data-timeline-resize]")',36,tomorrow + ' — ' + next)
  assert.deepEqual((await evaluate(record)).planned, {start:tomorrow+'T09:00:00Z',end:next+'T17:00:00Z',time_zone:'UTC'})
  assert.equal((await evaluate(record)).due.start,due)
  await evaluate('window.topia.undo()')
  await until(record + '.then(p => p.planned.end === ' + q(after+'T17:00:00Z') + ')')
  await evaluate('window.topia.undo()')
  assert.deepEqual(await evaluate(record),original)
  await press(button('Wave calendar'))
  await expectPlannedChecked()
  await until(plannedCard + '?.textContent.includes("A1")')

  // Keeping the old 09:00 end clock would put it before the 19:00 start.
  const overnight = {start: today + 'T19:00:00+08:00', end: tomorrow + 'T09:00:00+08:00', time_zone: 'Asia/Shanghai'}
  await evaluate('window.topia.updateDatabaseRowProperty(' + q(a1) + ', "planned", ' + q(overnight) + ')')
  await press(button('Wave timeline'))
  await expectPlannedChecked()
  await until('Boolean(' + bar + ')')
  const beforeResize = await evaluate(record)
  assert.deepEqual(beforeResize.planned, overnight)
  await dragTimeline(bar + '.querySelector("[data-timeline-resize]")', -36, today + ' — ' + today)
  assert.deepEqual(await evaluate(record), {...beforeResize, planned: {...overnight, end: overnight.start}})

  await evaluate(button('Wave timeline') + '.focus()')
  await key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
  await until(record + '.then(p => p.planned.end === ' + q(overnight.end) + ')')
  assert.deepEqual(await evaluate(record), beforeResize)
}
