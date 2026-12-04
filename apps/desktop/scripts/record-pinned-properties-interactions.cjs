const assert = require('node:assert/strict')

// Runs in the desktop interaction harness's disposable workspace.
module.exports = async function recordPinnedPropertiesInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const hiddenId = 'private-note'
  const statusId = 'status'
  const pinIds = ['summary', 'owner', 'location', statusId, hiddenId]
  const regularId = 'follow-up'
  const ids = [...pinIds, regularId]
  const values = Object.fromEntries(ids.map(id => [id, 'Initial ' + id]))
  values[hiddenId] = ''
  values[statusId] = 'Planned'
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Pinned record properties regression' })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: 'Pinned records',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        ...Object.fromEntries(${q(ids)}.map(id => [id, { id, name: id, type: 'text' }])),
        [${q(statusId)}]: { id: ${q(statusId)}, name: ${q(statusId)}, type: 'status', options: [
          { id: 'planned', value: 'Planned', color: 'gray' }, { id: 'doing', value: 'In progress', color: 'blue' }
        ] }
      }
    })
    const row = await api.createDatabaseRow(collection.id, ${q(values)}, 'Pinned property fixture')
    return { page: page.id, block: block.id, collection: collection.id, row: row.id }
  })()`)

  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const count = selector => 'document.querySelectorAll(' + q(selector) + ').length'
  const side = 'aside[data-record-peek="side"]'
  const full = 'main'
  const header = `[data-page-header="${seed.row}"]`
  const pinned = '[data-record-pinned-properties]'
  const popup = '[data-db-popup="recordPropertyLayout"]:popover-open'
  const customize = 'button[aria-label="Customize properties"]'
  const disclosure = 'button[data-hidden-record-properties]'
  const layoutRow = id => `${popup} [data-record-property-layout="${id}"]`
  const property = id => `[data-record-property="${id}"]`
  const pinButton = id => find(layoutRow(id) + ' button[data-record-property-pin]')
  const visibility = find(layoutRow(hiddenId) + ' select')
  const editor = selector => find(selector + ' [data-cell-editor]')
  const savedLayout = `window.topia.getDatabaseBundle(${q(seed.collection)})
    .then(({ collection }) => collection.format.record_property_layout)`

  async function press(selector) {
    const target = find(selector)
    await until(`Boolean(${target}) && !${target}.matches(':disabled, [aria-disabled="true"]')`)
    await click(await point(target))
  }

  async function closeLayout() {
    await escape()
    await until('!' + find(popup))
  }

  async function expectPin(scope, id, value) {
    const field = scope + ' ' + property(id)
    const card = scope + ' ' + pinned + ' ' + property(id)
    const input = id === statusId ? find(card + ' button[aria-label="status"]') : editor(card)
    const rendered = id === statusId ? `${input}?.textContent.trim()` : `${input}?.value`
    await until(`${count(field)} === 1 && ${rendered} === ${q(value)}
      && !${input}.matches(':disabled, [readonly]') && ${input}.getClientRects().length > 0`)
  }

  await press(`[data-sidebar-page-id="${seed.page}"]`)
  await press(`[data-block-id="${seed.block}"] [data-table-row-id="${seed.row}"] button[aria-label="Open record"]`)
  await until('Boolean(' + find(side + ' ' + header) + ')')

  await press(side + ' ' + customize)
  await until(`${visibility}?.value === 'always' && !${visibility}.matches(':disabled, [aria-disabled="true"]')`)
  await evaluate(`(() => {
    const select = ${visibility}
    select.value = 'hidden'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await until(`${visibility}?.value === 'hidden'`)
  await until(`${savedLayout}.then(layout => layout?.some(entry =>
    entry.propertyId === ${q(hiddenId)} && entry.visibility === 'hidden' && !entry.pinned))`)
  await closeLayout()
  await until(`${count(side + ' ' + property(hiddenId))} === 0 &&
    ${find(side + ' ' + disclosure)}?.getAttribute('aria-expanded') === 'false'`)

  await press(side + ' ' + customize)
  for (const id of pinIds) {
    await until(`${pinButton(id)}?.getAttribute('aria-pressed') === 'false'`)
    await press(layoutRow(id) + ' button[data-record-property-pin]')
    await until(`${pinButton(id)}?.getAttribute('aria-pressed') === 'true'`)
    await until(`${savedLayout}.then(layout => layout?.some(entry =>
      entry.propertyId === ${q(id)} && entry.pinned === true))`)
  }
  assert.equal(await evaluate(pinButton(regularId) + '.getAttribute("aria-pressed")'), 'false')
  await closeLayout()

  for (const id of pinIds) await expectPin(side, id, values[id])
  assert.equal(await evaluate(count(side + ' ' + pinned + ' [data-record-property]')), pinIds.length)
  assert.equal(await evaluate(count(side + ' ' + disclosure)), 0)
  assert.equal(await evaluate(editor(side + ' ' + property(regularId)) + '.value'), values[regularId])

  const track = find(side + ' [data-pinned-properties-track]')
  const scrollRight = find(side + ' button[aria-label="Scroll pinned properties right"]')
  await until(`${track}?.scrollWidth > ${track}?.clientWidth && Boolean(${scrollRight})
    && !${scrollRight}.matches(':disabled, [aria-disabled="true"]')`)
  const arrowPoint = await point(scrollRight)
  const before = await evaluate(track + '.scrollLeft')
  await click(arrowPoint)
  await until(`${track}?.scrollLeft > ${q(before)}`)

  await press(side + ' ' + pinned + ' ' + property(statusId) + ' button[aria-label="status"]')
  const statusPicker = side + ' ' + pinned + ' [data-db-popup="status"]:popover-open'
  await until('Boolean(' + find(statusPicker) + ')')
  const inProgress = 'Array.from(' + find(statusPicker) + '.querySelectorAll(\'button[role="option"]\')).find(b => b.textContent.trim() === "In progress")'
  await until('Boolean(' + inProgress + ')')
  await click(await point(inProgress))
  await until('!' + find(statusPicker))
  values[statusId] = 'In progress'
  await expectPin(side, statusId, values[statusId])

  const pinnedField = side + ' ' + pinned + ' ' + property(hiddenId) + ' [data-cell-editor]'
  await press(pinnedField)
  await until('document.activeElement === ' + find(pinnedField))
  const edited = 'Edited in the pinned field'
  await evaluate(find(pinnedField) + '.select()')
  await command('Input.insertText', { text: edited })
  await until(find(pinnedField) + '?.value === ' + q(edited))
  await key('Enter', 'Enter', 13)
  await until(`window.topia.getBlockSubtree(${q(seed.row)})
    .then(({ root }) => root.properties[${q(hiddenId)}] === ${q(edited)})`)

  await press(side + ' button[title="全屏打开为页面"]')
  await until(`!${find(side)} && Boolean(${find(full + ' ' + header)})`)
  for (const id of pinIds) await expectPin(full, id, id === hiddenId ? edited : values[id])

  await press(full + ' ' + customize)
  await until(`${pinButton(hiddenId)}?.getAttribute('aria-pressed') === 'true'`)
  const moved = find(layoutRow(hiddenId) + ' button[data-record-property-move]')
  const pinnedOrder = scope => 'Array.from(document.querySelectorAll(' + q(scope + ' ' + pinned + ' [data-record-property]') + '), item => item.dataset.recordProperty)'
  await press(layoutRow(hiddenId) + ' button[data-record-property-move]')
  await until('document.activeElement === ' + moved)
  await key('ArrowUp', 'ArrowUp', 38)
  await until('JSON.stringify(' + pinnedOrder(full) + ') === ' + q(q([...pinIds.slice(0, -2), hiddenId, pinIds.at(-2)])))
  await press(layoutRow(hiddenId) + ' button[data-record-property-pin]')
  await until(`${pinButton(hiddenId)}?.getAttribute('aria-pressed') === 'false' && ${visibility}?.value === 'hidden'`)
  await until(`${savedLayout}.then(layout => layout?.some(entry =>
    entry.propertyId === ${q(hiddenId)} && entry.visibility === 'hidden' && !entry.pinned))`)
  await closeLayout()

  const unpinnedField = full + ' ' + property(hiddenId)
  await until(`${count(unpinnedField)} === 0 &&
    ${find(full + ' ' + disclosure)}?.getAttribute('aria-expanded') === 'false'`)
  await press(full + ' ' + disclosure)
  await until(`${count(unpinnedField)} === 1 && ${editor(unpinnedField)}?.value === ${q(edited)}`)
  assert.equal(await evaluate(count(full + ' ' + pinned + ' ' + property(hiddenId))), 0)
  assert.ok(await evaluate('window.topia.undo()'))
  await expectPin(full, hiddenId, edited)
}
