const assert = require('node:assert/strict')

module.exports = async function textContextMenu({ win, command, point, click, evaluate, until, escape, key, delay }) {
  const session = win.webContents.session
  const initialSpellcheck = session.isSpellCheckerEnabled()
  const menu = 'document.querySelector("[data-text-context-menu]")'
  const editor = 'document.querySelector(".ln-pm-editor")'
  const item = action => menu + '.querySelector(\'[data-action="' + action + '"]\')'
  async function rightClick(p) {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...p, button: 'right', clickCount: 1 })
    }
  }
  try {
    const p = await point(editor, 'left')
    await click(p)
    await command('Input.insertText', { text: '编辑测试' })
    await evaluate('getSelection().selectAllChildren(' + editor + ')')
    session.setSpellCheckerEnabled(false)
    await rightClick(p)
    await until('Boolean(' + menu + ')')
    assert.equal(await evaluate(menu + '.querySelectorAll("button").length'), 4)
    assert.ok(await evaluate('!' + item('cut') + '.disabled && !' + item('copy') + '.disabled'))
    const selected = await evaluate('getSelection().toString()')
    assert.ok(selected)
    await click(await point(item('spellcheck')))
    await until('!' + menu)
    assert.equal(session.isSpellCheckerEnabled(), true)
    assert.equal(await evaluate('getSelection().toString()'), selected)
    await rightClick(p)
    await until('Boolean(' + menu + ')')
    await key('ArrowUp', 'ArrowUp', 38)
    await key('Enter', 'Enter', 13)
    await until('!' + menu)
    assert.equal(session.isSpellCheckerEnabled(), false)

    // Confirm native paste reaches the selected editor, without reading clipboard contents.
    await rightClick(p)
    await until('Boolean(' + menu + ')')
    await evaluate(`${editor}.addEventListener('paste', e => {
      e.stopImmediatePropagation(); e.preventDefault(); window.__pasteSelection = getSelection().toString()
    }, { capture: true, once: true })`)
    await click(await point(item('paste')))
    await until('window.__pasteSelection === ' + JSON.stringify(selected))
    await rightClick(p)
    await until('Boolean(' + menu + ')')
    await escape()
    await until('!' + menu)
    // A right-click at the end of an empty input must expose paste without enabling cut/copy.
    const input = 'document.getElementById("test-empty-field")'
    await evaluate(`(() => {
      const field = document.createElement('textarea')
      field.id = 'test-empty-field'
      field.style.cssText = 'position:fixed;bottom:1px;right:1px;width:100px;height:35px;z-index:99'
      document.body.appendChild(field)
    })()`)
    await rightClick(await point(input, 'right'))
    await until('Boolean(' + menu + ')')
    assert.ok(await evaluate(item('cut') + '.disabled && ' + item('copy') + '.disabled'))
    assert.ok(await evaluate(`(() => {
      const r = ${menu}.getBoundingClientRect()
      return r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0 && r.left >= 0
    })()`))
    await click(p)
    await until('!' + menu)
    const initialZoom = win.webContents.getZoomFactor()
    try {
      for (const zoom of [0.8, 1, 1.5]) {
        win.webContents.setZoomFactor(zoom)
        await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
        for (const corner of [false, true]) {
          await evaluate(`${input}.style.inset = ${JSON.stringify(corner ? 'auto 1px 1px auto' : '30% auto auto 35%')}`)
          await evaluate(`${input}.addEventListener('contextmenu', e => {
            window.__textMenuPoint = { x: e.clientX, y: e.clientY }
          }, { once: true })`)
          await rightClick(await point(input, 'right'))
          await until('Boolean(' + menu + ')')
          const offset = await evaluate(`(() => {
            const { x, y } = window.__textMenuPoint
            const r = ${menu}.getBoundingClientRect()
            return { dx: Math.min(Math.abs(r.left - x), Math.abs(r.right - x)),
              dy: Math.min(Math.abs(r.top - y), Math.abs(r.bottom - y)) }
          })()`)
          assert.ok(offset.dx <= 3 && offset.dy <= 3,
            'menu must open beside the pointer at zoom ' + zoom + ': ' + JSON.stringify(offset))
          await escape()
          await until('!' + menu)
        }
      }
    } finally {
      win.webContents.setZoomFactor(initialZoom)
    }
    await evaluate(input + '.remove()')
    await evaluate(editor + '.addEventListener("contextmenu", event => event.preventDefault(), { once: true })')
    await rightClick(p)
    await delay(100)
    assert.equal(await evaluate('Boolean(' + menu + ')'), false)
  } finally {
    session.setSpellCheckerEnabled(initialSpellcheck)
  }
}
