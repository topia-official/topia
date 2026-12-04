const assert = require('node:assert/strict')

module.exports = async function pageFind({ evaluate, until, point, click, key, command, escape }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const { id: parentId } = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId, parentTable: 'space', title: 'Find title token' })
    const other = await api.createPage({ parentId, parentTable: 'space', title: 'Sidebar-only token A.B' })
    const block = (type, title) => api.createBlock({ parentId: page.id, type, title })
    const first = await block('text', 'A.B')
    const split = await api.createBlock({ parentId: page.id, type: 'text',
      properties: { title: [['a.', [['b']]], ['B then A.b and AxB']] } })
    const code = await block('code', 'Find code token 中文检索 / 中文检索')
    const { collection, block: database } = await api.createDatabase({ parentId: page.id,
      parentTable: 'block', inline: true, name: 'Find records',
      schema: { title: { id: 'title', name: 'Name', type: 'title' } } })
    const row = await api.createDatabaseRow(collection.id, {}, 'Drawer record')
    const drawerText = await api.createBlock({ parentId: row.id, type: 'text', title: 'Drawer A.B' })
    for (let i = 0; i < 45; i++) await block('text', 'Filler paragraph ' + i)
    const last = await block('text', 'a.b')
    return { page: page.id, other: other.id, first: first.id, split: split.id, code: code.id,
      database: database.id, row: row.id, drawerText: drawerText.id, last: last.id }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const block = id => `[data-block-id="${id}"]`
  const pm = id => el(block(id) + ' .ln-pm-editor')
  const sidebar = id => el(`[data-sidebar-page-id="${id}"]`)
  const bar = '[data-page-find]'
  const control = label => el(`${bar} [aria-label="${label}"]`)
  const input = control('Find in page')
  const count = el(bar + ' [data-find-count]')
  const all = 'CSS.highlights.get("ln-page-find")'
  const current = 'CSS.highlights.get("ln-page-find-current")'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  async function open() {
    await key('f', 'KeyF', 70, mod)
    await until(`document.activeElement === ${input}`)
  }
  async function selectAll() {
    const event = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod }
    await command('Input.dispatchKeyEvent', { ...event, type: 'keyDown', commands: ['selectAll'] })
    await command('Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
  }
  async function search(text) {
    await press(input)
    await selectAll()
    await command('Input.insertText', { text })
    await until(`${input}.value === ${q(text)}`)
  }
  function expectCount(index, total) {
    return until(`JSON.stringify(${count}?.textContent.match(/[0-9]+/g)?.map(Number)) === '${q([index, total])}'`)
  }
  async function expectRange(index, total, id, text) {
    await expectCount(index, total)
    await until(`(() => {
      const ranges = Array.from(${current} ?? [])
      return ranges.length === 1 && ${pm(id)}.contains(ranges[0].commonAncestorContainer)
        && ranges[0].toString() === ${q(text)}
    })()`)
  }
  async function closed() {
    await until(`!${el(bar)} && !${all}?.size && !${current}?.size`)
  }
  const state = () => evaluate(`Promise.all([
    window.topia.getBlockSubtree(${q(fixture.page)}),
    window.topia.getBlockSubtree(${q(fixture.row)}),
    window.topia.getRecentTransactions(1).then(rows => rows[0].id)
  ])`)
  await press(sidebar(fixture.page))
  await until(`${sidebar(fixture.other)}?.textContent.includes('Sidebar-only token')`)
  await press(pm(fixture.first))
  await selectAll()
  await until('getSelection().toString() === "A.B"')
  const mainBefore = await state()
  await open()
  await until(`${input}.value === "A.B"`)
  await expectRange(1, 4, fixture.first, 'A.B')
  await until(`${all}?.size === 4 && Array.from(${all}).some(r => r.toString() === 'a.B'
    && r.startContainer !== r.endContainer && ${pm(fixture.split)}.contains(r.commonAncestorContainer))`)

  await key('Enter', 'Enter', 13)
  await expectRange(2, 4, fixture.split, 'a.B')
  await key('Enter', 'Enter', 13)
  await expectRange(3, 4, fixture.split, 'A.b')
  const bottomVisible = `(() => {
    const last = ${pm(fixture.last)}
    const rect = last.getBoundingClientRect()
    const viewport = last.closest('.topia-scroller').getBoundingClientRect()
    return rect.top >= viewport.top && rect.bottom <= viewport.bottom
  })()`
  assert.equal(await evaluate(bottomVisible), false, 'Last result should start offscreen')
  await key('Enter', 'Enter', 13)
  await expectRange(4, 4, fixture.last, 'a.b')
  await until(bottomVisible)
  await key('Enter', 'Enter', 13)
  await expectRange(1, 4, fixture.first, 'A.B')
  await key('Enter', 'Enter', 13, 8)
  await expectRange(4, 4, fixture.last, 'a.b')
  await key('g', 'KeyG', 71, mod)
  await expectRange(1, 4, fixture.first, 'A.B')
  await key('g', 'KeyG', 71, mod | 8)
  await expectRange(4, 4, fixture.last, 'a.b')
  await press(control('Next match'))
  await expectRange(1, 4, fixture.first, 'A.B')
  await press(control('Previous match'))
  await expectRange(4, 4, fixture.last, 'a.b')

  await search('Sidebar-only token')
  await expectCount(0, 0)
  await until(`!${all}?.size && !${current}?.size`)
  await search('Find title token')
  await expectCount(1, 1)
  await until(`Boolean(${el('main textarea[aria-label="Page title"][data-page-find-current]')})`)
  await search('Find code token')
  await expectCount(1, 1)
  await until(`Boolean(${el(block(fixture.code) + ' textarea[data-page-find-current]')})`)
  await search('中文检索')
  await expectCount(1, 2)
  const fragment = el('[data-page-find-native-highlight] > span')
  const field = el(block(fixture.code) + ' textarea')
  const visibleHit = `(() => {
    const hit = ${fragment}?.getBoundingClientRect()
    const bounds = ${field}.getBoundingClientRect()
    return hit && hit.width > 0 && hit.width < bounds.width
      && hit.left >= bounds.left && hit.right <= bounds.right
      && hit.top >= bounds.top && hit.bottom <= bounds.bottom
  })()`
  await until(visibleHit)
  const firstLeft = await evaluate(`${fragment}.getBoundingClientRect().left`)
  await key('Enter', 'Enter', 13)
  await expectCount(2, 2)
  await until(`${visibleHit} && ${fragment}.getBoundingClientRect().left > ${firstLeft}`)
  await escape()
  await closed()
  await until(`document.activeElement === ${pm(fixture.first)} && getSelection().toString() === 'A.B'`)
  assert.deepEqual(await state(), mainBefore, 'Main find changed persisted content or transaction history')

  await press(el(`${block(fixture.database)} [data-row-id="${fixture.row}"] button[aria-label="Open record"]`))
  const drawerEditor = pm(fixture.drawerText)
  await press(drawerEditor)
  const drawerBefore = await state()
  await open()
  await search('A.B')
  await expectRange(1, 1, fixture.drawerText, 'A.B')
  await escape()
  await closed()
  await until(`Boolean(${drawerEditor}?.closest('aside')) && document.activeElement === ${drawerEditor}`)
  // With both panes mounted, moving focus back to the page must change the search scope.
  await press(pm(fixture.first))
  await open()
  await search('A.B')
  await expectRange(1, 4, fixture.first, 'A.B')
  await press(control('Close find'))
  await closed()
  assert.deepEqual(await state(), drawerBefore, 'Side Peek find changed persisted content or transaction history')
  await press(el('main aside button[title*="关闭侧滑抽屉"]'))
  await until(`!${drawerEditor}`)
}
