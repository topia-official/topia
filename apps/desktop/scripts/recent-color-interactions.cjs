const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function recentColor({ win, command, evaluate, until, point, click, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '配色快捷键' })
    const another = await api.createPage({ parentId: space.id, parentTable: 'space', title: '跨标签配色' })
    const first = await api.createBlock({ parentId: page.id, type: 'text', title: '前甲乙后' })
    const second = await api.createBlock({ parentId: page.id, type: 'text', title: '次段' })
    const third = await api.createBlock({ parentId: another.id, type: 'text', title: '新页正文' })
    const quote = await api.createBlock({ parentId: page.id, type: 'quote', title: '写诗散文' })
    const callout = await api.createBlock({ parentId: page.id, type: 'callout', title: '请青山',
      format: { block_color: 'gray_background', page_icon: '💡' } })
    const child = await api.createBlock({ parentId: callout.id, type: 'text', title: '框内说明' })
    return { callout: callout.id, child: child.id, quote: quote.id, page: page.id, another: another.id, first: first.id, second: second.id, third: third.id }
  })()`)
  const q = JSON.stringify
  const mod = process.platform === 'darwin' ? 4 : 2
  const shortcut = (letter, shift = false) => {
    if (letter === '/') return key('/', 'Slash', 191, mod)
    const upper = letter.toUpperCase()
    return key(shift ? upper : letter, 'Key' + upper, upper.charCodeAt(0), mod | (shift ? 8 : 0))
  }
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const editor = id => find('[data-block-id="' + id + '"] .ln-pm-editor')
  const bubble = '[data-editor-menu="bubble"]'
  const buttonIn = (scope, title) => find(scope + ' button[title="' + title + '"]')
  const snapshot = page => 'window.topia.getBlockSubtree(' + q(page) + ')'
  const stored = 'window.topia.getKvState("desktop_tab_session_v1").then(session => session?.lastEditorColor)'
  const selectedText = () => evaluate('getSelection().toString()')
  async function hit(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function caret(id, atEnd) {
    const pm = editor(id)
    await until('Boolean(' + pm + ')')
    await click(await point(pm, atEnd ? 'right' : 'left'))
    await until('document.activeElement === ' + pm)
    if (!await evaluate('getSelection().isCollapsed')) {
      const arrow = atEnd ? 'ArrowRight' : 'ArrowLeft'
      await key(arrow, arrow, atEnd ? 39 : 37)
    }
    await until('document.activeElement === ' + pm + ' && getSelection().isCollapsed')
  }
  async function selectMiddle() {
    await caret(seed.first, true)
    await key('ArrowLeft', 'ArrowLeft', 37)
    await key('ArrowLeft', 'ArrowLeft', 37, 8)
    await key('ArrowLeft', 'ArrowLeft', 37, 8)
    assert.equal(await selectedText(), '甲乙')
  }
  const titleMatches = expected => until(snapshot(seed.page) + `.then(s => JSON.stringify(s.blocks[${q(seed.first)}].properties.title) === ${q(q(expected))})`)
  const plain = [['前甲乙后']]
  const red = [['前'], ['甲乙', [['h', 'red']]], ['后']]
  const groupColors = (ids, color) => until(snapshot(seed.page) + `.then(s =>
    ${q(ids)}.every(id => s.blocks[id].format.block_color === ${color === undefined ? 'undefined' : q(color)}))`)

  await hit(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await selectMiddle()
  if (!await evaluate(stored)) {
    await shortcut('h', true)
    await titleMatches(plain)
  }
  await hit(buttonIn(bubble, 'Text & Highlight color'))
  await hit(find(bubble + ' [data-color-id=red]'))
  await titleMatches(red)
  assert.equal(await selectedText(), '甲乙')
  await shortcut('z')
  await titleMatches(plain)
  await until('!' + editor(seed.first) + '.querySelector("[data-ln-color]")')
  await selectMiddle()
  await shortcut('h', true)
  await titleMatches(red)
  assert.equal(await selectedText(), '甲乙')
  assert.equal(await evaluate('getSelection().direction'), 'backward')

  await escape()
  await caret(seed.second, false)
  await escape()
  await shortcut('/')
  const colorTrigger = 'document.querySelector("[data-submenu=color]")'
  await hit(colorTrigger)
  await hit(find('[data-color-id=blue_background]'))
  await groupColors([seed.second], 'blue_background')
  await until(stored + '.then(color => color === "blue_background")')

  await caret(seed.first, false)
  await escape()
  await key('ArrowDown', 'ArrowDown', 40, 8)
  await shortcut('h', true)
  await groupColors([seed.first, seed.second], 'blue_background')
  await titleMatches(red)
  await shortcut('z')
  await groupColors([seed.first], undefined)
  await groupColors([seed.second], 'blue_background')

  const anotherPage = await point(find('[data-sidebar-page-id="' + seed.another + '"]'))
  for (const type of ['mousePressed', 'mouseReleased']) {
    await command('Input.dispatchMouseEvent', { type, ...anotherPage, button: 'left', clickCount: 1, modifiers: mod })
  }
  await caret(seed.third, false)
  await shortcut('h', true)
  await until(snapshot(seed.another) + `.then(s => s.blocks[${q(seed.third)}].format.block_color === "blue_background")`)

  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await until('Boolean(' + editor(seed.third) + ')')
  await hit(find('[data-tab-page-id="' + seed.page + '"]'))
  await selectMiddle()
  await shortcut('h', true)
  await titleMatches([['前'], ['甲乙', [['h', 'blue_background']]], ['后']])

  await hit(buttonIn(bubble, 'Text & Highlight color'))
  await hit(find(bubble + ' [data-color-id=default]'))
  await titleMatches(plain)
  await caret(seed.second, false)
  await shortcut('h', true)
  await groupColors([seed.second], undefined)

  const quote = find('[data-block-id="' + seed.quote + '"] [role="blockquote"]')
  const rule = quote + '.querySelector("[data-quote-rule]")'
  const lineColor = `getComputedStyle(${rule}).backgroundColor`
  const blockText = `getComputedStyle(${editor(seed.quote)}).color`
  const marked = color => editor(seed.quote) + '.querySelector(' + q('[data-ln-color=' + color + ']') + ')'
  const markedText = `getComputedStyle(${editor(seed.quote)}.querySelector('[data-ln-color]')).color`
  const initial = await evaluate(blockText)
  async function blockColor(color, id = seed.quote) {
    await caret(id, true)
    await escape()
    await shortcut('/')
    await hit(colorTrigger)
    await hit(find('[data-color-id=' + color + ']'))
  }
  await blockColor('orange')
  await until(lineColor + ' === ' + blockText + ' && ' + blockText + ' !== ' + q(initial))
  assert.ok(await evaluate(rule + '.getBoundingClientRect().height >= 20'))
  await blockColor('orange_background')
  await until(lineColor + ' === ' + q(initial))
  await blockColor('default')
  await until(lineColor + ' === ' + q(initial))

  async function colorQuoteRange(length, color) {
    await caret(seed.quote, true)
    if (process.platform === 'darwin') await key('ArrowRight', 'ArrowRight', 39, mod)
    else await key('End', 'End', 35)
    for (let i = 0; i < length; i++) await key('ArrowLeft', 'ArrowLeft', 37, 8)
    assert.equal(await selectedText(), '写诗散文'.slice(-length))
    await hit(buttonIn(bubble, 'Text & Highlight color'))
    await hit(find(bubble + ' [data-color-id=' + color + ']'))
    await until('Boolean(' + marked(color) + ')')
  }
  await colorQuoteRange(2, 'blue')
  await until(lineColor + ' === ' + q(initial) + ' && ' + markedText + ' !== ' + q(initial))
  await colorQuoteRange(4, 'orange')
  await until(lineColor + ' === ' + markedText + ' && ' + markedText + ' !== ' + q(initial))
  await shortcut('z')
  await until(lineColor + ' === ' + q(initial))
  const panel = find('[data-block-id="' + seed.callout + '"] > [data-callout-panel]')
  const background = `getComputedStyle(${panel}).backgroundColor`
  const canvas = 'getComputedStyle(document.body).backgroundColor'
  const text = `getComputedStyle(${editor(seed.callout)}).color`
  await blockColor('blue', seed.callout)
  await until(`${background} === ${canvas} && getComputedStyle(${panel}).borderTopWidth === '1px' &&
    getComputedStyle(${panel}).borderTopColor !== 'rgba(0, 0, 0, 0)' && ${text} !== ${q(initial)}`)
  await until(`getComputedStyle(${editor(seed.child)}).color === ${text} &&
    ${panel}.getBoundingClientRect().bottom >= ${editor(seed.child)}.getBoundingClientRect().bottom`)
  await blockColor('orange_background', seed.callout)
  await until(`${background} !== ${canvas} && ${text} === ${q(initial)}`)
  await blockColor('default', seed.callout)
  await until(`${background} === ${canvas} && ${text} === ${q(initial)}`)
}
