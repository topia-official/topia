const assert = require('node:assert/strict')

module.exports = async function tableRichClipboardInteractions({ evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '表格富剪贴板回归' })
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '排期',
      schema: { title: { id: 'title', name: 'Name', type: 'title' }, due: { id: 'due', name: 'Due', type: 'date' } } })
    const projects = await api.createDatabase({ parentId: space.id, parentTable: 'space', name: '项目' })
    const teams = await api.createDatabase({ parentId: space.id, parentTable: 'space', name: '团队' })
    const project = await api.createDatabaseRow(projects.collection.id, {}, '发布计划')
    const team = await api.createDatabaseRow(teams.collection.id, {}, '团队甲')
    await api.createRelationProperty(collection.id, projects.collection.id, 'Project', true)
    const schema = await api.createRelationProperty(collection.id, teams.collection.id, 'Team', true)
    const projectProperty = Object.values(schema.schema).find(p => p.name === 'Project').id
    const teamProperty = Object.values(schema.schema).find(p => p.name === 'Team').id
    const title = [['启程', [['b']]], ['\n收尾', [['a', 'https://example.org/guide']]]]
    const due = { start: '2028-02-28T08:42:11.200+08:00', end: '2028-03-02T16:52:31+08:00', time_zone: 'Asia/Shanghai' }
    const source = await api.createDatabaseRow(collection.id, { title, due })
    const destination = await api.createDatabaseRow(collection.id, { due: { start: '2028-04-10' } }, '目标')
    const tail = await api.createDatabaseRow(collection.id, { due: { start: '2028-04-11' } }, '尾行')
    await api.setDatabaseRelationLink(source.id, projectProperty, project.id, true)
    await api.setDatabaseRelationLink(destination.id, teamProperty, team.id, true)
    return { page: page.id, block: block.id, source: source.id, dest: destination.id, tail: tail.id, before: destination.properties,
      title, due, projectProperty, teamProperty, project: project.id, team: team.id,
      backlink: schema.schema[projectProperty].relation.synced_property_id }
  }).toString() + ')()')
  const find = css => 'document.querySelector(' + q(css) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const cell = (row, property) => find(scope + '[data-row-id="' + row + '"][data-property-id="' + property + '"]')
  const load = id => 'window.topia.getBlockSubtree(' + q(id) + ').then(value => value.root.properties)'
  const dest = load(seed.dest)
  const txn = 'window.topia.getRecentTransactions(1).then(items => items[0].id)'
  async function focusTitle(row) {
    const title = cell(row, 'title')
    await click(await point(title, 'left'))
    await until(title + '.contains(document.activeElement) && ' + title + '.dataset.editing === "false"')
  }
  const copy = () => evaluate(`(() => {
    const data = new DataTransfer()
    document.activeElement.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
    return Object.fromEntries(data.types.map(type => [type, data.getData(type)]))
  })()`)
  const paste = clipboard => evaluate(`(() => {
    const data = new DataTransfer()
    for (const [type,value] of Object.entries(${q(clipboard)})) data.setData(type, value)
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })()`)
  async function right(count, shift = false) {
    for (let n = 0; n < count; n++) await key('ArrowRight', 'ArrowRight', 39, shift ? 8 : 0)
  }

  const sidebar = find('[data-sidebar-page-id="' + seed.page + '"]')
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  await until('Boolean(' + cell(seed.source, 'title') + ')')
  await focusTitle(seed.source)
  await right(2, true)
  await until('document.activeElement === ' + cell(seed.source, seed.projectProperty))
  const range = await copy()
  assert.ok(range['text/plain'].includes('发布计划'))
  assert.ok(!range['text/plain'].includes(seed.project))
  assert.ok(range['text/html'].includes('data-topia-grid'))
  await focusTitle(seed.dest)
  await paste({ ...range, 'text/html': '<table role="presentation"><tr><td>' + range['text/html'] + '</td></tr></table>' })
  await until(dest + '.then(p => p.due.time_zone === "Asia/Shanghai" && p[' + q(seed.projectProperty) + ']?.[0] === ' + q(seed.project) + ')')
  const copied = await evaluate(dest)
  assert.deepEqual(copied.title, seed.title)
  assert.deepEqual(copied.due, seed.due)
  assert.deepEqual((await evaluate(load(seed.project)))[seed.backlink], [seed.source, seed.dest])
  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until(dest + '.then(p => !p[' + q(seed.projectProperty) + '] && p.due.start === "2028-04-10")')
  assert.deepEqual((await evaluate(dest)).title, seed.before.title)
  assert.deepEqual((await evaluate(load(seed.project)))[seed.backlink], [seed.source])

  await focusTitle(seed.source)
  await right(2)
  await until('document.activeElement === ' + cell(seed.source, seed.projectProperty))
  const link = await copy()
  await focusTitle(seed.dest)
  await right(3)
  await until('document.activeElement === ' + cell(seed.dest, seed.teamProperty))
  const before = await evaluate(txn)
  await paste(link)
  assert.deepEqual((await evaluate(dest))[seed.teamProperty], [seed.team])
  assert.equal(await evaluate(txn), before)

  await focusTitle(seed.dest)
  await paste({ 'text/plain': '正常单元格仍写入\t2028-02-30', 'text/html': range['text/html'] })
  await until(dest + '.then(p => p.title[0][0] === "正常单元格仍写入")')
  assert.deepEqual((await evaluate(dest)).due, seed.before.due)
  await paste({ 'text/plain': '普通文本\t2028-02-29 → 2028-03-02' })
  await until(dest + '.then(p => p.due.start === "2028-02-29")')
  assert.deepEqual((await evaluate(dest)).due, { start: '2028-02-29', end: '2028-03-02' })

  await evaluate('window.topia.updateDatabaseRowProperty(' + q(seed.dest) + ', "due", null)')
  await until(cell(seed.dest, 'due') + '.textContent.trim() === ""')
  await focusTitle(seed.source)
  await right(1)
  await key('ArrowDown', 'ArrowDown', 40, 8)
  await until('document.activeElement === ' + cell(seed.dest, 'due'))
  const dates = await copy()
  assert.ok(dates['text/plain'].endsWith('\n'))
  await focusTitle(seed.dest)
  await right(1)
  await paste(dates)
  await until(load(seed.tail) + '.then(p => p.due === null)')
  assert.deepEqual((await evaluate(dest)).due, seed.due)
}
