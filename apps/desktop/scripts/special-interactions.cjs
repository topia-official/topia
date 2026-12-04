const assert = require('node:assert/strict')
const { clipboard } = require('electron')

// The main-process copy IPC calls clipboard.writeText synchronously. Capture that
// boundary in this Electron process; paste uses the same renderer clipboard event.
module.exports = async function specialInteractions(harness) {
  const testClipboard = { text: undefined }
  const original = Object.getOwnPropertyDescriptor(clipboard, 'writeText')
  Object.defineProperty(clipboard, 'writeText', {
    configurable: original?.configurable ?? true,
    value: text => { testClipboard.text = text }
  })
  try {
    await runSpecialInteractions(harness, testClipboard)
  } finally {
    if (original) Object.defineProperty(clipboard, 'writeText', original)
    else delete clipboard.writeText
  }
}

async function runSpecialInteractions({ command, evaluate, until, point, move, click, key, escape, delay }, testClipboard) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0].id
    const page = title => api.createPage({ parentId: space, parentTable: 'space', title })
    const block = (parentId, type, title) => api.createBlock({ parentId, type, title })
    const origin = await page('Special blocks')
    const empty = await page('Empty mirror destination')
    const third = await page('Another mirror')
    const anchor = await block(third.id, 'text', 'Paste after me')
    const synced = await block(origin.id, 'synced_block', '')
    const child = await block(synced.id, 'text', 'Mirror body')
    const heading = await block(origin.id, 'header', 'Ordinary H1')
    const toggle = await block(origin.id, 'toggle_header_1', 'Toggle H1')
    const nested = await block(toggle.id, 'text', 'Toggle child')
    const equation = await block(origin.id, 'equation', 'x+y')
    const inline = await block(origin.id, 'numbered_list', '面积 $m^2$。')
    const terminal = await block(origin.id, 'text', '面积 $m^2$')
    const typed = await block(origin.id, 'text', '')
    const pasted = await block(origin.id, 'text', '')
    const display = await block(origin.id, 'text', '')
    const displayPaste = await block(origin.id, 'text', '')
    const code = await api.createBlock({ parentId: origin.id, type: 'text', properties: { title: [['$m^2$', [['c']]]] } })
    return Object.fromEntries(Object.entries({ origin, empty, third, anchor, synced, child, heading, toggle, nested,
      equation, inline, terminal, typed, pasted, display, displayPaste, code }).map(([k,v]) => [k,v.id]))
  })()`)
  const q = selector => `document.querySelector(${JSON.stringify(selector)})`
  const row = (id, suffix = '') => q(`[data-block-id="${id}"]${suffix}`)
  const title = id => q(`[data-page-header="${id}"] textarea[aria-label="Page title"]`)
  const tree = id => `window.topia.getBlockSubtree("${id}")`
  const mod = process.platform === 'darwin' ? 4 : 2
  async function openPage(id) {
    const item = q(`[data-sidebar-page-id="${id}"]`)
    await until(`Boolean(${item})`)
    await click(await point(item))
    await until(`Boolean(${title(id)})`)
  }
  const syncButton = '[...document.querySelectorAll("button")].find(b => b.innerText.trim().startsWith("Copy and sync"))'
  async function copyReference(id) {
    testClipboard.text = undefined
    const handle = row(id, ' > div > button[draggable]')
    await move(await point(handle))
    await click(await point(handle))
    await until(`Boolean(${syncButton})`)
    await click(await point(syncButton))
    await until('document.body.innerText.includes("已复制同步块引用")')
    const deadline = Date.now() + 8000
    while (testClipboard.text === undefined && Date.now() < deadline) await delay(25)
    assert.equal(typeof testClipboard.text, 'string', 'Copy and sync did not write the test clipboard')
    return testClipboard.text
  }

  async function pasteText(text) {
    const consumed = await evaluate(`(() => {
      const data = new DataTransfer()
      data.setData('text/plain', ${JSON.stringify(text)})
      return !document.activeElement.dispatchEvent(new ClipboardEvent('paste', {
        bubbles: true, cancelable: true, clipboardData: data
      }))
    })()`)
    assert.ok(consumed, 'The focused paste target did not consume the synced reference')
  }

  await openPage(seed.origin)
  await until(`Boolean(${row(seed.synced)})`)
  const link = await copyReference(seed.synced)
  assert.ok(link.startsWith('topia-sync://v1/') && link.endsWith(seed.synced))
  assert.equal(await evaluate(`${tree(seed.origin)}.then(s => Object.values(s.blocks).filter(b => b.type === 'synced_reference').length)`), 0)

  // Deliver the captured reference to the focused title on a page with no body rows.
  await openPage(seed.empty)
  await click(await point(title(seed.empty)))
  assert.equal(await evaluate(`${tree(seed.empty)}.then(s => s.root.content.length)`), 0)
  await pasteText(testClipboard.text)
  const mirrorOf = `b => b?.type === 'synced_reference' && b.format.synced_source_id === "${seed.synced}"`
  await until(`${tree(seed.empty)}.then(s => s.root.content.length === 1 && s.root.content.map(id => s.blocks[id]).some(${mirrorOf}))`)
  const mirror = await evaluate(`${tree(seed.empty)}.then(s => s.root.content[0])`)
  const body = row(seed.child, ' .ln-pm-editor')
  await until(`${body}?.textContent === 'Mirror body'`)

  // Mutate the original through the real service with the mirror page still visible.
  await evaluate(`window.topia.updateBlockProperties("${seed.child}", { title: [['Updated at origin']] })`)
  await until(`${body}?.textContent === 'Updated at origin' && Boolean(${title(seed.empty)})`)

  // Re-copy the mirror. A page with content keeps its anchor followed by the live reference.
  assert.equal(await copyReference(mirror), link)
  await openPage(seed.third)
  await click(await point(row(seed.anchor, ' .ln-pm-editor')))
  await pasteText(testClipboard.text)
  await until(`${tree(seed.third)}.then(s => s.root.content.length === 2 &&
    s.root.content[0] === "${seed.anchor}" && [s.blocks[s.root.content[1]]].some(${mirrorOf}))`)
  await until(`Boolean(${body})`)
  await click(await point(body))
  await command('Input.insertText', { text: 'LIVE' })
  await until(`${tree(seed.origin)}.then(s => s.blocks["${seed.child}"].properties.title.map(x => x[0]).join('').includes('LIVE'))`)
  for (const page of [seed.empty, seed.origin]) {
    await openPage(page)
    await until(`${body}?.textContent.includes('LIVE')`)
  }
  // Preserve a valid local source ID and change only the workspace identity.
  const foreign = link.replace(/\/([a-f0-9]{64})\//, (_, digest) => '/' + (digest[0] === '0' ? '1' : '0') + digest.slice(1) + '/')
  assert.notEqual(foreign, link)
  await click(await point(title(seed.origin)))
  await pasteText(foreign)
  await until('document.body.innerText.includes("仅在原工作区有效")')
  assert.equal(await evaluate(`${tree(seed.origin)}.then(s => s.root.content.some(id => s.blocks[id].type === 'synced_reference'))`), false)

  const metrics = id => evaluate(`(() => {
    const css = getComputedStyle(${row(id, ' .ln-pm-editor')})
    return [css.fontSize, css.fontWeight, css.lineHeight, css.letterSpacing]
  })()`)
  assert.deepEqual(await metrics(seed.toggle), await metrics(seed.heading))
  const triangle = row(seed.toggle, ' button[aria-expanded]')
  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  try {
    await until(`getComputedStyle(${triangle}.querySelector('svg')).transitionProperty === 'none'`)
    await click(await point(triangle))
    await until(`${triangle}.getAttribute('aria-expanded') === 'false' && !${row(seed.nested)}`)
    await click(await point(triangle))
    await until(`${triangle}.getAttribute('aria-expanded') === 'true' && Boolean(${row(seed.nested)})`)
  } finally {
    await command('Emulation.setEmulatedMedia', { features: [] })
  }

  const preview = row(seed.equation, ' button[aria-label="Edit equation"]')
  const input = row(seed.equation, ' textarea')
  const saved = `${tree(seed.equation)}.then(s => s.root.properties.title.map(x => x[0]).join(''))`
  async function checkEquation(step, condition) {
    try {
      await until(condition)
    } catch (cause) {
      const actual = await evaluate(`(async () => {
        const field = ${input}
        const active = document.activeElement
        return {
          value: field?.value ?? null,
          selection: field ? [field.selectionStart, field.selectionEnd] : null,
          activeTag: active?.tagName,
          activeLabel: active?.getAttribute('aria-label'),
          focused: Boolean(field && active === field),
          saved: await ${saved}
        }
      })()`)
      throw new Error(`Equation ${step}: ${JSON.stringify(actual)}; expected ${condition}`, { cause })
    }
  }

  const focusedInput = `Boolean(${input}) && document.activeElement === ${input}`
  const draftIs = text => `${focusedInput} && ${input}.value === ${JSON.stringify(text)}`

  await click(await point(preview))
  await checkEquation('open', focusedInput)
  await command('Input.insertText', { text: 'discard me' })
  await checkEquation('edit before Escape', `${focusedInput} && ${input}.value.includes('discard me')`)
  await escape()
  await checkEquation('cancel', `document.activeElement === ${preview} && !${input}`)
  assert.equal(await evaluate(saved), 'x+y')

  await click(await point(preview))
  await checkEquation('reopen', draftIs('x+y'))
  // Select the mounted textarea's contents, independently of the OS menu accelerator.
  await evaluate(`${input}.select()`)
  await checkEquation('select original', `${focusedInput} && ${input}.selectionStart === 0 &&
    ${input}.selectionEnd === ${input}.value.length`)
  await command('Input.insertText', { text: 'a' })
  await checkEquation('replace selection', draftIs('a'))

  // Chromium receives the Return key and its text payload, exactly once.
  // Bare keyDown/keyUp can run JS handlers without editing a native textarea.
  const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
  await command('Input.dispatchKeyEvent', { ...enter, type: 'keyDown', text: '\r', unmodifiedText: '\r' })
  await command('Input.dispatchKeyEvent', { ...enter, type: 'keyUp' })
  await checkEquation('insert newline', draftIs('a\n'))
  await command('Input.insertText', { text: 'b' })
  await checkEquation('type second line', draftIs('a\nb'))
  await key('Enter', 'Enter', 13, mod)
  await checkEquation('commit multiline value', `${saved}.then(v => v === ${JSON.stringify('a\nb')})`)

  const math = id => row(id, ' .ln-inline-equation .katex')
  await until(`Boolean(${math(seed.inline)}?.querySelector('msup'))`)
  const terminalField = row(seed.terminal, ' .ln-pm-editor')
  await until(`Boolean(${math(seed.terminal)})`)
  assert.equal(await evaluate(`Boolean(${terminalField}.querySelector('.ProseMirror-trailingBreak'))`), false,
    'A terminal inline formula must leave its caret on the same line')
  await point(math(seed.terminal))
  const afterEquation = await evaluate(`(() => {
    const box = ${math(seed.terminal)}.getBoundingClientRect()
    return { x: box.right + 18, y: box.y + box.height / 2 }
  })()`)
  await click(afterEquation)
  const caret = await evaluate(`(() => {
    const selection = getSelection()
    const math = ${math(seed.terminal)}.getBoundingClientRect()
    const range = selection.getRangeAt(0).getBoundingClientRect()
    return { height: range.height, x: range.x - math.right, sameLine: range.top < math.bottom && range.bottom > math.top }
  })()`)
  assert.ok(caret.height > 8 && Math.abs(caret.x) < 2 && caret.sameLine, 'A visible caret should sit at the right edge of the formula')
  await command('Input.insertText', { text: '可继续输入' })
  await until(`${tree(seed.terminal)}.then(s => s.root.properties.title.map(x => x[0]).join('') === '面积 $m^2$可继续输入')`)
  assert.ok(await evaluate(`(() => {
    const field = ${terminalField}, preview = ${math(seed.terminal)}
    const text = [...field.childNodes].find(node => node.nodeType === 3 && node.textContent.includes('可继续输入'))
    if (!preview || !text) return false
    const range = document.createRange()
    range.setStart(text, text.textContent.indexOf('可'))
    range.setEnd(text, text.textContent.indexOf('可') + 1)
    const glyph = range.getBoundingClientRect(), mathBox = preview.getBoundingClientRect()
    return glyph.left >= mathBox.right - 1 && glyph.top < mathBox.bottom && glyph.bottom > mathBox.top
  })()`), 'Text entered after a terminal equation should stay on the same visual line')
  assert.equal(await evaluate(`Boolean(${math(seed.code)})`), false)
  await click(await point(row(seed.typed, ' .ln-pm-editor')))
  for (const text of ['单位 ', '$', 'm^2', '$']) await command('Input.insertText', { text })
  await until(`Boolean(${math(seed.typed)})`)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await until(`!${math(seed.typed)}`)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(`Boolean(${math(seed.typed)})`)
  await command('Input.insertText', { text: ' 后面还有文字' })
  await until(`${tree(seed.typed)}.then(s => s.root.properties.title.map(x => x[0]).join('') === '单位 $m^2$ 后面还有文字')`)
  await click(await point(math(seed.typed)))
  await until(`!${math(seed.typed)} && document.activeElement === ${row(seed.typed, ' .ln-pm-editor')}`)
  await click(await point(row(seed.pasted, ' .ln-pm-editor')))
  await until(`Boolean(${math(seed.typed)})`)
  await evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/plain', '$m^3$')
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })()`)
  await until(`Boolean(${math(seed.pasted)})`)
  await key('a', 'KeyA', 65, mod)
  assert.equal(await evaluate(`(() => {
    const data = new DataTransfer()
    document.activeElement.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
    return data.getData('text/plain')
  })()`), '$m^3$')
  const displayFormula = id => row(id, ' button[aria-label="Edit equation"]')
  await click(await point(row(seed.display, ' .ln-pm-editor')))
  for (const text of ['$', '$', 'm^2', '$', '$']) await command('Input.insertText', { text })
  await until(`${tree(seed.display)}.then(s => s.root.type === 'equation' && s.root.properties.title[0][0] === 'm^2')`)
  await until(`Boolean(${displayFormula(seed.display)}?.querySelector('.katex-display'))`)
  assert.ok(await evaluate(`(() => {
    const area = ${displayFormula(seed.display)}
    const content = area.querySelector('.katex-html .base').getBoundingClientRect()
    const container = area.getBoundingClientRect()
    return Math.abs((content.left + content.right) / 2 - (container.left + container.right) / 2) < 2
  })()`), 'Display math is centered on its own row')
  await click(await point(row(seed.displayPaste, ' .ln-pm-editor')))
  await evaluate(`(() => {
    const data = new DataTransfer()
    data.setData('text/plain', ${JSON.stringify('$$\nm^3\n$$')})
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })()`)
  await until(`${tree(seed.displayPaste)}.then(s => s.root.type === 'equation' && s.root.properties.title[0][0] === 'm^3')`)
  console.log('PASS: inline formula caret, original LaTeX copy, and centered display math')
}
