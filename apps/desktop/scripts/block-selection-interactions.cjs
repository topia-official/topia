const assert = require('node:assert/strict')

// CDP delivers the real shortcut to the focused element. At the end of keydown
// emulate Chromium's default clipboard event using only an in-memory DataTransfer.
function armClipboard(letter, flavors) {
  const type = {c: 'copy', x: 'cut', v: 'paste'}[letter]
  const controller = new AbortController()
  const {signal} = controller
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  const state = {result: null, directAccess: false, restore() {
    controller.abort()
    if (previous) Object.defineProperty(navigator, 'clipboard', previous)
    else delete navigator.clipboard
    delete window.__blockClipboard
  }}
  // Even a regression to navigator.clipboard.writeText must leave the OS clipboard intact.
  Object.defineProperty(navigator, 'clipboard', {configurable: true, value: new Proxy({}, {
    get: () => async () => { state.directAccess = true }
  })})
  window.__blockClipboard = state
  window.addEventListener(type, event => {
    if (event.isTrusted) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, {capture: true, signal})
  window.addEventListener('keydown', event => {
    if (!event.isTrusted || event.key.toLowerCase() !== letter || !(event.metaKey || event.ctrlKey)) return
    if (event.defaultPrevented) return
    event.preventDefault()
    const data = new DataTransfer()
    for (const [mime, value] of Object.entries(flavors)) data.setData(mime, value)
    const clipboard = new ClipboardEvent(type, {clipboardData: data, bubbles: true, cancelable: true})
    event.target.dispatchEvent(clipboard)
    state.result = {handled: clipboard.defaultPrevented,
      data: Object.fromEntries(Array.from(data.types, mime => [mime, data.getData(mime)]))}
  }, {signal})
}

module.exports = async function blockSelection({evaluate, until, point, click, drag, key, command, escape, delay}) {
  const q = JSON.stringify
  const mod = process.platform === 'darwin' ? 4 : 2
  const codeText = 'return value'
  const parentTitle = [['List '], ['bold', [['b']]]]
  const childTitle = [['nested', [['i']]]]
  const todoTitle = [['reviewed', [['_']]]]
  const toggleFormat = {block_color: 'purple', toggle_collapsed: true}
  const calloutFormat = {block_color: 'yellow_background', page_icon: '🧭'}
  const textFormat = {block_color: 'green'}
  const toggleTitle = [['展开查看', [['b']]]]
  const calloutTitle = [['提示：'], ['沿河向北', [['h', 'blue']]]]
  const bodyTitle = [['抵达桥头后右转。']]
  const singleTitle = [['独立的绿色段落']]
  const tableCellValue = [['两行\n内容', [['a', 'https://example.org/detail']]]]
  const s = await evaluate(`(async () => {
    const api = window.topia, space = (await api.getSnapshot()).spaces[0].id
    const page = async (title, parentId = space) => (await api.createPage({
      parentTable: parentId === space ? 'space' : 'block', parentId, title})).id
    const block = async (parentId, type, title, extra = {}, format = {}) => (await api.createBlock({
      parentId, type, format, properties: {title, ...extra}})).id
    const nav = await page('Block selection navigation'), source = await page('Block clipboard'),
      dest = await page('Block clipboard destination')
    const first = await block(nav, 'text', [['First row']])
    const second = await block(nav, 'text', [['Second row']])
    const subpage = await page('Opened with Enter', nav)
    await block(subpage, 'text', [['Child page body']])
    const tall = await block(nav, 'text', [['Wrapped line '.repeat(1300)]])
    const last = await block(nav, 'text', [['Last row']])
    const code = await block(nav, 'code', [[${q(codeText)}]])
    const parent = await block(source, 'bulleted_list', ${q(parentTitle)})
    const nested = await block(parent, 'numbered_list', ${q(childTitle)})
    const todo = await block(source, 'to_do', ${q(todoTitle)}, {checked:[['Yes']]})
    const unsafe = await block(source, 'bulleted_list', [['Contains a page']])
    const protectedPage = await page('Nested page', unsafe)
    await block(protectedPage, 'text', [['Keep this content']])
    const target = await block(dest, 'text', [])
    const styles = await page('Styled cut source'), targets = await page('Styled paste targets')
    const toggle = await block(styles, 'toggle', ${q(toggleTitle)}, {}, ${q(toggleFormat)})
    const callout = await block(toggle, 'callout', ${q(calloutTitle)}, {}, ${q(calloutFormat)})
    const body = await block(toggle, 'text', ${q(bodyTitle)})
    const single = await block(styles, 'text', ${q(singleTitle)}, {}, ${q(textFormat)})
    const toggleTarget = await block(targets, 'text', [])
    const divider = await block(targets, 'divider', [])
    const textTarget = await block(targets, 'text', [])
    const tablesSource = await page('表格块剪贴板来源'), tablesTarget = await page('表格块剪贴板目标')
    const lead = await block(tablesSource, 'text', [['表格前言']])
    const table = await api.createSimpleTable({ parentId: tablesSource })
    await api.updateBlockProperties(table.content[0], { col_1: [['合并题头', [['b']]]], col_3: [['阶段']] })
    await api.updateBlockProperties(table.content[1], { col_3: ${q(tableCellValue)} })
    await api.updateBlockFormat(table.content[1], { table_row_cell_colors: { col_3: { background: 'green' } } })
    await api.editSimpleTable(table.id, { type: 'merge', range: { rowIds: table.content.slice(0, 2), columnIds: ['col_1', 'col_2'] } })
    await api.updateBlockFormat(table.id, { table_block_header_row: true, table_block_header_column: true,
      table_block_column_widths: { col_3: 185 }, table_block_column_alignments: { col_3: 'right' } })
    const tableTarget = await block(tablesTarget, 'text', [['左🦊右']])
    const numbered = await page('有序列表剪贴板来源'), numberedDest = await page('有序列表剪贴板目标')
    const outline = await block(numbered, 'numbered_list', [['计划']])
    const alphabetic = await block(outline, 'numbered_list', [['准备']])
    const roman = await block(alphabetic, 'numbered_list', [['核对']])
    const wrapped = await block(roman, 'numbered_list', [['备注']])
    const following = await block(numbered, 'numbered_list', [['执行']])
    const numberedTarget = await block(numberedDest, 'text', [])
    const synced = await block(numbered, 'synced_block', [])
    const syncedText = await block(synced, 'text', [['原始同步段落']])
    const mirrorPage = await page('同步镜像全选')
    const blank = await block(mirrorPage, 'text', [])
    const mirror = await block(mirrorPage, 'synced_reference', [], {}, {synced_source_id: synced})
    return {nav, source, dest, first, second, subpage, tall, last, code, parent, nested, todo, unsafe, protectedPage, target,
      styles, targets, toggle, callout, body, single, toggleTarget, divider, textTarget,
      tablesSource, tablesTarget, lead, table: table.id, tableRows: table.content, tableTarget,
      numbered, numberedDest, outline, alphabetic, roman, wrapped, following, numberedTarget,
      mirrorPage, blank, mirror, syncedText}
  })()`)

  const find = selector => `document.querySelector(${q(selector)})`
  const root = id => find(`[data-editor-page-id="${id}"]`)
  const row = id => find(`[data-block-id="${id}"]`)
  const pm = id => row(id) + '?.querySelector(".ln-pm-editor")'
  const read = id => `window.topia.getBlockSubtree(${q(id)})`
  const history = 'window.topia.getRecentTransactions(2).then(rows => rows.map(r => r.id))'
  const arrow = (down, shift = false) => {
    const name = down ? 'ArrowDown' : 'ArrowUp'
    return key(name, name, down ? 40 : 38, shift ? 8 : 0)
  }
  const enter = () => key('Enter', 'Enter', 13)
  async function open(id) {
    if (await evaluate('Boolean(' + root(id) + ')')) return
    const link = find(`[data-sidebar-page-id="${id}"]`)
    await until('Boolean(' + link + ')')
    await click(await point(link))
    await until('Boolean(' + root(id) + ')')
  }
  async function edit(id) {
    await until('Boolean(' + pm(id) + ')')
    if (await evaluate('document.activeElement === ' + pm(id))) return
    await click(await point(pm(id)))
    await until('document.activeElement === ' + pm(id))
  }
  function selected(page, ...ids) {
    return until(`(() => {
      const root = ${root(page)}
      const ids = [...root.querySelectorAll('[data-block-id]')].filter(el =>
        el.classList.contains('bg-[var(--accent-blue)]/14')).map(el => el.dataset.blockId)
      return document.activeElement === root && JSON.stringify(ids) === ${q(q(ids))}
    })()`)
  }
  async function caret(id, offset) {
    const state = `(() => {
      const el = ${pm(id)}, sel = getSelection()
      const focus = document.activeElement
      let position = null
      if (sel.anchorNode && el.contains(sel.anchorNode)) {
        const range = document.createRange()
        range.selectNodeContents(el)
        range.setEnd(sel.anchorNode, sel.anchorOffset)
        position = range.toString().length
      }
      return {focused: el === focus, active: focus.tagName, collapsed: sel.isCollapsed, position}
    })()`
    try {
      await until(`(s => s.focused && s.collapsed && s.position === ${offset})(${state})`)
    } catch (cause) {
      throw new Error('Expected caret at ' + offset + ', observed ' + q(await evaluate(state)), {cause})
    }
  }
  async function select(id, page) {
    await edit(id)
    await escape()
    await selected(page, id)
  }
  async function clipboard(letter, flavors = {}) {
    await evaluate(`(${armClipboard.toString()})(${q(letter)}, ${q(flavors)})`)
    try {
      await key(letter, 'Key' + letter.toUpperCase(), letter.toUpperCase().charCodeAt(0), mod)
      const {result, directAccess} = await evaluate('({result:window.__blockClipboard.result, directAccess:window.__blockClipboard.directAccess})')
      assert.ok(!directAccess && result, 'Shortcut must route a clipboard event through the focused element: ' + letter)
      return result
    } finally {
      await evaluate('window.__blockClipboard.restore()')
    }
  }

  async function selectListAndTodo() {
    await select(s.parent, s.source)
    await arrow(true, true)
    await selected(s.source, s.parent, s.nested)
    await arrow(true, true)
    await selected(s.source, s.parent, s.nested, s.todo)
  }
  function expectListMarkdown(plain) {
    const lines = plain.split(/\r?\n/).filter(line => line.trim())
    assert.equal(lines.length, 3, 'Expected one Markdown line per selected block')
    assert.match(lines[0], /^-[ \t]+List bold[ \t]*$/)
    assert.match(lines[1], /^[ \t]+1\.[ \t]+nested[ \t]*$/)
    assert.match(lines[2], /^-[ \t]+\[x\][ \t]+reviewed[ \t]*$/)
  }
  const tree = read(s.source) + `.then(s => Object.fromEntries(Object.values(s.blocks).map(b =>
    [b.id, {parent:b.parent_id, type:b.type, properties:b.properties, children:b.content, alive:b.alive}])))`
  const failures = []
  async function run(name, test) {
    try {
      await test()
      console.log('PASS: ' + name)
    } catch (cause) {
      failures.push(new Error(name, {cause}))
      console.error('FAIL: ' + name, cause)
    }
  }

  await run('Drag from either page margin in both vertical directions', async () => {
    await open(s.nav)
    await evaluate(row(s.second) + '.scrollIntoView({block: "center"})')
    const bounds = await evaluate(`(() => {
      const pane = ${root(s.nav)}.closest('[data-page-find-scope]').getBoundingClientRect()
      const first = ${pm(s.first)}.getBoundingClientRect(), last = ${pm(s.second)}.getBoundingClientRect()
      return {left: pane.left + 8, right: pane.right - 16, inside: first.left + 16,
        top: first.top - 2, bottom: last.top + last.height / 2}
    })()`)
    for (const x of [bounds.left, bounds.right]) {
      for (const [from, to] of [[bounds.top, bounds.bottom], [bounds.bottom, bounds.top]]) {
        await drag({x, y: from}, {x: bounds.inside, y: to})
        await selected(s.nav, s.first, s.second)
        await escape()
      }
    }
  })

  await run('Stationary edge drags extend block and character selections beyond the viewport', async () => {
    const fixture = await evaluate(`(async () => {
      const api = window.topia, space = (await api.getSnapshot()).spaces[0]
      const page = await api.createPage({parentTable: 'space', parentId: space.id, title: '长页选择回归'})
      const rows = []
      for (let index = 0; index < 60; index++) {
        const title = '段落 ' + String(index).padStart(2, '0') + ' · 范围选择测试'
        const block = await api.createBlock({parentId: page.id, type: 'text', title})
        rows.push({id: block.id, title})
      }
      return {page: page.id, rows}
    })()`)
    const ids = fixture.rows.map(row => row.id)
    const pane = root(fixture.page) + '.closest("[data-page-find-scope]")'
    const bridge = root(fixture.page) + '?.querySelector("textarea[aria-label=跨段文字选区]")'
    const scrollTop = () => evaluate(pane + '.scrollTop')
    const visibleRows = () => evaluate(`(() => {
      const viewport = ${pane}.getBoundingClientRect()
      return [...${root(fixture.page)}.querySelectorAll('[data-block-row]')]
        .filter(el => { const r = el.getBoundingClientRect(); return r.top >= viewport.top + 65 && r.bottom <= viewport.bottom - 65 })
        .map(el => el.dataset.blockId)
    })()`)
    function caretPoint(id, offset) {
      return evaluate(`(() => {
        const node = ${pm(id)}.firstChild
        const range = document.createRange()
        range.setStart(node, ${offset})
        range.collapse(true)
        const rect = range.getBoundingClientRect()
        return {x: rect.left + 0.1, y: rect.top + rect.height / 2}
      })()`)
    }
    async function holdEdge(start, edge, makeAssertions) {
      await command('Input.dispatchMouseEvent', {type: 'mousePressed', ...start, button: 'left', buttons: 1, clickCount: 1})
      let finish = edge
      try {
        for (let step = 1; step <= 8; step++) {
          await command('Input.dispatchMouseEvent', {type: 'mouseMoved', x: start.x + (edge.x - start.x) * step / 8,
            y: start.y + (edge.y - start.y) * step / 8, button: 'left', buttons: 1})
        }
        finish = await makeAssertions()
        await command('Input.dispatchMouseEvent', {type: 'mouseMoved', ...finish, button: 'left', buttons: 1})
      } finally {
        await command('Input.dispatchMouseEvent', {type: 'mouseReleased', ...finish, button: 'left', clickCount: 1})
      }
    }
    await open(fixture.page)
    await until(`${pane}.scrollHeight > ${pane}.clientHeight + 900`)
    await evaluate(`${pane}.scrollTop = 0`)
    const first = await caretPoint(ids[1], 3)
    const edges = await evaluate(`(() => {
      const r = ${pane}.getBoundingClientRect()
      return {left: r.left + 8, top: r.top + 17, bottom: Math.min(innerHeight, r.bottom) - 17}
    })()`)
    const start = await scrollTop()
    let marqueeEnd
    await holdEdge({x: edges.left, y: first.y}, {x: first.x, y: edges.bottom}, async () => {
      await until(`${pane}.scrollTop > ${start + 430}`)
      await until(`${root(fixture.page)}.querySelectorAll('[class*="accent-blue)]/14"]').length > 20`)
      const visible = await visibleRows()
      marqueeEnd = visible[Math.floor(visible.length / 2)]
      return caretPoint(marqueeEnd, 3)
    })
    await selected(fixture.page, ...ids.slice(1, ids.indexOf(marqueeEnd) + 1))
    await escape()

    await evaluate(`${pm(ids[48])}.scrollIntoView({block:'center', behavior:'instant'})`)
    await until(`${pane}.scrollTop > 800`)
    const lower = await scrollTop()
    const anchorOffset = 9, headOffset = 4
    const origin = await caretPoint(ids[48], anchorOffset)
    let startId
    await holdEdge(origin, {x: origin.x, y: edges.top}, async () => {
      await until(`${pane}.scrollTop < ${lower - 480}`)
      assert.ok(await evaluate("CSS.highlights.get('ln-characters')?.size > 20"))
      const visible = await visibleRows()
      startId = visible[Math.floor(visible.length / 2)]
      return caretPoint(startId, headOffset)
    })
    await until(`document.activeElement === ${bridge} && ${bridge}.selectionDirection === 'backward'`)
    const startIndex = ids.indexOf(startId)
    const expected = fixture.rows.slice(startIndex, 49).map(({title}, index) =>
      index === 0 ? title.slice(headOffset) : startIndex + index === 48 ? title.slice(0, anchorOffset) : title).join('\n')
    assert.equal(await evaluate(`${bridge}.value`), expected)
    const copied = await clipboard('c')
    assert.equal(copied.data['text/plain'], expected)
    const settled = await scrollTop()
    await delay(150)
    assert.equal(await scrollTop(), settled)
    const merged = fixture.rows[startIndex].title.slice(0, headOffset) + fixture.rows[48].title.slice(anchorOffset)
    const remaining = ids.slice(0, startIndex + 1).concat(ids.slice(49))
    await key('Backspace', 'Backspace', 8)
    await until(`${read(fixture.page)}.then(({root, blocks}) => JSON.stringify(root.content) === ${q(q(remaining))} &&
      blocks[${q(startId)}].properties.title.map(([text]) => text).join('') === ${q(merged)})`)
    await key('z', 'KeyZ', 90, mod)
    await until(`${read(fixture.page)}.then(({root, blocks}) => JSON.stringify(root.content) === ${q(q(ids))} &&
      root.content.every((id, index) => blocks[id].properties.title.map(([text]) => text).join('') === ${q(fixture.rows.map(row => row.title))}[index]))`)
    await escape()
  })

  await run('Escape and Enter restore the caret', async () => {
    await open(s.nav)
    await edit(s.first)
    // Click in the trailing whitespace, then move back one character to a known interior caret.
    await key('ArrowLeft', 'ArrowLeft', 37)
    await caret(s.first, 'First ro'.length)
    await escape()
    await selected(s.nav, s.first)
    await enter()
    await caret(s.first, 'First ro'.length)
  })

  await run('Select all expands from paragraph text to the current page blocks', async () => {
    const selectAll = () => key('a', 'KeyA', 65, mod)
    await open(s.source)
    await edit(s.parent)
    await selectAll()
    await until(`document.activeElement === ${pm(s.parent)} && getSelection().toString() === ${q(parentTitle.map(([text]) => text).join(''))}`)
    await selectAll()
    await selected(s.source, s.parent, s.nested, s.todo, s.unsafe, s.protectedPage)
    await escape()
    await until(`!${root(s.source)}.querySelector('[class*="accent-blue)]/14"]')`)

    await open(s.mirrorPage)
    await until(`Boolean(${pm(s.syncedText)})`)
    await edit(s.blank)
    await selectAll()
    await selected(s.mirrorPage, s.blank, s.mirror)
    await escape()
  })

  await run('Arrow selection and Enter activation', async () => {
    await open(s.nav)
    await select(s.first, s.nav)
    await arrow(true)
    await selected(s.nav, s.second)
    await arrow(true, true)
    await selected(s.nav, s.second, s.subpage)
    await arrow(false, true)
    await selected(s.nav, s.second)
    await arrow(false, true)
    await selected(s.nav, s.first, s.second)
    await arrow(true, true)
    await selected(s.nav, s.second)
    await arrow(false)
    await selected(s.nav, s.first)
    await arrow(true)
    await selected(s.nav, s.second)
    await enter()
    await caret(s.second, 'Second row'.length)
    await command('Input.insertText', {text: '!'})
    await until(read(s.second) + '.then(s => s.root.properties.title[0][0] === "Second row!")')
    await escape()
    await arrow(true)
    await selected(s.nav, s.subpage)
    await enter()
    await until('Boolean(' + root(s.subpage) + ')')
  })

  await run('Long page keyboard scrolling', async () => {
    await open(s.nav)
    await select(s.second, s.nav)
    const scroller = root(s.nav) + '.closest(".topia-scroller")'
    const bounds = element => element + '.getBoundingClientRect()'
    const bottomRow = bounds(row(s.last)), viewport = bounds(scroller)
    assert.ok(await evaluate(`${bottomRow}.top > ${viewport}.bottom`), 'Last row must start below the viewport')
    const beforeScroll = await evaluate(scroller + '.scrollTop')
    await arrow(true)
    await arrow(true)
    await selected(s.nav, s.tall)
    await arrow(true, true)
    await selected(s.nav, s.tall, s.last)
    await until(`${scroller}.scrollTop > ${beforeScroll} && ${bottomRow}.top >= ${viewport}.top && ${bottomRow}.bottom <= ${viewport}.bottom + 1`)
  })

  await run('Escape and Enter restore a backward code textarea selection', async () => {
    await open(s.nav)
    const field = row(s.code) + '?.querySelector("textarea[data-code-editor]")'
    await until(field + '?.value === ' + q(codeText))
    await click(await point(field, 'right'))
    await until('document.activeElement === ' + field)
    const selection = () => evaluate(`(el => [el.selectionStart, el.selectionEnd, el.selectionDirection])(${field})`)
    const end = codeText.length
    assert.deepEqual((await selection()).slice(0, 2), [end, end], 'Click must place the caret at the end')
    for (let i = 0; i < 3; i++) await key('ArrowLeft', 'ArrowLeft', 37, 8)
    const before = await selection()
    assert.deepEqual(before, [end - 3, end, 'backward'])
    await escape()
    await selected(s.nav, s.code)
    await enter()
    await until('document.activeElement === ' + field)
    assert.deepEqual(await selection(), before)
  })

  await run('Rich block copy and paste', async () => {
    await open(s.source)
    await selectListAndTodo()
    const beforeCopy = await evaluate(history)
    const copy = await clipboard('c')
    assert.ok(copy.handled && copy.data['text/html'])
    assert.deepEqual(await evaluate(history), beforeCopy)

    await open(s.dest)
    await edit(s.target)
    assert.ok((await clipboard('v', copy.data)).handled)
    await until(read(s.dest) + '.then(s => s.root.content.length === 2)')
    const pasted = await evaluate(read(s.dest))
    const [list, todo] = pasted.root.content.map(id => pasted.blocks[id])
    assert.equal(list.type, 'bulleted_list')
    assert.deepEqual(list.properties.title, parentTitle)
    assert.equal(list.content.length, 1)
    const child = pasted.blocks[list.content[0]]
    assert.equal(child.parent_id, list.id)
    assert.equal(child.type, 'numbered_list')
    assert.deepEqual(child.properties.title, childTitle)
    assert.equal(todo.type, 'to_do')
    assert.deepEqual(todo.properties.checked, [['Yes']])
    assert.deepEqual(todo.properties.title, todoTitle)
    expectListMarkdown(copy.data['text/plain'])
  })

  await run('Numbered list copy preserves the marker cycle and pastes the original hierarchy', async () => {
    await open(s.numbered)
    await select(s.outline, s.numbered)
    for (let i = 0; i < 4; i++) await arrow(true, true)
    await selected(s.numbered, s.outline, s.alphabetic, s.roman, s.wrapped, s.following)
    const copy = await clipboard('c')
    assert.equal(copy.data['text/plain'], '1. 计划\n   1. 准备\n      1. 核对\n         1. 备注\n2. 执行')
    assert.match(copy.data['text/html'], /<ol[^>]*type="a"/)
    assert.match(copy.data['text/html'], /<ol[^>]*type="i"/)
    await open(s.numberedDest)
    await edit(s.numberedTarget)
    assert.ok((await clipboard('v', copy.data)).handled)
    await until(read(s.numberedDest) + '.then(s => s.root.content.length === 2)')
    const pasted = await evaluate(read(s.numberedDest))
    let [item, following] = pasted.root.content.map(id => pasted.blocks[id])
    assert.deepEqual(following.properties.title, [['执行']])
    for (const [title, childCount] of [['计划', 1], ['准备', 1], ['核对', 1], ['备注', 0]]) {
      assert.equal(item.type, 'numbered_list')
      assert.equal(item.format.list_format, undefined)
      assert.deepEqual(item.properties.title, [[title]])
      assert.equal(item.content.length, childCount)
      item = pasted.blocks[item.content[0]]
    }
  })

  await run('Block cut and single undo', async () => {
    await open(s.source)
    // Compare durable identity, order, properties and descendants across undo, excluding revision timestamps.
    const original = await evaluate(tree)
    await selectListAndTodo()
    const [beforeCut] = await evaluate(history)
    const cut = await clipboard('x')
    assert.ok(cut.handled && cut.data['text/html'] && cut.data['text/plain'])
    await until(read(s.source) + `.then(s => JSON.stringify(s.root.content) === ${q(q([s.unsafe]))})`)
    assert.equal((await evaluate(history))[1], beforeCut, 'Cut must commit once')
    await key('z', 'KeyZ', 90, mod)
    await until(read(s.source) + '.then(s => s.root.content.length === 3)')
    assert.deepEqual(await evaluate(tree), original)
    expectListMarkdown(cut.data['text/plain'])
  })

  await run('Unsupported nested cut', async () => {
    await open(s.source)
    const original = await evaluate(tree)
    await select(s.todo, s.source)
    await arrow(true, true)
    await selected(s.source, s.todo, s.unsafe)
    const beforeUnsafe = await evaluate(history)
    assert.ok((await clipboard('x')).handled, 'Unsafe cut must suppress the default cut')
    await delay(350) // Allow an erroneously queued cut to commit through the real IPC service.
    assert.deepEqual(await evaluate(history), beforeUnsafe, 'Cutting a list containing a page must preserve history')
    assert.deepEqual(await evaluate(tree), original)
  })

  async function cutIntoEmptyRow(source, target) {
    await select(source, s.styles)
    const cut = await clipboard('x')
    assert.ok(cut.handled && cut.data['text/html'], 'Styled cut must supply rich clipboard data')
    await until(read(s.styles) + `.then(s => !s.root.content.includes(${q(source)}))`)
    await open(s.targets)
    await edit(target)
    await caret(target, 0)
    assert.equal(await evaluate(pm(target) + '.textContent'), '')
    assert.ok((await clipboard('v', cut.data)).handled, 'Styled paste must handle the clipboard event')
    await until(read(target) + '.then(s => s.root.properties.title?.length > 0)')
    const pasted = await evaluate(read(s.targets))
    assert.deepEqual(pasted.root.content, [s.toggleTarget, s.divider, s.textTarget], 'Paste must retain row order')
    return pasted
  }

  await run('Cut and paste a collapsed toggle with styled children', async () => {
    await open(s.styles)
    const hiddenChildren = (a, b) => evaluate(`!${row(a)}?.checkVisibility() && !${row(b)}?.checkVisibility()`)
    const disclosure = id => row(id) + '?.querySelector("button[aria-expanded]")'
    await until(disclosure(s.toggle) + '?.getAttribute("aria-expanded") === "false"')
    assert.ok(await hiddenChildren(s.callout, s.body), 'Source children must be hidden during cut')
    const {blocks} = await cutIntoEmptyRow(s.toggle, s.toggleTarget)
    const toggle = blocks[s.toggleTarget]
    assert.equal(toggle.type, 'toggle')
    assert.deepEqual(toggle.properties.title, toggleTitle)
    assert.deepEqual(toggle.format, toggleFormat)
    assert.equal(toggle.content.length, 2)
    const [callout, body] = toggle.content.map(id => blocks[id])
    assert.equal(callout.parent_id, toggle.id)
    assert.equal(callout.type, 'callout')
    assert.deepEqual(callout.format, calloutFormat)
    assert.deepEqual(callout.properties.title, calloutTitle)
    assert.equal(body.parent_id, toggle.id)
    assert.equal(body.type, 'text')
    assert.deepEqual(body.properties.title, bodyTitle)

    const button = disclosure(toggle.id)
    await until(button + '?.getAttribute("aria-expanded") === "false"')
    assert.ok(await hiddenChildren(callout.id, body.id), 'Pasted children must start hidden')
    await click(await point(button))
    await until(button + '?.getAttribute("aria-expanded") === "true"')
    await until(pm(callout.id) + '?.textContent === "提示：沿河向北"')
    await until(pm(body.id) + '?.textContent === ' + q(bodyTitle[0][0]))
    assert.ok(await evaluate(row(callout.id) + '.innerText.includes(' + q(calloutFormat.page_icon) + ')'))
  })

  await run('Cut and paste a single colored paragraph', async () => {
    await open(s.styles)
    const {blocks} = await cutIntoEmptyRow(s.single, s.textTarget)
    const text = blocks[s.textTarget]
    assert.equal(text.type, 'text')
    assert.deepEqual(text.properties.title, singleTitle)
    assert.deepEqual(text.format, textFormat)
    assert.deepEqual(text.content, [])
  })

  await run('Copy mixed text and simple table, then cut and restore the source table', async () => {
    await open(s.tablesSource)
    await select(s.lead, s.tablesSource)
    await arrow(true, true)
    await selected(s.tablesSource, s.lead, s.table)
    const beforeCopy = await evaluate(history)
    const copy = await clipboard('c')
    assert.ok(copy.handled)
    assert.match(copy.data['text/html'], /<table[^>]*data-ln-table-v1=/)
    assert.match(copy.data['text/html'], /rowspan="2" colspan="2"/)
    assert.match(copy.data['text/plain'], /表格前言\n合并题头\t\t阶段/)
    assert.deepEqual(await evaluate(history), beforeCopy)

    await open(s.tablesTarget)
    await edit(s.tableTarget)
    await evaluate(`getSelection().collapse(${pm(s.tableTarget)}.firstChild, 3)`)
    await caret(s.tableTarget, 3)
    assert.ok((await clipboard('v', copy.data)).handled)
    await until(`${read(s.tablesTarget)}.then(s => s.root.content.length === 3)`)
    const pasted = await evaluate(read(s.tablesTarget))
    const [prefix, table, suffix] = pasted.root.content.map(id => pasted.blocks[id])
    assert.deepEqual(prefix.properties.title.map(([text]) => text).join(''), '左🦊表格前言')
    assert.equal(table.type, 'table')
    assert.notEqual(table.id, s.table)
    assert.ok(table.content.every(id => !s.tableRows.includes(id)))
    assert.deepEqual(table.format.table_block_cell_merges, [{ rowIds: table.content.slice(0, 2), columnIds: ['col_1', 'col_2'] }])
    assert.equal(table.format.table_block_column_widths.col_3, 185)
    assert.equal(table.format.table_block_column_alignments.col_3, 'right')
    assert.ok(table.format.table_block_header_row && table.format.table_block_header_column)
    const value = pasted.blocks[table.content[1]]
    assert.deepEqual(value.properties.col_3, tableCellValue)
    assert.deepEqual(value.format.table_row_cell_colors.col_3, { background: 'green' })
    assert.deepEqual(suffix.properties.title, [['右']])
    await until(`Boolean(${pm(suffix.id)})`)
    await caret(suffix.id, 0)
    await key('z', 'KeyZ', 90, mod)
    await until(`${read(s.tablesTarget)}.then(s => s.root.content.length === 1 && s.blocks[${q(s.tableTarget)}].properties.title[0][0] === '左🦊右')`)

    await open(s.tablesSource)
    await select(s.lead, s.tablesSource)
    await arrow(true)
    await selected(s.tablesSource, s.table)
    const [beforeCut] = await evaluate(history)
    const cut = await clipboard('x')
    assert.ok(cut.handled && cut.data['text/html']?.includes('data-ln-table-v1'))
    await until(`${read(s.tablesSource)}.then(s => !s.root.content.includes(${q(s.table)}))`)
    assert.equal((await evaluate(history))[1], beforeCut)
    await key('z', 'KeyZ', 90, mod)
    await until(`${read(s.tablesSource)}.then(s => s.root.content.includes(${q(s.table)}))`)
    assert.deepEqual((await evaluate(read(s.table))).root.content, s.tableRows)
  })
  if (failures.length) throw new AggregateError(failures, failures.map(error => error.message).join(', '))
}
