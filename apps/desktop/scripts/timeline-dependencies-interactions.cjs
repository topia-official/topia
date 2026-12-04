const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function timelineDependenciesInteractions({ win, command, evaluate, until, point, click, escape, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '排期依赖回归' })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: '工作排期',
      schema: { title: { id: 'title', name: 'Name', type: 'title' }, due: { id: 'due', name: 'Due', type: 'date' } }
    })
    const timeline = await api.createDatabaseView(collection.id, block.id, '日程', 'timeline')
    const now = new Date()
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    const day = offset => new Date(today + offset * 86400000).toISOString().slice(0, 10)
    const draft = await api.createDatabaseRow(collection.id, { due: { start: day(0), end: day(1) } }, '拟稿')
    const review = await api.createDatabaseRow(collection.id, { due: { start: day(2), end: day(3) } }, '复核')
    const publish = await api.createDatabaseRow(collection.id, { due: { start: day(4), end: day(5) } }, '发布')
    return { page: page.id, collection: collection.id, block: block.id, timeline: timeline.id,
      draft: draft.id, review: review.id, publish: publish.id }
  }).toString() + ')()')
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const tab = find(scope + '[data-view-tab="' + seed.timeline + '"]')
  const toggle = find('[data-db-popup="viewTab"]:popover-open [data-task-dependencies-toggle]')
  const trigger = id => find(scope + '[data-timeline-task="' + id + '"] [data-timeline-dependency-trigger]')
  const popupSelector = '[data-db-popup="taskDependencies"]:popover-open'
  const popup = find(popupSelector)
  const search = find(popupSelector + ' input[role="combobox"]')
  const path = (from, to) => find(scope + '[data-dependency-from="' + from + '"][data-dependency-to="' + to + '"]')
  const relation = id => find(popupSelector + ' [data-related-record="' + id + '"]')
  const projects = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const location = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + location.x + ', ' + location.y + '))'),
      'Control must be reachable: ' + expr)
    await click(location)
  }
  async function chooseTask(title) {
    await until('document.activeElement === ' + search)
    await command('Input.insertText', { text: title })
    await key('Enter', 'Enter', 13)
  }
  async function setEnabled(enabled) {
    await press(tab)
    await until(toggle + '?.textContent.includes(' + q(enabled ? 'Turn on dependencies' : 'Turn off dependencies') + ')')
    await press(toggle)
    await until(projects + '.then(bundle => bundle.collection.format.dependencies?.enabled === ' + enabled + ')')
    await until('!' + toggle)
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await press(tab)
  await until(tab + '?.getAttribute("aria-selected") === "true"')
  await setEnabled(true)
  await press(trigger(seed.review))
  await chooseTask('拟稿')
  const reviewLink = path(seed.draft, seed.review)
  await until('Boolean(' + relation(seed.draft) + ') && Boolean(' + reviewLink + ')')
  await escape()
  await until('!' + popup + ' && document.activeElement === ' + trigger(seed.review))

  await press(trigger(seed.publish))
  await chooseTask('复核')
  const publishLink = path(seed.review, seed.publish)
  await until('Boolean(' + publishLink + ')')
  await escape()
  await press(trigger(seed.draft))
  await chooseTask('发布')
  await until(popup + '?.querySelector(\'[role="alert"]\')?.textContent.includes("circular")')
  assert.equal(await evaluate('Boolean(' + path(seed.publish, seed.draft) + ')'), false)
  await escape()

  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until('!' + publishLink + ' && Boolean(' + reviewLink + ')')
  const endGrip = find(scope + '[data-timeline-row="' + seed.draft + '"] [data-timeline-resize]')
  const before = await evaluate(reviewLink + '.getAttribute("d")')
  await until('Boolean(' + endGrip + ')')
  await evaluate(endGrip + '.focus({ preventScroll: true })')
  await until('document.activeElement === ' + endGrip)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(reviewLink + '?.getAttribute("d") !== ' + q(before))

  await setEnabled(false)
  await until('!' + reviewLink + ' && !' + trigger(seed.review))
  await setEnabled(true)
  await until('Boolean(' + reviewLink + ')')
  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until('Boolean(' + reviewLink + ')')
  await press(trigger(seed.review))
  await press(relation(seed.draft) + '?.querySelector(\'button[aria-label="Remove 拟稿"]\')')
  await until('!' + reviewLink)
  const data = await evaluate(projects + '.then(bundle => ({ config: bundle.collection.format.dependencies, rows: bundle.rows }))')
  assert.deepEqual(data.rows.find(row => row.id === seed.draft).properties[data.config.successor_property], [])
  assert.deepEqual(data.rows.find(row => row.id === seed.review).properties[data.config.predecessor_property], [])
  await escape()
}
