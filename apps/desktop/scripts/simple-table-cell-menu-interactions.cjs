const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function simpleTableCellMenu({ command, evaluate, until, point, click, key, escape, win }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '简单表格单元格菜单' })
    const table = await api.createSimpleTable({ parentId: page.id })
    for (let r = 0; r < table.content.length; r++) {
      await api.updateBlockProperties(table.content[r], { col_1: [['左' + r]], col_2: [['中' + r]], col_3: [['右' + r]] })
    }
    return { page: page.id, table: table.id, rows: table.content }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const scope = `[data-block-id="${seed.table}"] [data-simple-table]`
  const table = el(`${scope} table`)
  const field = (r, c) => el(`${scope} [data-simple-table-text][aria-label="Row ${r}, column ${c}"]`)
  const trigger = el(`${scope} button[data-table-cell-menu-trigger]`)
  const menu = el(`${scope} [role="menu"][aria-label="Table cell options"]`)
  const button = label => `[...${menu}.querySelectorAll('button')].find(button => button.textContent.trim() === ${q(label)})`
  const palette = label => el(`${scope} [role="menu"][aria-label="${label}"]`)
  const color = (kind, label) => `${palette(kind)}?.querySelector('[role="menuitemradio"][aria-label="${label}"]')`
  const highlighted = `document.querySelectorAll(${q(scope + ' [data-table-cell-selected]')}).length`
  const mod = process.platform === 'darwin' ? 4 : 2
  const restore = () => key('z', 'KeyZ', 90, mod)
  const state = () => evaluate(`window.topia.getBlockSubtree(${q(seed.page)}).then(tree => ${q(seed.rows)}.map(id => tree.blocks[id]))`)
  const painted = (r, c, cls) => `${field(r, c)}.parentElement.classList.contains(${q(cls)})`
  const hasMenu = `Boolean(${menu})`

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  async function choose(kind, label) {
    await press(button(kind))
    await press(color(kind, label))
    await until(`!${palette(kind)} && document.activeElement === ${table}`)
  }

  await press(el(`[data-sidebar-page-id="${seed.page}"]`))
  await press(field(1, 1))
  const originalTextColor = await evaluate(`getComputedStyle(${field(1, 1)}).color`)
  await until(`Number(getComputedStyle(${trigger}).opacity) === 1`)
  await press(trigger)
  await until(hasMenu)
  await choose('Text color', 'Blue')
  await until(`${painted(1, 1, 'ln-color-blue')} && getComputedStyle(${field(1, 1)}).color !== ${q(originalTextColor)}`)
  assert.ok(!await evaluate(painted(1, 2, 'ln-color-blue')))

  await press(field(2, 2))
  await escape()
  await key('ArrowLeft', 'ArrowLeft', 37, 8)
  await key('ArrowUp', 'ArrowUp', 38, 8)
  await until(`${highlighted} === 4 && document.activeElement === ${table}`)
  await key('F10', 'F10', 121, 8)
  await until(hasMenu)
  await press(button('Background color'))
  await until(`Boolean(${palette('Background color')})`)
  await escape()
  await until(`${hasMenu} && document.activeElement === ${button('Background color')}`)
  await choose('Background color', 'Yellow')
  for (const [r, c] of [[1, 1], [1, 2], [2, 1], [2, 2]]) await until(painted(r, c, 'ln-color-yellow_background'))
  assert.equal((await state())[0].format.table_row_cell_colors.col_1.text, 'blue')
  assert.equal(await evaluate(`getComputedStyle(${field(1, 1)}.parentElement).backgroundImage !== 'none'`), true)
  assert.ok(!await evaluate(painted(1, 3, 'ln-color-yellow_background')))

  await key('Backspace', 'Backspace', 8)
  for (const [r, c] of [[1, 1], [1, 2], [2, 1], [2, 2]]) await until(`${field(r, c)}.textContent === ''`)
  assert.equal(await evaluate(`${field(1, 3)}.textContent`), '右0')
  assert.ok(await evaluate(painted(1, 1, 'ln-color-yellow_background')))
  await restore()
  await until(`${field(1, 1)}.textContent === '左0' && ${field(2, 2)}.textContent === '中1'`)

  await press(field(1, 1))
  await key('F10', 'F10', 121, 8)
  await until(hasMenu)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(`${color('Text color', 'Blue')}?.getAttribute('aria-checked') === 'true'`)
  await press(color('Text color', 'Default'))
  await until(`!${painted(1, 1, 'ln-color-blue')} && ${painted(1, 1, 'ln-color-yellow_background')}`)
  await restore()
  await until(painted(1, 1, 'ln-color-blue'))

  await press(field(3, 3))
  await command('Input.insertText', { text: '刚输入的内容' })
  const draft = await evaluate(`${field(3, 3)}.textContent`)
  assert.match(draft, /刚输入的内容/)
  await press(trigger)
  await press(button('Clear contents'))
  await until(`${field(3, 3)}.textContent === '' && document.activeElement === ${table}`)
  await restore()
  await until(`${field(3, 3)}.textContent === ${q(draft)}`)
  await press(trigger)
  await press(field(3, 2))
  await until(`!${menu} && document.activeElement === ${field(3, 2)}`)

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until(`Boolean(${field(1, 1)}) && ${painted(1, 1, 'ln-color-blue')} && ${painted(1, 1, 'ln-color-yellow_background')}`)
  await evaluate(`window.topia.updateBlockFormat(${q(seed.page)}, { page_locked: true })`)
  await until(`${field(1, 1)}.getAttribute("aria-readonly") === "true" && !${trigger}`)
  assert.ok(await evaluate(painted(1, 1, 'ln-color-yellow_background')))
}
