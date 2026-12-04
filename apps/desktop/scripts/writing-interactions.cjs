const assert = require('node:assert/strict')

module.exports = async function ({ command, evaluate, until, point, click, drag, key }) {
  const id = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    return (await api.createPage({ parentId: space.id, parentTable: 'space', title: '中文正文实测' })).id
  })()`)
  const find = s => 'document.querySelector(' + JSON.stringify(s) + ')'
  const sidebar = find('[data-sidebar-page-id="' + id + '"]')
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  const editor = '[data-editor-page-id="' + id + '"]'
  const tail = find(editor + ' [class*="min-h-[180px]"]')
  await until('Boolean(' + tail + ')')
  await click(await point(tail))
  const rows = 'document.querySelectorAll(' + JSON.stringify(editor + ' .ln-pm-editor') + ')'
  const row = i => rows + '[' + i + ']'
  const lines = ['清晨记下想法','午后核对记录','傍晚整理笔记']
  const body = 'window.topia.getBlockSubtree(' + JSON.stringify(id) +
    ').then(s => s.root.content.map(id => (s.blocks[id].properties.title || []).map(seg => seg[0]).join("")))'
  async function check(expected) {
    try {
      await until(body + '.then(v => JSON.stringify(v) === ' + JSON.stringify(JSON.stringify(expected)) + ')')
    } catch (error) {
      error.actualParagraphs = await evaluate(body)
      error.recentEdits = await evaluate('window.topia.getRecentTransactions(4).then(rows => rows.map(r => r.label))')
      throw error
    }
  }
  for (const [i, text] of lines.entries()) {
    if (i) await key('Enter', 'Enter', 13)
    await until('document.activeElement === ' + row(i))
    await command('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    await command('Input.insertText', { text })
  }
  await check(lines)
  const mod = process.platform === 'darwin' ? 4 : 2
  await command('Input.insertText', { text: '。' })
  await key('Enter', 'Enter', 13)
  await until('document.activeElement === ' + row(3))
  await key('z', 'KeyZ', 90, mod)
  await check([lines[0], lines[1], lines[2] + '。'])
  await key('z', 'KeyZ', 90, mod)
  await check(lines)
  async function pos(i, offset) {
    return evaluate(`(() => {
      const r = document.createRange()
      r.setStart(${row(i)}.firstChild, ${offset})
      r.collapse(true)
      const box = r.getBoundingClientRect()
      return { x: box.left + 0.1, y: box.top + box.height / 2 }
    })()`)
  }
  await until(rows + '.length === 3 && ' + row(2) + '.textContent === ' + JSON.stringify(lines[2]))
  async function select(reverse) {
    await evaluate(row(1) + '.scrollIntoView({ block: "center", behavior: "instant" })')
    await point(row(1))
    const start = await pos(0, 2), end = await pos(2, 2)
    await drag(reverse ? end : start, reverse ? start : end)
  }
  const bridge = find(editor + ' textarea[aria-label="跨段文字选区"]')
  for (const [reverse, arrow, code, i] of [[false,'ArrowLeft',37,0],[true,'ArrowRight',39,2]]) {
    await select(reverse)
    await until('document.activeElement === ' + bridge)
    await key(arrow, arrow, code)
    await until('document.activeElement === ' + row(i) + ' && getSelection().isCollapsed && getSelection().anchorOffset === 2')
  }
  await select(true)
  const copied = await evaluate(`(() => {
    const data = new DataTransfer()
    document.activeElement.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
    return data.getData('text/plain')
  })()`)
  assert.equal(copied, '记下想法\n午后核对记录\n傍晚')
  const paste = text => evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/plain', ${JSON.stringify(text)})
    return document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles:true,cancelable:true,clipboardData:data}))
  })()`)
  await click(await pos(1, 2))
  await paste(copied)
  await check([lines[0], '午后记下想法', '午后核对记录', '傍晚核对记录', lines[2]])
  await key('z', 'KeyZ', 90, mod)
  await check(lines)
  await select(false)
  await paste('合并甲\n\n合并乙')
  await check(['清晨合并甲', '', '合并乙整理笔记'])
  await key('z', 'KeyZ', 90, mod)
  await check(lines)
  await until('JSON.stringify([...'+ rows + '].map(el => el.textContent)) === ' + JSON.stringify(JSON.stringify(lines)))

  await click(await pos(1, lines[1].length))
  async function typeArrow() {
    await command('Input.insertText', { text: '-' })
    for (const type of ['keyDown', 'keyUp']) {
      await command('Input.dispatchKeyEvent', {
        type, key: '>', code: 'Period', windowsVirtualKeyCode: 190, modifiers: 8,
        ...(type === 'keyDown' ? { text: '>' } : {})
      })
    }
  }
  await typeArrow()
  await check([lines[0], lines[1] + '→', lines[2]])
  await key('z', 'KeyZ', 90, mod)
  await check([lines[0], lines[1] + '->', lines[2]])
  await key('z', 'KeyZ', 90, mod | 8)
  await check([lines[0], lines[1] + '→', lines[2]])
  for (const type of ['keyDown', 'keyUp']) {
    await command('Input.dispatchKeyEvent', {
      type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32,
      ...(type === 'keyDown' ? { text: ' ' } : {})
    })
  }
  await check([lines[0], lines[1] + '→ ', lines[2]])
  await command('Input.insertText', { text: '继续写' })
  await check([lines[0], lines[1] + '→ 继续写', lines[2]])
  await click(await pos(2, lines[2].length))
  await key('Enter', 'Enter', 13)
  await until('document.activeElement === ' + row(3))
  await typeArrow()
  const firstThree = [lines[0], lines[1] + '→ 继续写', lines[2]]
  await check([...firstThree, '→'])
  await command('Input.insertText', { text: '下一步' })
  await check([...firstThree, '→下一步'])
}
