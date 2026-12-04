const assert = require('node:assert/strict')
const dragCalendarDay = require('./calendar-drag.cjs')

module.exports = async function datePicker({evaluate, until, point, click, key, escape, drag}) {
  const q = JSON.stringify
  const original = {start:'2028-02-28', time_zone:'Asia/Shanghai'}
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentId:space.id, parentTable:'space', title:'日期交互回归'})
    const db = await api.createDatabase({parentId:page.id, parentTable:'block', inline:true, name:'排期记录',
      schema:{title:{id:'title',name:'任务',type:'title'}, due:{id:'due',name:'排期',type:'date'}}})
    const today = new Date()
    const month = today.getFullYear() + '-' + String(today.getMonth()+1).padStart(2,'0')
    const nextMonth = new Date(Date.UTC(today.getFullYear(), today.getMonth()+1, 1)).toISOString().slice(0,7)
    const long = {start:month+'-02T09:15:27+08:00', end:month+'-24T17:45:31+08:00', time_zone:'Asia/Shanghai'}
    const a = await api.createDatabaseRow(db.collection.id, {due:${q(original)}}, '确认日期')
    const b = await api.createDatabaseRow(db.collection.id, {due:long}, '跨周活动')
    const spanning = {start:month+'-27', end:nextMonth+'-03'}
    const c = await api.createDatabaseRow(db.collection.id, {due:spanning}, '跨月跟进')
    await api.createDatabaseView(db.collection.id, db.block.id, '月历', 'calendar')
    return {page:page.id, block:db.block.id, collection:db.collection.id, a:a.id, b:b.id, c:c.id, long, month, spanning, nextMonth}
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"]'
  const el = selector => find(scope + ' ' + selector)
  const date = find('[data-db-popup="date"]:popover-open')
  const input = label => date + '?.querySelector(' + q('input[aria-label="' + label + '"]') + ')'
  const day = iso => date + '?.querySelector(' + q('button[aria-label="' + iso + '"]') + ')'
  const button = (parent, name) => 'Array.from(' + parent + '?.querySelectorAll("button") ?? []).find(b => (b.getAttribute("aria-label") || b.textContent.trim()) === ' + q(name) + ')'
  const pageTitle = find('[data-page-header="'+seed.page+'"] textarea[aria-label="Page title"]')
  const cell = (prop, row = seed.a) => el('[data-row-id="'+row+'"][data-property-id="'+prop+'"]')
  const value = row => 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.rows.find(r => r.id === ' + q(row) + ').properties.due ?? null)'
  function expectValue(row, expected) {
    // Date objects may round-trip with their keys in a different order.
    const keys = Object.keys(expected ?? {}).sort()
    return until(value(row) + '.then(v => JSON.stringify(v,' + q(keys) + ') === ' + q(JSON.stringify(expected, keys)) +
      ' && Object.keys(v ?? {}).length === ' + keys.length + ')')
  }
  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    const pos = await point(expr, edge)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), 'Control must be reachable: ' + expr)
    await click(pos)
  }
  async function openDateCell() {
    await press(cell('due'), 'left')
    await until('Boolean(' + date + ')')
  }
  async function history(redo = false) {
    await evaluate(el('th[data-column-id="due"] [data-layer-trigger]') + '.focus()')
    await key('z','KeyZ',90,(process.platform === 'darwin' ? 4 : 2) | (redo ? 8 : 0))
  }
  async function enterTime(label, time) {
    // Chromium's native time control is segmented and locale-dependent. Deliver
    // the same input/change events as a user edit, then commit through Save.
    const field = input(label)
    await until('Boolean(' + field + ')')
    await evaluate(`(() => { const field = ${field}; field.focus()
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,${q(time)})
      field.dispatchEvent(new Event('input',{bubbles:true}))
      field.dispatchEvent(new Event('change',{bubbles:true}))
    })()`)
    await until(field + '.value.startsWith(' + q(time) + ')')
  }
  const recent = 'window.topia.getRecentTransactions(2)'
  await press(find('[data-sidebar-page-id="'+seed.page+'"]'))
  await openDateCell()
  await press(day('2028-02-25'))
  await press(button(date,'Cancel'))
  await until('!' + date)
  await expectValue(seed.a, original)

  // Select the date cell by keyboard, then Enter opens its editor.
  await press(cell('title'), 'left')
  await key('ArrowRight','ArrowRight',39)
  await until(cell('due') + '.contains(document.activeElement)')
  await key('Enter','Enter',13)
  await until(input('Start date') + '?.value === "2028-02-28"')
  const baseline = await evaluate(recent + '.then(tx => tx[0].id)')
  await press(day('2028-02-28'))
  await key('ArrowRight','ArrowRight',39)
  await until('document.activeElement === ' + day('2028-02-29'))
  await key('Enter','Enter',13)
  await until(input('Start date') + '.value === "2028-02-29"')
  const startField = input('Start date')
  await press(startField, 'left')
  await until('document.activeElement === ' + startField)
  // Chromium can Tab through native date segments before moving to another control.
  for (let i = 0; i < 6; i++) {
    await key('Tab','Tab',9)
    await until(date + '?.contains(document.activeElement)')
    if (await evaluate('document.activeElement !== ' + startField)) break
  }
  assert.ok(await evaluate('document.activeElement !== ' + startField), 'Tab should reach another date dialog control')
  assert.equal(await evaluate(startField + '.value'), '2028-02-29')
  await expectValue(seed.a, original)
  assert.equal(await evaluate(recent + '.then(tx => tx[0].id)'), baseline, 'Tab must leave the draft uncommitted')
  await press(input('Enable end date'))
  await press(input('End date'), 'left')
  await press(button(date,'Next month'))
  await press(day('2028-03-03'))
  await until(input('End date') + '.value === "2028-03-03"')
  for (const iso of ['2028-02-29','2028-03-01','2028-03-02','2028-03-03']) {
    assert.equal(await evaluate(day(iso) + '.closest("[role=gridcell]").getAttribute("aria-selected")'), 'true', iso)
  }
  assert.equal(await evaluate(day('2028-03-04') + '.closest("[role=gridcell]").getAttribute("aria-selected")'), 'false')
  await press(input('Include time'))
  await enterTime('Start time','09:35')
  await enterTime('End time','17:50')
  await expectValue(seed.a, original)
  await press(button(date,'Save'))
  await until('!' + date)
  await until(value(seed.a) + '.then(d => d?.start.startsWith("2028-02-29T09:35") && d.end.startsWith("2028-03-03T17:50") && d.time_zone === "Asia/Shanghai")')
  const saved = await evaluate(value(seed.a))
  await until(cell('due') + '.textContent.includes("09:35") && ' + cell('due') + '.textContent.includes("17:50")')
  assert.equal(await evaluate(recent + '.then(tx => tx[1].id)'), baseline, 'All draft operations should produce one entry on Save')
  await history()
  await expectValue(seed.a, original)
  await history(true)
  await expectValue(seed.a, saved)
  await openDateCell()
  await press(day('2028-02-27'))
  await press(pageTitle, 'left')
  await until('!' + date)
  await expectValue(seed.a, saved)
  await openDateCell()
  await press(button(date,'Clear'))
  await until('!' + date)
  await expectValue(seed.a, null)
  await history()
  await expectValue(seed.a, saved)

  // The drawer's Escape handler must yield to its property picker.
  await press(cell('title') + '.querySelector(\'button[aria-label="Open record"]\')')
  const drawer = find('main aside:has([data-page-header="'+seed.a+'"])')
  await press(drawer + '?.querySelector(\'fieldset[aria-label="Record properties"] button[aria-label="排期"]\')')
  await until(input('Start date') + '?.value === "2028-02-29"')
  await press(day('2028-02-24'))
  await escape()
  await until('!' + date + ' && Boolean(' + drawer + ')')
  await expectValue(seed.a, saved)
  await escape()
  await until('!' + drawer)

  // The bulk edit panel keeps its mixed draft when only the nested picker closes.
  await press(el('input[aria-label="Select all rows"]'))
  const toolbar = el('[role=toolbar][aria-label="Selected rows"]')
  await press(button(toolbar,'Edit property'))
  const bulk = el('[data-db-popup="bulkEdit"]:popover-open')
  const property = bulk + '?.querySelector(\'select[aria-label="Property"]\')'
  await until('Boolean(' + property + ')')
  await evaluate(`(() => { const p = ${property}; p.value = 'due'; p.dispatchEvent(new Event('change',{bubbles:true})) })()`)
  await press(bulk + '.querySelector(\'[data-bulk-value="date"] button[aria-label="排期"]\')')
  await until('Boolean(' + date + ')')
  await press(date + '.querySelector("button[data-day]")')
  await escape()
  await until('!' + date + ' && Boolean(' + bulk + ') && ' + button(bulk,'Apply') + '.disabled')
  await escape()
  await until('!' + bulk + ' && Boolean(' + toolbar + ')')
  await press(button(toolbar,'Clear selection'))
  await expectValue(seed.a, saved)
  await expectValue(seed.b, seed.long)

  // Compare every inclusive week segment, including split points at Saturdays.
  await press(el('[role=tab][title="月历"]'))
  const segments = 'Array.from(document.querySelectorAll(' + q(scope+' [data-calendar-row="'+seed.b+'"]') +
    ')).map(s => [s.dataset.segmentStart,s.dataset.segmentEnd]).sort()'
  function iso(n) { return seed.month + '-' + String(n).padStart(2,'0') }
  function expectWeeks(start, end) {
    const weeks = []
    let first = start
    for (let n = start; n <= end; n++) {
      if (new Date(iso(n)).getUTCDay() === 6 || n === end) {
        weeks.push([iso(first),iso(n)])
        first = n + 1
      }
    }
    return until('JSON.stringify(' + segments + ') === ' + q(q(weeks)))
  }
  await expectWeeks(2,24)
  // The 2nd Tuesday always belongs to a continuation week. Drop two days to
  // its right; start and end must both move by two days, retaining ISO metadata.
  const tuesday = 8 + (2 - new Date(iso(8)).getUTCDay() + 7) % 7
  await dragCalendarDay({evaluate,until,drag}, scope, seed.b, iso(tuesday), iso(tuesday+2))
  await expectValue(seed.b, {...seed.long, start:iso(4)+seed.long.start.slice(10), end:iso(26)+seed.long.end.slice(10)})
  await expectWeeks(4,26)
  await evaluate(el('[role=tab][title="月历"]') + '.focus()')
  await key('z','KeyZ',90,process.platform === 'darwin' ? 4 : 2)
  await expectValue(seed.b, seed.long)
  await expectWeeks(2,24)

  const crossMonth = 'Array.from(document.querySelectorAll(' + q(scope + ' [data-calendar-row="' + seed.c + '"]') + '))'
  await press(el('button[aria-label="Next month"]'))
  await until('Boolean(' + el('[data-calendar-date="' + seed.nextMonth + '-15"]') + ')')
  for (const suffix of ['-01','-02','-03']) {
    const day = q(seed.nextMonth + suffix)
    await until(crossMonth + '.some(s => s.dataset.segmentStart <= ' + day + ' && s.dataset.segmentEnd >= ' + day + ')')
  }
  assert.ok(await evaluate(crossMonth + '.every(s => s.dataset.segmentEnd <= ' + q(seed.spanning.end) + ')'))
  await press(el('button[aria-label="Previous month"]'))
  await expectWeeks(2,24)
  await expectValue(seed.c, seed.spanning)

  // Add a calendar through the UI to a separate title-only database.
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentId:space.id, parentTable:'space', title:'日历日期列回归'})
    const db = await api.createDatabase({parentId:page.id, parentTable:'block', inline:true,
      name:'日历日期列', schema:{title:{id:'title', name:'名称', type:'title'}}})
    return {page:page.id, block:db.block.id, collection:db.collection.id}
  })()`)
  const dbEl = selector => find('[data-block-id="' + fixture.block + '"] ' + selector)
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const calendarState = bundle + `.then(b => ({
    schema:b.collection.schema, format:b.views.find(v => v.type === 'calendar')?.format,
    rows:b.rows.map(r => ({id:r.id, properties:r.properties}))
  }))`
  const validBinding = calendarState + '.then(s => s.schema[s.format?.date_property]?.type === "date")'
  assert.deepEqual(Object.keys((await evaluate(calendarState)).schema), ['title'])
  const fixturePage = find('[data-sidebar-page-id="' + fixture.page + '"]')
  await press(fixturePage)
  await press(dbEl('button[title="新增视图"]'))
  await press(button(dbEl('[data-db-popup="addView"]'), 'Calendar'))
  await until(validBinding)
  const created = await evaluate(calendarState)
  assert.equal(Object.keys(created.schema).length, 2)
  assert.equal(created.rows.length, 0)
  const propertyId = created.format.date_property
  const targetDay = iso(12)
  const dayCell = '[data-calendar-date="' + targetDay + '"]'
  await press(dbEl(dayCell + ' button[title="在该日期新建条目"]'))
  await until(calendarState + '.then(s => s.rows.length === 1 && s.rows[0].properties[' + q(propertyId) + ']?.start === ' + q(targetDay) + ')')
  const row = (await evaluate(calendarState)).rows[0]
  await until('Boolean(' + dbEl(dayCell + ' [data-calendar-row="' + row.id + '"]') + ')')

  // Model a legacy calendar with neither a date column nor a configured date property.
  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await evaluate(`(async () => {
    const api = window.topia
    await api.deleteDatabaseProperty(${q(fixture.collection)}, ${q(propertyId)})
    const view = (await ${bundle}).views.find(v => v.type === 'calendar')
    const format = {...view.format}
    delete format.date_property
    format.properties = (format.properties ?? []).filter(p => p.property !== ${q(propertyId)})
    await api.updateDatabaseView(view.id, {format})
  })()`)
  const legacy = await evaluate(calendarState)
  assert.deepEqual(Object.keys(legacy.schema), ['title'])
  assert.equal(legacy.format.date_property, undefined)
  await press(fixturePage)
  const calendarTab = dbEl('[role="tab"][title="Calendar"]')
  await until('Boolean(' + calendarTab + ')')
  if (await evaluate(calendarTab + '.getAttribute("aria-selected") !== "true"')) await press(calendarTab)
  const repair = button(find('[data-block-id="' + fixture.block + '"]'), 'Add date property')
  await until('Boolean(' + repair + ') && !' + dbEl('[data-calendar-date]'))
  const beforeRepair = await evaluate(recent + '.then(tx => tx[0].id)')
  await press(repair)
  await until(validBinding)
  await until('Boolean(' + dbEl(dayCell) + ') && !' + repair)
  const repaired = await evaluate(calendarState)
  assert.equal(Object.keys(repaired.schema).length, 2)
  assert.deepEqual(repaired.rows, legacy.rows)
  assert.equal(await evaluate(recent + '.then(tx => tx[1].id)'), beforeRepair, 'One repair should create one history entry')
  await evaluate(calendarTab + '.focus()')
  await key('z','KeyZ',90,process.platform === 'darwin' ? 4 : 2)
  await until('Boolean(' + repair + ') && !' + dbEl('[data-calendar-date]'))
  assert.deepEqual(await evaluate(calendarState), legacy, 'Undo must restore the original schema, view format and rows')
}
