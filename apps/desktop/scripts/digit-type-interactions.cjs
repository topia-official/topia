const assert = require('node:assert/strict')

module.exports = async function digitTypeInteractions({command, evaluate, until, point, click, key, delay}) {
  const q = JSON.stringify
  const title = [['正文'], ['加粗文字', [['b']]], ['结尾']]
  const pageTitle = '数字快捷键测试'
  const mod = process.platform === 'darwin' ? 4 : 2
  const digit = n => key(String(n), 'Digit' + n, 48 + n, mod | (process.platform === 'darwin' ? 1 : 8))
  const types = ['text', 'header', 'sub_header', 'sub_sub_header', 'to_do',
    'bulleted_list', 'numbered_list', 'toggle', 'code', 'page']
  const originals = ['text', 'header', 'quote', 'code', 'text']
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = (await api.createPage({parentId:space.id, parentTable:'space', title:${q(pageTitle)}})).id
    const samples = []
    for (let n = 0; n < 10; n++) {
      const type = [0,8].includes(n) ? 'header' : 'text'
      const {id} = await api.createBlock({parentId:page, type, properties:{title:${q(title)}}})
      const child = await api.createBlock({parentId:id, type:'text', title:'子块'})
      samples.push({id, child:child.id, type})
    }
    const ime = (await api.createBlock({parentId:page, type:'text', properties:{title:${q(title)}}})).id
    const group = []
    for (const type of ${q(originals)}) {
      group.push((await api.createBlock({parentId:page, type, properties:{title:${q(title)}}})).id)
    }
    const db = await api.createDatabase({parentId:page, parentTable:'block', inline:true, name:'表格',
      schema:{title:{id:'title',name:'名称',type:'title'}, done:{id:'done',name:'完成',type:'checkbox'}}})
    const record = await api.createDatabaseRow(db.collection.id, {}, '原始记录')
    return {page, samples, ime, group, record:record.id}
  })()`)
  const el = selector => `document.querySelector(${q(selector)})`
  const row = id => `[data-editor-page-id="${fixture.page}"] [data-block-id="${id}"]`
  const editor = id => el(row(id) + ' .ln-pm-editor')
  const read = id => `window.topia.getBlockSubtree(${q(id)})`
  const tabs = 'Array.from(document.querySelectorAll("header [role=tab]"))'
  const count = await evaluate(tabs + '.length')
  await key('t', 'KeyT', 84, mod)
  await until('document.activeElement.matches("dialog[open] input")')
  await command('Input.insertText', {text: pageTitle})
  await until(el('dialog[open] [role=option]') + '?.textContent.includes(' + q(pageTitle) + ')')
  await key('Enter', 'Enter', 13)
  await until(tabs + '.length === ' + (count + 1))
  const tab = tabs + '.find(t => t.textContent.includes(' + q(pageTitle) + '))'
  const active = tab + '?.getAttribute("aria-selected") === "true"'
  await until(active)
  const failures = []
  async function run(name, test) {
    try {
      // Recover the intended tab so one navigation regression cannot mask later cases.
      if (!await evaluate(active)) await click(await point(tab))
      await test()
      assert.ok(await evaluate(active), 'shortcut switched tabs')
      console.log('PASS: ' + name)
    } catch (err) {
      failures.push(name + ': ' + err.message)
      console.error('FAIL: ' + failures.at(-1))
    }
  }
  async function place(id, range = false) {
    const field = editor(id)
    await until(`Boolean(${field}?.querySelector('strong'))`)
    await point(field) // Scroll the target into view before measuring its glyphs.
    const caretPoint = await evaluate(`(() => {
      const caret = document.createRange()
      caret.setStart(${field}.querySelector('strong').firstChild, 1)
      caret.collapse(true)
      const r = caret.getBoundingClientRect()
      return {x:r.left, y:r.top + r.height / 2}
    })()`)
    await click(caretPoint)
    if (range) {
      for (let i = 0; i < 4; i++) await key('ArrowRight', 'ArrowRight', 39, 8)
    }
    await selection(id, range)
  }
  async function selection(id, range) {
    await until(`(() => {
      const field = ${editor(id)}, s = getSelection()
      if (!field || field !== document.activeElement || !field.contains(s.anchorNode) || !field.contains(s.focusNode)) return false
      const prefix = document.createRange()
      prefix.selectNodeContents(field)
      prefix.setEnd(s.anchorNode, s.anchorOffset)
      return prefix.toString().length === 3 && s.toString() === ${q(range ? '粗文字结' : '')}
    })()`)
  }
  async function persisted(sample, type) {
    await until(`${read(sample.id)}.then(s => s.root.type === ${q(type)})`)
    const {root, blocks} = await evaluate(read(sample.id))
    assert.deepEqual(root.properties.title, title)
    assert.equal(root.parent_id, fixture.page)
    assert.deepEqual(root.content, [sample.child])
    assert.equal(blocks[sample.child].parent_id, root.id)
    assert.deepEqual(blocks[sample.child].properties.title, [['子块']])
  }
  const history = () => evaluate('window.topia.getRecentTransactions(1).then(r => r[0].id)')
  async function excluded(field) {
    await until(`document.activeElement === ${field}`)
    const before = await history()
    await digit(1)
    await delay(350) // Allow a queued conversion or debounced write to reach SQLite.
    assert.ok(await evaluate(active), 'shortcut switched tabs')
    assert.equal(await history(), before, 'shortcut committed a workspace transaction')
    assert.ok(await evaluate(`document.activeElement === ${field}`), 'shortcut moved focus')
  }
  const sample = fixture.samples[1]
  const cell = el(`[role=gridcell][data-row-id="${fixture.record}"][data-property-id=title]`)
  async function focusCell(target) {
    await until(`Boolean(${target})`)
    await evaluate(`${target}.scrollIntoView({block:'center'}); ${target}.focus()`)
  }
  await run('grid cell', async () => {
    const checkboxCell = el(`[role=gridcell][data-row-id="${fixture.record}"][data-property-id=done]`)
    await focusCell(checkboxCell)
    await excluded(checkboxCell)
  })
  await run('database cell editor', async () => {
    await focusCell(cell)
    await key('Enter', 'Enter', 13)
    const field = cell + '.querySelector("textarea[data-cell-editor]")'
    await excluded(field)
    assert.equal(await evaluate(field + '.value'), '原始记录')
    await key('Escape', 'Escape', 27)
  })
  await run('locked editor', async () => {
    const lock = value => evaluate(`window.topia.updateBlockFormat(${q(fixture.page)}, {page_locked:${value}})`)
    await lock(true)
    try {
      await until(editor(sample.id) + '?.contentEditable === "false"')
      await evaluate(editor(sample.id) + '.focus()')
      await excluded(editor(sample.id))
    } finally {
      await lock(false)
    }
  })
  await run('IME candidate', async () => {
    const compose = text => command('Input.imeSetComposition', {text, selectionStart:text.length, selectionEnd:text.length})
    await place(fixture.ime)
    await compose('候选')
    try {
      await until(editor(fixture.ime) + '.textContent.includes("候选")')
      await delay(350) // Hold the candidate beyond the normal persistence debounce.
      const interim = (await evaluate(read(fixture.ime))).root.properties.title
      const field = editor(fixture.ime)
      await evaluate(`window.addEventListener('keydown', e => {
        ${field}.dataset.shortcutComposing = String(e.isComposing)
      }, {capture:true, once:true})`)
      await digit(1)
      assert.equal(await evaluate(field + '.dataset.shortcutComposing'), 'true')
      await delay(350)
      // Chromium can finish composition on a modified key. Check the conversion itself.
      assert.equal((await evaluate(read(fixture.ime))).root.type, 'text')
      assert.ok(await evaluate(`document.activeElement === ${field}`))
      assert.deepEqual(interim, title, 'uncommitted IME candidate reached SQLite')
    } finally {
      await compose('')
    }
  })
  for (const [n, type] of types.entries()) {
    const block = fixture.samples[n]
    await run('Digit' + n + ' → ' + type, async () => {
      const range = n < 8 && n % 2 === 1
      await place(block.id, range)
      await digit(n)
      assert.ok(await evaluate(active), 'shortcut switched tabs')
      await persisted(block, type)
      if (n === 9) {
        await key('z', 'KeyZ', 90, mod)
        await persisted(block, block.type)
      } else if (n === 8) {
        const field = el(row(block.id) + ' [data-code-editor]')
        await until(`${field} && document.activeElement === ${field} && ${field}.selectionStart === 3 && ${field}.selectionEnd === 3`)
        await digit(1)
        await persisted(block, 'header')
        await selection(block.id, false)
      } else {
        await selection(block.id, range)
      }
    })
  }
  const states = `${read(fixture.page)}.then(({blocks}) => ${q(fixture.group)}.map(id => blocks[id].type))`
  const expectTypes = expected => until(`${states}.then(actual => JSON.stringify(actual) === ${q(q(expected))})`)
  for (const index of [3, 0]) {
    await run('Esc, Shift+Down and group undo from ' + originals[index], async () => {
      const first = fixture.group[index]
      if (originals[index] === 'code') {
        const field = el(row(first) + ' [data-code-editor]')
        await click(await point(field))
        await until(`document.activeElement === ${field}`)
      } else {
        await place(first)
      }
      await key('Escape', 'Escape', 27)
      await until('document.activeElement === ' + el(`[data-block-editor][data-editor-page-id="${fixture.page}"]`))
      await key('ArrowDown', 'ArrowDown', 40, 8)
      await digit(5)
      const converted = originals.slice()
      converted.fill('bulleted_list', index, index + 2)
      await expectTypes(converted)
      await key('z', 'KeyZ', 90, mod)
      await expectTypes(originals)
    })
  }
  assert.equal(failures.length, 0, failures.join('\n'))
}
