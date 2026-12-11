const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')

module.exports = async function headingWritingInteractions({command, evaluate, until, point, click, key}) {
  const {page, blocks} = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = (await api.createPage({parentId: space.id, parentTable: 'space', title: '标题输入实测'})).id
    const blocks = []
    for (let i = 0; i < 25; i++) blocks.push((await api.createBlock({parentId: page, type: 'text'})).id)
    return {page, blocks}
  })()`)
  const element = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const sidebar = element('[data-sidebar-page-id="' + page + '"]')
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  const editor = id => element('[data-editor-page-id="' + page + '"] [data-block-id="' + id + '"] .ln-pm-editor')
  async function focus(id) {
    await until('Boolean(' + editor(id) + ')')
    await click(await point(editor(id)))
    await until('document.activeElement === ' + editor(id))
  }
  const insert = text => command('Input.insertText', {text})
  const compose = text => command('Input.imeSetComposition', {text, selectionStart: text.length, selectionEnd: text.length})
  async function printable(text, code, windowsVirtualKeyCode, modifiers = 0) {
    const event = {key: text, code, windowsVirtualKeyCode, modifiers}
    await command('Input.dispatchKeyEvent', {...event, type: 'keyDown', text})
    await command('Input.dispatchKeyEvent', {...event, type: 'keyUp'})
  }
  function persisted(id) {
    return `window.topia.getBlockSubtree(` + JSON.stringify(id) + `).then(({root}) =>
      [root.type, (root.properties.title || []).map(s => s[0]).join('').replace(/\\u00a0/g, ' ')])`
  }
  async function check(id, type, title) {
    const expected = JSON.stringify(JSON.stringify([type, title]))
    try {
      await until(persisted(id) + '.then(result => JSON.stringify(result) === ' + expected + ')')
    } catch (cause) {
      const actual = await evaluate(persisted(id))
      const live = await evaluate(`({ text: ${editor(id)}?.textContent, caret: getSelection()?.anchorOffset })`)
      throw new Error('Expected ' + JSON.stringify([type, title]) + ', stored ' + JSON.stringify(actual) +
        ', rendered ' + JSON.stringify(live), { cause })
    }
    await until(editor(id) + `.textContent.replace(/\\u00a0/g, ' ') === ` + JSON.stringify(title))
  }
  const undo = () => key('z', 'KeyZ', 90, process.platform === 'darwin' ? 4 : 2)
  const types = ['header', 'sub_header', 'sub_sub_header']
  for (const [i, type] of types.entries()) {
    const id = blocks[i]
    await focus(id)
    for (let n = 0; n <= i; n++) await printable('#', 'Digit3', 51, 8)
    // The third case allows the marker to reach SQLite before its delimiter.
    if (i === 2) await check(id, 'text', '###')
    await printable(' ', 'Space', 32)
    // No IPC or refresh barrier between the space and the next keystrokes.
    await printable('a', 'KeyA', 65)
    await printable('b', 'KeyB', 66)
    await check(id, type, 'ab')
    await until('document.activeElement === ' + editor(id) + ' && getSelection().anchorOffset === 2')
  }
  for (const [i, input, type, title] of [[3, '# 标题', 'header', '标题'], [4, '###　全角', 'sub_sub_header', '全角']]) {
    await focus(blocks[i])
    await insert(input)
    await check(blocks[i], type, title)
    await undo()
    await check(blocks[i], 'text', input)
  }

  await focus(blocks[9])
  await evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '### 粘贴的三级标题')
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles:true,cancelable:true,clipboardData:data}))
  })()`)
  await check(blocks[9], 'sub_sub_header', '粘贴的三级标题')
  await undo()
  await check(blocks[9], 'text', '### 粘贴的三级标题')

  const marker = blocks[8]
  await focus(marker)
  for (let n = 0; n < 3; n++) await printable('#', 'Digit3', 51, 8)
  await printable(' ', 'Space', 32)
  await check(marker, 'sub_sub_header', '')
  await undo()
  await check(marker, 'text', '### ')

  const ime = blocks[5]
  await focus(ime)
  await compose('###　候选')
  await until(editor(ime) + '.textContent.includes("候选")')
  await delay(400) // hold the candidate beyond the edit debounce
  assert.deepEqual(await evaluate(persisted(ime)), ['text', ''])
  await compose('###　中文')
  await insert('###　中文')
  await check(ime, 'sub_sub_header', '中文')
  await undo()
  await check(ime, 'text', '###　中文')

  const cancelled = blocks[6]
  await focus(cancelled)
  await compose('## 候选')
  await compose('')
  await insert('正文 # 仍是正文')
  await check(cancelled, 'text', '正文 # 仍是正文')
  await focus(blocks[7])
  await insert('##### 超出四级')
  await check(blocks[7], 'text', '##### 超出四级')
  // Type the delimiters separately, then continue writing at the same caret.
  for (const [i, delimiter, tag] of [[10,'**','strong'],[11,'~','s']]) {
    const id = blocks[i]
    await focus(id)
    await insert(delimiter)
    await insert('中文')
    for (const ch of delimiter) await insert(ch)
    await check(id,'text','中文')
    await until(editor(id) + '.querySelector(' + JSON.stringify(tag) + ')?.textContent === "中文"')
    await insert('继续')
    await check(id,'text','中文继续')
    await until(editor(id) + '.querySelector(' + JSON.stringify(tag) + ')?.textContent === "中文"')
    await undo()
    await check(id,'text','中文')
    await undo()
    await check(id,'text',delimiter + '中文' + delimiter)
    await key('z','KeyZ',90,(process.platform === 'darwin' ? 4 : 2) | 8)
    await check(id,'text','中文')
  }
  const composed = blocks[12]
  await focus(composed)
  await compose('~候选~')
  await until(editor(composed) + '.textContent === "~候选~"')
  await delay(350) // A visible candidate must not become a saved Markdown edit.
  assert.deepEqual(await evaluate(persisted(composed)), ['text',''])
  await insert('~确认~')
  await check(composed,'text','确认')
  await until(editor(composed) + '.querySelector("s")?.textContent === "确认"')
  const shortcuts = [['>', 'toggle'], ['"', 'quote'], ['+', 'bulleted_list'],
    ['a.', 'numbered_list'], ['i.', 'numbered_list'], ['[]', 'to_do'], ['[ ]', 'to_do']]
  for (const [i, [marker, type]] of shortcuts.entries()) {
    const id = blocks[13 + i]
    await focus(id)
    await insert(marker)
    await printable(' ', 'Space', 32)
    await insert('接着写')
    await check(id, type, '接着写')
    await until('document.activeElement === ' + editor(id))
    await undo()
    await check(id, type, '')
    await undo()
    await check(id, 'text', marker + ' ')
  }
  // Insert a prefix before an existing rich suffix, preserving its decorations and caret.
  const suffix = blocks[20]
  await evaluate('window.topia.updateBlockProperties(' + JSON.stringify(suffix) + ', {title:[["链接",[["a","https://example.org"]]]]})')
  await until(editor(suffix) + '?.querySelector("a")?.textContent === "链接"')
  await focus(suffix)
  await key('Home','Home',36)
  await insert('> ')
  await check(suffix,'toggle','链接')
  await insert('保留')
  await check(suffix,'toggle','保留链接')
  await until(editor(suffix) + '.querySelector("a")?.textContent === "链接"')

  const headingTypes = [...types, 'heading_4']
  const toggleHeadings = ['toggle_header_1', 'toggle_header_2', 'toggle_header_3', 'toggle_header_4']
  const createBlock = async (type, title = []) => evaluate(
    `window.topia.createBlock({parentId:${JSON.stringify(page)}, type:${JSON.stringify(type)},
      properties:{title:${JSON.stringify(title)}}}).then(block => block.id)`
  )
  const pageTree = `window.topia.getBlockSubtree(${JSON.stringify(page)})`
  const headingRow = id => element('[data-block-id="' + id + '"]')
  const nextSibling = id => `${pageTree}.then(({root}) => root.content[root.content.indexOf(${JSON.stringify(id)}) + 1])`
  for (const [index, type] of headingTypes.entries()) {
    const id = await createBlock(type, [['⚡'], ['充电菜单', [['b']]]])
    await focus(id)
    await evaluate(`getSelection().collapse(${editor(id)}.firstChild, 1)`)
    await key('Enter', 'Enter', 13)
    await until(nextSibling(id) + '.then(Boolean)')
    const continuation = await evaluate(nextSibling(id))
    await check(id, type, '⚡')
    await check(continuation, type, '充电菜单')
    assert.equal(await evaluate(headingRow(continuation) + '.dataset.outlineHeading'), String(index + 1))
    await until(`document.activeElement === ${editor(continuation)} && ${editor(continuation)}.querySelector('strong')?.textContent === '充电菜单'`)
    await undo()
    await check(id, type, '⚡充电菜单')
    await until(`!${headingRow(continuation)}`)
  }
  const fourth = await createBlock('text')
  await focus(fourth)
  for (let n = 0; n < 4; n++) await printable('#', 'Digit3', 51, 8)
  await printable(' ', 'Space', 32)
  await insert('第四级')
  await check(fourth, 'heading_4', '第四级')

  for (const [i, type] of toggleHeadings.entries()) {
    const id = await createBlock(headingTypes[i], [['你好', [['b']]]])
    await focus(id)
    await key('Home', 'Home', 36)
    await insert('> ')
    await check(id, type, '你好')
    await insert('标题')
    await check(id, type, '标题你好')
    await until(editor(id) + '?.querySelector("strong")?.textContent.endsWith("你好")')
    await undo()
    await check(id, type, '你好')
    await undo()
    await check(id, headingTypes[i], '> 你好')
  }

  for (const [i, type] of toggleHeadings.entries()) {
    const id = await createBlock('text')
    await focus(id)
    await insert('>')
    await printable(' ', 'Space', 32)
    // No refresh barrier between the first shortcut and the heading shortcut.
    await insert('#'.repeat(i + 1) + ' 中文折叠')
    await check(id, type, '中文折叠')
    const row = element('[data-block-id="' + id + '"]')
    const collapse = row + '.querySelector("[aria-expanded=true]")'
    const expand = row + '.querySelector("[aria-expanded=false]")'
    await until('Boolean(' + collapse + ')')
    await click(await point(collapse))
    await until('Boolean(' + expand + ')')
    await click(await point(expand))
    await until('Boolean(' + collapse + ')')
  }

  const saved = await createBlock('sub_header', [['> 旧标题']])
  const convert = element('[data-block-id="' + saved + '"] [aria-label="转换并收起折叠块"]')
  await until('Boolean(' + convert + ')')
  await click(await point(convert))
  await check(saved, 'toggle_header_2', '旧标题')

  const candidate = blocks[21]
  await focus(candidate)
  await compose('a. 临时')
  await delay(350)
  assert.deepEqual(await evaluate(persisted(candidate)), ['text',''])
  await insert('a. 确认')
  await check(candidate,'numbered_list','确认')
  await undo()
  await check(candidate,'text','a. 确认')

  const plain = blocks[22]
  await focus(plain)
  await insert('正文 > 仅是文字')
  await check(plain,'text','正文 > 仅是文字')
  const divider = blocks[23]
  const beforeDivider = element('[data-block-id="' + divider + '"]') + '.previousElementSibling'
  await focus(divider)
  await insert('---')
  await insert('分割线后')
  await until('Boolean(' + beforeDivider + '?.querySelector("hr"))')
  await until('document.activeElement === ' + editor(divider))
  await check(divider,'text','分割线后')
  await undo()
  await check(divider,'text','')
  await undo()
  await check(divider,'text','---')
  await until('!' + beforeDivider + '?.querySelector("hr")')

  const code = blocks[24]
  const field = element('[data-block-id="' + code + '"] textarea')
  await focus(code)
  await insert('```')
  await until(field + ' && document.activeElement === ' + field)
  await insert('代码输入')
  await until(persisted(code) + '.then(([type,title]) => type==="code" && title==="代码输入")')

  const pasteMarkdown = text => evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/plain', ${JSON.stringify(text)})
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles:true,cancelable:true,clipboardData:data}))
  })()`)
  const inlinePaste = await createBlock('text')
  await focus(inlinePaste)
  await pasteMarkdown('**粗体** 和 _斜体_ 放在同一行')
  await check(inlinePaste, 'text', '粗体 和 斜体 放在同一行')
  await until(`${editor(inlinePaste)}.querySelector('strong')?.textContent === '粗体' &&
    ${editor(inlinePaste)}.querySelector('em')?.textContent === '斜体'`)

  const typedBold = await createBlock('text')
  await focus(typedBold)
  await printable('*', 'Digit8', 56, 8)
  await printable('*', 'Digit8', 56, 8)
  await compose('大注')
  await insert('大注')
  await printable('*', 'Digit8', 56, 8)
  await printable('*', 'Digit8', 56, 8)
  await key('Enter', 'Enter', 13)
  await check(typedBold, 'text', '大注')
  await until(`${editor(typedBold)}.querySelector('strong')?.textContent === '大注'`)

  const filledPair = await createBlock('text')
  await focus(filledPair)
  await insert('****')
  await key('ArrowLeft', 'ArrowLeft', 37)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await printable('1', 'Digit1', 49)
  await key('Enter', 'Enter', 13)
  await check(filledPair, 'text', '1')
  await until(`window.topia.getBlockSubtree(${JSON.stringify(filledPair)}).then(({root}) =>
    root.properties.title[0][1]?.some(([mark]) => mark === 'b'))`)
  await until(`${editor(filledPair)}.querySelector('strong')?.textContent === '1'`)

  const htmlBold = await createBlock('text')
  await focus(htmlBold)
  await evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/html', '<p>**大注**</p>')
    data.setData('text/plain', '**大注**')
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles:true,cancelable:true,clipboardData:data}))
  })()`)
  await check(htmlBold, 'text', '大注')
  await until(`${editor(htmlBold)}.querySelector('strong')?.textContent === '大注'`)

  const multiLinePaste = await createBlock('text')
  await focus(multiLinePaste)
  await pasteMarkdown('# **粗体标题**\n- ~~完成~~ 和 \`代码\`')
  const pageBody = `window.topia.getBlockSubtree(${JSON.stringify(page)})`
  await until(`${pageBody}.then(({root, blocks}) => {
    const paragraphs = root.content.map(id => blocks[id])
    return paragraphs.some(block => block.type === 'header' && block.properties.title[0][0] === '粗体标题' &&
      block.properties.title[0][1]?.some(([mark]) => mark === 'b')) &&
      paragraphs.some(block => block.type === 'bulleted_list' && block.properties.title[0][0] === '完成' &&
      block.properties.title[0][1]?.some(([mark]) => mark === 's') &&
      block.properties.title.some(([text, marks]) => text === '代码' && marks?.some(([mark]) => mark === 'c')))
  })`)
}
