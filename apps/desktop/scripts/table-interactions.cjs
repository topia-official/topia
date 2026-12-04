const assert = require('node:assert/strict')

module.exports = async function tableInteractions({ command, evaluate, until, point, click, escape, drag, key }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const parentId = (await api.createPage({parentTable:'space',parentId:space.id,title:'表格回归'})).id
    const { collection } = await api.createDatabase({ withExamples: true,
      parentId, parentTable: 'block', inline: true, name: 'Keyboard grid fixture'
    })
    for (const [id, type] of [['notes','text'], ['website','url'], ['expression','formula'], ['related','relation']]) {
      await api.addDatabaseProperty(collection.id, { id, name: id, type,
        ...(type === 'formula' ? { formula: { expression: '42' } } : {}),
        ...(type === 'relation' ? { relation: { collection_id: collection.id } } : {}) })
    }
    const blank = await api.createDatabaseRow(collection.id)
    return { id: collection.id, page: parentId, blank: blank.id }
  })()`)
  const grid = 'document.querySelector(\'table[aria-label="Keyboard grid fixture"]\')'
  const header = id => grid + '.querySelector(\'th[data-column-id="' + id + '"]\')'
  const cell = (r, id) => grid + '.tBodies[0].rows[' + r + '].querySelector(\'[data-property-id="' + id + '"]\')'
  const bundle = 'window.topia.getDatabaseBundle(' + JSON.stringify(seed.id) + ')'
  const press = (name, vk, mod = 0) => key(name, name, vk, mod)
  const active = expr => until('(' + expr + ').contains(document.activeElement)')
  async function menu(id, label) {
    await click(await point(header(id) + '.querySelector("button")'))
    const button = '[...' + header(id) + '.querySelectorAll(":popover-open button")].find(b => b.textContent === ' + JSON.stringify(label) + ')'
    await until('Boolean(' + button + ')')
    await click(await point(button))
  }

  const sidebar = 'document.querySelector(' + JSON.stringify('[data-sidebar-page-id="' + seed.page + '"]') + ')'
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  await until(grid + '?.tBodies[0]?.rows.length === 3')
  const firstId = await evaluate(cell(0, 'title') + '.dataset.rowId')
  const persistedTitle = bundle + '.then(b => b.rows.find(r => r.id === ' + JSON.stringify(firstId) + ').properties.title[0]?.[0]'
  await click(await point(cell(0, 'title'), 'left'))
  await active(cell(0, 'title'))
  await press('ArrowRight', 39)
  await active(cell(0, 'status'))
  await press('ArrowDown', 40)
  await press('Tab', 9, 8)
  await active(cell(1, 'title'))
  await press('ArrowUp', 38)
  await press('ArrowRight', 39, 8)
  assert.equal(await evaluate(grid + '.querySelectorAll(\'[aria-selected="true"]\').length'), 2)
  await press('Home', 36)
  await press('Enter', 13)
  await until('document.activeElement === ' + cell(0, 'title') + '.querySelector("textarea[data-cell-editor]")')
  await command('Input.insertText', { text: 'Grid persisted title' })
  await press('Enter', 13)
  await until(persistedTitle + ' === "Grid persisted title")')
  await active(cell(1, 'title'))
  await press('ArrowUp', 38)
  await press('F2', 113)
  await command('Input.insertText', { text: 'Discard this draft' })
  await escape()
  await active(cell(0, 'title'))
  assert.equal(await evaluate(cell(0, 'title') + '.querySelector("textarea[data-cell-editor]").value'), 'Grid persisted title')

  const blankRow = grid + '.querySelector(' + JSON.stringify('[data-row-id="' + seed.blank + '"]') + ').parentElement.sectionRowIndex'
  const blank = await evaluate(blankRow)
  await click(await point(cell(blank, 'notes')))
  assert.equal(await evaluate(cell(blank, 'notes') + '.textContent.trim()'), '')
  await press('Enter', 13)
  await until('document.activeElement === ' + cell(blank, 'notes') + '.querySelector("textarea[data-cell-editor]")')
  assert.equal(await evaluate('document.activeElement.value'), '')
  await command('Input.insertText', {text: 'Temporary note'})
  await press('Tab', 9)
  await active(cell(blank, 'website'))
  await press('Tab', 9, 8)
  await press('Delete', 46)
  await until(bundle + '.then(b => b.rows.find(r => r.id === ' + JSON.stringify(seed.blank) + ').properties.notes === null)')
  await until(cell(blank, 'notes') + '.textContent.trim() === ""')

  await click(await point(cell(blank, 'done')))
  await press('Enter', 13)
  await active(cell(blank, 'done') + '.querySelector("input")')
  assert.equal(await evaluate('document.activeElement.checked'), false)
  await key(' ', 'Space', 32)
  await until(bundle + '.then(b => b.rows.find(r => r.id === ' + JSON.stringify(seed.blank) + ').properties.done === true)')
  await press('Tab', 9)
  await active(cell(blank, 'notes'))

  // Date and formula dialogs have their own tab order. After dismissal the grid resumes navigation.
  const schema = await evaluate(bundle + '.then(b => b.collection.schema)')
  const columns = await evaluate('[...' + grid + '.tHead.querySelectorAll("[data-column-id]")].map(c => c.dataset.columnId)')
  for (const [i, id] of columns.entries()) {
    for (const step of [-1, 1]) {
      const rowIndex = 1
      const flat = rowIndex * columns.length + i + step
      const destination = cell(Math.floor(flat / columns.length), columns[flat % columns.length])
      await click(await point(cell(rowIndex, id), 'left'))
      if (await evaluate(cell(rowIndex, id) + '.dataset.editing === "false"')) await press('Enter', 13)
      await until(cell(rowIndex, id) + '.dataset.editing === "true"')
      if (schema[id].type === 'date') {
        const panel = cell(rowIndex, id) + '.querySelector(\'[data-db-popup="date"]:popover-open\')'
        const control = name => panel + '.querySelector(' + JSON.stringify('input[aria-label="' + name + '"]') + ')'
        const [from, to] = step < 0 ? ['Include time', 'Enable end date'] : ['Enable end date', 'Include time']
        await until('Boolean(' + panel + ')')
        await evaluate(control(from) + '.focus()')
        await press('Tab', 9, step < 0 ? 8 : 0)
        await until('document.activeElement === ' + control(to))
        await escape()
        await until('!' + panel + ' && ' + cell(rowIndex, id) + '.dataset.editing === "false"')
        await active(cell(rowIndex, id))
      } else if (schema[id].type === 'formula') {
        const panel = cell(rowIndex, id) + '.querySelector(\'[data-db-popup="formula"]:popover-open\')'
        const textarea = panel + '.querySelector("textarea")'
        const search = panel + '.querySelector("input[type=search]")'
        await until('document.activeElement === ' + textarea)
        if (step < 0) await evaluate(search + '.focus()')
        await press('Tab', 9, step < 0 ? 8 : 0)
        await until('document.activeElement === ' + (step < 0 ? textarea : search))
        await escape()
        await until('!' + panel + ' && ' + cell(rowIndex, id) + '.dataset.editing === "false"')
        await active(cell(rowIndex, id))
      }
      await press('Tab', 9, step < 0 ? 8 : 0)
      await active(destination)
    }
  }

  // Real IME entry on the first keystroke, rectangular drag, clipboard and one-step undo.
  await click(await point(cell(0, 'notes')))
  await command('Input.imeSetComposition', {text: 'shou', selectionStart: 4, selectionEnd: 4})
  await command('Input.insertText', {text: '首格中文'})
  await press('Tab', 9)
  await until(bundle + '.then(b => b.rows[0].properties.notes === "首格中文")')
  const startCell = cell(0, 'notes')
  const endCell = cell(1, 'website')
  const rangeState = () => evaluate(bundle + '.then(b => b.rows.slice(0,2).map(r => [r.properties.notes, r.properties.website]))')
  const beforeRange = await rangeState()
  await point(endCell)
  const start = await point(startCell, 'left')
  const end = await point(endCell, 'left')
  await drag(start, end)
  await until(grid + '.querySelectorAll(\'[aria-selected="true"]\').length === 4')
  const pasted = '"甲\n乙"\thttps://a.example\n"丙""丁"\thttps://b.example'
  await evaluate('(() => { const data = new DataTransfer(); data.setData("text/plain", ' + JSON.stringify(pasted) + '); document.activeElement.dispatchEvent(new ClipboardEvent("paste", {bubbles:true,cancelable:true,clipboardData:data})) })()')
  await until(bundle + '.then(b => b.rows[1].properties.notes === \'丙"丁\')')
  assert.deepEqual(await rangeState(), [['甲\n乙','https://a.example'], ['丙"丁','https://b.example']])
  const copied = await evaluate('(() => { const data = new DataTransfer(); document.activeElement.dispatchEvent(new ClipboardEvent("copy", {bubbles:true,cancelable:true,clipboardData:data})); return data.getData("text/plain") })()')
  assert.equal(copied, pasted)
  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until(bundle + '.then(b => b.rows[0].properties.notes === "首格中文")')
  assert.deepEqual(await rangeState(), beforeRange)

  const newRow = grid + '.tFoot.querySelector("button[data-add-table-row] span")'
  const addPoint = await point(newRow)
  assert.ok(await evaluate(newRow + '.parentElement.contains(document.elementFromPoint(' + addPoint.x + ',' + addPoint.y + '))'), 'New page button must be reachable')
  await click(addPoint)
  await until(grid + '.tBodies[0].rows.length === 4')
  await until('document.activeElement.closest("td")?.dataset.editing === "true"')
  await command('Input.insertText', {text:'新建记录'})
  await press('Enter', 13)
  await until(bundle + '.then(b => b.rows.some(r => r.properties.title?.[0]?.[0] === "新建记录"))')

  await click(await point(cell(3, 'notes')))
  await evaluate('(() => { const data = new DataTransfer(); data.setData("text/plain","末行\\n追加甲\\n追加乙"); document.activeElement.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData:data})) })()')
  await until(bundle+'.then(b=>b.rows.length===6 && b.rows.some(r=>r.properties.notes==="追加乙"))')
  await key('z','KeyZ',90,mod)
  await until(bundle+'.then(b=>b.rows.length===4 && !b.rows.some(r=>r.properties.notes==="末行"))')

  await click(await point(header('notes') + '.querySelector("button")'))
  const rename = header('notes') + '.querySelector(":popover-open input")'
  await until('document.activeElement === ' + rename)
  await command('Input.insertText', {text: 'Renamed notes'})
  await press('Enter', 13)
  await until(bundle + '.then(b => b.collection.schema.notes.name === "Renamed notes")')
  await until(header('notes') + '.querySelector("button").textContent === "Renamed notes"')
  await menu('notes', 'Delete property')
  const confirm = '[...' + header('notes') + '.querySelectorAll(":popover-open button")].find(b => b.textContent === "Confirm delete property")'
  await click(await point(confirm))
  await until(bundle + '.then(b => !b.collection.schema.notes)')
  await until('!' + header('notes'))

  const resize = header('title') + '.querySelector(\'[role="separator"]\')'
  const before = await evaluate(header('title') + '.offsetWidth')
  const from = await point(resize)
  await drag(from, {x: from.x + 48, y: from.y})
  await until(bundle + '.then(b => b.views[0].format.properties.find(c => c.property === "title").width === ' + (before + 48) + ')')
  await until(header('title') + '.offsetWidth === ' + (before + 48))
  assert.ok(await evaluate(header('status') + '.querySelector("svg") !== null'))
  await menu('status', 'Move right')
  await until(grid + '.tHead.rows[0].cells[2].dataset.columnId === "status"')
  await menu('status', 'Sort ascending')
  await until(bundle + '.then(b => b.views[0].query.sorts[0]?.property === "status")')
  await menu('status', 'Hide column')
  await until('!' + header('status'))
  await click(await point(grid + '.querySelector(\'button[title="新增属性列"]\')'))
  const restore = '[...' + grid + '.querySelectorAll("button")].find(b => b.textContent === "Show Status")'
  await click(await point(restore))
  await until('Boolean(' + header('status') + ')')
  await require('./table-range-safety.cjs')({ evaluate, until, point, click, key })
}
