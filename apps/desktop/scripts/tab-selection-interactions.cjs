const assert = require('node:assert/strict')

module.exports = async function tabSelection({ command, evaluate, until, point, click, key }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia, space = (await api.getSnapshot()).spaces[0]
    const create = title => api.createPage({parentId:space.id,parentTable:'space',title})
    const page = await create('编辑现场'), other = await create('参考页')
    const block = (type, title) => api.createBlock({parentId: page.id,type,title})
    const a = await block('text','甲乙丙丁'), b = await block('text','春夏秋冬'), code = await block('code','const 值 = 1')
    const table = await api.createSimpleTable({parentId:page.id})
    await api.updateBlockProperties(table.content[0], {col_1:[['格内文字']]})
    return {page:page.id,other:other.id,a:a.id,b:b.id,code:code.id,row:table.content[0]}
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const header = id => el(`main [data-page-header="${id}"]`)
  const sidebar = id => el(`[data-sidebar-page-id="${id}"]`)
  const tab = id => el(`[data-tab-id="${id}"]`)
  const active = el('header [role=tab][aria-selected=true]')
  const editor = el(`[data-editor-page-id="${fixture.page}"]`)
  const block = id => `[data-block-id="${id}"]`
  const pm = id => el(block(id) + ' .ln-pm-editor')
  const code = el(block(fixture.code) + ' textarea[data-code-editor]')
  const title = el(`[data-page-header="${fixture.page}"] textarea[aria-label="Page title"]`)
  const cell = el(`[data-table-row="${fixture.row}"] [data-table-column="col_1"] [data-simple-table-text]`)
  const bridge = el(`[data-editor-page-id="${fixture.page}"] textarea[aria-label="跨段文字选区"]`)
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(selector, modifiers = 0) {
    await until('Boolean(' + selector + ')')
    const position = await point(selector)
    if (!modifiers) return click(position)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...position, button:'left', clickCount:1, modifiers })
    }
  }
  async function selectText(selector, anchor, head) {
    await press(selector)
    await evaluate(`(() => { const n = ${selector}.firstChild; getSelection().setBaseAndExtent(n, ${anchor}, n, ${head}) })()`)
    await pair(selector, anchor, head)
  }
  function pair(selector, anchor, head) {
    return until(`(() => {
      const el = ${selector}, s = getSelection()
      if (!el || document.activeElement !== el || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return false
      function offset(node, n) { const r = document.createRange(); r.selectNodeContents(el); r.setEnd(node,n); return r.toString().length }
      return offset(s.anchorNode,s.anchorOffset) === ${anchor} && offset(s.focusNode,s.focusOffset) === ${head}
    })()`)
  }
  function fieldSelection(selector, from, to, direction) {
    return until(`${selector} === document.activeElement && ${selector}.selectionStart === ${from} &&
      ${selector}.selectionEnd === ${to} && ${selector}.selectionDirection === ${q(direction)}`)
  }

  await press(sidebar(fixture.page))
  await until('Boolean(' + header(fixture.page) + ')')
  const sourceTab = await evaluate(active + '.dataset.tabId')
  await press(sidebar(fixture.other), mod)
  await until('Boolean(' + header(fixture.other) + ')')
  const otherTab = await evaluate(active + '.dataset.tabId')
  async function switchTo(id, page) {
    await press(tab(id))
    await until(`${active}?.dataset.tabId === ${q(id)} && Boolean(${header(page)})`)
  }
  const source = () => switchTo(sourceTab, fixture.page)
  const other = () => switchTo(otherTab, fixture.other)

  await source()
  await selectText(pm(fixture.a), 3, 1)
  await other()
  await source()
  await pair(pm(fixture.a), 3, 1)
  await command('Input.insertText', { text: '新' })
  await other()
  await source()
  await until(pm(fixture.a) + '?.textContent === "甲新丁"')
  await pair(pm(fixture.a), 2, 2)

  await selectText(pm(fixture.b), 1, 1)
  for (let i = 0; i < 3; i++) await key('ArrowLeft', 'ArrowLeft', 37, 8)
  const reverseRange = text => until(`${bridge} === document.activeElement && ${bridge}.value === ${q(text)} && ${bridge}.selectionDirection === 'backward'`)
  await reverseRange('丁\n春')
  await other()
  await source()
  await reverseRange('丁\n春')
  await key('ArrowRight', 'ArrowRight', 39, 8)
  await reverseRange('\n春')

  await selectText(pm(fixture.a), 1, 1)
  await key('Escape', 'Escape', 27)
  await key('ArrowDown', 'ArrowDown', 40, 8)
  const selectedBlocks = `Array.from(${editor}.querySelectorAll('[data-block-id]')).filter(el => el.classList.contains('bg-[var(--accent-blue)]/14')).map(el => el.dataset.blockId)`
  await until(`${editor} === document.activeElement && JSON.stringify(${selectedBlocks}) === ${q(q([fixture.a, fixture.b]))}`)
  await other()
  await source()
  await until(`${editor} === document.activeElement && JSON.stringify(${selectedBlocks}) === ${q(q([fixture.a, fixture.b]))}`)

  for (const field of [code, title]) {
    await press(field)
    await evaluate(`${field}.setSelectionRange(1, 3, 'backward')`)
    await other()
    await source()
    await fieldSelection(field, 1, 3, 'backward')
  }
  await selectText(cell, 3, 1)
  await other()
  await source()
  await pair(cell, 3, 1)

  await other()
  await evaluate(tab(otherTab) + '.focus()')
  await key('ArrowLeft','ArrowLeft',37)
  await until(`${active}?.dataset.tabId === ${q(sourceTab)} && ${tab(sourceTab)} === document.activeElement`)
  await key('Enter','Enter',13)
  await pair(cell, 3, 1)

  await selectText(pm(fixture.a), 1, 3)
  await other()
  await evaluate(`window.topia.updateBlockProperties(${q(fixture.a)},{title:[['新内容']]})`)
  await source()
  await pair(pm(fixture.a), 3, 3)
  assert.equal(await evaluate(pm(fixture.a) + '.textContent'), '新内容')

  await selectText(pm(fixture.a), 1, 1)
  await press(sidebar(fixture.page), mod)
  await until(`Boolean(${header(fixture.page)}) && ${active}.dataset.tabId !== ${q(sourceTab)}`)
  const duplicate = await evaluate(active + '.dataset.tabId')
  await selectText(pm(fixture.b), 4, 2)
  await source()
  await pair(pm(fixture.a), 1, 1)
  await switchTo(duplicate, fixture.page)
  await pair(pm(fixture.b), 4, 2)
  await key('w', 'KeyW', 87, mod)
  await until('!(' + tab(duplicate) + ')')
  await key('T', 'KeyT', 84, mod | 8)
  await until(`${active}?.dataset.tabId === ${q(duplicate)}`)
  await pair(pm(fixture.b), 4, 2)
}
