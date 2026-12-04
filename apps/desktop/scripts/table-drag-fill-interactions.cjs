const assert = require('node:assert/strict')

module.exports = async function tableDragFillInteractions({ command, evaluate, until, point, click, move, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '拖动填充回归' })
    const schema = {
      title: { id: 'title', name: '记录', type: 'title' },
      note: { id: 'note', name: '说明', type: 'text' },
      calc: { id: 'calc', name: '公式', type: 'formula', formula: { expression: '42' } },
      mirror: { id: 'mirror', name: '副本', type: 'text' },
      done: { id: 'done', name: '完成', type: 'checkbox' }
    }
    for (let i = 1; i <= 4; i++) schema['far' + i] = { id: 'far' + i, name: '远列 ' + i, type: 'text' }
    const { collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: 'Drag-fill fixture', schema })
    for (const [index, note] of ['模板甲', '模板乙', '三', '四', '五'].entries()) {
      await api.createDatabaseRow(collection.id, { note, mirror: '原值', done: true }, '记录 ' + (index + 1))
    }
    const widths = { title: 134, note: 120, calc: 94, mirror: 115, done: 77 }
    await api.updateDatabaseView(view.id, { format: { ...view.format, properties: Object.keys(schema).map(property => ({
      property, visible: true, width: widths[property] ?? 155
    })) } })
    return { page: page.id, collection: collection.id }
  })()`)
  const grid = 'document.querySelector(' + q('table[aria-label="Drag-fill fixture"]') + ')'
  const scroller = grid + '.parentElement'
  const cell = (index, property) => grid + '.tBodies[0].rows[' + index + '].querySelector(' + q('[data-property-id="' + property + '"]') + ')'
  const handle = (index, property) => cell(index, property) + '.querySelector("[data-table-fill-handle]")'
  const center = expr => evaluate('(() => {const r = (' + expr + ').getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}})()')
  const preview = grid + '.querySelectorAll("[data-table-fill-preview]")'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const persisted = field => bundle + '.then(b => b.rows.map(r => r.properties[' + q(field) + ']))'
  const expectValues = (field, values) => until(persisted(field) + '.then(actual => JSON.stringify(actual) === ' + q(q(values)) + ')')
  const mod = process.platform === 'darwin' ? 4 : 2
  const undo = () => key('z', 'KeyZ', 90, mod)
  const select = async (index, property) => click(await point(cell(index, property), 'left'))
  const start = async (index, property) => {
    await until('Boolean(' + handle(index, property) + ')')
    const at = await center(handle(index, property))
    assert.equal(await evaluate('Boolean(document.elementFromPoint(' + at.x + ',' + at.y + ')?.closest("[data-table-fill-handle]"))'), true)
    await move(at)
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...at, button: 'left', buttons: 1, clickCount: 1 })
  }
  const dragTo = at => command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at, button: 'left', buttons: 1 })
  const release = at => command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at, button: 'left', buttons: 0, clickCount: 1 })
  const originals = ['模板甲', '模板乙', '三', '四', '五']

  await click(await point('document.querySelector(' + q('[data-sidebar-page-id="' + seed.page + '"]') + ')'))
  await until('Boolean(' + grid + ')')
  await select(0, 'note')
  await start(0, 'note')
  let target = await center(cell(2, 'note'))
  await dragTo(target)
  await until(preview + '.length === 2')
  assert.deepEqual(await evaluate(persisted('note')), originals)
  await release(target)
  await expectValues('note', ['模板甲', '模板甲', '模板甲', '四', '五'])
  await until(preview + '.length === 0 && ' + grid + '.querySelectorAll(\'td[aria-selected="true"]\').length === 3')
  await undo()
  await expectValues('note', originals)

  // Extending two selected source cells repeats the sequence and leaves it intact.
  await select(0, 'note')
  await key('ArrowDown', 'ArrowDown', 40, 8)
  await start(1, 'note')
  target = await center(cell(4, 'note'))
  await dragTo(target)
  await until(preview + '.length === 3')
  await release(target)
  await expectValues('note', ['模板甲', '模板乙', '模板甲', '模板乙', '模板甲'])
  await undo()
  await expectValues('note', originals)

  await select(3, 'note')
  await start(3, 'note')
  target = await center(cell(1, 'note'))
  await dragTo(target)
  await until(preview + '.length === 2')
  await release(target)
  await expectValues('note', ['模板甲', '四', '四', '四', '五'])
  await undo()
  await expectValues('note', originals)

  // Horizontal fill crosses a formula but writes only compatible cells.
  await select(0, 'note')
  await start(0, 'note')
  target = await center(cell(0, 'done'))
  await dragTo(target)
  await until(preview + '.length === 3')
  await release(target)
  await expectValues('mirror', ['模板甲', '原值', '原值', '原值', '原值'])
  assert.equal(await evaluate(cell(0, 'calc') + '.textContent.trim()'), '42')
  assert.equal(await evaluate(cell(0, 'done') + '.querySelector("input").checked'), true)
  await undo()
  await expectValues('mirror', Array(5).fill('原值'))

  // A stationary pointer near the right edge scrolls across off-screen columns.
  await select(0, 'mirror')
  await start(0, 'mirror')
  const edge = await evaluate('Math.min(innerWidth, ' + scroller + '.getBoundingClientRect().right) - 8')
  target = { x: edge, y: (await center(cell(0, 'mirror'))).y }
  await dragTo(target)
  await until(scroller + '.scrollLeft > 180 && ' + cell(0, 'far3') + '.hasAttribute("data-table-fill-preview")')
  await escape()
  await until(preview + '.length === 0')
  await release(target)
  assert.deepEqual(await evaluate(persisted('far3')), Array(5).fill(undefined))
  assert.deepEqual(await evaluate(persisted('mirror')), Array(5).fill('原值'))

  // The page scrolls while a vertical fill continues beyond the visible rows.
  await evaluate(`(async () => {
    for (let i = 5; i < 28; i++) {
      await window.topia.createDatabaseRow(${q(seed.collection)}, { note: '远行' }, '记录 ' + (i + 1))
    }
  })()`)
  await until(grid + '.tBodies[0].rows.length === 28')
  const pane = scroller + '.closest(".overflow-y-auto")'
  await evaluate(scroller + '.scrollLeft = 0')
  await select(0, 'note')
  await start(0, 'note')
  const beforeScroll = await evaluate(pane + '.scrollTop')
  target = { x: (await center(cell(0, 'note'))).x,
    y: await evaluate('Math.min(innerHeight,' + pane + '.getBoundingClientRect().bottom) - 10') }
  await dragTo(target)
  await until(pane + '.scrollTop > ' + (beforeScroll + 100) + ' && ' + cell(16, 'note') + '.hasAttribute("data-table-fill-preview")')
  assert.equal((await evaluate(persisted('note')))[16], '远行')
  await release(target)
  await until(persisted('note') + '.then(values => values[16] === "模板甲")')
  await undo()
  await expectValues('note', [...originals, ...Array(23).fill('远行')])

  // Holding over the pinned toolbar still reaches earlier rows without filling the header.
  await evaluate(pane + '.scrollTop += ' + cell(19, 'note') + '.getBoundingClientRect().top - ' + pane + '.getBoundingClientRect().top - 200')
  await select(19, 'note')
  await start(19, 'note')
  const scrollBeforeUp = await evaluate(pane + '.scrollTop')
  target = { x: (await center(cell(19, 'note'))).x, y: await evaluate(pane + '.getBoundingClientRect().top + 10') }
  await dragTo(target)
  await until(pane + '.scrollTop < ' + (scrollBeforeUp - 100) + ' && ' + cell(8, 'note') + '.hasAttribute("data-table-fill-preview")')
  await escape()
  await until(preview + '.length === 0')
  await release(target)
  assert.deepEqual(await evaluate(persisted('note')), [...originals, ...Array(23).fill('远行')])
}
