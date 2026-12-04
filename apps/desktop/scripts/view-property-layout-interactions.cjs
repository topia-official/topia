const assert = require('node:assert/strict')

module.exports = async function viewPropertyLayoutInteractions({ evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '视图属性回归' })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: 'Property visibility regression',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        status: { id: 'status', name: 'Status', type: 'status', options: [{ id: 'todo', value: 'To do', color: 'blue' }] },
        owner: { id: 'owner', name: 'Owner', type: 'text' },
        tag: { id: 'tag', name: 'Tag', type: 'text' },
        effort: { id: 'effort', name: 'Effort', type: 'number' },
        score: { id: 'score', name: 'Score', type: 'formula', formula: { expression: '10 + 5' } }
      }
    })
    for (const [kind, name] of [['board', 'Work board'], ['gallery', 'Gallery'], ['list', 'List']]) {
      await api.createDatabaseView(collection.id, block.id, name, kind)
    }
    const row = await api.createDatabaseRow(collection.id, { status: 'To do', owner: 'Lin', tag: 'Design', effort: 3 }, '工作记录')
    return { page: page.id, id: block.id, row: row.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.id + '"]'
  const db = find(scope)
  const el = selector => find(scope + ' ' + selector)
  const tab = el('[role="tab"][aria-selected="true"]')
  const menu = el('[data-db-popup="viewTab"]:popover-open')
  const button = el('[data-db-popup="viewTab"]:popover-open [data-view-properties-trigger]')
  const popup = '[data-db-popup="viewTab"]:popover-open [data-view-property-settings]'
  const panel = el(popup)
  const setting = id => popup + ' [data-view-property="' + id + '"]'
  const toggle = id => el(setting(id) + ' button[aria-pressed]')
  const handle = id => el(setting(id) + ' button[data-property-move]')
  const card = {
    'Work board': el('[data-board-row="' + seed.row + '"]'),
    Gallery: el('[data-gallery-card="' + seed.row + '"]'),
    List: el('[data-list-row="' + seed.row + '"]')
  }
  const column = id => el('th[data-column-id="' + id + '"]')

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function show(name) {
    await press('Array.from(' + db + '?.querySelectorAll("[role=tab]") ?? []).find(b => b.textContent.trim() === ' + q(name) + ')')
    await until('Boolean(' + (card[name] ?? column('title')) + ')')
  }
  async function openVisibility() {
    if (!await evaluate('Boolean(' + panel + ')')) {
      if (!await evaluate('Boolean(' + menu + ')')) await press(tab)
      await press(button)
    }
    await until(panel + '?.getAttribute("aria-busy") === "false"')
  }
  async function closeVisibility() {
    await escape()
    await until('!(' + panel + ')')
    await until('document.activeElement === ' + button)
    await escape()
    await until('!(' + menu + ') && document.activeElement === ' + tab)
  }
  async function setVisible(id, visible) {
    await openVisibility()
    const attr = toggle(id) + '?.getAttribute("aria-pressed")'
    assert.equal(await evaluate(attr), String(!visible))
    await press(toggle(id))
    await until(attr + ' === ' + q(String(visible)))
  }
  async function propertiesIn(name, ids) {
    const fields = 'Array.from(' + card[name] + '?.querySelectorAll("[data-card-property]") ?? [], n => n.dataset.cardProperty)'
    await until('JSON.stringify(' + fields + ') === ' + q(q(ids)))
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await until('Boolean(' + column('owner') + ')')
  await setVisible('owner', false)
  await until('!' + column('owner'))
  await setVisible('owner', true)
  await until('Boolean(' + column('owner') + ')')
  await closeVisibility()

  await show('Work board')
  await propertiesIn('Work board', ['owner', 'tag', 'effort'])
  await setVisible('score', true)
  await propertiesIn('Work board', ['owner', 'tag', 'effort', 'score'])
  await until(card['Work board'] + '?.querySelector("[data-card-property=score]")?.textContent.includes("15")')
  await openVisibility()
  const source = await point(handle('score'))
  const owner = el(setting('owner'))
  const target = await evaluate(`(() => {
    const r = ${owner}.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + 3 }
  })()`)
  await drag(source, target)
  await propertiesIn('Work board', ['score', 'owner', 'tag', 'effort'])
  await openVisibility()
  await press(handle('owner'))
  await key('ArrowUp', 'ArrowUp', 38)
  await propertiesIn('Work board', ['owner', 'score', 'tag', 'effort'])
  await until('document.activeElement === ' + handle('owner'))
  await closeVisibility()
  await evaluate('window.topia.undo()')
  await propertiesIn('Work board', ['score', 'owner', 'tag', 'effort'])

  await show('Gallery')
  await propertiesIn('Gallery', ['status', 'owner', 'tag'])
  await setVisible('title', false)
  await until('!' + card.Gallery + '?.querySelector("[data-gallery-title]")')
  await closeVisibility()
  await evaluate(card.Gallery + '.querySelector("button[aria-label^=Open]").focus()')
  await key('Enter', 'Enter', 13)
  await until('Boolean(document.querySelector(' + q('[data-record-peek] [data-page-header="' + seed.row + '"]') + '))')
  await escape()
  await until('!document.querySelector("[data-record-peek]")')

  await show('List')
  await propertiesIn('List', ['status', 'owner', 'tag', 'effort'])
  await setVisible('tag', false)
  await propertiesIn('List', ['status', 'owner', 'effort'])
  await closeVisibility()
  await show('Work board')
  await propertiesIn('Work board', ['score', 'owner', 'tag', 'effort'])
  await show('Gallery')
  await propertiesIn('Gallery', ['status', 'owner', 'tag'])
  assert.ok(await evaluate('!' + card.Gallery + '?.querySelector("[data-gallery-title]")'))
  await show('Table')
  await until('Boolean(' + column('tag') + ') && Boolean(' + column('owner') + ')')
}
