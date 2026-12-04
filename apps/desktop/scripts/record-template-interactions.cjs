const assert = require('node:assert/strict')

module.exports = async function recordTemplateInteractions({ evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '已有记录模板' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '已有任务', schema: {
        title: { id: 'title', name: '任务', type: 'title' },
        done: { id: 'done', name: '完成', type: 'checkbox' },
        count: { id: 'count', name: '工时', type: 'number' }
      }
    })
    const template = await api.createDatabaseTemplate(collection.id)
    await api.updateBlockProperties(template.id, { title: [['任务模板']], done: true, count: 4 })
    await api.createBlock({ parentId: template.id, type: 'text', title: '检查验收项' })
    const blank = await api.createDatabaseRow(collection.id, { done: false }, '已填写标题')
    await api.createBlock({ parentId: blank.id, type: 'text' })
    const occupied = await api.createDatabaseRow(collection.id, {}, '有正文')
    await api.createBlock({ parentId: occupied.id, type: 'text', title: '保留正文' })
    await api.setDatabaseViewPeekMode(view.id, 'center')
    return { page: page.id, collection: collection.id, block: block.id, blank: blank.id, occupied: occupied.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const home = find('[data-sidebar-page-id="' + seed.page + '"]')
  const center = find('dialog[data-record-peek="center"]:modal')
  const header = id => '[data-page-header="' + id + '"]'
  const opener = id => find('[data-block-id="' + seed.block + '"] [data-table-row-id="' + id + '"] button[aria-label="Open record"]')
  const selectTemplate = parent => parent + '?.querySelector(\'[data-record-templates] button[aria-label="Apply 任务模板"]\')'
  const body = id => find('[data-editor-page-id="' + id + '"]')
  const snapshot = 'window.topia.getBlockSubtree(' + q(seed.blank) + ')'
  const mod = process.platform === 'darwin' ? 4 : 2
  async function press(expr) { await until('Boolean(' + expr + ')'); await click(await point(expr)) }

  await press(home)
  await press(opener(seed.blank))
  await press(selectTemplate(center))
  await until(center + '?.querySelector(".ln-pm-editor")?.textContent === "检查验收项"')
  await until('!' + selectTemplate(center))
  const applied = (await evaluate(snapshot)).root
  assert.deepEqual(applied.properties.title, [['已填写标题']])
  assert.equal(applied.properties.done, false)
  assert.equal(applied.properties.count, 4)
  assert.equal(applied.content.length, 2)
  await escape()
  await until('!' + center)
  await key('z', 'KeyZ', 90, mod)
  await until(snapshot + '.then(s => s.root.properties.count === undefined && s.root.content.length === 1)')

  await press(opener(seed.blank))
  await until('Boolean(' + selectTemplate(center) + ') && !(' + selectTemplate(center) + ').disabled')
  await press(center + '?.querySelector(\'button[title="全屏打开为页面"]\')')
  const editorPage = find('main:has(' + header(seed.blank) + ')')
  await until('!' + center + ' && Boolean(' + editorPage + ')')
  await press(selectTemplate(editorPage))
  await until(body(seed.blank) + '?.querySelector(".ln-pm-editor")?.textContent === "检查验收项"')
  await until('!' + selectTemplate(editorPage))
  assert.equal((await evaluate(snapshot)).root.id, seed.blank)

  await press(home)
  await press(opener(seed.occupied))
  await until(center + '?.querySelector(".ln-pm-editor")?.textContent === "保留正文"')
  assert.equal(await evaluate('Boolean(' + selectTemplate(center) + ')'), false)
  await escape()
  await until('!' + center)
}
