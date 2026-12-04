const assert = require('node:assert/strict')
const { shell } = require('electron')

module.exports = async function menuInteractions({ command, evaluate, until, point, move, click, escape, key, drag, delay }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Menu interactions' })
    const text = await api.createBlock({ parentId: page.id, type: 'text', title: 'Select these words' })
    const slash = await api.createBlock({ parentId: page.id, type: 'text' })
    const mention = await api.createBlock({ parentId: page.id, type: 'text' })
    for (let index = 0; index < 10; index++) {
      await api.createPage({ parentId: page.id, parentTable: 'block', title: 'MenuScroll ' + index, icon: index === 6 ? '⭐' : undefined })
    }
    await api.createBlock({ parentId: page.id, type: 'text', title: '滚动区域\\n'.repeat(24) })
    return { page: page.id, text: text.id, slash: slash.id, mention: mention.id }
  })()`)
  const q = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const block = (id, child = '') => q(`[data-block-id="${id}"] ${child}`.trim())
  const menu = name => q(`[data-editor-menu="${name}"]`)
  const panel = menu('slash')
  const bubble = menu('bubble')
  const action = menu('block')
  const tail = q('[data-block-editor] [class*="min-h-[180px]"].cursor-text')
  const count = `window.topia.getBlockSubtree('${fixture.page}').then(s => s.root.content.length)`
  const pageRow = q(`[data-sidebar-page-id="${fixture.page}"]`)
  await until('Boolean(' + pageRow + ')')
  await click(await point(pageRow))
  await until('Boolean(' + block(fixture.text) + ')')

  async function gutter(selector) {
    await move(await point(block(fixture.text, '.ln-pm-editor')))
    const target = block(fixture.text, selector)
    const p = await point(target)
    await move(p)
    await until(`${target}.contains(document.elementFromPoint(${p.x}, ${p.y}))`)
    await click(p)
  }
  async function dismissOnBlank(expr) {
    const before = await evaluate(count)
    const blank = await point(tail, 'right')
    assert.ok(await evaluate(`${tail}.contains(document.elementFromPoint(${blank.x}, ${blank.y}))`), 'blank target is hittable')
    await click(blank)
    await until('!' + expr)
    assert.equal(await evaluate(count), before, 'dismissal must consume the tail click without inserting a block')
  }
  const visibleOption = expr => `(() => {
    const panel = ${expr}
    const row = panel?.querySelector('[aria-selected="true"]')?.getBoundingClientRect()
    const box = panel?.getBoundingClientRect()
    return !!row && row.top >= box.top - 1 && row.bottom <= box.bottom + 1
  })()`
  const fits = expr => `(() => {
    const el = ${expr}
    const box = el?.getBoundingClientRect()
    return !!box && getComputedStyle(el).visibility === 'visible' && box.width > 0 && box.height > 0 && box.top >= 0 && box.left >= 0 &&
      box.bottom <= innerHeight && box.right <= innerWidth
  })()`

  await gutter('button[title*="插入块"]')
  await until('Boolean(' + panel + ')')
  assert.deepEqual(await evaluate(`Array.from(${panel}.querySelectorAll('[data-command-group]'), el => el.textContent)`),
    ['Basic blocks', 'Lists & Toggles', 'Database & Media', 'Advanced'])
  const markers = await evaluate(`Object.fromEntries([... ${panel}.querySelectorAll('[data-command]')]
    .filter(el => el.querySelector('[data-markdown-marker]')).map(el => [el.dataset.command, el.querySelector('[data-markdown-marker]').textContent]))`)
  assert.deepEqual(markers, {
    header: '#', sub_header: '##', sub_sub_header: '###', heading_4: '####', toggle: '>', quote: '"', divider: '---',
    bulleted_list: '-', numbered_list: '1.', to_do: '[]', code: '```'
  })
  const shortcutPrefix = process.platform === 'darwin' ? '⌘⌥' : 'Ctrl+Shift+'
  const shortcuts = await evaluate(`Object.fromEntries([... ${panel}.querySelectorAll('[data-type-shortcut]')].map(hint =>
    [hint.closest('[data-command]').dataset.command, hint.textContent]))`)
  assert.deepEqual(shortcuts, Object.fromEntries(['text', 'header', 'sub_header', 'sub_sub_header', 'to_do',
    'bulleted_list', 'numbered_list', 'toggle', 'code', 'page'].map((type, digit) => [type, shortcutPrefix + digit])))
  // Up from the first command wraps to the last; Down returns to the first.
  await key('ArrowUp', 'ArrowUp', 38)
  await until(`${panel}.scrollTop > 0 && ${panel}.querySelector('[aria-selected="true"]') === [...${panel}.querySelectorAll('[role=option]')].at(-1) && ${visibleOption(panel)}`)
  await key('ArrowDown', 'ArrowDown', 40)
  await until(`${panel}.querySelector('[role=option]').getAttribute('aria-selected') === 'true' && ${visibleOption(panel)}`)
  await dismissOnBlank(panel)

  await gutter('button[title*="插入块"]')
  await until('Boolean(' + panel + ')')
  await escape()
  await until(`!${panel} && document.activeElement === ${block(fixture.text, '.ln-pm-editor')}`)

  for (const outside of [
    q('[data-page-header="' + fixture.page + '"] textarea'),
    block(fixture.slash, '.ln-pm-editor'),
    q('aside [data-sidebar-page-id]:not([data-sidebar-page-id="' + fixture.page + '"])')
  ]) {
    await gutter('button[title*="插入块"]')
    await until('Boolean(' + panel + ')')
    const pos = await point(outside, outside.includes('textarea') ? 'right' : 'center')
    assert.ok(await evaluate(`${outside}.contains(document.elementFromPoint(${pos.x}, ${pos.y}))`), 'outside target is reachable')
    await click(pos)
    await until('!' + panel)
    await until('Boolean(' + block(fixture.text) + ')')
    assert.equal(await evaluate('document.activeElement === ' + outside), false, 'first outside click only dismisses')
  }

  for (const [id, token, name] of [[fixture.slash, '/', 'slash'], [fixture.mention, '@MenuScroll', 'mention']]) {
    await click(await point(block(id, '.ln-pm-editor')))
    await command('Input.insertText', { text: token })
    await until('Boolean(' + menu(name) + ')')
    await until(fits(menu(name)))
    if (name === 'mention') {
      const mentions = menu(name)
      await until(`${mentions}.querySelectorAll('[role=option]').length === 10`)
      await key('ArrowUp', 'ArrowUp', 38)
      await until(`${mentions}.scrollTop > 0 && ${visibleOption(mentions)}`)
      await key('ArrowDown', 'ArrowDown', 40)
      await until(`${mentions}.querySelector('[role=option]').getAttribute('aria-selected') === 'true' && ${visibleOption(mentions)}`)
    }
    await dismissOnBlank(menu(name))
    assert.equal(await evaluate(block(id, '.ln-pm-editor') + '.textContent'), token)
  }

  for (const [type, marker] of Object.entries(markers)) {
    const id = await evaluate(`window.topia.createBlock({ parentId: '${fixture.page}', type: 'text' }).then(b => b.id)`)
    const editor = block(id, '.ln-pm-editor')
    await until('Boolean(' + editor + ')')
    await click(await point(editor))
    await command('Input.insertText', { text: marker })
    if (!['divider', 'code'].includes(type)) await command('Input.insertText', { text: ' ' })
    if (type === 'divider') {
      await until(`window.topia.getBlockSubtree('${fixture.page}').then(({root,blocks}) => {
        const index = root.content.indexOf('${id}')
        return index > 0 && blocks[root.content[index - 1]]?.type === 'divider' &&
          blocks['${id}'].type === 'text' && !(blocks['${id}'].properties.title ?? []).some(seg => seg[0])
      })`)
      await until(`document.activeElement === ${editor}`)
      continue
    }
    await until(`window.topia.getBlockSubtree('${id}').then(({root}) =>
      root.type === '${type}' && !(root.properties.title ?? []).some(seg => seg[0]))`)
    if (!['divider', 'code'].includes(type)) await until(`${editor}?.textContent === ''`)
  }

  // Bring the selected line to the visible edge and use Chromium's native drag selection.
  const pm = block(fixture.text, '.ln-pm-editor')
  const scroller = pm + '.closest(\'[data-page-find-scope="page"]\')'
  const linkButton = bubble + '.querySelector("button[title=Link]")'
  const colorButton = bubble + '.querySelector("button[title*=color]")'
  const url = bubble + '.querySelector("input[type=url]")'
  async function scrollToSelection() {
    await evaluate(`(async () => {
      ${pm}.scrollIntoView({block: 'start', behavior: 'instant'})
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    })()`)
  }
  async function openBubble() {
    await scrollToSelection()
    // Start the drag with a collapsed selection and one physical press.
    await evaluate(`(() => {
      const editor = ${pm}
      editor.focus({preventScroll: true})
      getSelection().collapse(editor.firstChild, 0)
    })()`)
    const endpoints = await evaluate(`[0, 6].map(i => {
      const range = document.createRange()
      range.setStart(${pm}.firstChild, i)
      range.collapse(true)
      const r = range.getBoundingClientRect()
      return { x: r.left + 1, y: r.top + r.height / 2 }
    })`)
    for (const { x, y } of endpoints) {
      assert.ok(await evaluate(`${pm}.contains(document.elementFromPoint(${x}, ${y}))`), 'selection endpoint must hit the paragraph')
    }
    await drag(...endpoints)
    try {
      await until('getSelection().toString() === "Select"')
    } catch (cause) {
      const observed = await evaluate(`(() => {
        const selection = getSelection()
        return { text: selection.toString(), anchor: selection.anchorOffset, focus: selection.focusOffset,
          paragraph: ${pm}.textContent, endpoints: ${JSON.stringify(endpoints)} }
      })()`)
      throw new Error('Unexpected text selection: ' + JSON.stringify(observed), { cause })
    }
    await until(fits(bubble))
    assert.ok(await evaluate(bubble + '.getBoundingClientRect().top >= ' + scroller + '.getBoundingClientRect().top'))
  }
  for (const button of [linkButton, colorButton]) {
    await openBubble()
    if (button === linkButton) {
      await evaluate(scroller + '.scrollTop += 130')
      await until(`${bubble} && getComputedStyle(${bubble}).visibility === 'hidden' && getSelection().toString() === 'Select'`)
      await scrollToSelection()
      await until(fits(bubble))
    }
    await click(await point(button))
    if (button === linkButton) {
      await until('document.activeElement === ' + url)
      await command('Input.insertText', { text: 'https://example.org/discard' })
    } else {
      await until(bubble + '.textContent.includes("TEXT COLOR")')
    }
    await escape()
    await until(`!${bubble} && document.activeElement === ${pm} && getSelection().isCollapsed`)
    await delay(230)
    assert.ok(await evaluate('!' + bubble), 'Escape must keep the formatting toolbar closed')
  }

  await openBubble()
  await click(await point(linkButton))
  await until('document.activeElement === ' + url)
  const otherFocus = block(fixture.text, 'button[draggable]')
  await evaluate(otherFocus + '.focus({preventScroll:true})')
  await until(`!${bubble} && document.activeElement === ${otherFocus}`)
  await delay(230)
  assert.ok(await evaluate('!' + bubble), 'leaving the URL field must preserve the new focus')
  await openBubble()
  await click(await point(linkButton))
  await until('document.activeElement === ' + url)
  await command('Input.insertText', { text: 'https://example.org/menu-selection' })
  // Wait beyond the previous deferred editor blur to catch unintended unmounts.
  await delay(200)
  assert.ok(await evaluate('document.activeElement === ' + url))
  await until(fits(bubble))
  await key('Enter', 'Enter', 13)
  await until(`window.topia.getBlockSubtree('${fixture.text}').then(({root}) =>
    root.properties.title.some(([s, marks]) => s === 'Select' && marks?.some(m => m[0] === 'a' && m[1] === 'https://example.org/menu-selection')))`)

  await gutter('button[draggable]')
  await until(fits(action))
  const trigger = action + '.querySelector(\'button[data-submenu="turnInto"]\')'
  await move(await point(trigger))
  const submenu = action + '.querySelector("[data-action-submenu]")'
  await until(fits(submenu))
  const color = action + '.querySelector("button[data-submenu=color]")'
  const primary = action + '.querySelector("button[data-action=copy_link]")'
  // Move diagonally across Color into the lower half of Turn into's flyout.
  // Compute both points before crossing, without scrolling either menu.
  const path = await evaluate(`(() => {
    const row = ${color}.getBoundingClientRect(), flyout = ${submenu}.getBoundingClientRect()
    const right = flyout.left >= row.right
    const crossing = { x: right ? row.right - 4 : row.left + 4, y: row.top + row.height / 2 }
    const inside = { x: right ? flyout.left + 18 : flyout.right - 18, y: flyout.top + flyout.height / 2 }
    if (!${color}.contains(document.elementFromPoint(crossing.x, crossing.y)) ||
        !${submenu}.contains(document.elementFromPoint(inside.x, inside.y))) throw new Error('Invalid diagonal route')
    return { crossing, inside }
  })()`)
  await move(path.crossing)
  await move(path.inside)
  await delay(240)
  assert.equal(await evaluate(trigger + '.getAttribute("aria-expanded")'), 'true', 'entering the flyout cancels the pending switch')
  await move(path.crossing)
  await until(color + '.getAttribute("aria-expanded") === "true"')
  const primaryPoint = await point(primary)
  await move(primaryPoint)
  await until('!' + submenu)
  await click(await point(trigger))
  assert.ok(await evaluate(trigger + '.getAttribute("aria-expanded") === "true"'), 'click opens the flyout immediately')
  await key('ArrowDown', 'ArrowDown', 40)
  assert.ok(await evaluate(`${color}.getAttribute('aria-expanded') === 'true' && document.activeElement === ${color}`))
  await key('ArrowUp', 'ArrowUp', 38)
  assert.ok(await evaluate(`${trigger}.getAttribute('aria-expanded') === 'true' && document.activeElement === ${trigger}`))
  await escape()
  await until(`Boolean(${action}) && !${submenu} && document.activeElement === ${trigger}`)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(`${submenu}?.contains(document.activeElement)`)
  await escape()
  await move(path.crossing)
  await escape()
  await until(`!${action} && document.activeElement === ${block(fixture.text, '.ln-pm-editor')}`)
  await delay(240)
  assert.ok(await evaluate('!' + action), 'a pending hover must not survive menu dismissal')

  async function runSlash(query, expected, title = '') {
    const id = await evaluate(`window.topia.createBlock({ parentId: '${fixture.page}', type: 'text', title: ${JSON.stringify(title)} }).then(b => b.id)`)
    const editor = block(id, '.ln-pm-editor')
    await until(`Boolean(${editor})`)
    await click(await point(editor, 'right'))
    const [first, ...rest] = query.split(/( )/)
    await command('Input.insertText', { text: (title ? ' ' : '') + '/' + first })
    for (const part of rest) await command('Input.insertText', { text: part })
    await until(`${panel}?.querySelector('[aria-selected=true]')?.dataset.command === '${expected}'`)
    await key('Enter', 'Enter', 13)
    await until(`!${panel}`)
    return id
  }

  for (const view of ['list', 'timeline', 'chart']) {
    const id = await runSlash(view === 'list' ? 'listview' : view, 'inline_db_' + view)
    await until(`window.topia.getBlockSubtree('${fixture.page}').then(async tree => {
      const db = tree.root.content.map(id => tree.blocks[id]).filter(b => b?.type === 'collection_view').at(-1)
      return db && !tree.blocks['${id}']?.alive &&
        (await window.topia.getDatabaseBundle(db.format.collection_id)).views[0].type === '${view}'
    })`)
  }
  const linkId = await evaluate(`window.topia.createBlock({ parentId: '${fixture.page}', type: 'text', title: '查看' }).then(b => b.id)`)
  await until(`Boolean(${block(linkId, '.ln-pm-editor')})`)
  await click(await point(block(linkId, '.ln-pm-editor'), 'right'))
  await command('Input.insertText', { text: ' @' })
  await until(`Boolean(${menu('mention')})`)
  await command('Input.insertText', { text: 'MenuScroll 6' })
  await until(`${menu('mention')}?.querySelector('[aria-selected=true]')?.textContent.includes('MenuScroll 6')`)
  await key('Enter', 'Enter', 13)
  const inlineMention = block(linkId, '.ln-pm-editor [data-ln-mention-page]')
  await until(`${inlineMention}?.textContent === 'MenuScroll 6' && ${block(linkId, '.ln-pm-editor')}.textContent.startsWith('查看 ')`)
  const duplicate = await runSlash('duplicate', 'duplicate_block', '复制这一行')
  await until(`window.topia.getBlockSubtree('${fixture.page}').then(tree => {
    const next = tree.root.content[tree.root.content.indexOf('${duplicate}') + 1]
    return tree.blocks[next]?.properties.title.flat().join('').trim() === '复制这一行'
  })`)
  const deleted = await runSlash('delete', 'delete_block', '这行会进入回收站')
  await until(`window.topia.getBlock('${deleted}').then(block => block?.alive === false)`)
  await runSlash('moveto', 'move_block', '移动这一行')
  await until('document.querySelector("dialog[open] h2")?.textContent.trim() === "Move to"')
  await escape()
  await until('!document.querySelector("dialog[open]")')

  const dateId = await runSlash('date', 'mention_date', '会议')
  const editor = block(dateId, '.ln-pm-editor')
  const chip = block(dateId, '[data-ln-date]')
  const dateMenu = menu('date')
  const field = selector => `${dateMenu}.querySelector(${JSON.stringify(selector)})`
  const submitDate = async () => click(await point(field('button[type=submit]')))
  async function changeDate(index, value) {
    await evaluate(`(() => {
      const input = ${dateMenu}.querySelectorAll('input[type=date]')[${index}]
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)})
      input.dispatchEvent(new Event('input', {bubbles: true}))
      input.dispatchEvent(new Event('change', {bubbles: true}))
    })()`)
  }
  await until(`Boolean(${dateMenu})`)
  await changeDate(0, '2026-12-03')
  await submitDate()
  await until(`!${dateMenu} && ${chip}?.textContent === '2026-12-03' && document.activeElement === ${editor}`)
  await command('Input.insertText', { text: '后续正文' })
  await until(`${editor}.textContent === '会议 2026-12-03 后续正文' && ${chip}.textContent === '2026-12-03'`)
  await click(await point(chip))
  await until(`${dateMenu}?.getAttribute('aria-label') === '编辑行内日期'`)
  await changeDate(1, '2026-12-05')
  await submitDate()
  await until(`!${dateMenu} && ${chip}?.textContent === '2026-12-03 → 2026-12-05'`)
  await until(`window.topia.getBlock('${dateId}').then(block =>
    block.properties.title.some(([, marks]) => marks?.some(mark => mark[0] === 'd' && mark[1].type === 'daterange' && mark[1].end_date === '2026-12-05')))`)
  await click(await point(chip))
  await until(`Boolean(${dateMenu})`)
  await escape()
  await until(`!${dateMenu} && document.activeElement === ${editor}`)

  await key('a', 'KeyA', 65, process.platform === 'darwin' ? 4 : 2)
  await until("getSelection().toString().includes('后续正文')")
  const copied = await evaluate(`(() => {
    const data = new DataTransfer()
    document.activeElement.dispatchEvent(new ClipboardEvent('copy', {bubbles: true, cancelable: true, clipboardData: data}))
    return { html: data.getData('text/html'), text: data.getData('text/plain') }
  })()`)
  assert.match(copied.html, /<time[^>]+datetime="2026-12-03"/)
  const pasteId = await evaluate(`window.topia.createBlock({parentId:'${fixture.page}',type:'text'}).then(b => b.id)`)
  const pasteEditor = block(pasteId, '.ln-pm-editor')
  await until(`Boolean(${pasteEditor})`)
  await click(await point(pasteEditor))
  await evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/html', ${JSON.stringify(copied.html)})
    data.setData('text/plain', ${JSON.stringify(copied.text)})
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles: true, cancelable: true, clipboardData: data}))
  })()`)
  await until(`${block(pasteId, '[data-ln-date]')}?.textContent === '2026-12-03 → 2026-12-05'`)

  const canceled = await runSlash('date', 'mention_date')
  const canceledEditor = block(canceled, '.ln-pm-editor')
  await until(`Boolean(${dateMenu})`)
  await escape()
  await until(`!${dateMenu} && !${panel} && document.activeElement === ${canceledEditor} && ${canceledEditor}.textContent === '/date'`)

  const colored = await runSlash('red background', 'color_red_background', '重点')
  const coloredEditor = block(colored, '.ln-pm-editor')
  await until(`window.topia.getBlock('${colored}').then(b =>
    b.format.block_color === 'red_background' && b.properties.title.flat().join('') === '重点 ')`)
  await until(`document.activeElement === ${coloredEditor} && ${coloredEditor}.textContent === '重点 '`)
  await command('Input.insertText', { text: '/default' })
  await until(`${panel}?.querySelector('[aria-selected=true]')?.dataset.command === 'color_default'`)
  await key('Enter', 'Enter', 13)
  try {
    await until(`window.topia.getBlock('${colored}').then(b => !b.format.block_color && b.properties.title.flat().join('') === '重点 ')`)
  } catch (cause) {
    const result = await evaluate(`window.topia.getBlock('${colored}').then(b => ({
      title: b.properties.title, format: b.format, editor: ${coloredEditor}?.textContent,
      alerts: [...document.querySelectorAll('[role="alert"]')].map(el => el.textContent)
    }))`)
    throw new Error('Reset color returned ' + JSON.stringify(result), { cause })
  }
  await key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
  await until(`window.topia.getBlock('${colored}').then(b => b.format.block_color === 'red_background')`)

  const converted = await runSlash('turn h2', 'turn_sub_header', '原有文字')
  await until(`window.topia.getBlock('${converted}').then(b =>
    b.type === 'sub_header' && b.properties.title.flat().join('') === '原有文字 ')`)
  await until(`document.activeElement === ${block(converted, '.ln-pm-editor')}`)

  const palette = await evaluate(`window.topia.createBlock({parentId:'${fixture.page}',type:'text'}).then(b => b.id)`)
  await until(`Boolean(${block(palette, '.ln-pm-editor')})`)
  await click(await point(block(palette, '.ln-pm-editor')))
  await command('Input.insertText', { text: '/颜色' })
  await until(`${panel}?.querySelector('[aria-selected=true]')?.dataset.command === 'choose_color'`)
  await key('Enter', 'Enter', 13)
  await until(`Boolean(${q('[data-editor-menu="slash"] [data-command="color_blue_background"]')})`)
  await escape()
  await until(`!${panel}`)

  const bookmarkId = await runSlash('bookmark', 'bookmark')
  const bookmarkMenu = menu('bookmark')
  await until(`Boolean(${bookmarkMenu})`)
  await command('Input.insertText', { text: 'https://example.org/reference?language=zh&view=full' })
  await click(await point(`${bookmarkMenu}.querySelector('input[type=text]')`))
  await command('Input.insertText', { text: '参考资料' })
  await click(await point(`${bookmarkMenu}.querySelector('button[type=submit]')`))
  const card = block(bookmarkId, '[data-web-bookmark]')
  await until(`!${bookmarkMenu} && ${card}?.textContent.includes('参考资料')`)
  await click(await point(`${card}.querySelector('button[aria-label="编辑书签"]')`))
  await until(`${bookmarkMenu}?.getAttribute('aria-label') === '编辑网页书签'`)
  const address = `${bookmarkMenu}.querySelector('input[type=url]')`
  await click(await point(address))
  const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: process.platform === 'darwin' ? 4 : 2 }
  await command('Input.dispatchKeyEvent', { ...selectAll, type: 'keyDown', commands: ['selectAll'] })
  await command('Input.dispatchKeyEvent', { ...selectAll, type: 'keyUp' })
  await command('Input.insertText', { text: 'https://example.org/updated' })
  await click(await point(`${bookmarkMenu}.querySelector('button[type=submit]')`))
  await until(`!${bookmarkMenu} && ${card}?.textContent.includes('https://example.org/updated')`)
  const saved = await evaluate(`window.topia.getBlock('${bookmarkId}')`)
  assert.equal(saved.type, 'bookmark')
  assert.deepEqual(saved.properties.title, [['参考资料', [['a', 'https://example.org/updated']]]])
  const originalOpen = shell.openExternal
  const opened = []
  try {
    shell.openExternal = async href => { opened.push(href) }
    await click(await point(`${card}.querySelector('[data-bookmark-open]')`))
    for (let i = 0; !opened.length && i < 40; i++) await delay(25)
    assert.deepEqual(opened, ['https://example.org/updated'])
  } finally {
    shell.openExternal = originalOpen
  }

  const pasteOptions = menu('pasted-link')
  const pasteUrl = 'https://example.org/guide?lang=zh'
  async function pasteAddress(title, plain = false) {
    const id = await evaluate(`window.topia.createBlock({parentId:'${fixture.page}',type:'text',title:${JSON.stringify(title)}}).then(b => b.id)`)
    const editor = block(id, '.ln-pm-editor')
    await until(`Boolean(${editor})`)
    await click(await point(editor, 'right'))
    const dispatch = `(() => {
      const data = new DataTransfer()
      data.setData('text/plain', ${JSON.stringify(pasteUrl)})
      const editor = ${editor}
      if (${plain}) editor.dispatchEvent(new KeyboardEvent('keydown', {key:'v', shiftKey:true, metaKey:true, bubbles:true}))
      editor.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData:data}))
    })()`
    await evaluate(dispatch)
    return { id, editor }
  }

  const pasted = await pasteAddress('')
  const pastedAnchor = `${pasted.editor}?.querySelector('a')`
  await until(`${pastedAnchor}?.textContent === ${JSON.stringify(pasteUrl)} && Boolean(${pasteOptions})`)
  await until(fits(pasteOptions))
  assert.equal(await evaluate(`document.activeElement === ${pasted.editor}`), true)
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement.dataset.pastedLinkFormat === "link"')
  await key('ArrowDown', 'ArrowDown', 40)
  await until('document.activeElement.dataset.pastedLinkFormat === "bookmark"')
  await key('Enter', 'Enter', 13)
  await until(`!${pasteOptions} && ${block(pasted.id, '[data-web-bookmark]')}?.textContent.includes(${JSON.stringify(pasteUrl)})`)
  await until(`document.activeElement.matches('.ln-pm-editor') && document.activeElement.textContent === ''`)
  await key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
  await until(`${pastedAnchor}?.getAttribute('href') === ${JSON.stringify(pasteUrl)}`)

  const literal = await pasteAddress('')
  const textChoice = `${pasteOptions}.querySelector('[data-pasted-link-format="text"]')`
  await until(`Boolean(${pasteOptions})`)
  await click(await point(textChoice))
  await until(`!${pasteOptions} && ${literal.editor}.textContent === ${JSON.stringify(pasteUrl)} && !${literal.editor}.querySelector('a')`)
  assert.equal(await evaluate(`document.activeElement === ${literal.editor}`), true)

  const resumed = await pasteAddress('')
  await until(`Boolean(${pasteOptions})`)
  await escape()
  await until(`!${pasteOptions} && document.activeElement === ${resumed.editor}`)
  const continued = await pasteAddress('')
  await until(`Boolean(${pasteOptions})`)
  await command('Input.insertText', { text: ' 后续正文' })
  await until(`!${pasteOptions} && ${continued.editor}.textContent.endsWith(' 后续正文') && !${continued.editor}.querySelector('a').textContent.includes('后续正文')`)

  const dismissed = await pasteAddress('')
  await until(`Boolean(${pasteOptions})`)
  await click(await point(continued.editor, 'right'))
  await until(`!${pasteOptions} && document.activeElement === ${continued.editor} && Boolean(${dismissed.editor}.querySelector('a'))`)

  const bypassed = await pasteAddress('', true)
  await until(`${bypassed.editor}.textContent === ${JSON.stringify(pasteUrl)}`)
  assert.equal(await evaluate(`Boolean(${pasteOptions} || ${bypassed.editor}.querySelector('a'))`), false)

  const inline = await pasteAddress('来源：')
  await until(`${inline.editor}.querySelector('a')?.textContent === ${JSON.stringify(pasteUrl)}`)
  assert.equal(await evaluate(`Boolean(${pasteOptions})`), false)

  const linkPicker = menu('page-link')
  const links = []
  for (const alias of ['mention page', 'link to page']) {
    const id = await runSlash(alias, 'link_to_page')
    await until(`${linkPicker}?.querySelector('input[type=search]') === document.activeElement`)
    await command('Input.insertText', { text: 'MenuScroll 6' })
    await until(`${linkPicker}?.querySelector('[aria-selected=true]')?.textContent.includes('MenuScroll 6')`)
    await key('Enter', 'Enter', 13)
    await until(`!${linkPicker} && ${block(id, '[data-page-link-block]')}?.textContent === 'MenuScroll 6'`)
    links.push(id)
  }
  const [mentionAliasBlock, linkBlock] = links
  const pageLink = block(linkBlock, '[data-page-link-block]')
  const icon = block(linkBlock, '.ln-page-link-icon')
  const label = block(linkBlock, '[data-page-find-text]')
  await until(`!${linkPicker} && ${pageLink}?.textContent === 'MenuScroll 6' && Boolean(${block(linkBlock, '[data-page-link-arrow]')})`)
  await until(`getComputedStyle(${icon}, '::before').content === '"⭐"'`)
  assert.equal(await evaluate(`(() => {
    const icon = ${icon}, label = ${label}, arrow = icon.querySelector('[data-page-link-arrow]')
    const page = document.querySelector('[data-block-id="' + CSS.escape(icon.dataset.lnMentionPage) + '"] [data-child-page-link]')
    if (!page) return false
    const pageLabel = page.querySelector('[data-page-find-text]')
    const pageIcon = page.querySelector('[data-page-row-icon]')
    const typography = getComputedStyle(label), pageTypography = getComputedStyle(pageLabel)
    const pageButton = page.getBoundingClientRect(), linkButton = ${pageLink}.getBoundingClientRect()
    const outline = arrow?.querySelector('[data-page-link-arrow-outline]')
    const a = arrow?.getBoundingClientRect(), b = icon.getBoundingClientRect(), c = label.getBoundingClientRect()
    return a && outline && getComputedStyle(outline).stroke === 'rgb(255, 255, 255)' &&
      parseFloat(getComputedStyle(outline).strokeWidth) > 2.4 &&
      getComputedStyle(arrow).backgroundColor === 'rgba(0, 0, 0, 0)' &&
      getComputedStyle(arrow).position === 'absolute' &&
      b.left < a.left && a.left < b.right && b.top < a.top && a.top < b.bottom &&
      Math.abs(a.right - b.right - 2) <= 0.5 && Math.abs(a.bottom - b.bottom - 2) <= 0.5 && a.right < c.left &&
      typography.fontSize === '16px' && typography.fontWeight === '600' &&
      typography.fontSize === pageTypography.fontSize && typography.fontWeight === pageTypography.fontWeight &&
      typography.lineHeight === pageTypography.lineHeight && typography.textUnderlineOffset === pageTypography.textUnderlineOffset &&
      pageButton.height === linkButton.height && pageButton.width === linkButton.width &&
      pageIcon.getBoundingClientRect().width === b.width && pageIcon.getBoundingClientRect().height === b.height &&
      pageLabel.getBoundingClientRect().left === c.left && !page.querySelector('[data-page-link-arrow]') &&
      typography.textDecorationLine === 'underline' && typography.textDecorationThickness === '1px' &&
      typography.textDecorationColor === pageTypography.textDecorationColor
  })()`), true)
  const target = await evaluate(icon + '.dataset.lnMentionPage')
  const raw = await evaluate(`window.topia.getBlock('${linkBlock}')`)
  assert.equal(raw.type, 'link_to_page')
  assert.deepEqual(raw.content, [])
  assert.deepEqual((await evaluate(`window.topia.getBlock('${mentionAliasBlock}')`)).properties.title, raw.properties.title)
  const pageTree = JSON.stringify(await evaluate('window.topia.getPageTree()'))
  assert.ok(links.every(id => !pageTree.includes(id)))
  await evaluate(`window.topia.updateBlockProperties('${target}', {title:[['已改名的目标页']]})`)
  await until(`${pageLink}?.textContent === '已改名的目标页' &&
    ${block(mentionAliasBlock, '[data-page-link-block]')}?.textContent === '已改名的目标页' &&
    ${inlineMention}?.textContent === '已改名的目标页'`)
  await click(await point(pageLink))
  await until(`Boolean(${q('[data-page-header="' + target + '"]')})`)
}
