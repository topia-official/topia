const assert = require('node:assert/strict')

module.exports = async function sidebarMenuInteractions({ command, evaluate, until, point, click, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const parent = await api.createPage({ parentId: space.id, parentTable: 'space', title: '侧栏菜单测试' })
    const child = await api.createPage({ parentId: parent.id, parentTable: 'block' })
    const original = [['项目 '], ['草稿', [['b']]], [' 与 '], ['资料', [['a', 'https://example.org']]]]
    await api.updateBlockProperties(child.id, { title: original })
    await api.toggleFavorite(child.id)
    const blank = await api.createPage({ parentId: space.id, parentTable: 'space' })
    return { parent: parent.id, child: child.id, blank: blank.id, original }
  })()`)
  const q = JSON.stringify
  const find = selector => `document.querySelector(${q(selector)})`
  const privateRow = id => `[data-sidebar-page-id="${id}"]`
  const favoriteRow = `[data-sidebar-favorite-id="${seed.child}"]`
  const favorite = find(favoriteRow)
  const parent = find(privateRow(seed.parent))
  const child = find(privateRow(seed.child))
  const field = find(favoriteRow + ' [data-sidebar-rename]')
  const menu = find('[role="menu"][aria-label="Page actions"]')
  const dots = find(favoriteRow + ' button[aria-label="Page actions"]')
  const rawTitle = id => `window.topia.getBlockSubtree(${q(id)}).then(tree => tree.root.properties.title ?? [])`
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }

  await until(`Boolean(${favorite}) && Boolean(${parent})`)
  for (const row of [parent, favorite]) {
    await until(`getComputedStyle(${row}).color === getComputedStyle(document.body).color &&
      getComputedStyle(${row}.querySelector('[data-sidebar-icon]')).color.startsWith('rgb(')`)
  }
  if (await evaluate(`Boolean(${child})`)) await press(find(privateRow(seed.parent) + ' button[aria-label="折叠子页面"]'))
  await until(`!${child}`)
  const coords = await point(favorite, 'left')
  for (const type of ['mousePressed', 'mouseReleased']) {
    await command('Input.dispatchMouseEvent', { type, ...coords, button: 'right', clickCount: 1 })
  }
  await until(`${menu}?.contains(document.activeElement) && document.activeElement.textContent === 'Rename'`)
  await key('ArrowDown', 'ArrowDown', 40)
  assert.equal(await evaluate('document.activeElement.textContent'), 'Remove from Favorites')
  await key('End', 'End', 35)
  assert.equal(await evaluate('document.activeElement.textContent'), 'Move to Trash')
  await escape()
  await until(`!${menu} && document.activeElement === ${favorite}`)

  await key('F2', 'F2', 113)
  await until(`document.activeElement === ${field} && ${field}.selectionEnd === ${field}.value.length`)
  assert.equal(await evaluate('document.querySelectorAll("[data-sidebar-rename]").length'), 1)
  await command('Input.imeSetComposition', { text: '候选', selectionStart: 2, selectionEnd: 2 })
  await until(`${field}.value === '候选'`)
  assert.equal(await evaluate(`${field}.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`), true)
  assert.deepEqual(await evaluate(rawTitle(seed.child)), seed.original)
  await command('Input.insertText', { text: '放弃这次改名' })
  await escape()
  await until(`!${field} && document.activeElement === ${favorite}`)
  assert.deepEqual(await evaluate(rawTitle(seed.child)), seed.original)

  await press(dots)
  await until(`${menu}?.contains(document.activeElement)`)
  await press(dots)
  await until(`!${menu} && document.activeElement === ${dots}`)
  await press(dots)
  await until(`${menu}?.contains(document.activeElement)`)
  await key('Enter', 'Enter', 13)
  await until(`document.activeElement === ${field}`)
  await evaluate(`${field}.setSelectionRange(0, 0)`)
  await command('Input.insertText', { text: '  已确认 ' })
  await evaluate(`${field}.setSelectionRange(${field}.value.length, ${field}.value.length)`)
  await command('Input.insertText', { text: '  ' })
  await key('Enter', 'Enter', 13)
  await until(`!${field} && document.activeElement === ${favorite} && ${favorite}.textContent.includes('已确认 项目')`)
  assert.deepEqual(await evaluate(rawTitle(seed.child)), [['已确认 项目 '], ...seed.original.slice(1)])
  await key('z', 'KeyZ', 90, mod)
  await until(`${favorite}.textContent.includes('项目 草稿') && !${favorite}.textContent.includes('已确认')`)
  assert.deepEqual(await evaluate(rawTitle(seed.child)), seed.original)
  await key('z', 'KeyZ', 90, mod | 8)
  await until(`${favorite}.textContent.includes('已确认 项目')`)

  await press(find(privateRow(seed.parent) + ' button[aria-label="展开子页面"]'))
  await until(`${child}?.textContent.includes('已确认 项目')`)
  await press(dots)
  await until(`${menu}?.contains(document.activeElement)`)
  await press(parent)
  await until(`!${menu} && Boolean(${find(`[data-page-header="${seed.parent}"]`)})`)

  const blank = find(privateRow(seed.blank))
  const blankField = find(privateRow(seed.blank) + ' [data-sidebar-rename]')
  await evaluate(`${blank}.focus()`)
  await key('F10', 'F10', 121, 8)
  await until(`${menu}?.contains(document.activeElement)`)
  await key('Enter', 'Enter', 13)
  await until(`document.activeElement === ${blankField} && ${blankField}.value === ''`)
  await press(parent)
  await until(`!${blankField}`)
  assert.deepEqual(await evaluate(rawTitle(seed.blank)), [])
}
