const assert = require('node:assert/strict')

module.exports = async function tableMoveRecords({ command, evaluate, until, point, click, escape, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const sourcePage = await api.createPage({ parentId: space.id, parentTable: 'space', title: '待处理页面' })
    const targetPage = await api.createPage({ parentId: space.id, parentTable: 'space', title: '已整理页面' })
    const title = { id: 'title', name: 'Name', type: 'title' }
    const source = await api.createDatabase({ parentId: sourcePage.id, parentTable: 'block', inline: true, name: '任务收件箱',
      schema: { title, sourceNote: { id: 'sourceNote', name: 'Notes', type: 'text' }, old: { id: 'old', name: 'Legacy', type: 'text' } } })
    const target = await api.createDatabase({ parentId: targetPage.id, parentTable: 'block', inline: true, name: '归档任务库',
      schema: { title, targetNote: { id: 'targetNote', name: 'Notes', type: 'text' } } })
    await api.setDatabaseSubItems(source.collection.id, true)
    const parent = await api.createDatabaseRow(source.collection.id, { sourceNote: '保留备注', old: '过期字段值' }, '发布')
    const other = await api.createDatabaseRow(source.collection.id, {}, '文档')
    const child = await api.createDatabaseRowForView(source.view.id, { parentRowId: parent.id, initialProperties: { title: [['核对事项']] } })
    const block = await api.createBlock({ parentId: parent.id, type: 'text', title: '移动后仍能访问的正文' })
    return { sourcePage: sourcePage.id, targetPage: targetPage.id, source: source.collection.id, target: target.collection.id,
      from: source.block.id, to: target.block.id, parent: parent.id, other: other.id, child: child.id, body: block.id }
  }).toString() + ')()')
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const row = (block, id) => '[data-block-id="' + block + '"] tr[data-table-row-id="' + id + '"]'
  const sidebar = id => find('[data-sidebar-page-id="' + id + '"]')
  const dialog = 'dialog[data-database-move-dialog]:modal'
  const input = find(dialog + ' input[aria-label="Search destination databases"]')
  const review = find(dialog + ' [data-database-move-review]')
  const confirm = find(dialog + ' [data-confirm-database-move]')
  const sourceMenu = '[data-db-popup="recordActions"]:popover-open'
  const sourceTitle = find(row(seed.from, seed.parent) + ' td[data-property-id="title"]')
  const place = id => 'window.topia.getBlockSubtree(' + q(id) + ').then(value => value.root.parent_id)'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'), 'Control must be reachable: ' + expr)
    await click(p)
  }

  async function choose(count) {
    await until('document.activeElement === ' + input)
    await command('Input.insertText', { text: '归档' })
    await until('Boolean(' + find(dialog + ' [data-move-destination="' + seed.target + '"][aria-selected="true"]') + ')')
    await key('Enter', 'Enter', 13)
    await until(confirm + '?.disabled === false')
    assert.match(await evaluate(review + '.textContent'), new RegExp(count + ' records will move'))
    assert.match(await evaluate(find(dialog + ' [data-move-unmatched]') + '.textContent'), /Legacy/)
  }

  await press(sidebar(seed.sourcePage))
  await until('Boolean(' + sourceTitle + ')')
  const context = await point(sourceTitle, 'right')
  for (const type of ['mousePressed', 'mouseReleased']) {
    await command('Input.dispatchMouseEvent', { type, ...context, button: 'right', clickCount: 1 })
  }
  await press('Array.from(' + find(sourceMenu) + '?.querySelectorAll("button") ?? []).find(button => button.textContent === "Move to database")')
  await choose(2)
  await escape()
  await until('!' + find(dialog))
  assert.equal(await evaluate(place(seed.child)), seed.source)

  for (const id of [seed.parent, seed.other]) await press(find(row(seed.from, id) + ' [data-row-selector] input'))
  await press(find('button[aria-label="More row actions"]'))
  await press('Array.from(' + find('[data-db-popup="bulkActions"]:popover-open') + '?.querySelectorAll("button") ?? []).find(button => button.textContent.trim() === "Move rows to database")')
  await choose(3)
  await press(confirm)
  await until('!' + find(dialog) + ' && !' + find(row(seed.from, seed.parent)) + ' && !' + find(row(seed.from, seed.other)))
  assert.equal(await evaluate(place(seed.child)), seed.target)
  await press(sidebar(seed.targetPage))
  await until(find(row(seed.to, seed.child)) + '?.dataset.subItemDepth === "1"')
  const moved = find(row(seed.to, seed.parent))
  assert.match(await evaluate(moved + '.textContent'), /保留备注/)
  await press(find(row(seed.to, seed.parent) + ' button[aria-label="Open record"]'))
  const peekBody = find('[data-record-peek="side"] [data-block-id="' + seed.body + '"] .ln-pm-editor')
  await until(peekBody + '?.textContent === "移动后仍能访问的正文"')
  await escape()
  await until('!' + find('[data-record-peek="side"]'))
  await key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
  await until(place(seed.parent) + '.then(id => id === ' + q(seed.source) + ')')
  await press(sidebar(seed.sourcePage))
  await until(find(row(seed.from, seed.child)) + '?.dataset.subItemDepth === "1"')
  assert.match(await evaluate(find(row(seed.from, seed.parent)) + '.textContent'), /过期字段值/)
}
