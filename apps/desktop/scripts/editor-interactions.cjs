// Run after building the desktop app. Exercise the real preload, renderer and SQLite service.
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

// Let the Node parent remove the temporary profile after Electron releases its file locks.
if (!process.versions.electron) {
  const fixture = mkdtempSync(join(tmpdir(), 'topia-interactions-'))
  try {
    const dev = process.argv.includes('--dev')
    const launcher = join(__dirname, 'run-electron-vite.cjs')
    const child = require('node:child_process').spawnSync(dev ? process.execPath : require('electron'), dev ? [launcher, 'dev'] : [__filename], {
      cwd: join(__dirname, '..'), env: { ...process.env, ELECTRON_ENTRY: __filename, TOPIA_SMOKE_DIR: fixture },
      stdio: 'inherit', timeout: process.env.TOPIA_INTERACTION_SUITE ? 180000 : 240000
    })
    if (child.error) throw child.error
    process.exitCode = child.status ?? 1
  } finally {
    rmSync(fixture, { recursive: true, force: true, maxRetries: 3 })
  }
  return
}

const { app } = require('electron')
const fixture = process.env.TOPIA_SMOKE_DIR
app.setPath('userData', join(fixture, 'profile'))
process.env.TOPIA_WORKSPACE_DIR = join(fixture, 'workspace')

