const assert = require('node:assert/strict')

module.exports = async function toggleWritingInteractions({ evaluate, until, point, click, move, drag, key, command }) {
  const q = JSON.stringify
  const mod = process.platform === 'darwin' ? 4 : 2
  const enter = (modifiers = 0) => key('Enter', 'Enter', 13, modifiers)
  const insert = text => command('Input.insertText', { text })
  const rich = first => [[first, [['b']]], [' tail']]

  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = (await api.createPage({parentId: space.id, parentTable: 'space', title: 'Toggle writing'})).id
    const add = async (type, opts = {}) => (await api.createBlock({
      parentId: page, type, properties: {title: ${q(rich('ABCD'))}}, ...opts
    })).id
    const shortcuts = [], splits = []
    for (const type of ['toggle', 'to_do']) {
      shortcuts.push({type, id: await add(type), ime: await add(type)})
    }
    for (const type of ['toggle', 'toggle_header_1', 'toggle_header_2', 'toggle_header_3', 'toggle_header_4']) {
      for (const collapsed of [false, true]) {
        const id = await add(type, {format: {toggle_collapsed: collapsed}})
        const child = await add('text', {parentId: id, title: 'Existing child'})
        splits.push({type, id, child, collapsed})
      }
    }
    const locked = await add('toggle', {format: {toggle_collapsed: true}})
    const hiddenChild = await add('text', {parentId: locked, title: 'Read while locked'})
    const wrapped = await add('toggle_header_1', {
      properties: {title: [['展开折叠标题应该与第一行文字对齐。'.repeat(8)]]}
    })
    const single = await add('toggle')
    const repeated = await add('toggle')
    const section = await add('toggle_header_2')
    const intro = await add('text')
    const subheading = await add('toggle_header_3', {format: {toggle_collapsed: true}})
    const subtext = await add('text', {parentId: subheading})
    const lower = await add('heading_4')
    const peer = await add('sub_header')
    const afterPeer = await add('text')
    return {page, shortcuts, splits, locked, hiddenChild, wrapped, single, repeated, section, intro, subheading, subtext, lower, peer, afterPeer}
  })()`)
  const row = id => `[data-editor-page-id="${fixture.page}"] [data-block-id="${id}"]`
  const el = selector => `document.querySelector(${q(selector)})`
  const editor = id => el(row(id) + ' .ln-pm-editor')
  const tree = `window.topia.getBlockSubtree(${q(fixture.page)})`
  const read = () => evaluate(tree)
  const sidebar = el(`[data-sidebar-page-id="${fixture.page}"]`)
  await until(`Boolean(${sidebar})`)
  await click(await point(sidebar))
  await until(`Boolean(${editor(fixture.single)})`)

  async function caret(id, offset) {
    await until(`(() => {
      const field = ${editor(id)}, sel = getSelection()
      if (!field || document.activeElement !== field || !sel.isCollapsed || !field.contains(sel.anchorNode)) return false
      const prefix = document.createRange()
      prefix.selectNodeContents(field)
      prefix.setEnd(sel.anchorNode, sel.anchorOffset)
      return prefix.toString().length === ${offset}
    })()`)
  }

  async function place(id, atEnd = false) {
    await click(await point(editor(id)))
    // Place a deterministic caret inside the bold run, or after the plain suffix.
    await evaluate(`(() => {
      const field = ${editor(id)}, range = document.createRange()
      range.selectNodeContents(field)
      if (${atEnd}) range.collapse(false)
      else {
        range.setStart(field.querySelector('strong').firstChild, 2)
        range.collapse(true)
      }
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })()`)
    await caret(id, atEnd ? 9 : 2)
  }

  async function placeAtStart(id) {
    await click(await point(editor(id), 'left'))
    await caret(id, 0)
  }

  async function state(id, type, on, title) {
    const block = `blocks[${q(id)}]`
    const flag = type === 'toggle'
      ? `Boolean(${block}.format.toggle_collapsed)`
      : `(${block}.properties.checked?.[0]?.[0] === 'Yes')`
    await until(`${tree}.then(({blocks}) => ${flag} === ${on} &&
      JSON.stringify(${block}.properties.title) === ${q(q(title))})`)
    const control = el(row(id) + (type === 'toggle' ? ' button[aria-expanded]' : ' input[type="checkbox"]'))
    await until(type === 'toggle'
      ? `${control}?.getAttribute('aria-expanded') === ${q(String(!on))}`
      : `${control}?.checked === ${on}`)
  }

  const cases = []
  cases.push(['disclosure scales with heading typography and lines up with the first line', async () => {
    const ids = [...fixture.splits.filter(item => item.collapsed).map(item => item.id), fixture.wrapped]
    const metrics = await evaluate(`${q(ids)}.map(id => {
      const row = document.querySelector('[data-block-id="' + id + '"]')
      const field = row.querySelector('.ln-pm-editor')
      const button = row.querySelector('button[aria-expanded]')
      const icon = button.querySelector('svg')
      const fieldBox = field.getBoundingClientRect(), iconBox = icon.getBoundingClientRect()
      return {
        icon: parseFloat(getComputedStyle(icon).width),
        font: parseFloat(getComputedStyle(field).fontSize),
        line: parseFloat(getComputedStyle(field).lineHeight),
        height: fieldBox.height,
        center: iconBox.top + iconBox.height / 2 - fieldBox.top
      }
    })`)
    for (const {icon, font, line, center} of metrics) {
      assert.ok(Math.abs(icon - font * 0.8) < 0.1, 'The triangle should use the editor font size')
      assert.ok(Math.abs(center - line / 2) < 1, 'The triangle should align with the first line')
    }
    const [toggle, h1, h2, h3, h4, wrapped] = metrics
    assert.ok(h1.icon > h2.icon && h2.icon > h3.icon && h3.icon > h4.icon)
    assert.equal(h4.icon, toggle.icon)
    assert.ok(wrapped.height > wrapped.line * 2, 'The long heading should wrap')
  }])
  for (const {type, id, ime} of fixture.shortcuts) {
    cases.push([type + ' Mod+Enter and undo', async () => {
      const before = await read()
      await place(id)
      await insert('中')
      await enter(mod) // The title edit may still be waiting for its save debounce.
      const title = rich('AB中CD')
      await state(id, type, true, title)
      await caret(id, 3)
      await key('z', 'KeyZ', 90, mod)
      await state(id, type, false, title)
      await caret(id, 3)
      const after = await read()
      assert.deepEqual(after.root.content, before.root.content)
      assert.deepEqual(after.blocks[id].content, before.blocks[id].content)
    }])
    cases.push([type + ' IME guard', async () => {
      await place(ime)
      await command('Input.imeSetComposition', {text: '候选', selectionStart: 2, selectionEnd: 2})
      await until(`${editor(ime)}.textContent.includes('候选')`)
      await enter(mod)
      await insert('确认')
      await state(ime, type, false, rich('AB确认CD'))
      await caret(ime, 4)
    }])
  }

  async function clickBody(id, repeat) {
    const before = await read()
    const placeholder = el(row(id) + ' [data-empty-toggle]')
    await until(`Boolean(${placeholder})`)
    const target = await point(placeholder)
    await click(target)
    if (repeat) await click(target)
    await until(`${tree}.then(s => s.blocks[${q(id)}].content.length > 0)`)
    const child = (await read()).blocks[id].content[0]
    await caret(child, 0)
    await insert('Body')
    await until(`${tree}.then(s => s.blocks[${q(child)}]?.properties.title?.[0]?.[0] === 'Body')`)
    if (repeat) {
      // The second physical click can already be over the new editor. Also exercise
      // repeated creation requests against the populated toggle through real IPC.
      const returned = await evaluate(`Promise.all([1, 2].map(() =>
        window.topia.ensureToggleChild(${q(id)}).then(block => block.id)))`)
      assert.deepEqual(returned, [child, child])
    }
    const after = await read()
    assert.deepEqual(after.blocks[id].content, [child])
    assert.deepEqual(after.root.content, before.root.content)
    assert.equal(after.blocks[child].type, 'text')
    assert.equal(after.blocks[child].parent_id, id)
  }
  cases.push(['empty open toggle body click and focus', () => clickBody(fixture.single, false)])
  cases.push(['repeated empty toggle body click and creation guard', () => clickBody(fixture.repeated, true)])

  cases.push(['page and database drop into empty and collapsed toggles', async () => {
    const { empty, closed, page, database, peer } = await evaluate(`(async () => {
      const api = window.topia, parentId = ${q(fixture.page)}
      const empty = await api.createBlock({parentId, type: 'toggle_header_2', title: '文档与技能'})
      const page = await api.createPage({parentId, parentTable: 'block', title: 'Skills'})
      const closed = await api.createBlock({parentId, type: 'toggle', title: '资料', format: {toggle_collapsed: true}})
      const { block: database } = await api.createDatabase({parentId, parentTable: 'block', name: 'Documents'})
      const peer = await api.createBlock({parentId, type: 'text', title: '下方正文'})
      return {empty: empty.id, closed: closed.id, page: page.id, database: database.id, peer: peer.id}
    })()`)
    async function dragBlock(id, target) {
      const handle = el(row(id) + ' > [data-block-controls] > button[draggable]')
      await until(`Boolean(${handle}) && Boolean(${target})`)
      await move(await point(el(row(id))))
      await drag(await point(handle), await point(target))
    }
    const placeholder = el(row(empty) + ' [data-empty-toggle]')
    await dragBlock(page, placeholder)
    await until(`${tree}.then(s => s.blocks[${q(page)}].parent_id === ${q(empty)})`)
    await until(`!${placeholder} && ${el(row(page))}?.parentElement.closest('[data-block-row]').dataset.blockId === ${q(empty)}`)
    const button = el(row(empty) + ' button[aria-expanded]')
    await click(await point(button))
    await until(`!${el(row(page))} && Boolean(${el(row(peer))})`)
    await click(await point(button))
    await until(`Boolean(${el(row(page))})`)

    const closedButton = el(row(closed) + ' button[aria-expanded]')
    await dragBlock(database, closedButton)
    await until(`${tree}.then(s => s.blocks[${q(database)}].parent_id === ${q(closed)} && !s.blocks[${q(closed)}].format.toggle_collapsed)`)
    await until(`${closedButton}?.getAttribute('aria-expanded') === 'true' && Boolean(${el(row(database))})`)
    await key('z', 'KeyZ', 90, mod)
    await until(`${tree}.then(s => s.blocks[${q(database)}].parent_id === ${q(fixture.page)} && s.blocks[${q(closed)}].format.toggle_collapsed)`)
    await until(`${closedButton}?.getAttribute('aria-expanded') === 'false'`)
  }])

  cases.push(['a toggle folds nested blocks and leaves independent headings visible', async () => {
    const {section, intro, subheading, subtext, lower, peer, afterPeer} = fixture
    const button = el(row(section) + ' button[aria-expanded]')
    const subsection = el(row(subheading) + ' button[aria-expanded]')
    await click(await point(editor(intro)))
    await key('Tab', 'Tab', 9)
    await until(`${tree}.then(s => s.blocks[${q(intro)}].parent_id === ${q(section)})`)
    await move(await point(editor(subheading)))
    const handle = el(row(subheading) + ' > div > button[draggable]')
    const target = el(row(section) + ' [data-toggle-title]')
    await drag(await point(handle), await point(target))
    await until(`${tree}.then(s => s.blocks[${q(subheading)}].parent_id === ${q(section)})`)
    await click(await point(button))
    await until(`${button}?.getAttribute('aria-expanded') === 'false' &&
      !${el(row(intro))} && !${el(row(subheading))} && Boolean(${el(row(lower))}) && Boolean(${el(row(peer))}) && Boolean(${el(row(afterPeer))})`)
    const collapsed = await read()
    assert.deepEqual(collapsed.blocks[section].content, [intro, subheading])
    assert.equal(collapsed.blocks[lower].parent_id, fixture.page)
    assert.equal(collapsed.blocks[peer].parent_id, fixture.page)
    assert.equal(collapsed.blocks[subheading].format.toggle_collapsed, true)
    await click(await point(button))
    await until(`${button}?.getAttribute('aria-expanded') === 'true' &&
      Boolean(${el(row(intro))}) && Boolean(${el(row(lower))}) &&
      ${subsection}?.getAttribute('aria-expanded') === 'false' && !${el(row(subtext))}`)
    await click(await point(subsection))
    await until(`${subsection}?.getAttribute('aria-expanded') === 'true' &&
      Boolean(${el(row(subtext))}) && Boolean(${el(row(lower))})`)
    await click(await point(editor(intro)))
    await key('Tab', 'Tab', 9, 8)
    await until(`${tree}.then(s => s.blocks[${q(intro)}].parent_id === ${q(fixture.page)})`)
  }])

  for (const {type, id, child, collapsed} of fixture.splits) {
    cases.push([(collapsed ? 'collapsed ' : 'open ') + type + ' Enter at end', async () => {
      const before = await read()
      await place(id, true)
      await enter()
      const parent = collapsed ? fixture.page : id
      const index = collapsed ? before.root.content.indexOf(id) + 1 : 0
      const siblings = collapsed ? before.root.content : [child]
      await until(`${tree}.then(s => s.blocks[${q(parent)}].content.length === ${siblings.length + 1})`)
      const after = await read()
      const ids = after.blocks[parent].content
      const created = ids[index]
      assert.ok(!before.blocks[created], 'expected a new block at the insertion point')
      assert.deepEqual(ids, [...siblings.slice(0, index), created, ...siblings.slice(index)])
      assert.deepEqual(after.blocks[id].properties.title, rich('ABCD'))
      assert.deepEqual(after.blocks[child].properties.title, before.blocks[child].properties.title)
      assert.equal(after.blocks[created].parent_id, parent)
      assert.equal(after.blocks[created].type, collapsed && type === 'toggle' ? 'toggle' : 'text')
      assert.equal((after.blocks[created].properties.title || []).map(run => run[0]).join(''), '')
      if (collapsed) assert.deepEqual(after.blocks[id].content, [child])
      else assert.deepEqual(after.root.content, before.root.content)
      await caret(created, 0)
    }])
  }

  for (const [type, collapsed] of [['header', undefined], ['toggle_header_2', false], ['toggle_header_2', true]]) {
    cases.push([type + ' Enter at start, collapsed=' + collapsed, async () => {
      const { id, children } = await evaluate(`(async () => {
        const api = window.topia
        const heading = await api.createBlock({parentId: ${q(fixture.page)}, type: ${q(type)},
          properties: {title: [['⚡充电菜单', [['b']]]]}, format: ${q({ toggle_collapsed: collapsed })}})
        const children = []
        for (const title of ['特殊类', '运动类']) {
          const child = await api.createBlock({parentId: heading.id, type: 'toggle_header_3', title})
          children.push(child.id)
        }
        return {id: heading.id, children}
      })()`)
      await placeAtStart(id)
      const before = await read()
      const index = before.root.content.indexOf(id)
      const headings = [id, ...(!collapsed ? children : [])]
      const positions = () => evaluate(`(${q(headings)}).map(id => {
        const row = document.querySelector('[data-block-id="' + CSS.escape(id) + '"]')
        return row.getBoundingClientRect().top + row.closest('[data-page-find-scope]').scrollTop
      })`)
      const beforePositions = await positions()
      await enter()
      try {
        await until(`${tree}.then(s => s.root.content.length === ${before.root.content.length + 1} &&
          s.root.content[${index + 1}] === ${q(id)})`)
      } catch (error) {
        const { root, blocks } = await read()
        error.actual = root.content.slice(index - 1).map(id => ({
          id, type: blocks[id].type, title: blocks[id].properties.title, children: blocks[id].content
        }))
        throw error
      }
      const after = await read()
      const inserted = after.root.content[index]
      assert.equal(after.blocks[inserted].type, 'text')
      assert.equal((after.blocks[inserted].properties.title ?? []).map(run => run[0]).join(''), '')
      assert.deepEqual(after.blocks[id], before.blocks[id])
      assert.deepEqual(after.blocks[id].content, children)
      await caret(id, 0)
      const afterPositions = await positions()
      assert.ok(afterPositions[0] > beforePositions[0], 'heading moved down')
      assert.deepEqual(afterPositions.map(y => y - afterPositions[0]), beforePositions.map(y => y - beforePositions[0]))
      await key('z', 'KeyZ', 90, mod)
      await until(`${tree}.then(s => JSON.stringify(s.root.content) === ${q(q(before.root.content))})`)
      await caret(id, 0)
    }])
  }

  cases.push(['locked page pointer disclosure', async () => {
    const {locked, hiddenChild, page} = fixture
    const button = el(row(locked) + ' button[aria-expanded]')
    const childRow = el(row(hiddenChild))
    await evaluate(`window.topia.updateBlockFormat(${q(page)}, {page_locked: true})`)
    await until(`Boolean(${button}?.closest('[data-editor-readonly]'))`)
    const format = (await read()).blocks[locked].format
    const history = () => evaluate('window.topia.getRecentTransactions(1).then(rows => rows[0].id)')
    const latest = await history()
    assert.equal(await evaluate(`${button}.getAttribute('aria-expanded')`), 'false')
    assert.equal(await evaluate(`Boolean(${childRow}?.getClientRects().length)`), false)
    for (const expanded of [true, false]) {
      await click(await point(button))
      await until(`${button}.getAttribute('aria-expanded') === ${q(String(expanded))} &&
        Boolean(${childRow}?.getClientRects().length) === ${expanded}`)
      assert.deepEqual((await read()).blocks[locked].format, format)
      assert.equal(await history(), latest)
    }
  }])

  // Report each independent fixture even while several behaviors are under development.
  const failures = []
  for (const [name, run] of cases) {
    try {
      await run()
      console.log('PASS: ' + name)
    } catch (cause) {
      failures.push(new Error(name, {cause}))
      console.error('FAIL: ' + name, cause)
    }
  }
  if (failures.length) throw new AggregateError(failures, failures.length + ' toggle-writing cases failed')
}
