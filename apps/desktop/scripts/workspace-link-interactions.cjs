const assert = require('node:assert/strict')

module.exports = async function workspaceLinks({ command, evaluate, until, point, click, key, drag }) {
  const fixture = await evaluate('(async () => {' +
    'const api = window.topia, space = (await api.getSnapshot()).spaces[0];' +
    'const page = async title => (await api.createPage({parentId: space.id, parentTable: "space", title})).id;' +
    'const source = await page("链接来源"), target = await page("设计规范"), moved = await page("新位置");' +
    'const text = async (parentId, title) => (await api.createBlock({parentId, type: "text", title})).id;' +
    'const mention = await text(source, "请看 "), labeled = await text(source, "查看原文"), deep = await text(source, "");' +
    'const plain = await text(source, ""), unavailable = await text(source, "");' +
    'const anchor = await text(target, "定位这段内容");' +
    'const fold = await api.createBlock({parentId: moved, type: "toggle", title: "折叠处", format: {toggle_collapsed: true}});' +
    'const table = await api.createSimpleTable({parentId: source});' +
    'const folder = await page("参考资料"), bodyOnly = await page("仅正文匹配");' +
    'const queryTarget = await api.createPage({parentId: folder, parentTable: "block", title: "中文 项目资料"});' +
    'await api.createPage({parentId: folder, parentTable: "block", title: "中文 项目资料（旧版）"});' +
    'await text(bodyOnly, "中文 项目资料");' +
    'const typed = await text(source, ""), bracket = await text(source, ""), plus = await text(source, ""), literal = await text(source, ""), richCopy = await text(source, "");' +
    'const newChild = await text(source, "会议 后续"), plusChild = await text(source, "");' +
    'const elsewhere = await text(source, ""), inDatabase = await text(source, ""), rootPage = await text(source, "");' +
    'const database = await api.createDatabase({parentId: folder, parentTable: "block", inline: true, name: "工程接收清单"});' +
    'return {source,target,moved,mention,labeled,deep,plain,unavailable,anchor,fold:fold.id,row:table.content[0],' +
    'queryTarget:queryTarget.id,typed,bracket,plus,literal,richCopy,newChild,plusChild,elsewhere,inDatabase,rootPage,folder,' +
    'space:space.id,collectionId:database.collection.id}' +
    '})()')
  const q = JSON.stringify
  const el = selector => 'document.querySelector(' + q(selector) + ')'
  const sidebar = id => el('[data-sidebar-page-id="' + id + '"]')
  const header = id => el('main [data-page-header="' + id + '"]')
  const block = id => '[data-block-id="' + id + '"]'
  const editor = id => el(block(id) + ' .ln-pm-editor')
  const subtree = id => 'window.topia.getBlockSubtree(' + q(id) + ')'
  const title = id => subtree(id) + '.then(s => s.root.properties.title ?? [])'
  const pageLink = 'topia://' + fixture.target
  const blockLink = pageLink + '#' + fixture.anchor
  const mod = process.platform === 'darwin' ? 4 : 2
  const mentionMenu = el('[data-editor-menu="mention"]')
  const createOption = el('[data-editor-menu="mention"] [data-create-referenced-subpage]')
  const createInOption = el('[data-editor-menu="mention"] [data-create-referenced-page-in]')
  const picker = el('dialog[data-page-creation-picker][open]')
  const destination = id => el('dialog[data-page-creation-picker][open] [data-destination-id="' + id + '"]')
  const mentionOptions = () => 'Array.from(' + mentionMenu + '?.querySelectorAll("[role=option]") ?? [])'
  const option = name => mentionOptions() + '.find(item => item.firstElementChild.nextElementSibling.firstElementChild.textContent === ' + q(name) + ')'
  const insert = text => command('Input.insertText', { text })

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function open(id) {
    await press(sidebar(id))
    await until('Boolean(' + header(id) + ')')
  }
  function paste(text, asPlain = false, html) {
    return evaluate('(() => {' +
      'const target = document.activeElement, clipboardData = new DataTransfer();' +
      'clipboardData.setData("text/plain", ' + q(text) + ');' +
      (html ? 'clipboardData.setData("text/html", ' + q(html) + ');' : '') +
      'const options = {key: "v", code: "KeyV", bubbles: true, cancelable: true, shiftKey: true,' +
      'metaKey: ' + (mod === 4) + ', ctrlKey: ' + (mod === 2) + '};' +
      'if (' + asPlain + ') target.dispatchEvent(new KeyboardEvent("keydown", options));' +
      'try { return !target.dispatchEvent(new ClipboardEvent("paste", {bubbles: true, cancelable: true, clipboardData})); }' +
      'finally { if (' + asPlain + ') target.dispatchEvent(new KeyboardEvent("keyup", options)); }' +
      '})()')
  }
  async function hasTitle(id, expected) {
    await until(title(id) + '.then(value => JSON.stringify(value) === ' + q(q(expected)) + ')')
  }
  async function captureCopy(gesture) {
    await evaluate('Object.defineProperty(navigator.clipboard, "writeText", { configurable: true,' +
      'value: text => { window.__workspaceLinkCopy = text; return Promise.resolve(); } })')
    try {
      await gesture()
      return await evaluate('window.__workspaceLinkCopy')
    } finally {
      await evaluate('delete navigator.clipboard.writeText; delete window.__workspaceLinkCopy')
    }
  }

  await open(fixture.source)
  const copiedPage = await captureCopy(async () => {
    await press(el('[data-sidebar-page-id="' + fixture.target + '"] button[aria-label="Page actions"]'))
    await press('[...document.querySelectorAll(\'[role="menu"][aria-label="Page actions"] [role="menuitem"]\')].find(button => button.textContent.trim() === "Copy link")')
  })
  assert.equal(copiedPage, pageLink)
  await press(editor(fixture.mention))
  await evaluate('getSelection().collapse(' + editor(fixture.mention) + '.firstChild, 3)')
  assert.equal(await paste(pageLink), true)
  const liveReference = (label, id) => [label, [['p', id, label]]]
  const mention = [['请看 '], liveReference('设计规范', fixture.target)]
  await hasTitle(fixture.mention, mention)
  await press(el(block(fixture.mention) + ' [data-ln-mention-page]'))
  await until('Boolean(' + header(fixture.target) + ')')
  const backlinks = 'window.topia.getBacklinks(' + q(fixture.target) + ')'
  assert.deepEqual((await evaluate(backlinks)).map(page => page.id), [fixture.source])
  const copiedBlock = await captureCopy(async () => {
    await press(editor(fixture.anchor))
    await key('/', 'Slash', 191, mod)
    await press('[...document.querySelectorAll(\'[data-editor-menu="block"] button\')].find(button => button.textContent.includes("Copy link to block"))')
  })
  assert.equal(copiedBlock, blockLink)

  await open(fixture.source)
  await press(editor(fixture.labeled))
  const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod }
  await command('Input.dispatchKeyEvent', { ...selectAll, type: 'keyDown', commands: ['selectAll'] })
  await command('Input.dispatchKeyEvent', { ...selectAll, type: 'keyUp' })
  await until('getSelection().toString() === "查看原文"')
  assert.equal(await paste(pageLink), true)
  await hasTitle(fixture.labeled, [['查看原文', [['a', pageLink]]]])
  await press(el(block(fixture.labeled) + ' a'))
  await until('Boolean(' + header(fixture.target) + ')')

  await open(fixture.source)
  await press(editor(fixture.deep))
  assert.equal(await paste(copiedBlock), true)
  await hasTitle(fixture.deep, [['设计规范', [['a', blockLink]]]])
  await evaluate('window.topia.moveBlock(' + q({ blockId: fixture.anchor, targetParentId: fixture.fold, targetParentTable: 'block' }) + ')')
  await press(el(block(fixture.deep) + ' a'))
  await until('Boolean(' + header(fixture.moved) + ') && Boolean(' + el(block(fixture.anchor) + '.ln-search-hit') + ')')
  assert.equal(await evaluate(subtree(fixture.fold) + '.then(s => s.root.format.toggle_collapsed)'), true)

  await open(fixture.source)
  await press(editor(fixture.plain))
  assert.equal(await paste(pageLink, true), true)
  await hasTitle(fixture.plain, [[pageLink]])

  const cellSelector = '[data-table-row="' + fixture.row + '"] [data-table-column="col_1"] [data-simple-table-text]'
  await press(el(cellSelector))
  assert.equal(await paste(pageLink), true)
  await until(subtree(fixture.row) + '.then(s => JSON.stringify(s.root.properties.col_1) === ' + q(q([liveReference('设计规范', fixture.target)])) + ')')
  await press(el(cellSelector + ' [data-ln-mention-page]'))
  await until('Boolean(' + header(fixture.target) + ')')

  await open(fixture.source)
  const renamed = '产品验收手册'
  const paragraphMention = el(block(fixture.mention) + ' [data-ln-mention-page]')
  const tableMention = el(cellSelector + ' [data-ln-mention-page]')
  const labelsMatch = label => paragraphMention + '?.textContent === ' + q(label) + ' && ' + tableMention + '?.textContent === ' + q(label)
  await evaluate('window.topia.updateBlockProperties(' + q(fixture.target) + ',{title:[[' + q(renamed) + ']]})')
  await until(labelsMatch(renamed))
  assert.equal(await evaluate(el(block(fixture.labeled) + ' a') + '.textContent'), '查看原文')
  await until('window.topia.search(' + q(renamed) + ').then(hits => [' + q(fixture.mention) + ',' + q(fixture.row) + '].every(id => hits.some(hit => hit.blockId === id)))')
  const copyLabel = (selector) => evaluate(`(() => {
    const node = ${selector}, range = document.createRange(), selection = window.getSelection()
    range.selectNodeContents(node)
    selection.removeAllRanges()
    selection.addRange(range)
    const clipboardData = new DataTransfer()
    node.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData }))
    selection.removeAllRanges()
    return { text: clipboardData.getData('text/plain'), html: clipboardData.getData('text/html') }
  })()`)
  await press(editor(fixture.mention))
  const copiedMention = await copyLabel(paragraphMention)
  assert.equal(copiedMention.text, renamed)
  await key('z', 'KeyZ', 90, mod)
  await until(labelsMatch('设计规范'))
  await key('z', 'KeyZ', 90, mod | 8)
  await until(labelsMatch(renamed))
  await press(editor(fixture.richCopy))
  assert.equal(await paste(copiedMention.text, false, copiedMention.html), true)
  await hasTitle(fixture.richCopy, [liveReference(renamed, fixture.target)])

  await open(fixture.source)
  await press(editor(fixture.typed))
  await insert('请看@')
  await until('Boolean(' + mentionMenu + ')')
  const composed = '中文'
  await command('Input.imeSetComposition', { text: composed, selectionStart: composed.length, selectionEnd: composed.length })
  assert.equal(await evaluate('Boolean(' + editor(fixture.typed) + '.querySelector("[data-ln-mention-page]"))'), false)
  await insert(composed)
  await insert(' 项目资料')
  const currentTitle = '中文 项目资料'
  const oldTitle = '中文 项目资料（旧版）'
  await until('(' + mentionOptions() + '.length === 2 && Boolean(' + option(currentTitle) + ') && Boolean(' + option(oldTitle) + '))')
  assert.match(await evaluate(option(currentTitle) + '.textContent'), /参考资料/)
  await key('ArrowDown', 'ArrowDown', 40)
  await until(option(oldTitle) + '.ariaSelected === "true"')
  await key('ArrowUp', 'ArrowUp', 38)
  await until(option(currentTitle) + '.ariaSelected === "true"')
  await key('Enter', 'Enter', 13)
  await hasTitle(fixture.typed, [['请看'], liveReference(currentTitle, fixture.queryTarget), [' ']])
  await key('z', 'KeyZ', 90, mod)
  await hasTitle(fixture.typed, [['请看@中文 项目资料']])
  const typedReference = el(block(fixture.typed) + ' [data-ln-mention-page]')
  await until('!(' + mentionMenu + ') && !(' + typedReference + ')')
  await key('z', 'KeyZ', 90, mod | 8)
  await hasTitle(fixture.typed, [['请看'], liveReference(currentTitle, fixture.queryTarget), [' ']])
  await press(typedReference)
  await until('Boolean(' + header(fixture.queryTarget) + ')')
  const backlink = '[...document.querySelectorAll("main button")].find(button => button.textContent.trim() === "链接来源" && button.querySelector("[data-page-find-text]"))'
  await press(backlink)
  await until('Boolean(' + header(fixture.source) + ') && Boolean(' + el(block(fixture.typed) + '.ln-search-hit') + ')')

  await press(editor(fixture.bracket))
  await insert('参阅[')
  assert.equal(await evaluate('Boolean(' + mentionMenu + ')'), false)
  await insert('[' + currentTitle)
  await until(option(currentTitle) + '?.ariaSelected === "true" && Boolean(' + createOption + ')')
  await press(option(currentTitle))
  await hasTitle(fixture.bracket, [['参阅'], liveReference(currentTitle, fixture.queryTarget), [' ']])

  await press(editor(fixture.plus))
  await insert('参考 +' + currentTitle)
  await until(createOption + '?.ariaSelected === "true" && Boolean(' + option(currentTitle) + ')')
  await key('ArrowDown', 'ArrowDown', 40)
  await until(createInOption + '?.ariaSelected === "true"')
  await key('ArrowDown', 'ArrowDown', 40)
  await until(option(currentTitle) + '?.ariaSelected === "true"')
  await key('Enter', 'Enter', 13)
  await hasTitle(fixture.plus, [['参考 '], liveReference(currentTitle, fixture.queryTarget), [' ']])

  await press(editor(fixture.literal))
  await insert('alice@example.com')
  assert.equal(await evaluate('Boolean(' + mentionMenu + ')'), false)
  await insert(' +')
  await until('Boolean(' + mentionMenu + ')')
  await key('Escape', 'Escape', 27)
  await insert('标记')
  await hasTitle(fixture.literal, [['alice@example.com +标记']])
  await until('!(' + mentionMenu + ') && document.activeElement === ' + editor(fixture.literal))
  await insert(' @无匹配甲乙丙')
  await until(mentionMenu + '?.querySelector("[role=status]")?.textContent === "没有匹配的页面"')
  await key('Enter', 'Enter', 13)
  await until('!(' + mentionMenu + ') && document.activeElement.matches(".ln-pm-editor") && document.activeElement !== ' + editor(fixture.literal))
  await insert('@' + currentTitle)
  await until('Boolean(' + option(currentTitle) + ')')
  await press(sidebar(fixture.target))
  await until('!(' + mentionMenu + ') && Boolean(' + header(fixture.source) + ')')

  await press(editor(fixture.newChild))
  await evaluate('getSelection().collapse(' + editor(fixture.newChild) + '.firstChild, 2)')
  const childTitle = '验收交接 文档'
  await insert('[[' + childTitle)
  await until(createOption + '?.ariaSelected === "true"')
  await key('Enter', 'Enter', 13)
  const createdMention = el(block(fixture.newChild) + ' [data-ln-mention-page]')
  await until(createdMention + '?.textContent === ' + q(childTitle))
  const childId = await evaluate(createdMention + '.dataset.lnMentionPage')
  const child = await evaluate(subtree(childId) + '.then(s => s.root)')
  assert.equal(child.parent_id, fixture.source)
  assert.equal(child.format.page_inline_parent_id, fixture.source)
  await hasTitle(fixture.newChild, [['会议'], liveReference(childTitle, childId), [' 后续']])
  await until('document.activeElement === ' + editor(fixture.newChild) + ' && getSelection().isCollapsed')
  assert.equal(await evaluate(`(() => {
    const caret = getSelection(), range = document.createRange()
    range.selectNodeContents(${editor(fixture.newChild)})
    range.setEnd(caret.anchorNode, caret.anchorOffset)
    return range.toString()
  })()`), '会议' + childTitle)
  assert.equal(await evaluate('Boolean(' + el(block(childId)) + ')'), false)
  await key('z', 'KeyZ', 90, mod)
  await hasTitle(fixture.newChild, [['会议[[' + childTitle + ' 后续']])
  await until(subtree(childId) + '.then(page => !page)')
  await key('z', 'KeyZ', 90, mod | 8)
  await hasTitle(fixture.newChild, [['会议'], liveReference(childTitle, childId), [' 后续']])
  const expandSource = el('[data-sidebar-page-id="' + fixture.source + '"] [aria-label="展开子页面"]')
  if (await evaluate('Boolean(' + expandSource + ')')) await press(expandSource)
  await until('Boolean(' + sidebar(childId) + ')')
  await press(createdMention)
  await until('Boolean(' + header(childId) + ')')

  await open(fixture.source)
  await press(editor(fixture.plusChild))
  await insert('+补充议程')
  await press(createOption)
  await until(el(block(fixture.plusChild) + ' [data-ln-mention-page]') + '?.textContent === "补充议程"')

  async function assertCreatedAt(sourceId, name, parentId, table) {
    const ref = el(block(sourceId) + ' [data-ln-mention-page]')
    await until('!(' + picker + ') && ' + ref + '?.textContent === ' + q(name))
    const id = await evaluate(ref + '.dataset.lnMentionPage')
    const entry = await evaluate(subtree(id) + '.then(s => s.root)')
    assert.equal(entry.parent_id, parentId)
    assert.equal(entry.parent_table, table)
    await until('document.activeElement === ' + editor(sourceId) + ' && getSelection().isCollapsed')
    return { id, ref }
  }

  await press(editor(fixture.elsewhere))
  const firstDraft = '[[发布核对'
  await insert(firstDraft)
  await press(createInOption)
  await until('Boolean(' + picker + ') && document.activeElement.getAttribute("role") === "combobox"')
  await key('Escape', 'Escape', 27)
  await until('!(' + picker + ') && document.activeElement === ' + editor(fixture.elsewhere) +
    ' && getSelection().isCollapsed && getSelection().anchorOffset === ' + firstDraft.length)
  await hasTitle(fixture.elsewhere, [[firstDraft]])
  await insert('说明')
  await press(createInOption)
  await until('Boolean(' + picker + ') && document.activeElement.getAttribute("role") === "combobox"')
  await insert('参考资料')
  await until(destination(fixture.folder) + '?.ariaSelected === "true"')
  await key('Enter', 'Enter', 13)
  await assertCreatedAt(fixture.elsewhere, '发布核对说明', fixture.folder, 'block')

  await press(editor(fixture.inDatabase))
  await insert('+待接收项')
  await until(createOption + '?.ariaSelected === "true"')
  await key('ArrowDown', 'ArrowDown', 40)
  await until(createInOption + '?.ariaSelected === "true"')
  await key('Enter', 'Enter', 13)
  await until('Boolean(' + picker + ') && document.activeElement.getAttribute("role") === "combobox"')
  await insert('工程接收')
  await press(destination(fixture.collectionId))
  const databaseEntry = await assertCreatedAt(fixture.inDatabase, '待接收项', fixture.collectionId, 'collection')
  await key('z', 'KeyZ', 90, mod)
  await hasTitle(fixture.inDatabase, [['+待接收项']])
  await until(subtree(databaseEntry.id) + '.then(page => !page && !(' + databaseEntry.ref + '))')
  await key('z', 'KeyZ', 90, mod | 8)
  await hasTitle(fixture.inDatabase, [liveReference('待接收项', databaseEntry.id), [' ']])
  await press(databaseEntry.ref)
  await until('Boolean(' + header(databaseEntry.id) + ')')

  await open(fixture.source)
  await press(editor(fixture.rootPage))
  await insert('[[独立说明')
  await press(createInOption)
  await press(destination(fixture.space))
  const rootEntry = await assertCreatedAt(fixture.rootPage, '独立说明', fixture.space, 'space')
  await until('Boolean(' + sidebar(rootEntry.id) + ')')

  await open(fixture.source)
  const documents = await evaluate(`(async () => {
    const api = window.topia
    const page = await api.createPage({parentTable:'space', parentId:${q(fixture.space)}, title:'Documents', icon:'📁'})
    const content = [['左'], ['Documents', [['p', page.id, 'Documents']]], ['右']]
    const line = await api.createBlock({parentId:${q(fixture.source)}, type:'text', properties:{title:content}})
    const next = await api.createBlock({parentId:${q(fixture.source)}, type:'text', properties:{title:content}})
    await api.updateBlockProperties(${q(fixture.row)}, {col_2:content})
    return {id:page.id, line:line.id, next:next.id, content}
  })()`)
  const mentionSpan = el(`${block(documents.line)} [data-ln-mention-page]`)
  const undo = () => key('z', 'KeyZ', 90, mod)
  async function mentionSelection(field, from, to) {
    await until(`Boolean(${field})`)
    await click(await point(field, 'right'))
    await evaluate(`(() => {
      const text = ${field}.querySelector('[data-ln-mention-page]').firstChild
      getSelection().setBaseAndExtent(text, ${from}, text, ${to})
    })()`)
    await until(`document.activeElement === ${field} && getSelection().anchorOffset === ${from} && getSelection().focusOffset === ${to}`)
  }
  for (const [from, to, name, code] of [[9, 9, 'Backspace', 8], [0, 0, 'Delete', 46], [6, 3, 'Delete', 46]]) {
    await mentionSelection(editor(documents.line), from, to)
    await key(name, name, code)
    await hasTitle(documents.line, [['左右']])
    await until(`!${mentionSpan} && getSelection().isCollapsed`)
    await undo()
    await hasTitle(documents.line, documents.content)
    await until(`${mentionSpan}?.dataset.lnMentionPage === ${q(documents.id)} && getComputedStyle(${mentionSpan}, '::before').content === '"📁"'`)
  }
  const tableField = el(`[data-table-row="${fixture.row}"] [data-table-column="col_2"] [data-simple-table-text]`)
  const tableTitle = subtree(fixture.row) + '.then(s => JSON.stringify(s.root.properties.col_2))'
  await mentionSelection(tableField, 1, 4)
  await key('Backspace', 'Backspace', 8)
  await until(`${tableTitle}.then(value => value === ${q(q([['左右']]))})`)
  await undo()
  await until(`${tableTitle}.then(value => value === ${q(q(documents.content))})`)
  const mentionPoint = id => evaluate(`(() => {
    const text = ${editor(id)}.querySelector('[data-ln-mention-page]').firstChild
    const range = document.createRange()
    range.setStart(text, 4)
    range.collapse(true)
    const box = range.getBoundingClientRect()
    return {x: box.left + 0.1, y: box.top + box.height / 2}
  })()`)
  await point(editor(documents.next))
  await drag(await mentionPoint(documents.line), await mentionPoint(documents.next))
  await until(`document.activeElement?.matches('textarea[aria-label="跨段文字选区"]')`)
  await key('Delete', 'Delete', 46)
  await until(`${title(documents.line)}.then(value => value.map(segment => segment[0]).join('') === '左右' &&
    value.every(segment => !segment[1]?.length) && !${editor(documents.next)})`)
  await undo()
  await hasTitle(documents.line, documents.content)
  await hasTitle(documents.next, documents.content)
  assert.ok(await evaluate(`window.topia.getBlock(${q(documents.id)}).then(page => page.alive)`))

  await evaluate('window.topia.trashBlock(' + q(fixture.target) + ')')
  await press(editor(fixture.unavailable))
  assert.equal(await paste(pageLink), true)
  await hasTitle(fixture.unavailable, [[pageLink]])
  await press(el(block(fixture.mention) + ' [data-ln-mention-page]'))
  await until('document.querySelector("main").textContent.includes("找不到这个链接指向的页面或块")')
  assert.ok(await evaluate('Boolean(' + header(fixture.source) + ')'))
  await key('Escape', 'Escape', 27)
}