async function verify(win) {
  if (process.env.TOPIA_INTERACTION_BACKGROUND === '1') {
    win.showInactive()
  } else {
    win.show()
    win.focus()
    win.webContents.focus()
  }
  const debug = win.webContents.debugger
  debug.attach('1.3')
  const command = (name, args) => debug.sendCommand(name, args)
  const evaluate = async expr => {
    try { return await win.webContents.executeJavaScript(expr) }
    catch (cause) { throw new Error('Renderer evaluation failed: ' + expr.slice(0, 450), { cause }) }
  }
  const editor = 'document.querySelector(".ln-pm-editor")'
  const block = editor + '.closest("[data-block-id]")'
  const plus = block + '.querySelector("button[title*=插入块]")'
  const grip = block + '.querySelector("button[draggable]")'
  const tail = 'document.querySelector(\'[class*="min-h-[180px]"].cursor-text\')'
  const caret = 'document.activeElement.matches(".ln-pm-editor") && getSelection().isCollapsed && document.activeElement.contains(getSelection().anchorNode)'
  const opacity = 'Number(getComputedStyle(' + plus + '.parentElement).opacity)'

  async function until(expr) {
    const deadline = Date.now() + 8000
    do {
      if (await evaluate(expr)) return
      await delay(35)
    } while (Date.now() < deadline)
    throw new Error('Timed out waiting for ' + expr)
  }
  const point = (expr, edge = 'center') => evaluate(`(async () => {
    const el = ${expr}
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const r = el.getBoundingClientRect()
    return {
      x: ${edge === 'left' ? 'r.left + 5' : edge === 'right' ? 'r.right - 3' : 'r.left + r.width / 2'},
      y: Math.min(innerHeight - 4, r.top + Math.min(12, r.height / 2))
    }
  })()`)
  const move = p => command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p })
  async function click(p) {
    await move(p)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 })
    }
  }
  async function key(key, code, windowsVirtualKeyCode, modifiers = 0) {
    for (const type of ['keyDown', 'keyUp']) {
      await command('Input.dispatchKeyEvent', {
        type, key, code, windowsVirtualKeyCode, modifiers,
        ...(type === 'keyDown' && key === 'Enter' && modifiers === 0 ? { text: '\r' } : {})
      })
    }
  }
  async function escape() {
    for (const type of ['keyDown', 'keyUp']) {
      await command('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    }
  }

  await command('Emulation.setFocusEmulationEnabled', { enabled: true })
  await until('Boolean(' + editor + ')')
  await evaluate('document.fonts.ready.then(() => true)')
  const focusedSuite = process.env.TOPIA_INTERACTION_SUITE
  if (['ai-sidebar', 'web-share', 'text-context-menu', 'page-find', 'page-outline', 'empty-columns', 'range-format', 'recent-color', 'keyboard-range', 'block-selection', 'block-group', 'rich-clipboard', 'table-calculate', 'db-sorts', 'db-filters', 'date-picker', 'table-options', 'table-paste', 'table-rich-clipboard', 'table-move-records', 'table-insert', 'table-duplicate', 'table-drag-fill', 'table-sticky-header', 'table-grouping', 'board-settings', 'board-subgroups', 'view-property-layout', 'gallery-layout', 'calendar-workflow', 'timeline-workflow', 'timeline-dependencies', 'timeline-dependency-drag', 'timeline-scheduling', 'chart-view', 'chart-series', 'relations-rollups', 'formula-workflow', 'formula-date', 'formula-guard', 'formula-list', 'formula-relation', 'database-sub-items', 'sub-item-views', 'table-freeze', 'database-view-tabs', 'database-view-layout', 'database-view-reorder', 'database-view-overflow', 'linked-database', 'database-view-link', 'workspace-link', 'image-copy', 'media-links', 'code-block-style', 'link-tab', 'tab-workflow', 'tab-selection', 'record-peek-mode', 'record-actions', 'record-peek-navigation', 'record-peek-resize', 'sidebar-menu', 'settings', 'workspace-customization', 'sidebar-database-views', 'database-tab-viewport', 'record-property-layout', 'record-pinned-properties', 'database-template', 'database-default-template', 'record-template', 'duplicate-records', 'database-form', 'database-attachments', 'database-colors', 'database-buttons', 'table-column-type', 'table-bulk', 'table-convert', 'simple-table-sizing', 'simple-table-dimensions', 'simple-table-merge', 'simple-table-cell-menu', 'simple-table-tracks', 'simple-table-track-move', 'simple-table-markdown', 'table-order', 'table-wrap', 'table-layout', 'table', 'simple-table', 'handle', 'header', 'search-wave', 'writing', 'list-writing', 'heading-writing', 'digit-type', 'emoji', 'toggle-writing', 'special', 'menu'].includes(focusedSuite)) {
    await require('./' + focusedSuite + '-interactions.cjs')({ win, command, evaluate, until, point, move, click, escape, drag, key, delay })
    console.log('PASS: ' + focusedSuite + ' interactions')
    return
  }
  if (focusedSuite === 'navigation') {
    await require('./navigation-interactions.cjs')({ command, evaluate, until, point, click, key, escape })
    console.log('PASS: navigation interactions')
    return
  }
  for (const edge of ['left', 'right']) {
    await click(await point(editor, edge))
    await until(caret)
  }
  await move({ x: 15, y: 65 })
  await until(opacity + ' === 1')
  await evaluate('document.activeElement.blur()')
  const to = await point(plus)
  const from = await point(editor, 'left')
  // Maintain a real pointer trajectory while testing the 150ms hover transition.
  const hoverDeadline = Date.now() + 8000
  let offset = 0
  do {
    await move({x: from.x + offset, y: from.y})
    if (await evaluate(opacity + ' === 1')) break
    offset = 1 - offset
    await delay(20)
  } while (Date.now() < hoverDeadline)
  assert.equal(await evaluate(opacity), 1, 'handles must become visible on row hover')
  for (let i = 1; i <= 10; i++) {
    const x = from.x + (to.x - from.x) * i / 10
    const y = from.y + (to.y - from.y) * i / 10
    await move({ x, y })
    assert.ok(await evaluate(`${block}.contains(document.elementFromPoint(${x}, ${y}))`), 'gap in row-to-handle hover area')
  }
  const plusHit = await point(plus)
  await move(plusHit)
  assert.ok(await evaluate(`${plus}.contains(document.elementFromPoint(${plusHit.x}, ${plusHit.y}))`), await evaluate(`document.elementFromPoint(${plusHit.x}, ${plusHit.y}).outerHTML.slice(0, 220) + ' parent ' + ${plus}.parentElement.matches(':hover') + ' pointer ' + getComputedStyle(${plus}).pointerEvents`))
  await click(plusHit)
  await until('document.body.innerText.includes("Basic & Advanced Blocks")')
  await escape()
  await click(await point(grip))
  await until('document.body.innerText.includes("Copy link to block")')
  assert.notEqual(await evaluate('getComputedStyle(' + block + ').backgroundColor'), 'rgba(0, 0, 0, 0)')
  await escape()
  async function drag(a, b, modifiers = 0, whileDragging) {
    const htmlDrag = await evaluate(`Boolean(document.elementFromPoint(${a.x}, ${a.y})?.closest('[draggable="true"]'))`)
    let release = b
    let data
    const intercept = (_event, method, params) => {
      if (method === 'Input.dragIntercepted') data = params.data
    }
    if (htmlDrag) {
      debug.on('message', intercept)
      await command('Input.setInterceptDrags', { enabled: true })
    }
    try {
      await move(a)
      await command('Input.dispatchMouseEvent', { type: 'mousePressed', ...a, button: 'left', buttons: 1, clickCount: 1, modifiers })
      // Begin the native drag close to the grip even when the eventual drop is across the viewport.
      const distance = Math.hypot(b.x - a.x, b.y - a.y)
      const scale = htmlDrag && distance > 14 ? 14 / distance : 1
      for (let i = 1; i <= 12 && !data; i++) {
        await command('Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: a.x + (b.x - a.x) * scale * i / 12, y: a.y + (b.y - a.y) * scale * i / 12,
          button: 'left', buttons: 1, modifiers
        })
      }
      if (htmlDrag) {
        const deadline = Date.now() + 2000
        while (!data && Date.now() < deadline) await delay(10)
        assert.ok(data, 'Chromium must start a native HTML drag')
        const send = (type, position) => command('Input.dispatchDragEvent', { type, ...position, data, modifiers })
        await send('dragEnter', b)
        await send('dragOver', b)
        const target = whileDragging ? await whileDragging(position => send('dragOver', position)) : b
        release = target ?? b
        await send(target ? 'drop' : 'dragCancel', release)
      }
    } finally {
      await command('Input.dispatchMouseEvent', { type: 'mouseReleased', ...release, modifiers, button: 'left', clickCount: 1 })
      if (htmlDrag) {
        debug.off('message', intercept)
        await command('Input.setInterceptDrags', { enabled: false })
      }
    }
  }
  const highlightedCount = `[...document.querySelectorAll('[data-block-id]')].filter(
    el => el.classList.contains('bg-[var(--accent-blue)]/14')
  ).length`
  await click(await point(tail, 'right'))
  await until(caret + ' && document.activeElement.dataset.placeholder === "Press / to insert blocks"')
  await until('Number(getComputedStyle(document.activeElement, "::before").opacity) > 0')
  const id = await evaluate('document.activeElement.closest("[data-block-id]").dataset.blockId')
  await click(await point(tail, 'right'))
  await until(caret + ' && document.activeElement.closest("[data-block-id]").dataset.blockId === ' + JSON.stringify(id))
  await command('Input.insertText', { text: '光标验证 ABC' })
  await until(`window.topia.getBlockSubtree(${JSON.stringify(id)}).then(s => s.root.properties.title?.[0]?.[0] === "光标验证 ABC")`)
  const pageId = await evaluate(`window.topia.getBlockSubtree(${JSON.stringify(id)}).then(s => s.root.parent_id)`)
  const rows = await evaluate(`(async () => {
    const rows = []
    for (const [type, title] of [['text','甲乙'], ['text','中段'], ['text','丙丁'], ['divider',''], ['text','戊己'], ['code','code shortcut target']]) {
      rows.push(await window.topia.createBlock({ parentId: ${JSON.stringify(pageId)}, type, title }))
    }
    return rows.map(b => b.id)
  })()`)
  const mod = process.platform === 'darwin' ? 4 : 2
  const row = i => `document.querySelector('[data-block-id="${rows[i]}"]')`
  const pm = i => row(i) + '.querySelector(".ln-pm-editor")'
  const richText = index => `window.topia.getBlockSubtree('${rows[index]}').then(s => s.root.properties.title.map(seg => seg[0]).join(''))`
  const offsetPoint = (i, n) => evaluate(`(() => {
    const el = ${pm(i)}
    const r = document.createRange()
    r.setStart(el.firstChild, ${n})
    r.collapse(true)
    const box = r.getBoundingClientRect()
    const x = box.x + 0.1, y = box.y + box.height / 2
    if (!el.contains(document.elementFromPoint(x, y))) throw new Error('Text endpoint is not visible')
    return { x, y }
  })()`)
  await until('Boolean(' + row(5) + ')')
  for (const [reverse, replacement] of [[false, ''], [true, '新']]) {
    await evaluate(pm(1) + '.scrollIntoView({ block: "center" })')
    const a = await offsetPoint(0, 1)
    const b = await offsetPoint(2, 1)
    await drag(reverse ? b : a, reverse ? a : b)
    const copied = await evaluate(`(() => {
      const data = new DataTransfer()
      document.activeElement.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
      return data.getData('text/plain')
    })()`)
    assert.equal(copied, '乙\n中段\n丙', 'cross-block copy must retain the two character boundaries')
    if (replacement) {
      await command('Input.insertText', { text: replacement })
    } else {
      await key('Delete', 'Delete', 46)
    }
    await until(richText(0) + `.then(t => t === '${'甲' + replacement + '丁'}')`)
    await until('!' + row(1) + ' && !' + row(2))
    await key('z', 'KeyZ', 90, mod)
    await until('Boolean(' + row(1) + ' && ' + row(2) + ')')
    assert.deepEqual(await Promise.all([0, 1, 2].map(i => evaluate(richText(i)))), ['甲乙', '中段', '丙丁'])
  }
  await evaluate(pm(1) + '.scrollIntoView({ block: "center" })')
  const a = await offsetPoint(0, 0), b = await offsetPoint(2, 2)
  // Start in the gutter itself, clear of both buttons and the editable surface.
  const marginX = await evaluate(`(() => {
    const r = ${row(0)}.getBoundingClientRect()
    for (let x = Math.floor(${a.x}) - 1; x >= r.left; x--) {
      const hit = document.elementFromPoint(x, ${a.y})
      if (${row(0)}.contains(hit) && !hit.closest('button, [contenteditable]')) return x
    }
    throw new Error('No whitespace found in the block gutter')
  })()`)
  await drag({ x: marginX, y: a.y }, b)
  await until(highlightedCount + ' === 3')
  await escape()
  await drag(await offsetPoint(0, 0), await offsetPoint(0, 2))
  await until('getSelection().toString() === "甲乙"')
  await key('k', 'KeyK', 75, mod)
  await until('Boolean(document.activeElement?.matches(\'input[type="url"]\')) && !document.querySelector("dialog[open]")')
  await command('Input.insertText', { text: 'https://example.org/selection' })
  await key('Enter', 'Enter', 13)
  await until(`window.topia.getBlockSubtree('${rows[0]}').then(s =>
    s.root.properties.title.some(seg => seg[1]?.some(mark => mark[0] === 'a' && mark[1] === 'https://example.org/selection')))`)
  await click(await offsetPoint(4, 1))
  await until(caret + ' && document.activeElement === ' + pm(4))
  await key('k', 'KeyK', 75, mod)
  await until('Boolean(document.querySelector("dialog[open] input"))')
  await escape()
  for (const [i, offset, name, vk] of [[2, 2, 'Delete', 46], [4, 0, 'Backspace', 8]]) {
    await click(await offsetPoint(i, offset))
    await key(name, name, vk)
    await until(row(3) + ".classList.contains('bg-[var(--accent-blue)]/14')")
    assert.equal(await evaluate(richText(i)), i === 2 ? '丙丁' : '戊己')
    await escape()
  }
  await click(await point(row(5) + '.querySelector("textarea")'))
  await key('d', 'KeyD', 68, mod)
  await until(`window.topia.getBlockSubtree('${pageId}').then(s => s.root.content.map(id => s.blocks[id]).filter(b => b?.type === 'code' && b.properties.title?.[0]?.[0] === 'code shortcut target').length === 2)`)
  console.log('PASS: exact ranges, replacement, single undo, margin marquee, contextual shortcuts and block boundaries')
  const harness = { win, command, evaluate, until, point, move, click, escape, drag, key, delay }
  const suites = ['ai-sidebar', 'text-context-menu', 'page-find', 'page-outline', 'empty-columns', 'range-format', 'keyboard-range', 'block-selection', 'block-group', 'rich-clipboard', 'table-calculate', 'db-sorts', 'db-filters', 'date-picker', 'table-options', 'table-paste', 'table-rich-clipboard', 'table-move-records', 'table-insert', 'table-duplicate', 'table-drag-fill', 'table-sticky-header', 'table-grouping', 'board-settings', 'board-subgroups', 'view-property-layout', 'gallery-layout', 'calendar-workflow', 'timeline-workflow', 'timeline-dependencies', 'timeline-dependency-drag', 'timeline-scheduling', 'chart-view', 'chart-series', 'relations-rollups', 'formula-workflow', 'formula-date', 'formula-guard', 'formula-list', 'formula-relation', 'database-sub-items', 'sub-item-views', 'table-freeze', 'database-view-tabs', 'database-view-layout', 'database-view-reorder', 'database-view-overflow', 'linked-database', 'database-view-link', 'workspace-link', 'media-links', 'code-block-style', 'link-tab', 'tab-workflow', 'tab-selection', 'record-peek-mode', 'record-actions', 'record-peek-navigation', 'record-peek-resize', 'sidebar-menu', 'settings', 'workspace-customization', 'sidebar-database-views', 'record-property-layout', 'record-pinned-properties', 'database-template', 'database-default-template', 'record-template', 'duplicate-records', 'database-form', 'database-attachments', 'database-colors', 'database-buttons', 'table-column-type', 'table-bulk', 'table-convert', 'simple-table-sizing', 'simple-table-dimensions', 'simple-table-merge', 'simple-table-cell-menu', 'simple-table-tracks', 'simple-table-track-move', 'simple-table-markdown', 'table-order', 'table-wrap', 'table-layout', 'simple-table', 'table', 'record', 'handle', 'search-wave', 'special', 'database-wave', 'menu', 'header', 'navigation', 'writing', 'list-writing', 'heading-writing', 'digit-type', 'emoji', 'toggle-writing', 'recent-color', 'database-tab-viewport']
  const requested = process.env.TOPIA_INTERACTION_SUITE
  if (requested && !suites.includes(requested)) throw new Error('Unknown interaction suite: ' + requested)
  for (const suite of requested ? [requested] : suites) {
    await require('./' + suite + '-interactions.cjs')(harness)
    console.log('PASS: ' + suite + ' interactions')
  }
}

