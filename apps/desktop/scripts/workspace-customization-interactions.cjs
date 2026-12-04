const assert = require('node:assert/strict')
const { copyFileSync, writeFileSync } = require('node:fs')
const { dirname, join } = require('node:path')

module.exports = async function workspaceCustomization({ command, evaluate, until, point, click, drag, key, escape }) {
  const q = JSON.stringify
  const find = selector => `document.querySelector(${q(selector)})`
  const tabSession = 'window.topia.getKvState("desktop_tab_session_v1").then(session => session?.sidebarSections)'
  const createButton = '[...document.querySelectorAll("button")].find(b => b.textContent.trim() === "新建分组")'
  const insert = text => command('Input.insertText', { text })
  const sectionToggle = id => find(`[data-sidebar-section-toggle="${id}"]`)
  const { parentId, pageId, blockId } = await evaluate(`(async () => {
    const api = window.topia
    const [space] = (await api.getSnapshot()).spaces
    const parent = await api.createPage({ parentId: space.id, parentTable: 'space', title: '分组测试父页' })
    const page = await api.createPage({ parentId: parent.id, parentTable: 'block', title: '分组测试页面' })
    await api.toggleFavorite(page.id)
    const block = await api.createBlock({ parentId: page.id, type: 'text', properties: { title: [['Font sample']] } })
    return { parentId: parent.id, pageId: page.id, blockId: block.id }
  })()`)
  const favorite = find(`[data-sidebar-favorite-id="${pageId}"]`)
  const privateParent = find(`[data-sidebar-page-id="${parentId}"]`)
  const privatePage = find(`[data-sidebar-page-id="${pageId}"]`)
  const shortcut = find(`[data-sidebar-group-page="${pageId}"] button[title="分组测试页面"]`)
  const nameField = find('input[aria-label="分组名称"]')
  const searchPage = find('input[aria-label="搜索要添加的页面"]')

  async function press(target) {
    await until(`Boolean(${target})`)
    await click(await point(target))
  }

  await until(`Boolean(${favorite}) && Boolean(${privatePage})`)
  await press(sectionToggle('favorites'))
  await until(`!${favorite} && Boolean(${privatePage})`)
  await press(sectionToggle('private'))
  await until(`!${privateParent} && !${favorite}`)
  await press(createButton)
  await until(`document.activeElement === ${nameField}`)
  await insert('日常资料')
  await key('Enter', 'Enter', 13)
  await until(tabSession + '.then(s => s?.groups?.some(g => g.name === "日常资料"))')
  const id = await evaluate(tabSession + '.then(s => s.groups.find(g => g.name === "日常资料").id)')
  await press(find('button[aria-label="添加页面到 日常资料"]'))
  await until(`document.activeElement === ${searchPage}`)
  await insert('分组测试页面')
  await press(find(`[data-sidebar-add-page="${pageId}"]`))
  await press(shortcut)
  await until(`Boolean(${find(`[data-page-header="${pageId}"]`)})`)
  const subtree = `window.topia.getBlockSubtree(${q(pageId)})`
  assert.equal(await evaluate(subtree + '.then(s => s.root.parent_id)'), parentId)
  await press(sectionToggle(id))
  await until(`!${shortcut}`)
  await until(tabSession + `.then(s => s?.collapsed?.private && s?.collapsed?.favorites && s?.collapsed?.[${q(id)}])`)

  await command('Page.reload')
  await until(`${sectionToggle(id)}?.getAttribute('aria-expanded') === 'false'`)
  assert.equal(await evaluate(`Boolean(${privateParent} || ${favorite} || ${shortcut})`), false)
  await press(sectionToggle(id))
  await press(find('button[aria-label="重命名分组 日常资料"]'))
  await until(`document.activeElement === ${nameField} && ${nameField}.selectionStart === 0 &&
    ${nameField}.selectionEnd === ${nameField}.value.length`)
  await insert('个人资料')
  await key('Enter', 'Enter', 13)
  await until(`${sectionToggle(id)}?.textContent.trim() === '个人资料'`)
  await press(find('button[aria-label="从分组移除 分组测试页面"]'))
  await until(`!${shortcut}`)
  await press(sectionToggle('private'))
  const from = await point(privatePage)
  const to = await point(sectionToggle(id))
  await drag(from, to)
  await until(`Boolean(${shortcut})`)
  assert.equal(await evaluate(subtree + '.then(s => s.root.parent_id)'), parentId)
  await press(sectionToggle('favorites'))
  await press(find('button[aria-label="删除分组 个人资料"]'))
  await until(`!${sectionToggle(id)} && Boolean(${favorite}) && Boolean(${privatePage})`)
  console.log('PASS: independent sidebar sections, group persistence, search, navigation and drag without moving a page')

  const name = 'Courier New'
  const fontPath = join(process.env.TOPIA_SMOKE_DIR, name + '.ttf')
  copyFileSync(join(dirname(require.resolve('katex')), 'fonts', 'KaTeX_Main-Regular.ttf'), fontPath)
  const editor = find(`[data-block-id="${blockId}"] .ln-pm-editor`)
  const fontButton = find('[data-editor-menu="bubble"] button[aria-label="字体"]')
  const picker = find('[data-font-picker]')
  const badFontPath = join(process.env.TOPIA_SMOKE_DIR, 'invalid.ttf')
  writeFileSync(badFontPath, 'This is not a font.')
  async function chooseFile(path) {
    const { root } = await command('DOM.getDocument', { depth: 0 })
    const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[aria-label="选择字体文件"]' })
    assert.ok(nodeId)
    await command('DOM.setFileInputFiles', { nodeId, files: [path] })
  }
  async function selectText() {
    await until(`${editor}?.textContent === 'Font sample'`)
    await point(editor)
    const { from, to } = await evaluate(`(() => {
      const range = document.createRange()
      range.selectNodeContents(${editor})
      const { left, right, top, height } = range.getBoundingClientRect()
      return { from: { x: left + 0.5, y: top + height / 2 }, to: { x: right + 3, y: top + height / 2 } }
    })()`)
    await drag(from, to)
    await until('getSelection().toString() === "Font sample"')
    await press(fontButton)
    await until(`Boolean(${picker})`)
  }

  await selectText()
  assert.deepEqual(await evaluate('window.topia.listWorkspaceFonts()'), [])
  await chooseFile(badFontPath)
  await until(`${picker}?.querySelector('[role="alert"]')?.textContent.includes('无法读取')`)
  assert.deepEqual(await evaluate('window.topia.listWorkspaceFonts()'), [])
  await chooseFile(fontPath)
  const imported = find('[data-font-picker] [data-font-choice^="imported:"]')
  await until(`${imported}?.textContent.trim() === ${q(name)}`)
  const [font] = await evaluate('window.topia.listWorkspaceFonts()')
  assert.equal(font.name, name)
  const fontId = 'imported:' + font.assetId
  const renderFont = `document.fonts.load(${q('13px "Topia Font ' + font.assetId + '"')}).then(faces =>
    faces.some(face => face.status === 'loaded'))`
  assert.ok(await evaluate(renderFont), 'The local asset protocol must supply the imported font to Chromium')
  await chooseFile(fontPath)
  await until(`${picker} && !${picker}.querySelector('button:disabled')`)
  assert.equal((await evaluate('window.topia.listWorkspaceFonts()')).length, 1)
  await until(`${imported}.getAttribute('aria-selected') === 'true'`)
  await key('Enter', 'Enter', 13)
  const mark = find(`[data-block-id="${blockId}"] [data-ln-font="${fontId}"]`)
  await until(`${mark}?.textContent === 'Font sample'`)
  await until(subtree + `.then(s => s.blocks[${q(blockId)}].properties.title[0][1].some(m => m[0] === 'f' && m[1] === ${q(fontId)}))`)
  await command('Page.reload')
  await until(`${mark}?.textContent === 'Font sample'`)
  await until(`Array.from(document.fonts).some(face => face.family.includes(${q(font.assetId)}))`)
  assert.ok(await evaluate(renderFont), 'Imported font survives a renderer reload')
  await escape()
  console.log('PASS: font file validation, local copy, deduplication, inline application and reload')
}
