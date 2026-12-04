const assert = require('node:assert/strict')

module.exports = async function databaseSubItemsInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '子项目实窗验证' })
    const { block, collection, view } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: '发布任务'
    })
    const parent = await api.createDatabaseRow(collection.id, {}, '准备发布')
    const standalone = await api.createDatabaseRow(collection.id, {}, '整理资料')
    const list = await api.createDatabaseView(collection.id, block.id, '任务列表', 'list')
    return { page: page.id, block: block.id, database: collection.id, parent: parent.id, standalone: standalone.id,
      table: view.id, list: list.id }
  }).toString() + ')()')
  const find = css => 'document.querySelector(' + q(css) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const row = id => find(scope + 'tr[data-table-row-id="' + id + '"]')
  const field = id => row(id) + '?.querySelector(\'[data-property-id="title"]\')'
  const viewMenu = '[data-db-popup="viewTab"]:popover-open'
  const settingsPanel = find(viewMenu + ' [data-sub-item-settings]')
  const actions = find('[data-db-popup="recordActions"]:popover-open')
  const button = (parent, name) =>
    'Array.from(' + parent + '?.querySelectorAll("button") ?? []).find(button => button.textContent.trim() === ' + q(name) + ')'
  const toggle = (id, name) => row(id) + '?.querySelector(' + q('button[aria-label="' + name + ' sub-items"]') + ')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.database) + ')'
  const childLink = bundle + '.then(b => b.rows.find(row => row.id === ' + q(seed.parent) + ')?.properties[b.collection.format.sub_items.children_property]?.[0])'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const location = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + location.x + ', ' + location.y + '))'),
      'Control must be reachable: ' + expr)
    await click(location)
  }

  async function openRowMenu(id) {
    await until('Boolean(' + field(id) + ')')
    const location = await point(field(id), 'right')
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...location, button: 'right', clickCount: 1 })
    }
    await until('Boolean(' + actions + ')')
  }

  async function choose(label, value) {
    const control = settingsPanel + '?.querySelector(' + q('select[aria-label="' + label + '"]') + ')'
    await until('Boolean(' + control + ') && !' + control + '.disabled')
    await evaluate('(' + (select => {
      select.element.value = select.value
      select.element.dispatchEvent(new Event('change', { bubbles: true }))
    }).toString() + ')({element:' + control + ',value:' + q(value) + '})')
    await until(control + '?.value === ' + q(value))
  }

  async function openSettings() {
    await press(find(scope + '[data-view-tab="' + seed.table + '"]'))
    await press(find(viewMenu + ' [data-sub-item-settings-trigger]'))
    await until('Boolean(' + settingsPanel + ')')
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await openSettings()
  await press(button(settingsPanel, 'Turn on sub-items'))
  await until('Boolean(' + button(settingsPanel, 'Turn off sub-items') + ')')
  await escape()
  await until('!' + settingsPanel)
  await escape()

  await openRowMenu(seed.parent)
  await press(button(actions, 'Add sub-item'))
  await until(childLink + '.then(Boolean)')
  const child = await evaluate(childLink)
  await until(row(child) + '?.dataset.subItemDepth === "1"')
  const title = field(child) + '?.querySelector("textarea")'
  await until('document.activeElement === ' + title)
  await command('Input.insertText', { text: '核对发布文案' })
  await key('Enter', 'Enter', 13)
  await until(title + '?.value === "核对发布文案"')
  await press(field(child) + '?.querySelector(\'button[aria-label="Open record"]\')')
  await until('Boolean(' + find('[data-record-peek="side"] button[aria-label="Parent item"]') + ')')
  assert.match(await evaluate(find('[data-record-peek="side"] button[aria-label="Parent item"]') + '.textContent'), /准备发布/)
  await escape()

  await press(toggle(seed.parent, 'Collapse'))
  await until('!' + row(child))
  await openSettings()
  await choose('Sub-item filter', 'children')
  await until(row(child) + '?.dataset.subItemDepth === "0" && !' + row(seed.parent) + ' && !' + row(seed.standalone))
  await choose('Sub-item filter', 'all')
  await until('Boolean(' + row(seed.parent) + ') && !' + row(child))
  await choose('Sub-item display', 'flat')
  await until('Boolean(' + row(child) + ') && ' + row(child) + '.dataset.subItemDepth === undefined')
  await choose('Sub-item display', 'nested')
  await until('!' + row(child))
  await escape()
  await escape()
  await press(toggle(seed.parent, 'Expand'))
  await until(row(child) + '?.dataset.subItemDepth === "1"')

  await openRowMenu(seed.parent)
  await press(button(actions, 'Move to Trash'))
  await until('!' + row(seed.parent) + ' && !' + row(child) + ' && Boolean(' + row(seed.standalone) + ')')
  await key('z', 'KeyZ', 90, mod)
  await until(row(child) + '?.dataset.subItemDepth === "1"')

  await press(find(scope + '[data-view-tab="' + seed.list + '"]'))
  const listChild = find(scope + '[data-list-row="' + child + '"]')
  await until(listChild + '?.dataset.subItemDepth === "1"')
  await press(find(scope + '[data-list-row="' + seed.parent + '"] button[aria-label="Collapse sub-items"]'))
  await until('!' + listChild)
}