app.once('browser-window-created', (_event, win) => {
  const rendererErrors = []
  win.webContents.on('console-message', details => {
    if (details.level !== 'error') return
    rendererErrors.push(details.message)
    if (rendererErrors.length > 8) rendererErrors.shift()
  })
  // Keep OS input in the user's own application while CDP exercises this real window.
  if (process.env.TOPIA_INTERACTION_BACKGROUND === '1') {
    win.setFocusable(false)
    win.setIgnoreMouseEvents(true)
    win.webContents.setBackgroundThrottling(false)
  }
  win.webContents.once('did-finish-load', async () => {
    try {
      await verify(win)
      console.log('PASS: row caret, hover/focus handles, both menus, blank row, placeholder and persisted input')
      // Finish the last renderer refresh before closing its SQLite connection.
      await win.loadURL('about:blank')
      win.destroy()
      app.quit()
    } catch (error) {
      console.error(error, await win.webContents.executeJavaScript(`({
        focused: document.activeElement.outerHTML.slice(0, 160),
        editors: [...document.querySelectorAll('.ln-pm-editor')].map(e => e.dataset.placeholder),
        selection: getSelection().anchorNode?.parentElement?.className
      })`).catch(cause => String(cause)), { rendererErrors })
      app.exit(1)
    }
  })
})
require('../out/main/index.js')
