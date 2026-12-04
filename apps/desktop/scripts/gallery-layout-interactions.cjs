const assert = require('node:assert/strict')

module.exports = async function galleryLayoutInteractions({ command, evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '画廊交互回归' })
    const { block, collection } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: 'Gallery fixture'
    })
    const gallery = await api.createDatabaseView(collection.id, block.id, 'Gallery layout test', 'gallery')
    const rows = []
    for (const title of ['Alpha', 'Bravo', 'Charlie']) rows.push(await api.createDatabaseRow(collection.id, {}, title))
    const gif = atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7')
    const asset = await api.uploadAsset({ filename: 'preview.gif', mimeType: 'image/gif', bytes: Array.from(gif, c => c.charCodeAt(0)) })
    const image = 'topia-asset://' + asset.id
    await api.updateBlockFormat(rows[0].id, { page_cover: image })
    await api.createBlock({ parentId: rows[0].id, type: 'image', properties: { source: [[image]] } })
    const body = await api.createBlock({ parentId: rows[1].id, type: 'text', title: '这段正文应该出现在画廊卡片里' })
    return { page: page.id, block: block.id, collection: collection.id, view: gallery.id, ids: rows.map(r => r.id), body: body.id }
  })()`)
  const [a, b, c] = seed.ids
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"]'
  const el = selector => find(scope + ' ' + selector)
  const tab = el('[data-view-tab="' + seed.view + '"]')
  const menu = '[data-db-popup="viewTab"]:popover-open'
  const settings = el(menu + ' [data-gallery-layout]')
  const selectPreview = el(menu + ' select[aria-label="Card preview"]')
  const selectSize = el(menu + ' select[aria-label="Card size"]')
  const fit = el(menu + ' input[aria-label="Fit image"]')
  const card = id => el('[data-gallery-card="' + id + '"]')
  const preview = id => card(id) + '?.querySelector("[data-gallery-preview]")'
  const opener = id => card(id) + '?.querySelector("[data-gallery-open]")'
  const order = 'Array.from(' + find(scope) + '?.querySelectorAll("[data-gallery-card]") ?? [], c => c.dataset.galleryCard)'
  const stored = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.find(v => v.id === ' + q(seed.view) + '))'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function openLayout() {
    if (!await evaluate('Boolean(' + settings + ')')) {
      if (!await evaluate('Boolean(' + el(menu) + ')')) await press(tab)
      await press(el(menu + ' [data-gallery-layout-trigger]'))
    }
    await until(settings + '?.getAttribute("aria-busy") === "false"')
  }
  async function choose(expr, value, initial) {
    await openLayout()
    await evaluate(expr + '.focus()')
    await command('Input.dispatchKeyEvent', { type: 'char', text: initial, key: initial })
    await until(expr + '?.value === ' + q(value))
    await until(settings + '?.getAttribute("aria-busy") === "false"')
  }
  async function closeLayout() {
    await escape()
    await until('!' + settings + ' && Boolean(' + el(menu) + ')')
    await escape()
    await until('!' + el(menu) + ' && document.activeElement === ' + tab)
  }
  async function requireOrder(expected) {
    await until('JSON.stringify(' + order + ') === ' + q(q(expected)))
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(tab)
  await requireOrder([a, b, c])
  await until(preview(a) + '?.querySelector("img")?.naturalWidth > 0')
  assert.equal(await evaluate(preview(a) + '.dataset.galleryPreview'), 'page_cover')
  await openLayout()
  await press(fit)
  await until('getComputedStyle(' + preview(a) + '.querySelector("img")).objectFit === "contain"')
  await choose(selectSize, 'large', 'l')
  await until(preview(a) + '?.getBoundingClientRect().height === 164')
  await choose(selectPreview, 'page_content', 'p')
  await until(preview(a) + '?.dataset.galleryPreview === "page_content" && ' + preview(a) + '?.querySelector("img")?.naturalWidth > 0')
  await until(preview(b) + '?.textContent.includes("这段正文应该出现在画廊卡片里")')
  await closeLayout()
  await evaluate('window.topia.updateBlockProperties(' + q(seed.body) + ', {title: [["正文更新之后"]]})')
  await until(preview(b) + '?.textContent.includes("正文更新之后")')

  await choose(selectPreview, 'none', 'n')
  await until('!' + preview(a))
  await closeLayout()

  const start = await point(opener(b))
  const target = await evaluate(`(() => {
    const r = ${card(a)}.getBoundingClientRect()
    return { x: r.left + 12, y: r.top + r.height / 2 }
  })()`)
  await drag(start, target)
  await requireOrder([b, a, c])
  await until(stored + '.then(v => v.format.gallery_order?.[0] === ' + q(b) + ')')
  await evaluate(opener(a) + '.focus()')
  await key('ArrowRight', 'ArrowRight', 39, 1)
  await requireOrder([b, c, a])
  await until('document.activeElement === ' + opener(a))
  await evaluate('window.topia.undo()')
  await requireOrder([b, a, c])

  await evaluate('window.topia.updateDatabaseViewSorts(' + q(seed.view) + ', [{ property: "title", direction: "descending" }], [])')
  await requireOrder([c, b, a])
  assert.equal(await evaluate(card(a) + '.draggable'), false)
  await evaluate('window.topia.undo()')
  await requireOrder([b, a, c])
  const table = 'Array.from(' + find(scope) + '?.querySelectorAll("[role=tab]") ?? []).find(tab => tab.textContent.trim() === "Table")'
  await press(table)
  await until('!' + card(a))
  await press(tab)
  await requireOrder([b, a, c])
  await until('!' + preview(a) + ' && ' + el('[data-gallery-view]') + '?.dataset.cardSize === "large"')
}
