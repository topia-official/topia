const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function tableWrapInteractions({ win, command, evaluate, until, point, click, key, escape }) {
  const initialNote = ['第一行说明', '详细记录 '.repeat(14), '', '末行保留'].join('\n')
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: 'Column wrapping' })
    const db = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true,
      name: 'Wrap fixture', schema: {
        title: { id: 'title', type: 'title', name: 'Name' },
        notes: { id: 'notes', type: 'text', name: 'Notes' },
        url: { id: 'url', type: 'url', name: 'URL' }
      } })
    const other = await api.createDatabaseView(db.collection.id, db.block.id, 'Compact table', 'table')
    const row = await api.createDatabaseRow(db.collection.id, {
      notes: ${JSON.stringify(initialNote)},
      url: 'https://example.test/' + 'unbroken'.repeat(16)
    }, '需要复核的长标题'.repeat(9))
    return { page: page.id, block: db.block.id, row: row.id, collection: db.collection.id,
      first: db.view.id, firstName: db.view.name, other: other.id }
  })()`)
  const scope = '[data-block-id="' + seed.block + '"] '
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const scoped = selector => find(scope + selector)
  const press = async element => {
    await until('Boolean(' + element + ')')
    await click(await point(element))
  }
  const openPage = () => press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  async function switchView(name) {
    const tab = scoped('[role="tab"][title="' + name + '"]')
    await until('Boolean(' + tab + ')')
    if (await evaluate(tab + '.getAttribute("aria-selected") !== "true"')) await press(tab)
    await until(tab + '?.getAttribute("aria-selected") === "true"')
  }
  function cell(property) {
    return scoped('td[data-row-id="' + seed.row + '"][data-property-id="' + property + '"]')
  }
  function visibleLines(property) {
    // Count distinct painted text lines; a tall row caused by another column is insufficient.
    return `(() => {
      const value = ${cell(property)}?.querySelector('[data-cell-value]')
      if (!value) return 0
      const range = document.createRange()
      range.selectNodeContents(value)
      return new Set([...range.getClientRects()].filter(r => r.width > 0 && r.height > 0)
        .map(r => Math.round(r.top))).size
    })()`
  }
  const expectLines = (property, wrapped) => until(visibleLines(property) + (wrapped ? ' > 1' : ' === 1'))
  const bundle = 'window.topia.getDatabaseBundle(' + JSON.stringify(seed.collection) + ')'
  function stored(view, property) {
    return bundle + '.then(b => Boolean(b.views.find(v => v.id === ' + JSON.stringify(view) +
      ').format.properties?.find(p => p.property === ' + JSON.stringify(property) + ')?.wrap))'
  }
  async function toggle(property, enable) {
    const header = 'th[data-column-id="' + property + '"] '
    await press(scoped(header + '[data-layer-trigger]'))
    const checkbox = scoped(header + ':popover-open input[type=checkbox]')
    await until('Boolean(' + checkbox + ')')
    assert.equal(await evaluate(checkbox + '.checked'), !enable)
    // Exercise the checkbox's native keyboard activation.
    await evaluate(checkbox + '.focus()')
    await key(' ', 'Space', 32)
    await until(checkbox + '?.checked === ' + enable)
    await escape()
    await until(stored(seed.first, property) + '.then(wrapped => wrapped === ' + enable + ')')
  }

  const savedNote = bundle + '.then(b => b.rows.find(row => row.id === ' + JSON.stringify(seed.row) + ').properties.notes)'
  async function editMiddleLine(original, replacement, commitKey) {
    const notes = cell('notes')
    const field = notes + '.querySelector("textarea[data-cell-editor=multiline]")'
    const focused = 'document.activeElement === ' + field
    await press(notes)
    await until(focused + ' && ' + notes + '.dataset.editing === "false"')
    // An expando on the selected IME target also verifies that editing keeps the same DOM node.
    await evaluate(field + '.dataset.testFocusIdentity = "before-edit"')
    await key('F2', 'F2', 113)
    await until(focused + ' && ' + notes + '.dataset.editing === "true"')
    assert.equal(await evaluate(field + '.dataset.testFocusIdentity'), 'before-edit')
    await evaluate('delete ' + field + '.dataset.testFocusIdentity')
    assert.equal(await evaluate(field + '.value'), original)
    const start = original.indexOf('详细记录')
    assert.ok(start > 0)
    const end = start + '详细记录'.length
    await evaluate(field + '.setSelectionRange(' + start + ', ' + end + ')')
    await command('Input.insertText', {text: replacement})
    const prefix = original.slice(0, start) + replacement
    const suffix = original.slice(end)
    const expectDraft = draft => until(focused + ' && ' + field + '.value === ' + JSON.stringify(draft))
    await expectDraft(prefix + suffix)

    // Exercise the renderer route used by the native Electron Edit menu.
    win.webContents.send('app:shortcut', 'workspace-undo')
    await expectDraft(original)
    win.webContents.send('app:shortcut', 'workspace-redo')
    await expectDraft(prefix + suffix)
    assert.equal(await evaluate(savedNote), original)

    await evaluate(field + '.setSelectionRange(' + prefix.length + ', ' + prefix.length + ')')
    const enter = {key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8}
    await command('Input.dispatchKeyEvent', {...enter, type: 'keyDown', text: '\r', unmodifiedText: '\r'})
    await command('Input.dispatchKeyEvent', {...enter, type: 'keyUp'})
    const result = prefix + '\n' + suffix
    await expectDraft(result)
    assert.equal(await evaluate(savedNote), original, 'Shift+Enter must leave the draft uncommitted')
    await key(commitKey, commitKey, commitKey === 'Enter' ? 13 : 9)
    await until(savedNote + '.then(value => value === ' + JSON.stringify(result) + ')')
    await until(notes + '.dataset.editing === "false"')
    return result
  }

  await openPage()
  await switchView(seed.firstName)
  const properties = ['title', 'notes', 'url']
  for (const property of properties) await expectLines(property, false)
  const rowHeight = cell('title') + '.parentElement.getBoundingClientRect().height'
  const before = await evaluate(rowHeight)
  for (const property of properties) {
    await toggle(property, true)
    await expectLines(property, true)
  }
  assert.ok(await evaluate(rowHeight) > before, 'Wrapping must increase row height')
  const wrappedNote = await editMiddleLine(initialNote, '换行视图修改', 'Enter')
  await switchView('Compact table')
  for (const property of properties) {
    await expectLines(property, false)
    assert.equal(await evaluate(stored(seed.other, property)), false)
  }

  const compactNote = await editMiddleLine(wrappedNote, '紧凑视图修改', 'Tab')

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await openPage()
  await switchView(seed.firstName)
  for (const property of properties) await expectLines(property, true)
  assert.equal(await evaluate(savedNote), compactNote)
  assert.equal(await evaluate(cell('notes') + '.querySelector("[data-cell-value]").textContent'), compactNote)
  // Disabling only notes must collapse its own text even while its neighbors keep the row tall.
  await toggle('notes', false)
  await expectLines('notes', false)
  await expectLines('title', true)
  await expectLines('url', true)
  await switchView('Compact table')
  for (const property of properties) await expectLines(property, false)
}
