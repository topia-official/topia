const assert = require('node:assert/strict')

module.exports = async function recordActions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '记录菜单回归' })
    const { block, collection, view } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: 'Record menu',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        done: { id: 'done', name: 'Completed', type: 'checkbox' },
        note: { id: 'note', name: 'Notes', type: 'text' },
        due: { id: 'due', name: 'Due', type: 'date' },
        state: { id: 'state', name: 'Stage', type: 'select', options: [{ id: 'ready', value: 'Ready', color: 'gray' }] }
      }
    })
    const now = new Date()
    const today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(value => String(value).padStart(2, '0')).join('-')
    const row = await api.createDatabaseRow(collection.id, { due: { start: today }, state: 'Ready', done: false })
    await api.updateDatabaseRowProperty(row.id, 'title', [['原名', [['b']]]])
    const views = { table: view.id }
    for (const type of ['board', 'gallery', 'list', 'calendar', 'timeline']) {
      views[type] = (await api.createDatabaseView(collection.id, block.id, type, type)).id
    }
    return { page: page.id, block: block.id, collection: collection.id, row: row.id, views }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + fixture.block + '"] '
  const inside = selector => find(scope + selector)
  const menu = inside('[data-db-popup="recordActions"]:popover-open')
  const search = menu + '?.querySelector("input[aria-label=\\"Search record actions\\"]")'
  const action = label => 'Array.from(' + menu + '?.querySelectorAll("button") ?? []).find(button => button.textContent.trim() === ' + q(label) + ')'
  const activeView = inside('[data-database-view]')
  const record = 'window.topia.getBlockSubtree(' + q(fixture.row) + ').then(tree => tree.root)'
  const mod = process.platform === 'darwin' ? 4 : 2
  const currentPeek = mode => find('[data-record-peek="' + mode + '"] [data-page-header="' + fixture.row + '"]')

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr)
    assert.ok(await evaluate('(' + expr + ').contains(document.elementFromPoint(' + position.x + ',' + position.y + '))'), expr)
    await click(position)
  }

  async function view(type) {
    const id = fixture.views[type]
    const overflow = inside('[data-view-overflow]')
    if (await evaluate('Boolean(' + overflow + ')')) {
      await press(overflow)
      await press(inside('[data-view-list-select="' + id + '"]'))
    } else {
      await press(inside('[data-view-tab="' + id + '"]'))
    }
    await until(activeView + '?.dataset.recordNavigationView === ' + q(id))
  }

  async function context(expr, keyboard = false) {
    await until('Boolean(' + expr + ')')
    if (keyboard) {
      await evaluate(expr + '.focus()')
      await key('F10', 'F10', 121, 8)
    } else {
      const position = await point(expr)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await command('Input.dispatchMouseEvent', { type, ...position, button: 'right', clickCount: 1 })
      }
    }
    await until('Boolean(' + menu + ') && document.activeElement === ' + search)
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  const table = inside('[data-row-id="' + fixture.row + '"][data-property-id="title"]')
  await context(table, true)
  await command('Input.insertText', { text: 'ren' })
  await until(menu + '?.querySelectorAll("[data-record-menu-item]").length === 1')
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement === ' + action('Rename'))
  await key('Enter', 'Enter', 13)
  const name = inside('[aria-label="Record name"]')
  await until(name + '?.value === "原名" && document.activeElement === ' + name)
  await key('End', 'End', 35)
  await command('Input.insertText', { text: '续' })
  await key('Enter', 'Enter', 13)
  await until('!' + menu)
  assert.deepEqual(await evaluate(record + '.then(row => row.properties.title)'), [['原名', [['b']]], ['续']])
  await key('z', 'KeyZ', 90, mod)
  await until(record + '.then(row => row.properties.title[0][0] === "原名")')

  await view('board')
  const board = inside('[data-board-row="' + fixture.row + '"] > button')
  await context(board)
  await press(action('Add to Favorites'))
  await until('Boolean(' + find('[data-sidebar-favorite-id="' + fixture.row + '"]') + ')')
  await context(board, true)
  await press(action('Remove from Favorites'))
  await until('!' + find('[data-sidebar-favorite-id="' + fixture.row + '"]'))
  await evaluate('Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async text => { window.__recordActionLink = text } })')
  try {
    await context(board)
    await press(action('Copy link'))
    await until('window.__recordActionLink === ' + q('topia://' + fixture.row))
  } finally {
    await evaluate('delete navigator.clipboard.writeText; delete window.__recordActionLink')
  }

  await view('gallery')
  const gallery = inside('[data-gallery-card="' + fixture.row + '"] [data-gallery-open]')
  await context(gallery, true)
  await press(action('Edit property'))
  await press(action('Completed'))
  await press(inside('[data-db-popup="recordActions"] input[type="checkbox"]'))
  await until(record + '.then(row => row.properties.done === true)')
  await escape()
  await until('Boolean(' + action('Stage') + ') && document.activeElement === ' + action('Completed'))
  await press(action('Stage'))
  await press(inside('[data-db-popup="recordActions"] [data-layer-trigger]'))
  const nested = inside('[data-db-popup="select"]:popover-open')
  await until('Boolean(' + nested + ')')
  await escape()
  await until('!' + nested + ' && Boolean(' + menu + ')')
  await escape()
  await until('Boolean(' + action('Completed') + ')')
  await escape()
  await until('Boolean(' + action('Open in') + ') && document.activeElement === ' + action('Edit property'))
  await press(action('Open in'))
  await press(action('Center peek'))
  await until('Boolean(' + currentPeek('center') + ')')
  await escape()
  await until('!' + currentPeek('center') + ' && document.activeElement === ' + gallery)
  await context(gallery)
  await press(action('Edit property'))
  await press(action('Notes'))
  const notes = inside('[data-record-menu-editor] [aria-label="Notes"]')
  await until('document.activeElement === ' + notes)
  await command('Input.insertText', { text: '直接编辑后点外面' })
  await press(inside('[aria-label="Database title"]'))
  await until('!' + menu)
  await until(record + '.then(row => row.properties.note === "直接编辑后点外面")')

  await view('list')
  const list = inside('[data-list-row="' + fixture.row + '"] button')
  await context(list)
  await escape()
  await until('!' + menu + ' && document.activeElement === ' + list)

  await view('calendar')
  const calendar = inside('[data-calendar-row="' + fixture.row + '"]')
  await context(calendar, true)
  await key('Delete', 'Delete', 46)
  await until('!' + calendar + ' && !' + menu)
  await key('z', 'KeyZ', 90, mod)
  await until('Boolean(' + calendar + ')')

  await view('timeline')
  const timeline = inside('[data-timeline-task="' + fixture.row + '"] button')
  await context(timeline)
  await press(action('Open in'))
  await press(action('Side peek'))
  await until('Boolean(' + currentPeek('side') + ')')
  await escape()
  await until('!' + currentPeek('side') + ' && document.activeElement === ' + timeline)
}
