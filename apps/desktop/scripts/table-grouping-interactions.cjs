const assert = require('node:assert/strict')

module.exports = async function tableGroupingInteractions({ command, evaluate, until, point, move, click, drag, key, escape }) {
  const q = JSON.stringify
  const statusId = 'workflow'
  const statuses = ['Zulu', 'Amber', 'Middle']
  const options = statuses.map((value, index) => ({ id: 'status_' + index, value, color: 'gray' }))
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Table grouping regression' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: 'Grouped records',
      schema: {
        title: { id: 'title', type: 'title', name: 'Name' },
        ${q(statusId)}: { id: ${q(statusId)}, type: 'status', name: 'Workflow', options: ${q(options)} }
      }
    })
    const ids = []
    for (const [index, status] of ${q([...statuses.slice(0, 2), null])}.entries()) {
      const properties = status === null ? {} : { [${q(statusId)}]: status }
      ids.push((await api.createDatabaseRow(db.collection.id, properties, 'Record ' + (index + 1))).id)
    }
    return { page: page.id, block: db.block.id, collection: db.collection.id, view: db.view.id, ids }
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + fixture.block + '"] '
  const el = selector => find(scope + selector)
  const grid = el('table[role="grid"]')
  const groupButton = el('button[aria-label="Group table"]')
  const popup = '[data-db-popup="tableGroup"]:popover-open'
  const panel = el(popup)
  const property = el(popup + ' select[aria-label="Group by property"]')
  const order = el(popup + ' select[aria-label="Group order"]')
  const hideEmpty = el(popup + ' input[type="checkbox"][aria-label="Hide empty groups"]')
  const bulkToolbar = el('[role="toolbar"][aria-label="Selected rows"]')
  const rowSelector = 'tr[data-table-row-id]'
  const headerSelector = 'tr[data-table-group]'
  const row = id => el(rowSelector + '[data-table-row-id="' + id + '"]')
  const checkbox = id => row(id) + '?.querySelector(\'input[aria-label^="Select row "]\')'
  const titleCell = id => row(id) + '?.querySelector(\'[role="gridcell"][data-property-id="title"]\')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const storedGroup = bundle + '.then(b => b.views.find(v => v.id === ' + q(fixture.view) + ').query.group_by)'
  const storedRows = bundle + '.then(b => b.rows.map(({ id, properties }) => [id, properties]).sort(([a], [b]) => a.localeCompare(b)))'
  const visibleIds = 'Array.from(' + grid + '?.querySelectorAll(' + q(rowSelector) + ') ?? [], tr => tr.dataset.tableRowId)'
  const groups = `(() => {
    const table = ${grid}
    return Array.from(table?.querySelectorAll(${q(headerSelector)}) ?? [], header => {
      const rows = []
      for (let next = header.nextElementSibling; next?.matches(${q(rowSelector)}); next = next.nextElementSibling) {
        rows.push(next.dataset.tableRowId)
      }
      return { key: header.dataset.tableGroup, label: header.textContent, rows }
    })
  })()`
  const groupHeader = group => el(headerSelector + '[data-table-group=' + q(group.key) + ']')
  const groupControl = (group, attribute) => groupHeader(group) + '?.querySelector("button[' + attribute + ']")'

  async function press(expr, edge) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr, edge)
    await move(position)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + position.x + ',' + position.y + '))'),
      'Control must be reachable: ' + expr)
    await click(position)
  }
  async function openSettings() {
    if (!await evaluate('Boolean(' + panel + ')')) await press(groupButton)
    await until(property + '?.getAttribute("aria-disabled") === "false"')
  }
  async function closeSettings() {
    if (await evaluate('Boolean(' + panel + ')')) await escape()
    await until('!(' + panel + ')')
  }
  async function selectValue(select, value) {
    await openSettings()
    await until('Boolean(' + select + ')')
    await evaluate(select + '.focus()')
    await until('document.activeElement === ' + select)
    const initial = await evaluate(`(() => {
      const select = ${select}
      const options = Array.from(select.options).filter(option => !option.disabled)
      const target = options.find(option => option.value === ${q(value)})
      const label = option => option.label.trim().toLowerCase()
      if (!target) throw new Error('Missing grouping option: ' + ${q(value)})
      const initial = label(target)[0]
      if (options.some(option => option !== target && label(option).startsWith(initial))) {
        throw new Error('Grouping option needs a unique keyboard initial: ' + target.label)
      }
      return initial
    })()`)
    // Drive Chromium's select typeahead without opening the OS-owned menu.
    await command('Input.dispatchKeyEvent', { type: 'char', text: initial, key: initial })
  }
  async function setHideEmpty(checked) {
    await openSettings()
    await until('Boolean(' + hideEmpty + ')')
    if (await evaluate(hideEmpty + '.checked') !== checked) await press(hideEmpty)
    await until(storedGroup + '.then(g => Boolean(g?.hide_empty) === ' + checked + ')')
    await closeSettings()
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await until(visibleIds + '.length === 3')
  assert.deepEqual(await evaluate(groups), [])
  const originalRows = await evaluate(storedRows)

  await selectValue(property, statusId)
  await until(storedGroup + '.then(g => g?.property === ' + q(statusId) + ')')
  await openSettings()
  assert.deepEqual(await evaluate('Array.from(' + order + '.options, option => option.value).sort()'),
    ['ascending', 'default', 'descending'])
  assert.equal(await evaluate(order + '.value'), 'default')
  await setHideEmpty(false)
  await until(groups + '.length === 4')
  const headers = await evaluate(groups)
  const [zulu, amber, middle] = statuses.map(status => headers.find(group => group.label.includes(status)))
  assert.deepEqual(zulu?.rows, [fixture.ids[0]])
  assert.deepEqual(amber?.rows, [fixture.ids[1]])
  assert.deepEqual(middle?.rows, [])
  const unassigned = headers.find(group => ![zulu, amber, middle].includes(group))
  assert.deepEqual(unassigned?.rows, [fixture.ids[2]])
  assert.ok(unassigned.label.includes('No Workflow'))
  assert.deepEqual(headers.map(group => group.key), [zulu, amber, middle, unassigned].map(group => group.key))

  await setHideEmpty(true)
  await until(groups + '.length === 3')
  assert.deepEqual((await evaluate(groups)).map(g => g.key).sort(), [zulu, amber, unassigned].map(g => g.key).sort())
  await selectValue(order, 'ascending')
  await until(storedGroup + '.then(g => g?.sort === "ascending" && g.hide_empty === true)')
  await closeSettings()
  await until('JSON.stringify(' + groups + '.map(g => g.key)) === ' + q(q([amber.key, zulu.key, unassigned.key])))

  const [first, second] = (await evaluate(groups)).map(group => group.rows[0])
  await press(titleCell(first), 'left')
  await until(titleCell(first) + '?.contains(document.activeElement)')
  await key('ArrowDown', 'ArrowDown', 40)
  await until(titleCell(second) + '?.contains(document.activeElement)')
  await key('ArrowUp', 'ArrowUp', 38)
  await until(titleCell(first) + '?.contains(document.activeElement)')

  await press(checkbox(fixture.ids[0]))
  await until(checkbox(fixture.ids[0]) + '?.checked && Boolean(' + bulkToolbar + ')')
  const toggle = groupControl(zulu, 'data-group-toggle')
  await until(toggle + '?.getAttribute("aria-expanded") === "true"')
  await press(toggle)
  await until(toggle + '?.getAttribute("aria-expanded") === "false" && !(' + row(fixture.ids[0]) + ') && !(' + bulkToolbar + ')')
  assert.deepEqual((await evaluate(visibleIds)).sort(), fixture.ids.slice(1).sort())
  await until(storedGroup + '.then(g => g?.collapsed?.includes(' + q(zulu.key) + '))')
  await press(toggle)
  await until(toggle + '?.getAttribute("aria-expanded") === "true" && ' + checkbox(fixture.ids[0]) + '?.checked === false && !(' + bulkToolbar + ')')

  await until(storedGroup + '.then(g => !g?.collapsed?.includes(' + q(zulu.key) + '))')

  await setHideEmpty(false)
  await until(groups + '.length === 4')
  await press(groupControl(middle, 'data-group-create'))
  await until(storedRows + '.then(rows => rows.length === 4)')
  const addedRows = await evaluate(storedRows)
  const added = addedRows.find(([id]) => !fixture.ids.includes(id))
  assert.equal(added?.[1][statusId], statuses[2])
  assert.deepEqual(addedRows.filter(([id]) => id !== added[0]), originalRows)
  const [addedId] = added
  const inMiddle = groups + '.some(g => g.key === ' + q(middle.key) + ' && g.rows.length === 1 && g.rows[0] === ' + q(addedId) + ')'
  await until(inMiddle)

  // Leave any new-title editor before invoking workspace undo.
  await press(groupButton)
  await closeSettings()
  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until(storedRows + '.then(rows => JSON.stringify(rows) === ' + q(q(originalRows)) + ')')
  await until('!(' + row(addedId) + ')')
  await key('z', 'KeyZ', 90, mod | 8)
  await until(storedRows + '.then(rows => JSON.stringify(rows) === ' + q(q(addedRows)) + ')')
  await until(inMiddle)

  // Dragging a record onto another group's header updates the grouping property in one edit.
  const moved = fixture.ids[0]
  const grip = row(moved) + '?.querySelector(\'button[draggable="true"]\')'
  const dropOn = groupControl(amber, 'data-group-toggle')
  await point(dropOn)
  const from = await point(grip)
  const to = await point(dropOn)
  await drag(from, to)
  await until(storedRows + '.then(rows => rows.some(([id, properties]) => id === ' + q(moved) + ' && properties.workflow === "Amber"))')
  await until(groups + '.some(g => g.key === ' + q(amber.key) + ' && g.rows.includes(' + q(moved) + '))')
  await key('z', 'KeyZ', 90, mod)
  await until(storedRows + '.then(rows => JSON.stringify(rows) === ' + q(q(addedRows)) + ')')
  await until(groups + '.some(g => g.key === ' + q(zulu.key) + ' && g.rows.includes(' + q(moved) + '))')

  await selectValue(property, '')
  await until(storedGroup + '.then(g => g == null)')
  await closeSettings()
  await until(groups + '.length === 0 && ' + visibleIds + '.length === 4')
  assert.deepEqual((await evaluate(visibleIds)).sort(), [...fixture.ids, addedId].sort())
  assert.deepEqual(await evaluate(storedRows), addedRows)
}
