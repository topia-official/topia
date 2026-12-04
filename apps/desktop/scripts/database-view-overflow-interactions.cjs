const assert = require('node:assert/strict')

module.exports = async function databaseViewOverflowInteractions({ command, evaluate, until, point, click, escape, key }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '窄窗视图切换' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      inline: true, name: '测试数据库' })
    const board = await api.createDatabaseView(collection.id, block.id, '进行中', 'board')
    const notes = await api.createDatabaseView(collection.id, block.id, 'Beta Notes', 'list')
    const gallery = await api.createDatabaseView(collection.id, block.id, '已归档项目', 'gallery')
    return { page: page.id, block: block.id, first: view.id, board: board.id, notes: notes.id, gallery: gallery.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const root = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const more = root + '?.querySelector("[data-view-overflow]")'
  const list = root + '.querySelector(\'[data-db-popup="viewList"]:popover-open\')'
  const tabs = root + '.querySelector("[role=tablist]")'
  const active = tabs + '.querySelector("[aria-selected=true]")'
  const tab = id => tabs + '.querySelector(' + q('[data-view-tab="' + id + '"]') + ')'
  const option = id => list + '.querySelector(' + q('[data-view-list-select="' + id + '"]') + ')'
  const search = list + '.querySelector("input")'
  const menu = root + '.querySelector(\'[data-db-popup="viewTab"]:popover-open\')'
  const visible = id => `(() => {
    const r = ${tab(id)}.getBoundingClientRect(), pane = ${tabs}.getBoundingClientRect()
    return r.left >= pane.left - 1 && r.right <= pane.right + 1
  })()`
  async function openList() {
    await click(await point(more))
    await until('Boolean(' + list + ') && document.activeElement === ' + search)
  }

  await click(await point(find('[data-sidebar-page-id="' + seed.page + '"]')))
  await until('Boolean(' + root + ') && Boolean(' + tab(seed.gallery) + ')')
  await evaluate(root + '.style.width = "700px"')
  await until('!' + more)
  await evaluate(root + '.style.width = "440px"')
  await until('Boolean(' + more + ') && !' + visible(seed.gallery))
  await openList()
  assert.equal(await evaluate(option(seed.first) + '.getAttribute("aria-current")'), 'true')
  await command('Input.insertText', { text: 'missing view' })
  await until(list + '.querySelector("[role=status]")?.textContent === "No matching views"')
  await escape()
  await until('!' + list + ' && document.activeElement === ' + more)

  await openList()
  await command('Input.insertText', { text: 'beTA' })
  await until(list + '.querySelectorAll("[data-view-list-select]").length === 1')
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement === ' + option(seed.notes))
  await key('Enter', 'Enter', 13)
  await until('!' + list + ' && ' + active + ' === ' + tab(seed.notes) + ' && document.activeElement === ' + tab(seed.notes))
  await until(visible(seed.notes))

  await openList()
  await click(await point(option(seed.gallery)))
  await until('!' + list + ' && ' + active + ' === ' + tab(seed.gallery) + ' && document.activeElement === ' + tab(seed.gallery))
  await until(visible(seed.gallery))

  // Manage the first, now clipped, tab without changing the active view.
  await openList()
  const manage = list + '.querySelector(\'button[aria-label="Options for Table"]\')'
  await click(await point(manage))
  await until('!' + list + ' && Boolean(' + menu + ') && ' + active + ' === ' + tab(seed.gallery))
  await until(visible(seed.first))
  const rename = 'Array.from(' + menu + '.querySelectorAll("button")).find(button => button.textContent.trim() === "Rename view")'
  await click(await point(rename))
  await until('document.activeElement === ' + menu + '.querySelector("input")')
  await command('Input.insertText', { text: '总览' })
  await key('Enter', 'Enter', 13)
  await until('!' + menu + ' && ' + tab(seed.first) + '.title === "总览" && ' + active + ' === ' + tab(seed.gallery))

  // Widening the database naturally removes the shortcut and sends focus back to the active tab.
  await openList()
  await evaluate(root + '.style.width = "700px"')
  await until('!' + more + ' && !' + list + ' && document.activeElement === ' + tab(seed.gallery))
  assert.equal(await evaluate(active + '.title'), '已归档项目')
}
