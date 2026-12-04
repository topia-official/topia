const assert = require('node:assert/strict')

module.exports = async function databaseDefaultTemplateInteractions({ evaluate, until, point, click, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '默认模板回归' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '默认模板演练' })
    const other = await api.createDatabaseView(collection.id, block.id, '专用视图', 'table')
    const first = await api.createDatabaseTemplate(collection.id)
    const second = await api.createDatabaseTemplate(collection.id)
    await api.updateBlockProperties(first.id, { title: [['通用模板']] })
    await api.updateBlockProperties(second.id, { title: [['专用模板']] })
    await api.setDatabaseViewPeekMode(view.id, 'center')
    await api.setDatabaseViewPeekMode(other.id, 'center')
    return { page: page.id, collection: collection.id, block: block.id, view: other.id, first: first.id, second: second.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const root = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const trigger = root + '?.querySelector(\'button[aria-label="Database templates"]\')'
  const menu = root + '?.querySelector(\'[data-db-popup="templates"]:popover-open\')'
  const byLabel = (root, name) => 'Array.from(' + root + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === ' + q(name) + ')'
  const collectionDefault = menu + '?.querySelectorAll("select")[0]'
  const viewDefault = menu + '?.querySelectorAll("select")[1]'
  const center = find('dialog[data-record-peek="center"]:modal')
  const previewTitle = center + '?.querySelector(\'textarea[aria-label="Page title"]\')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  async function press(expr) { await until('Boolean(' + expr + ')'); await click(await point(expr)) }
  async function settings() {
    await press(trigger)
    await press(byLabel(menu, 'Default template'))
    await until('Boolean(' + collectionDefault + ')')
  }
  async function choose(field, value) {
    await until(field + ' && !(' + field + ').disabled')
    await evaluate(`(() => {
      const field = ${field}
      field.value = ${q(value)}
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until('(' + field + ')?.value === ' + q(value) + ' && !(' + field + ').disabled')
  }
  async function closeSettings() {
    await escape()
    await until('Boolean(' + byLabel(menu, 'Blank record') + ')')
    await escape()
    await until('!' + menu)
  }
  async function expectPreview(title) {
    await until('(' + previewTitle + ')?.value === ' + q(title))
    await escape()
    await until('!' + center)
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await settings()
  await choose(collectionDefault, seed.first)
  assert.equal(await evaluate('(' + viewDefault + ').value'), '__inherit')
  await closeSettings()
  await press(byLabel(root, 'New'))
  await expectPreview('通用模板')

  await press(root + '.querySelector(' + q('[data-view-tab="' + seed.view + '"]') + ')')
  await settings()
  await choose(viewDefault, seed.second)
  await closeSettings()
  await press(byLabel(root, 'New'))
  await expectPreview('专用模板')

  await press(trigger)
  await press(byLabel(menu, 'Blank record'))
  await expectPreview('')
  await press(byLabel(root, 'New'))
  await expectPreview('专用模板')

  await settings()
  await choose(viewDefault, '__blank')
  await closeSettings()
  await press(byLabel(root, 'New'))
  await expectPreview('')
  await settings()
  await choose(viewDefault, '__inherit')
  await closeSettings()
  await press(byLabel(root, 'New'))
  await expectPreview('通用模板')
  const recordIds = (await evaluate(bundle)).rows.map(row => row.id)
  assert.equal(new Set(recordIds).size, 6)

  // The inline table footer uses the same default and retains its inline edit flow.
  await press(root + '.querySelector("button[data-add-table-row]")')
  await until(bundle + '.then(b => b.rows.length === 7 && b.rows.at(-1).properties.title[0][0] === "通用模板")')
  const created = (await evaluate(bundle)).rows.at(-1)
  await until('document.activeElement.closest("[data-table-row-id]")?.dataset.tableRowId === ' + q(created.id))
  assert.equal(await evaluate('Boolean(' + center + ')'), false)
}
