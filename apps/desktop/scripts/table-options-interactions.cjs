const assert = require('node:assert/strict')

module.exports = async function tableOptions({ command, evaluate, until, point, move, click, drag, key, escape }) {
  const q = JSON.stringify
  const labels = ['报告草稿', '复核', '报告完成']
  const [draft, review, done] = labels
  const schemaOptions = prefix => labels.map((value, i) => ({
    id: prefix + i, value, color: ['gray', 'orange', 'green'][i]
  }))
  // Shared labels, distinct option IDs. A change to one column must be scoped to it.
  const base = {
    phase: schemaOptions('phase_'),
    tags: schemaOptions('tag_'),
    rows: [[review, [draft, review]], [draft, [done, draft]], [draft, [draft]], [null, []]]
  }
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentId: space.id, parentTable: 'space', title: '选项管理回归'})
    const db = await api.createDatabase({parentId: page.id, parentTable: 'block', inline: true, name: '记录状态',
      schema: {title: {id:'title', name:'记录', type:'title'},
        phase: {id:'phase', name:'阶段', type:'select', options:${q(base.phase)}},
        tags: {id:'tags', name:'标签', type:'multi_select', options:${q(base.tags)}}}})
    const ids = []
    for (const [index, [phase, tags]] of ${q(base.rows)}.entries()) {
      ids.push((await api.createDatabaseRow(db.collection.id, {phase, tags}, '记录 ' + (index + 1))).id)
    }
    return {page: page.id, block: db.block.id, collection: db.collection.id, ids}
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const el = selector => find('[data-block-id="' + fixture.block + '"] ' + selector)
  const pageTitle = find('[data-page-header="' + fixture.page + '"] textarea[aria-label="Page title"]')
  const cell = (prop, index) => el('[data-row-id="' + fixture.ids[index] + '"][data-property-id="' + prop + '"]')
  const picker = prop => el('[data-db-popup="' + (prop === 'phase' ? 'select' : 'multi_select') + '"]:popover-open')
  const editor = el('[data-db-popup="optionEditor"]:popover-open')
  const field = editor + '?.querySelector(\'input[aria-label="Option name"]\')'
  const editorButton = label => 'Array.from(' + editor + '?.querySelectorAll("button") ?? []).find(b => (b.getAttribute("aria-label") || b.textContent.trim()) === ' + q(label) + ')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const snapshot = bundle + `.then(b => {
    const options = prop => b.collection.schema[prop].options.map(({id,value,color}) => ({id,value,color}))
    const rows = ${q(fixture.ids)}.map(id => {
      const props = b.rows.find(r => r.id === id).properties
      return [props.phase ?? null, props.tags]
    })
    return {phase:options('phase'), tags:options('tags'), rows}
  })`
  const expectState = expected => until(snapshot + '.then(state => JSON.stringify(state) === ' + q(q(expected)) + ')')
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    const pos = await point(expr, edge)
    await move(pos)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), 'Control must be reachable: ' + expr)
    await click(pos)
  }
  async function closeLayers() {
    for (const layer of [editor, picker('phase'), picker('tags')]) {
      if (await evaluate('Boolean(' + layer + ')')) {
        await escape()
        await until('!(' + layer + ')')
      }
    }
  }
  async function openPicker(prop, index = 0) {
    await closeLayers()
    await press(cell(prop, index), 'left')
    await until('Boolean(' + picker(prop) + '?.querySelector("[role=combobox]"))')
  }
  async function edit(prop, label, index = 0) {
    await openPicker(prop, index)
    const more = picker(prop) + '.querySelector(' + q('button[aria-label="Edit option ' + label + '"]') + ')'
    await press(more)
    await until(field + '?.value === ' + q(label))
  }
  async function expectChoices(prop, ordered, selected) {
    const list = 'Array.from(' + picker(prop) + '?.querySelectorAll(\'[role="option"][data-choice^="option:"]\') ?? [])'
    const choices = list + '.map(b => ({ label: b.textContent.replace(/✓/g,"").trim(), selected:b.getAttribute("aria-selected")==="true" }))'
    await until('JSON.stringify(' + choices + ') === ' + q(q(ordered.map(label => ({ label, selected: selected.includes(label) })))))
  }
  async function renameDraft(name) {
    await press(field)
    await until('document.activeElement === ' + field)
    await evaluate(field + '.select()')
    await until(field + '.selectionStart === 0 && ' + field + '.selectionEnd === ' + field + '.value.length')
    await command('Input.insertText', {text:name})
    await until(field + '?.value === ' + q(name))
  }
  async function undo(expected) {
    await closeLayers()
    // Route the keyboard shortcut to workspace history instead of an input's edit history.
    await evaluate(el('th[data-column-id="phase"] button[data-layer-trigger]') + '.focus()')
    await key('z', 'KeyZ', 90, mod)
    await expectState(expected)
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await expectState(base)

  const header = el('th[data-column-id="phase"] button[data-layer-trigger]')
  const columnMenu = el('[data-db-popup="column"]:popover-open')
  const headerOptions = el('[data-db-popup="columnOptions"]:popover-open')
  const editProperty = 'Array.from(' + columnMenu + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === "Edit property")'
  const headerSearch = headerOptions + '?.querySelector("[role=combobox]")'
  await press(header)
  await press(editProperty)
  await until('document.activeElement === ' + headerSearch)
  const optionRow = id => headerOptions + '?.querySelector(' + q('[data-option-row="' + id + '"] [role=option]') + ')'
  await press(optionRow(base.phase[0].id))
  await until(field + '?.value === ' + q(draft))
  await renameDraft('表头改名')
  await press(editorButton('Color blue'))
  await press(editorButton('Save changes'))
  const headerRenamed = structuredClone(base)
  Object.assign(headerRenamed.phase[0], {value:'表头改名', color:'blue'})
  headerRenamed.rows[1][0] = headerRenamed.rows[2][0] = '表头改名'
  await expectState(headerRenamed)
  await until('Boolean(' + headerOptions + ') && !' + editor)

  await press(headerOptions + '?.querySelector(' + q('button[aria-label="Add option"]') + ')')
  await command('Input.insertText', {text:'待归档'})
  await press(headerOptions + '?.querySelector(' + q('[data-choice="create"]') + ')')
  await until(snapshot + '.then(s => s.phase.at(-1)?.value === "待归档")')
  const schemaOnly = await evaluate(snapshot)
  assert.deepEqual(schemaOnly.rows, headerRenamed.rows, 'Adding a choice from a column must not assign it to any record')
  await escape()
  await until('!' + headerOptions + ' && Boolean(' + columnMenu + ')')
  await escape()
  await until('!' + columnMenu)
  await undo(headerRenamed)
  await undo(base)

  await press(header)
  await press(editProperty)
  await press(optionRow(base.phase[1].id))
  await until('Boolean(' + editor + ')')
  await press(pageTitle, 'left')
  await until('!' + editor + ' && !' + headerOptions + ' && !' + columnMenu)

  // Editing an unselected choice must not select it or change another record.
  await edit('phase', draft)
  await expectState(base)
  await renameDraft('取消的名称')
  await key('Tab', 'Tab', 9)
  await until(editor + '?.contains(document.activeElement) && document.activeElement !== ' + field)
  await press(editorButton('Color blue'))
  await escape()
  await until('!' + editor)
  await expectChoices('phase', labels, [review])
  await expectState(base)

  await edit('phase', draft)
  await renameDraft('忽略此更改')
  await press(pageTitle, 'left')
  await until('!' + editor)
  await expectState(base)

  const renamed = structuredClone(base)
  const newLabel = '待确认'
  Object.assign(renamed.phase[0], {value:newLabel, color:'blue'})
  renamed.rows[1][0] = renamed.rows[2][0] = newLabel
  await edit('phase', draft)
  await renameDraft(newLabel)
  await press(editorButton('Color blue'))
  await press(editorButton('Save changes'))
  await until('!' + editor)
  await expectState(renamed)
  await openPicker('phase', 1)
  await expectChoices('phase', [newLabel, review, done], [newLabel])
  await undo(base)
  await openPicker('phase', 1)
  await expectChoices('phase', labels, [draft])

  const moved = structuredClone(base)
  moved.tags = [base.tags[1], base.tags[0], base.tags[2]]
  await edit('tags', review)
  await press(editorButton('Move up'))
  await until('!' + editor)
  await expectState(moved)
  await openPicker('tags')
  await expectChoices('tags', [review, draft, done], [draft, review])
  await edit('tags', review)
  await press(editorButton('Move down'))
  await until('!' + editor)
  await expectState(base)
  await openPicker('tags')
  await expectChoices('tags', labels, [draft, review])

  const deleted = structuredClone(base)
  deleted.tags = deleted.tags.slice(1)
  for (const row of deleted.rows) row[1] = row[1].filter(label => label !== draft)
  await edit('tags', draft)
  await press(editorButton('Delete option'))
  await until('Boolean(' + editorButton('Confirm delete') + ')')
  await expectState(base)
  await press(editorButton('Cancel'))
  await until('Boolean(' + editorButton('Delete option') + ') && !(' + editorButton('Confirm delete') + ')')
  await expectState(base)
  await press(editorButton('Delete option'))
  await press(editorButton('Confirm delete'))
  await until('!' + editor)
  await expectState(deleted)
  await openPicker('tags', 1)
  await expectChoices('tags', [review, done], [done])
  await undo(base)
  await openPicker('tags', 2)
  await expectChoices('tags', labels, [draft])

  // Create from a nonempty select cell: one undo must restore its previous
  // selection and remove the newly created schema option in the same step.
  const fresh = '待客户反馈'
  await openPicker('phase')
  const search = picker('phase') + '.querySelector("[role=combobox]")'
  await press(search)
  await command('Input.insertText', {text:fresh})
  const create = picker('phase') + '.querySelector(\'[role=option][data-choice="create"]\')'
  await until('Boolean(' + create + '?.textContent.includes(' + q(fresh) + '))')
  await press(create)
  await until(snapshot + '.then(s => s.phase.length === 4 && s.rows[0][0] === ' + q(fresh) + ')')
  const actual = await evaluate(snapshot)
  const added = actual.phase.find(option => option.value === fresh)
  assert.ok(added?.id && !base.phase.some(option => option.id === added.id), 'New option has its own stable ID')
  const created = structuredClone(base)
  created.phase.push(added)
  created.rows[0][0] = fresh
  assert.deepEqual(actual, created)
  await undo(base)
  await openPicker('phase')
  await expectChoices('phase', labels, [review])
  await closeLayers()

  // Only options 0 and 2 match. Dropping 2 before 0 must move the same stable
  // ID in the full schema, keeping the hidden option and every row's tags.
  await openPicker('tags')
  const tagSearch = picker('tags') + '.querySelector("[role=combobox]")'
  await press(tagSearch)
  await command('Input.insertText', {text:'报告'})
  await expectChoices('tags', [draft, done], [draft])
  const dragButton = id => picker('tags') + '.querySelector(' +
    q('[data-option-row="' + id + '"] [role="option"][draggable="true"]') + ')'
  const source = dragButton(base.tags[2].id)
  const target = dragButton(base.tags[0].id)
  const from = await point(source)
  const to = await evaluate('(() => { const r = ' + target + '.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 4 } })()')
  for (const [button, pos] of [[source, from], [target, to]]) {
    assert.ok(await evaluate(button + '.contains(document.elementFromPoint(' + pos.x + ',' + pos.y + '))'), 'Native option drag endpoint must be reachable')
  }
  await drag(from, to)
  await expectChoices('tags', [done, draft], [draft])
  const reordered = {...base, tags: [base.tags[2], base.tags[0], base.tags[1]]}
  await expectState(reordered)
  await undo(base)
  await openPicker('tags')
  await expectChoices('tags', labels, [draft, review])
  await closeLayers()

  // Exercise the record property surface and the real dismissal stack. Editing
  // the active keyboard choice must leave this record's selected value alone.
  await press(cell('title', 0) + '.querySelector(\'button[aria-label="Open record"]\')')
  const drawer = 'main aside:has([data-page-header="' + fixture.ids[0] + '"])'
  const record = find(drawer + ' fieldset[aria-label="Record properties"]')
  const phase = find(drawer + ' [data-db-popup="select"]:popover-open')
  const nested = find(drawer + ' [data-db-popup="optionEditor"]:popover-open')
  await press(record + '?.querySelector(\'button[aria-label="阶段"][data-layer-trigger]\')')
  const recordSearch = phase + '?.querySelector("[role=combobox]")'
  await until('document.activeElement === ' + recordSearch)
  await command('Input.insertText', {text:draft})
  const activeChoice = 'document.getElementById(' + recordSearch + '.getAttribute("aria-activedescendant"))'
  await until(activeChoice + '?.closest("[data-option-row]")?.dataset.optionRow === ' + q(base.phase[0].id) +
    ' && ' + activeChoice + '.getAttribute("aria-selected") === "false"')
  await key('ArrowRight', 'ArrowRight', 39)
  const nestedName = nested + '?.querySelector(\'input[aria-label="Option name"]\')'
  await until(nestedName + '?.value === ' + q(draft) + ' && document.activeElement === ' + nestedName)
  await expectState(base)
  await escape()
  await until('!' + nested + ' && Boolean(' + phase + ') && document.activeElement === ' + recordSearch)
  await escape()
  await until('!' + phase + ' && Boolean(' + record + ')')
  assert.ok(await evaluate(record + '.querySelector(\'button[aria-label="阶段"]\').textContent.includes(' + q(review) + ')'))
  await escape()
  await until('!' + record)
  await expectState(base)

}
