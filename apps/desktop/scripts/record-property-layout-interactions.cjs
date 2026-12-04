const assert = require('node:assert/strict')

// Runs in the desktop interaction harness's disposable workspace.
module.exports = async function recordPropertyLayoutInteractions({ command, evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const privateId = 'hidden-properties'
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Record property layout regression' })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: 'Layout records',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        note: { id: 'note', name: 'Note', type: 'text' },
        amount: { id: 'amount', name: 'Amount', type: 'number' },
        done: { id: 'done', name: 'Done', type: 'checkbox' },
        [${q(privateId)}]: { id: ${q(privateId)}, name: 'Private note', type: 'text' }
      }
    })
    const empty = await api.createDatabaseRow(collection.id, {
      note: '', amount: 0, done: false, [${q(privateId)}]: 'Private'
    }, 'Empty note')
    const filled = await api.createDatabaseRow(collection.id, {
      note: 'Filled', amount: 9, done: true, [${q(privateId)}]: 'Also private'
    }, 'Filled note')
    return { page: page.id, block: block.id, collection: collection.id, empty: empty.id, filled: filled.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const side = 'aside[data-record-peek="side"]'
  const full = 'main'
  const popup = '[data-db-popup="recordPropertyLayout"]:popover-open'
  const layoutRow = id => popup + ' [data-record-property-layout="' + id + '"]'
  const property = id => '[data-record-property="' + id + '"]'
  const disclosure = 'button[data-hidden-record-properties]'
  const modes = { note: 'when_filled', amount: 'when_filled', done: 'when_filled', [privateId]: 'hidden' }
  const layoutOrder = `Array.from(document.querySelectorAll(${q(popup + ' [data-record-property-layout]')}),
    row => row.dataset.recordPropertyLayout)`
  const saved = `window.topia.getDatabaseBundle(${q(seed.collection)})
    .then(bundle => JSON.stringify(bundle.collection.format.record_property_layout ?? null))`

  async function press(selector) {
    await until('Boolean(' + find(selector) + ')')
    await click(await point(find(selector)))
  }
  async function openRecord(id) {
    await press(`[data-block-id="${seed.block}"] [data-table-row-id="${id}"] button[aria-label="Open record"]`)
    await until('Boolean(' + find(`${side} [data-page-header="${id}"]`) + ')')
  }
  async function expectVisible(scope, ids) {
    await until(`JSON.stringify([...document.querySelectorAll(${q(scope + ' [data-record-property]')})]
      .filter(field => field.getClientRects().length)
      .map(field => field.dataset.recordProperty)) === ${q(q(ids))}`)
  }
  async function waitForLayoutChange(previous) {
    await until(`${saved}.then(layout => layout !== 'null' && layout !== ${q(previous)})`)
    return evaluate(saved)
  }

  await press(`[data-sidebar-page-id="${seed.page}"]`)
  await openRecord(seed.empty)
  await press(side + ' button[aria-label="Customize properties"]')
  await until('Boolean(' + find(popup) + ')')

  let stored = await evaluate(saved)
  for (const [id, mode] of Object.entries(modes)) {
    const select = find(layoutRow(id) + ' select')
    await until(`${select}?.value === 'always' && !${select}.disabled`)
    await evaluate(`(() => {
      const select = ${select}
      select.value = ${q(mode)}
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(`${select}?.value === ${q(mode)}`)
    stored = await waitForLayoutChange(stored)
  }

  // Move the later of the two filled fields above the earlier one.
  const order = await evaluate(layoutOrder)
  const filledFields = order.filter(id => id === 'amount' || id === 'done')
  assert.equal(filledFields.length, 2)
  const [first, moved] = filledFields
  const moveButton = find(layoutRow(moved) + ' button[data-record-property-move]')
  await until(`${moveButton}?.draggable && !${moveButton}.disabled`)
  const target = order.indexOf(first)
  for (let index = order.indexOf(moved); index > target; index--) {
    await evaluate(moveButton + '.focus()')
    await key('ArrowUp', 'ArrowUp', 38)
    order[index] = order[index - 1]
    order[index - 1] = moved
    await until(`JSON.stringify(${layoutOrder}) === ${q(q(order))}`)
    stored = await waitForLayoutChange(stored)
  }
  await escape()
  await until('!' + find(popup))

  await expectVisible(side, [moved, first])
  assert.equal(await evaluate(find(side + ' ' + property('amount') + ' input') + '.value'), '0')
  assert.equal(await evaluate(find(side + ' ' + property('done') + ' input[type="checkbox"]') + '.checked'), false)
  await press(side + ' ' + disclosure)
  const privateInput = side + ' ' + property(privateId) + ' [data-cell-editor]'
  await press(privateInput)
  await command('Input.insertText', { text: ' edited' })
  await key('Enter', 'Enter', 13)
  await until(`window.topia.getBlockSubtree(${q(seed.empty)})
    .then(({ root }) => root.properties[${q(privateId)}].includes(' edited'))`)
  await press(side + ' ' + disclosure)
  await expectVisible(side, [moved, first])

  await press(side + ' button[aria-label="Close record"]')
  await until('!' + find(side))
  await openRecord(seed.filled)
  const filledOrder = order.filter(id => modes[id] === 'when_filled')
  await expectVisible(side, filledOrder)
  assert.equal(await evaluate(find(side + ' ' + property('note') + ' [data-cell-editor]') + '.value'), 'Filled')
  await press(side + ' button[title="全屏打开为页面"]')
  await until(`!${find(side)} && Boolean(${find(`${full} [data-page-header="${seed.filled}"]`)})`)
  await expectVisible(full, filledOrder)
  await press(full + ' button[aria-label="Customize properties"]')
  await until(`JSON.stringify(${layoutOrder}) === ${q(q(order))}`)
  for (const [id, mode] of Object.entries(modes)) {
    assert.equal(await evaluate(find(layoutRow(id) + ' select') + '.value'), mode)
  }
  assert.equal(await evaluate(saved), stored)

  const last = order.at(-1)
  const firstProperty = order[0]
  const grip = find(layoutRow(last) + ' button[data-record-property-move]')
  const firstLayoutRow = find(layoutRow(firstProperty))
  await point(firstLayoutRow)
  const from = await point(grip)
  const to = await evaluate(`(() => { const r = ${firstLayoutRow}.getBoundingClientRect(); return {x: r.left + 48, y: r.top + 4} })()`)
  await drag(from, to)
  const draggedOrder = [last, ...order.slice(0, -1)]
  await until(`JSON.stringify(${layoutOrder}) === ${q(q(draggedOrder))}`)
  await waitForLayoutChange(stored)
  await escape()
  assert.ok(await evaluate('window.topia.undo()'))
  await until(`${saved}.then(layout => layout === ${q(stored)})`)
  await expectVisible(full, filledOrder)
}
