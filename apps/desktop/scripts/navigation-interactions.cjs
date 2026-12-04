const assert = require('node:assert/strict')

module.exports = async function ({ command, evaluate, until, point, click, key, escape }) {
  const tabs = 'document.querySelectorAll("header [role=tab]")'
  await escape()
  const count = await evaluate(tabs + '.length')
  const plus = 'document.querySelector("header button[title*=新建标签页]")'
  const dialog = 'document.querySelector("dialog[open] input")'
  const mod = process.platform === 'darwin' ? 4 : 2
  await click(await point(plus))
  assert.equal(await evaluate(tabs + '.length'), count, 'Opening the chooser must not duplicate the active tab')
  await until('document.activeElement === ' + dialog)
  await escape()
  await until('!' + dialog)
  assert.equal(await evaluate(tabs + '.length'), count)
  await key('t', 'KeyT', 84, mod)
  await until('document.activeElement === ' + dialog)
  await command('Input.insertText', { text: 'Welcome to Topia' })
  await until('document.querySelector("dialog[open] [role=option]")?.textContent.includes("Welcome to Topia")')
  await key('Enter', 'Enter', 13)
  await until(tabs + '.length === ' + (count + 1) + ' && !' + dialog)
  await until(`document.querySelector('main textarea[aria-label="Page title"]')?.value === '欢迎使用桃源 · Welcome to Topia'`)
  const home = '[...document.querySelectorAll("aside button")].find(b => b.textContent.includes("主页"))'
  await click(await point(home))
  await until('document.querySelector("main")?.textContent.includes("Recently visited")')
  await click(await point(tabs + '[0]'))
  await until('Boolean(document.querySelector("main [data-page-header]"))')
  const toggle = 'document.querySelector("header button[aria-expanded]")'
  for (const expanded of [false, true]) {
    await click(await point(toggle))
    await until(toggle + '.getAttribute("aria-expanded") === "' + expanded + '"')
  }
  await click(await point(plus))
  await until('document.activeElement === ' + dialog)
  await key('Enter', 'Enter', 13)
  await until(tabs + '.length === ' + (count + 2))
  await until(`document.querySelector('main textarea[aria-label="Page title"]')?.value === ''`)
  const activeClose = 'document.querySelector("header [role=tab][aria-selected=true] button")'
  await evaluate(activeClose + '.focus()')
  await key('Enter', 'Enter', 13)
  await until(tabs + '.length === ' + (count + 1))

  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const root = await api.createPage({ parentId: space.id, parentTable: 'space', title: '路径导航根页', icon: '✨' })
    const folder = await api.createPage({ parentId: root.id, parentTable: 'block', title: '路径导航目录' })
    const parent = await api.createPage({ parentId: folder.id, parentTable: 'block', title: '路径导航上级' })
    const child = await api.createPage({ parentId: parent.id, parentTable: 'block', title: '路径导航叶页' })
    const { block, collection } = await api.createDatabase({
      parentId: root.id, parentTable: 'block', inline: false, name: '路径导航数据库'
    })
    const row = await api.createDatabaseRow(collection.id, {}, '路径导航记录')
    return { root: root.id, folder: folder.id, parent: parent.id, child: child.id, database: block.id, row: row.id }
  })()`)
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const path = 'nav[aria-label="Breadcrumb"]'
  const peekPath = 'nav[aria-label="Record breadcrumb"]'
  const crumb = (scope, id) => find(scope + ' button[data-breadcrumb-id="' + id + '"]')
  const current = (scope, id) => find(scope + ' [aria-current="page"][data-breadcrumb-id="' + id + '"]')
  const showAncestors = find(path + ' button[aria-label="Show ancestor pages"]')
  const ancestorPopup = path + ' [data-db-popup="breadcrumbs"]:popover-open'

  async function openBySearch(title) {
    await key('k', 'KeyK', 75, mod)
    await until('document.activeElement === ' + dialog)
    await command('Input.insertText', { text: title })
    await until('document.querySelector("dialog[open] [role=option]")?.textContent.includes(' + JSON.stringify(title) + ')')
    await key('Enter', 'Enter', 13)
  }

  await openBySearch('路径导航根页')
  await until(current(path, seed.root) + '?.textContent.includes("✨")')
  assert.equal(await evaluate(find(path) + '.querySelectorAll("button").length'), 0)
  assert.match(await evaluate(find(path) + '.textContent'), /Private/)

  await openBySearch('路径导航叶页')
  await until('Boolean(' + current(path, seed.child) + ' && ' + showAncestors + ')')
  assert.equal(await evaluate('Boolean(' + crumb(path, seed.root) + ' && ' + crumb(path, seed.parent) + ')'), true)
  await click(await point(showAncestors))
  await until('Boolean(' + crumb(ancestorPopup, seed.folder) + ')')
  await escape()
  await until('!' + find(ancestorPopup) + ' && document.activeElement === ' + showAncestors)
  await click(await point(showAncestors))
  await until('Boolean(' + crumb(ancestorPopup, seed.folder) + ')')
  await click(await point(crumb(ancestorPopup, seed.folder)))
  await until('Boolean(' + current(path, seed.folder) + ' && ' + crumb(path, seed.root) + ')')
  await click(await point(crumb(path, seed.root)))
  await until('Boolean(' + current(path, seed.root) + ')')

  await openBySearch('路径导航数据库')
  const rowOpener = find('[data-table-row-id="' + seed.row + '"] button[aria-label="Open record"]')
  await until('Boolean(' + current(path, seed.database) + ' && ' + rowOpener + ')')
  await click(await point(rowOpener))
  await until('Boolean(' + current(peekPath, seed.row) + ' && ' + crumb(peekPath, seed.database) + ')')
  await click(await point(crumb(peekPath, seed.database)))
  await until('!' + find(peekPath) + ' && Boolean(' + current(path, seed.database) + ')')
  await click(await point(rowOpener))
  const fullPage = find('[data-record-peek] button[aria-label="Open as full page"]')
  await until('Boolean(' + fullPage + ')')
  await click(await point(fullPage))
  await until('Boolean(' + current(path, seed.row) + ' && ' + crumb(path, seed.database) + ')')
  await click(await point(crumb(path, seed.database)))
  await until('Boolean(' + current(path, seed.database) + ')')
}
