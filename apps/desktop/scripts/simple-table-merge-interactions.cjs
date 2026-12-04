const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function simpleTableMerge({ command, evaluate, until, point, click, key, escape, win }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '简单表格合并测试' })
    const table = await api.createSimpleTable({ parentId: page.id })
    for (let r = 0; r < table.content.length; r++) {
      await api.updateBlockProperties(table.content[r], { col_1: [['左' + r]], col_2: [['中' + r]], col_3: [['右' + r]] })
    }
    return { page: page.id, table: table.id, rows: table.content }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const sidebar = el(`[data-sidebar-page-id="${seed.page}"]`)
  const scope = `[data-block-id="${seed.table}"] [data-simple-table]`
  const table = el(`${scope} table`)
  const field = (r, c) => el(`${scope} [data-simple-table-text][aria-label="Row ${r}, column ${c}"]`)
  const settings = el(`${scope} summary[aria-label="Table options"]`)
  const context = el(`${scope} [role="menu"][aria-label="Table cell options"]`)
  const selected = `document.querySelectorAll(${q(scope + ' [data-table-cell-selected]')}).length`
  const anchorSpan = `${field(1, 1)}.parentElement`
  const title = async () => evaluate(`${field(1, 1)}?.textContent`)
  const merged = `${anchorSpan}.colSpan === 2 && ${anchorSpan}.rowSpan === 2 && !${field(2, 2)}`
  const getMerges = `window.topia.getBlockSubtree(${q(seed.page)}).then(tree => tree.blocks[${q(seed.table)}].format.table_block_cell_merges ?? [])`
  const mod = process.platform === 'darwin' ? 4 : 2
  const focused = expr => `document.activeElement === ${expr}`

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }

  async function mouse(type, coords, button, buttons, modifiers = 0) {
    await command('Input.dispatchMouseEvent', { type, ...coords, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1, modifiers })
  }

  async function option(name) {
    await press(settings)
    const button = `[...${el(scope)}.querySelectorAll('details button')].find(button => button.textContent === ${q(name)})`
    await press(button)
  }

  await press(sidebar)
  await press(field(1, 1))
  const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod }
  await command('Input.dispatchKeyEvent', { ...selectAll, type: 'keyDown', commands: ['selectAll'] })
  await command('Input.dispatchKeyEvent', { ...selectAll, type: 'keyUp' })
  await command('Input.imeSetComposition', { text: '合并标题', selectionStart: 4, selectionEnd: 4 })
  await command('Input.insertText', { text: '合并标题' })

  const start = await point(field(1, 1))
  const end = await point(field(2, 2))
  await mouse('mousePressed', start, 'left', 1)
  await mouse('mouseMoved', end, 'none', 1)
  await mouse('mouseReleased', end, 'left', 0)
  await until(`${selected} === 4 && ${focused(table)}`)
  await until(`${field(1, 1)}.textContent === '合并标题'`)
  const copied = await evaluate(`(() => {
    const clipboardData = new DataTransfer()
    ${table}.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
    return clipboardData.getData('text/plain')
  })()`)
  assert.equal(copied, '合并标题\t中0\n左1\t中1')
  await mouse('mousePressed', end, 'right', 2)
  await mouse('mouseReleased', end, 'right', 0)
  await until(`${context}?.querySelector('button')?.textContent === 'Merge cells'`)
  await escape()
  await until(`!${context} && ${focused(table)} && ${selected} === 4`)
  await option('Merge cells')
  await until(`${merged} && ${focused(table)}`)
  assert.equal(await title(), '合并标题')
  assert.deepEqual(await evaluate(getMerges), [{ rowIds: seed.rows.slice(0, 2), columnIds: ['col_1', 'col_2'] }])

  await key('Enter', 'Enter', 13)
  await until(focused(field(1, 1)))
  await key('Tab', 'Tab', 9)
  await until(focused(field(1, 3)))
  await key('Tab', 'Tab', 9, 8)
  await until(focused(field(1, 1)))
  await key('Enter', 'Enter', 13)
  await until(focused(field(3, 1)))
  await press(field(1, 1))
  await option('Unmerge cells')
  await until(`${field(2, 2)}?.textContent === '' && ${field(1, 2)}?.textContent === '' && ${field(2, 1)}?.textContent === '' && ${focused(table)}`)
  assert.equal(await title(), '合并标题')
  await key('z', 'KeyZ', 90, mod)
  await until(merged)
  await key('z', 'KeyZ', 90, mod)
  await until(`${field(2, 2)}?.textContent === '中1' && ${field(1, 2)}?.textContent === '中0' && ${field(2, 1)}?.textContent === '左1'`)
  assert.equal(await title(), '合并标题')

  await press(field(2, 2))
  await escape()
  await key('ArrowLeft', 'ArrowLeft', 37, 8)
  await key('ArrowUp', 'ArrowUp', 38, 8)
  await until(`${selected} === 4 && ${focused(table)}`)
  await key('F10', 'F10', 121, 8)
  await until(`${context}?.querySelector('button')?.textContent === 'Merge cells'`)
  await key('Enter', 'Enter', 13)
  await until(merged)

  await option('Delete row')
  const adjacent = el(`${scope} [data-table-row="${seed.rows[1]}"] [data-table-column="col_1"] [data-simple-table-text]`)
  await until(`${focused(adjacent)} && ${adjacent}.parentElement.rowSpan === 1`)
  await escape()
  await key('z', 'KeyZ', 90, mod)
  await until(merged)

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until(`${field(1, 1)}?.textContent === '合并标题' && ${merged}`)
  await evaluate(`window.topia.updateBlockFormat(${q(seed.page)}, { page_locked: true })`)
  await until(`${field(1, 1)}?.getAttribute("aria-readonly") === "true" && !${settings}`)
  assert.equal(await evaluate(merged), true)
}
