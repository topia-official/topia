const assert = require('node:assert/strict')

// Invoked after the table and record scenarios against their shared disposable workspace.
module.exports = async function handleInteractions({ command, evaluate, until, point, move, click, escape, drag, key, delay }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Handle interactions' })
    const sibling = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Sidebar drag source' })
    const rows = []
    for (const [type, title] of [['text','Handle first'], ['text','Handle middle'], ['code','Handle code']]) {
      rows.push((await api.createBlock({ parentId: page.id, type, title })).id)
    }
    return { page: page.id, sibling: sibling.id, rows }
  })()`)
  const [first, middle, code] = seed.rows
  const sidebar = id => `document.querySelector('[data-sidebar-page-id="${id}"]')`
  const block = id => `document.querySelector('[data-block-id="${id}"]')`
  const tree = `window.topia.getBlockSubtree(${JSON.stringify(seed.page)})`
  const mod = await evaluate('window.topia.platform === "darwin" ? 4 : 2')
  await until(`Boolean(${sidebar(seed.page)})`)
  await click(await point(sidebar(seed.page)))
  await until(`Boolean(${block(code)})`)

  async function hitHandle(id, selector) {
    await move(await point(block(id)))
    const handle = block(id) + '.querySelector(' + JSON.stringify(selector) + ')'
    const p = await point(handle)
    await until(`${handle}.contains(document.elementFromPoint(${p.x}, ${p.y}))`)
    return p
  }

  async function modifiedClick(p, modifiers) {
    await move(p)
    for (const type of ['mousePressed', 'mouseReleased']) {
      await command('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1, modifiers })
    }
  }

  // Alt+plus on the first sibling must support insertion without a predecessor.
  await modifiedClick(await hitHandle(first, 'button[title*="插入块"]'), 1)
  await until('document.body.innerText.includes("Basic & Advanced Blocks")')
  await key('Enter', 'Enter', 13)
  await until(`${tree}.then(({root, blocks}) => root.content.length === 4 &&
    root.content[1] === "${first}" && blocks[root.content[0]].type === "text")`)

  // Establish an anchor and select through a non-rich-text endpoint.
  await click(await point(block(first) + '.querySelector(".ln-pm-editor")'))
  await modifiedClick(await hitHandle(first, 'button[draggable]'), 8)
  await modifiedClick(await hitHandle(code, 'button[draggable]'), 8)
  const selected = id => `${block(id)}.classList.contains('bg-[var(--accent-blue)]/14')`
  await until(seed.rows.map(selected).join(' && '))
  await escape()

  // The block menu must act on the code textarea even after editing a text row.
  await click(await point(block(first) + '.querySelector(".ln-pm-editor")'))
  await click(await point(block(code) + '.querySelector("textarea")'))
  await key('/', 'Slash', 191, mod)
  await until(`document.body.innerText.includes("Copy link to block") && ${selected(code)} && !${selected(first)}`)
  await escape()

  // Drop in the lower half (away from column edges). Check persisted order and independent ID.
  const dest = await evaluate(`(() => {
    const r = ${block(code)}.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.75 }
  })()`)
  await drag(await hitHandle(middle, 'button[draggable]'), dest, 1)
  await until(`${tree}.then(({root, blocks}) => {
    const clone = root.content[root.content.indexOf("${code}") + 1]
    return root.content.length === 5 && root.content[2] === "${middle}" &&
      clone && clone !== "${middle}" && blocks[clone].properties.title[0][0] === "Handle middle"
  })`)

  const editor = id => block(id) + '.querySelector(".ln-pm-editor")'
  const savedTitle = id => tree + '.then(({blocks}) => blocks[' + JSON.stringify(id) + '].properties.title.flatMap(segment => segment[0]).join(""))'
  async function paragraphPoint(id) {
    await point(editor(id))
    const target = await evaluate(`(() => {
      const r = ${editor(id)}.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + 4 }
    })()`)
    await until(`${editor(id)}.contains(document.elementFromPoint(${target.x}, ${target.y}))`)
    return target
  }

  // A row dropped back into its own editable text is a no-op.
  await drag(await hitHandle(first, 'button[draggable]'), await paragraphPoint(first))
  await delay(350)
  assert.equal(await evaluate(savedTitle(first)), 'Handle first', 'A self-drop must not insert the row ID')

  // Dropping over a different paragraph is a move, even when ProseMirror owns the drop target.
  await drag(await hitHandle(middle, 'button[draggable]'), await paragraphPoint(first))
  await until(`${tree}.then(({root}) => root.content.indexOf("${middle}") + 1 === root.content.indexOf("${first}"))`)
  await delay(350)
  assert.equal(await evaluate(savedTitle(first)), 'Handle first')
  assert.equal(await evaluate(savedTitle(middle)), 'Handle middle')
  assert.equal(await evaluate(savedTitle(code)), 'Handle code')

  // The page tree is also an internal drag source and must not insert a raw ID.
  await drag(await point(sidebar(seed.sibling)), await paragraphPoint(first))
  await delay(350)
  assert.equal(await evaluate(savedTitle(first)), 'Handle first')

  // Exercise all three zones through the page tree, IPC and SQLite.
  const pageRow = sidebar(seed.page)
  const siblingRow = sidebar(seed.sibling)
  async function dropAt(fraction) {
    await until(`Boolean(${siblingRow})`)
    const source = await point(siblingRow)
    const dest = await evaluate(`(() => {
      const r = ${pageRow}.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height * ${fraction} }
    })()`)
    await drag(source, dest)
  }
  function adjacent(offset) {
    return `window.topia.getSnapshot().then(({spaces}) => {
      const ids = spaces[0].pages
      return ids.indexOf("${seed.sibling}") >= 0 &&
        ids.indexOf("${seed.sibling}") === ids.indexOf("${seed.page}") + ${offset}
    })`
  }
  await dropAt(0.1)
  await until(adjacent(-1))
  await until(`${siblingRow}.parentElement.nextElementSibling?.contains(${pageRow})`)
  await dropAt(0.9)
  await until(adjacent(1))
  await until(`${pageRow}.parentElement.nextElementSibling?.contains(${siblingRow})`)
  await dropAt(0.5)
  await until(`${tree}.then(({root, blocks}) => root.content.includes("${seed.sibling}") &&
    blocks["${seed.sibling}"].parent_id === "${seed.page}")`)

  // Text-only drops still go to ProseMirror.
  const address = await paragraphPoint(first)
  const nativeText = { items: [{ mimeType: 'text/plain', data: '粘入文本' }], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await command('Input.dispatchDragEvent', { type, ...address, data: nativeText })
  }
  await until(savedTitle(first) + '.then(title => title === "Handle first粘入文本")')

  const nested = await evaluate(`(async () => {
    const api = window.topia
    const parent = await api.createBlock({ parentId: ${JSON.stringify(seed.page)}, type: 'to_do', title: 'Parent task' })
    const children = []
    for (const title of ['First nested row', 'Second nested row', 'Third nested row']) {
      children.push((await api.createBlock({ parentId: parent.id, type: 'bulleted_list', title })).id)
    }
    return { parent: parent.id, children }
  })()`)
  const [a, b, c] = nested.children
  const controls = id => block(id) + '.querySelector(":scope > [data-block-controls]")'
  async function onlyControls(id) {
    await until(`getComputedStyle(${controls(id)}).opacity === '1' &&
      Array.from(document.querySelectorAll(${JSON.stringify('[data-editor-page-id="' + seed.page + '"] [data-block-controls]')}))
        .filter(el => Number(getComputedStyle(el).opacity) > 0).length === 1`)
  }

  await until(`Boolean(${block(c)}?.querySelector(".ln-pm-editor"))`)
  await move(await point(editor(nested.parent)))
  await onlyControls(nested.parent)
  await click(await point(editor(a)))
  await onlyControls(a)
  await move(await point(editor(b)))
  await onlyControls(b)
  assert.equal(await evaluate(`document.activeElement === ${editor(a)}`), true)
  assert.equal(await evaluate(`getComputedStyle(${controls(a)}.querySelector('button')).pointerEvents`), 'none')

  const origin = await point(editor(b), 'left')
  const plus = controls(b) + '.querySelector("button")'
  const end = await point(plus)
  for (let step = 1; step <= 8; step++) {
    await move({ x: origin.x + (end.x - origin.x) * step / 8, y: origin.y + (end.y - origin.y) * step / 8 })
    await onlyControls(b)
  }
  assert.ok(await evaluate(`${plus}.contains(document.elementFromPoint(${end.x}, ${end.y}))`))
  await click(end)
  await until('document.body.innerText.includes("Basic & Advanced Blocks")')
  await escape()

  await move(await point(editor(c)))
  await onlyControls(c)
  const grip = controls(c) + '.querySelector("button[draggable]")'
  await click(await point(grip))
  await until('document.body.innerText.includes("Copy link to block")')
  await escape()

  await move({ x: 15, y: 65 })
  await evaluate(`${editor(a)}.focus()`)
  await onlyControls(a)
  console.log('PASS: one hovered nested row owns the gutter, including movement into its controls')

  await evaluate(`(async () => {
    for (let i = 0; i < 64; i++) await window.topia.createBlock({parentId:${JSON.stringify(seed.page)}, type:'text', title:'Long page · ' + i})
  })()`)
  const viewport = 'document.querySelector(\'[data-page-find-scope="page"]\')'
  const placement = 'document.querySelector(\'[data-block-drop-placement]\')'
  const scrollTop = () => evaluate(viewport + '.scrollTop')
  const edge = direction => evaluate(`(() => {
    const r = ${viewport}.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: ${direction === 'down' ? 'Math.min(innerHeight, r.bottom) - 14' : 'r.top + 14'} }
  })()`)
  const releasePoint = () => evaluate(`(() => {
    const pane = ${viewport}
    const r = pane.getBoundingClientRect()
    const bottom = Math.min(innerHeight, r.bottom)
    const middle = (r.top + bottom) / 2
    const bounds = Array.from(pane.querySelectorAll('[data-block-row]'), row => row.getBoundingClientRect())
      .filter(row => row.top > r.top + 60 && row.bottom < bottom - 60)
      .sort((a, b) => Math.abs(a.top - middle) - Math.abs(b.top - middle))[0]
    return { x: Math.round(bounds.left + bounds.width / 2), y: Math.round(bounds.top + bounds.height * 0.7) }
  })()`)
  await until(`${viewport}.scrollHeight > ${viewport}.clientHeight + 900`)
  const source = await hitHandle(first, 'button[draggable]')
  const initialTop = await scrollTop()
  let target, side
  await drag(source, await edge('down'), 0, async hover => {
    await until(`${viewport}.scrollTop > ${initialTop + 430}`)
    await until(`Boolean(${placement})`)
    const release = await releasePoint()
    await hover(release)
    const hovered = `document.elementFromPoint(${release.x}, ${release.y})?.closest('[data-block-row]')`
    await until(`['before', 'after'].includes(${hovered}?.dataset.blockDropPlacement)`)
    const result = await evaluate(`(() => {
      const hit = ${hovered}
      return [hit?.dataset.blockId, hit?.dataset.blockDropPlacement]
    })()`)
    target = result[0]
    side = result[1]
    assert.ok(target && ['before', 'after'].includes(side), 'Expected a marked row at ' + JSON.stringify({release, target, side}))
    return release
  })
  await until(`${tree}.then(({root}) => root.content.indexOf(${JSON.stringify(first)}) ===
    root.content.indexOf(${JSON.stringify(target)}) + ${side === 'before' ? -1 : 1})`)
  await until(`!${placement}`)

  const after = await evaluate(tree)
  const nearBottom = after.root.content.find(id => after.blocks[id].properties.title?.[0]?.[0] === 'Long page · 48')
  assert.ok(nearBottom)
  const moved = await hitHandle(nearBottom, 'button[draggable]')
  const lowerTop = await scrollTop()
  assert.ok(lowerTop > 160)
  const order = after.root.content
  await drag(moved, await edge('up'), 0, async () => {
    await until(`${viewport}.scrollTop < ${lowerTop - 160}`)
    return null
  })
  await until(`!${placement}`)
  const stoppedAt = await scrollTop()
  await delay(180)
  assert.equal(await scrollTop(), stoppedAt)
  assert.deepEqual((await evaluate(tree)).root.content, order)
  console.log('PASS: block dragging scrolls in both directions and drops at the current preview or cancels cleanly')
}

