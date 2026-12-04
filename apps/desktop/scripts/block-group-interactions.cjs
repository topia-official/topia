const assert = require('node:assert/strict')

async function seedPage(name, fixture) {
  const api = window.topia
  const space = (await api.getSnapshot()).spaces[0].id
  const {id: page} = await api.createPage({parentTable: 'space', parentId: space, title: name})
  async function add(parentId, type, title, format = {}) {
    return (await api.createBlock({parentId, type, properties: {title}, format})).id
  }
  const before = await add(page, 'bulleted_list', [['Before']])
  const parent = fixture === 'nested' ? before : page
  const first = await add(parent, 'toggle', [['First '], ['title', [['b']]]], {toggle_collapsed: true})
  const hidden = await add(first, 'bulleted_list', [['Hidden child', [['i']]]])
  await add(hidden, 'text', [['Hidden grandchild']])
  let second
  if (fixture === 'database') {
    const db = await api.createDatabase({parentTable: 'block', parentId: parent, inline: true,
      name: 'Inventory', withExamples: false,
      schema: {title: {id: 'title', type: 'title', name: 'Name'}, note: {id: 'note', type: 'text', name: 'Note'}}})
    await api.createDatabaseRow(db.collection.id, {note: 'Original note'}, 'First record')
    await api.createDatabaseRow(db.collection.id, {note: 'Another note'}, 'Second record')
    second = db.block.id
  } else {
    second = await add(parent, 'text', [['Second title', [['_']]]])
  }
  const after = fixture === 'drag'
    ? await add(page, 'toggle_header_2', [['资料']], {toggle_collapsed: true})
    : await add(page, 'text', [['After']])
  let destination
  if (fixture === 'move' || fixture === 'move-favorite') {
    destination = await api.createPage({parentTable: 'space', parentId: space, title: 'Group move destination'})
    await add(destination.id, 'text', [['Existing destination content']])
    if (fixture === 'move-favorite') await api.toggleFavorite(destination.id)
  }
  return {page, before, first, hidden, second, after, destination: destination?.id}
}

module.exports = async function blockGroup({evaluate, until, point, click, move, drag, key, escape, delay, command}) {
  const q = JSON.stringify
  const mod = process.platform === 'darwin' ? 4 : 2
  const shift = 8
  const undo = () => key('z', 'KeyZ', 90, mod)
  const redo = () => key('Z', 'KeyZ', 90, mod | shift)
  const arrow = (down, modifiers) => key(down ? 'ArrowDown' : 'ArrowUp', down ? 'ArrowDown' : 'ArrowUp',
    down ? 40 : 38, modifiers)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const row = id => find('[data-block-id="' + id + '"]')
  const read = id => 'window.topia.getBlockSubtree(' + q(id) + ')'
  const recent = 'window.topia.getRecentTransactions(2).then(rows => rows.map(r => r.id))'

  async function selected(page, ids) {
    const root = find('[data-editor-page-id="' + page + '"]')
    await until(`(root => root && document.activeElement === root &&
      JSON.stringify([...root.querySelectorAll('[data-block-id]')]
        .filter(el => el.classList.contains('bg-[var(--accent-blue)]/14'))
        .map(el => el.dataset.blockId)) === ${q(q(ids))})(${root})`)
  }

  async function select(s, backwards) {
    const sidebar = find('[data-sidebar-page-id="' + s.page + '"]')
    await until('Boolean(' + sidebar + ')')
    await click(await point(sidebar))
    const start = backwards ? s.second : s.first
    const editor = row(start) + '?.querySelector(".ln-pm-editor")'
    await until('Boolean(' + editor + ')')
    await click(await point(editor))
    await until('document.activeElement === ' + editor)
    await escape()
    await selected(s.page, [start])
    await arrow(!backwards, shift)
    await selected(s.page, [s.first, s.second])
    assert.ok(!await evaluate(row(s.hidden) + '?.checkVisibility()'), 'Toggle child must start hidden')
  }

  function order(parent, ids) {
    return until(read(parent) + '.then(s => JSON.stringify(s.root.content) === ' + q(q(ids)) + ')')
  }

  // Compare the whole reachable tree while ignoring revision timestamps changed by undo.
  function treeState({blocks}) {
    return Object.fromEntries(Object.values(blocks).map(b =>
      [b.id, [b.type, b.parent_id, b.alive, b.content, b.properties, b.format]]))
  }

  async function dragSelection(s, target, copy = false, edge, checkHover) {
    const handle = row(s.second) + '?.querySelector(":scope > [data-block-controls] button[draggable]")'
    await move(await point(row(s.second)))
    const start = await point(handle)
    await until(`${handle}?.contains(document.elementFromPoint(${start.x}, ${start.y}))`)
    const destination = await point(target, edge)
    await drag(start, destination, copy ? 1 : 0, checkHover && (async () => {
      await checkHover()
      return destination
    }))
  }

  async function dragGroupIntoToggle(s, copy) {
    const original = await evaluate(read(s.page))
    const toggle = row(s.after) + '?.querySelector("[data-toggle-title] button[aria-expanded]")'
    await dragSelection(s, toggle, copy)
    await until(read(s.after) + '.then(s => !s.root.format.toggle_collapsed && s.root.content.length === 2)')
    const result = await evaluate(read(s.page))
    const ids = result.blocks[s.after].content
    if (copy) {
      assert.deepEqual(result.root.content, original.root.content)
      assert.ok(ids.every(id => !original.blocks[id]))
      assert.deepEqual(ids.map(id => result.blocks[id].properties), [s.first, s.second].map(id => original.blocks[id].properties))
      assert.notEqual(result.blocks[ids[0]].content[0], s.hidden)
    } else {
      assert.deepEqual(ids, [s.first, s.second])
      assert.deepEqual(result.root.content, [s.before, s.after])
      assert.equal(result.blocks[s.hidden].parent_id, s.first)
    }
    assert.ok(ids.every(id => result.blocks[id].parent_id === s.after))
    await selected(s.page, ids)
    await undo()
    await until(`${read(s.after)}.then(s => s.root.format.toggle_collapsed && !s.root.content.length)`)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
    await selected(s.page, [s.first, s.second])
    await redo()
    await order(s.after, ids)
    await selected(s.page, ids)
  }

  async function dragGroupIntoColumn(s) {
    const original = await evaluate(read(s.page))
    await dragSelection(s, row(s.after), false, 'right')
    await until(read(s.page) + '.then(s => s.root.content.some(id => s.blocks[id].type === "column_list"))')
    const result = await evaluate(read(s.page))
    const columnList = result.root.content[1]
    const [left, right] = result.blocks[columnList].content
    assert.deepEqual(result.blocks[left].content, [s.after])
    assert.deepEqual(result.blocks[right].content, [s.first, s.second])
    await selected(s.page, [s.first, s.second])
    await undo()
    await order(s.page, original.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
  }

  async function dragGroupToPage(s, copy) {
    const original = await evaluate(read(s.page))
    const destination = await evaluate(read(s.destination))
    const target = find(`[data-sidebar-${copy ? 'favorite' : 'page'}-id="${s.destination}"]`)
    await dragSelection(s, target, copy, undefined,
      () => until(`${target}?.dataset.sidebarBlockDrop === ${q(copy ? 'copy' : 'move')}`))
    await until(`${read(s.destination)}.then(s => s.root.content.length === 3)`)
    await until(`!${target}?.hasAttribute('data-sidebar-block-drop') && Boolean(${find(`[data-editor-page-id="${s.page}"]`)})`)
    const after = await evaluate(read(s.destination))
    const ids = after.root.content.slice(1)
    assert.equal(after.root.content[0], destination.root.content[0])
    assert.deepEqual(ids.map(id => after.blocks[id].properties), [s.first, s.second].map(id => original.blocks[id].properties))
    if (copy) {
      assert.ok(ids.every(id => !original.blocks[id]))
      assert.notEqual(after.blocks[ids[0]].content[0], s.hidden)
      assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
    } else {
      assert.deepEqual(ids, [s.first, s.second])
      await order(s.page, [s.before, s.after])
      assert.equal(after.blocks[s.hidden].parent_id, s.first)
    }
    await undo()
    await order(s.destination, destination.root.content)
    await order(s.page, original.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
    if (!copy) {
      await dragSelection({ ...s, second: s.before }, target, false, undefined,
        () => until(`${target}?.dataset.sidebarBlockDrop === 'move'`))
      await order(s.destination, [...destination.root.content, s.before])
      await order(s.page, [s.first, s.second, s.after])
      await undo()
      await order(s.destination, destination.root.content)
      await order(s.page, original.root.content)
    }
  }

  async function duplicate(s, route) {
    const original = await evaluate(read(s.page))
    if (route === 'shortcut') {
      await key('d', 'KeyD', 68, mod)
    } else {
      if (route === 'handle') {
        // Use the other selected member, away from the current keyboard selection head.
        const grip = row(s.second) + '.querySelector("button[draggable]")'
        await move(await point(row(s.second)))
        const p = await point(grip)
        await until(`${grip}.contains(document.elementFromPoint(${p.x}, ${p.y}))`)
        await click(p)
      } else {
        await key('/', 'Slash', 191, mod)
      }
      const button = find('button[data-action="duplicate"]')
      await until(button + '?.textContent.includes("Duplicate")')
      await click(await point(button))
    }

    await until(read(s.page) + '.then(s => s.root.content.length > 4)')
    const result = await evaluate(read(s.page))
    const [, , , firstCopy, secondCopy] = result.root.content
    assert.deepEqual(result.root.content, [s.before, s.first, s.second, firstCopy, secondCopy, s.after])
    const seen = new Set(Object.keys(original.blocks))
    function compareCopy(source, copy, parent) {
      assert.ok(copy && !seen.has(copy), 'Each copied descendant needs its own new ID')
      seen.add(copy)
      const a = original.blocks[source], b = result.blocks[copy]
      assert.equal(b.parent_id, parent)
      assert.deepEqual([b.type, b.alive, b.properties, b.format], [a.type, a.alive, a.properties, a.format])
      assert.equal(b.content.length, a.content.length)
      a.content.forEach((child, i) => compareCopy(child, b.content[i], copy))
    }
    compareCopy(s.first, firstCopy, s.page)
    compareCopy(s.second, secondCopy, s.page)
    for (const [id, state] of Object.entries(treeState(original))) {
      if (id !== s.page) assert.deepEqual(treeState(result)[id], state, 'Original row ' + id)
    }
    await selected(s.page, [firstCopy, secondCopy])
    await undo()
    await order(s.page, original.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
    await selected(s.page, [s.first, s.second])
    await redo()
    await order(s.page, result.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(result))
    await selected(s.page, [firstCopy, secondCopy])
  }

  async function duplicateHistory(s, manualSelection) {
    const originals = [s.first, s.second]
    const duplicateKey = () => key('d', 'KeyD', 68, mod)
    const editor = find('[data-editor-page-id="' + s.page + '"]')
    const rendered = `[...${editor}.querySelectorAll('[data-block-id]')].map(row => row.dataset.blockId)`
    let firstCopies
    await duplicateKey()
    if (manualSelection) {
      await until(read(s.page) + '.then(s => s.root.content.length === 6)')
      firstCopies = (await evaluate(read(s.page))).root.content.slice(3, 5)
      await selected(s.page, firstCopies)
    }
    // The rapid case sends the second shortcut without polling the DOM or database.
    await duplicateKey()
    await until(read(s.page) + '.then(s => s.root.content.length === 8)')
    const all = (await evaluate(read(s.page))).root.content
    firstCopies ??= all.slice(3, 5)
    const secondCopies = all.slice(5, 7)
    const base = [s.before, ...originals, s.after]
    const once = [s.before, ...originals, ...firstCopies, s.after]
    assert.deepEqual(all, [s.before, ...originals, ...firstCopies, ...secondCopies, s.after])
    assert.equal(new Set(all).size, all.length)
    try {
      await selected(s.page, secondCopies)
    } catch (cause) {
      const observed = await evaluate(`[...${editor}.querySelectorAll('[data-block-id]')]
        .filter(el => el.classList.contains('bg-[var(--accent-blue)]/14'))
        .map(el => el.dataset.blockId)`)
      const positions = observed.map(id => all.indexOf(id) + 1)
      throw new Error('After two duplicates, expected rows 6 and 7 selected, observed ' + q(positions), {cause})
    }

    if (manualSelection) {
      const field = row(s.after) + '.querySelector(".ln-pm-editor")'
      await click(await point(field))
      await until('document.activeElement === ' + field)
      await escape()
      await selected(s.page, [s.after])
    }

    for (const [step, shortcut, expectedOrder, expectedGroup] of [
      ['first Undo', undo, once, firstCopies],
      ['second Undo', undo, base, originals],
      ['first Redo', redo, once, firstCopies],
      ['second Redo', redo, all, secondCopies]
    ]) {
      try {
        await shortcut()
        await order(s.page, expectedOrder)
        // An unrelated selection can match before the renderer receives the history update.
        await until(`JSON.stringify(${rendered}) === ${q(q(expectedOrder))}`)
        await selected(s.page, manualSelection ? [s.after] : expectedGroup)
      } catch (cause) {
        throw new Error('Duplicate history failed at ' + step, {cause})
      }
    }
  }

  async function indent(s, outdent) {
    const original = treeState(await evaluate(read(s.page)))
    await key('Tab', 'Tab', 9, outdent ? shift : 0)
    const group = [s.first, s.second]
    await order(s.before, outdent ? [] : group)
    await order(s.page, outdent ? [s.before, ...group, s.after] : [s.before, s.after])
    const {blocks} = await evaluate(read(s.page))
    for (const id of group) assert.equal(blocks[id].parent_id, outdent ? s.page : s.before)
    await selected(s.page, group)
    await undo()
    await order(s.before, outdent ? group : [])
    assert.deepEqual(treeState(await evaluate(read(s.page))), original)
  }

  async function reorder(s, down) {
    const original = await evaluate(read(s.page))
    const group = [s.first, s.second]
    const moved = down ? [s.before, s.after, ...group] : [...group, s.before, s.after]
    await arrow(down, mod | shift)
    await order(s.page, moved)
    await selected(s.page, group)
    const history = await evaluate(recent)
    await arrow(down, mod | shift)
    await delay(350) // Give an erroneous second move time to reach SQLite.
    assert.deepEqual((await evaluate(read(s.page))).root.content, moved)
    assert.deepEqual(await evaluate(recent), history, 'Moving past the boundary must leave history intact')
    await selected(s.page, group)
    await undo()
    await order(s.page, original.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
  }

  const menu = find('[data-editor-menu="block"]')
  async function clickControl(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  async function openMenu() {
    await key('/', 'Slash', 191, mod)
    await until(menu + '?.checkVisibility()')
  }
  const action = id => menu + '?.querySelector(' + q('[data-action="' + id + '"]') + ')'

  async function dismissMenu(s) {
    await openMenu()
    await until(menu + '?.innerText.split(/\\n/).some(line => line.trim() === "2 blocks")')
    await escape()
    await until('!' + menu)
    await selected(s.page, [s.first, s.second])
  }

  async function deleteGroup(s) {
    const original = await evaluate(read(s.page))
    await openMenu()
    await clickControl(action('delete'))
    await order(s.page, [s.before, s.after])
    for (const id of [s.first, s.second]) {
      assert.equal((await evaluate(read(id))).root.alive, false, 'Deleted root must be in trash')
    }
    await undo()
    await order(s.page, original.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
  }

  async function colorGroup(s) {
    const original = treeState(await evaluate(read(s.page)))
    await openMenu()
    await clickControl(menu + '?.querySelector("[data-submenu=color]")')
    await clickControl(find('[data-action-submenu] button:has(.ln-color-blue)'))
    await until(read(s.page) + `.then(({blocks}) => ${q([s.first, s.second])}.every(id => blocks[id].format.block_color === "blue"))`)
    const expected = structuredClone(original)
    for (const id of [s.first, s.second]) expected[id][5].block_color = 'blue'
    assert.deepEqual(treeState(await evaluate(read(s.page))), expected)
    await undo()
    await until(read(s.first) + '.then(b => !b.root.format.block_color)')
    assert.deepEqual(treeState(await evaluate(read(s.page))), original)
  }

  async function moveGroup(s) {
    const original = await evaluate(read(s.page))
    const dest = await evaluate(read(s.destination))
    await openMenu()
    await clickControl(action('move_to'))
    const input = find('dialog[open] input[placeholder="Move page or block to..."]')
    await until('document.activeElement === ' + input)
    await command('Input.insertText', {text: 'Group move destination'})
    await clickControl('[...document.querySelectorAll("dialog[open] button")].find(el => el.textContent.trim() === "Group move destination")')
    await order(s.destination, [...dest.root.content, s.first, s.second])
    await order(s.page, [s.before, s.after])
    const moved = await evaluate(read(s.destination))
    for (const id of [s.first, s.second]) assert.equal(moved.blocks[id].parent_id, s.destination)
    await until('!' + input)
    await undo()
    await order(s.page, original.root.content)
    assert.deepEqual(treeState(await evaluate(read(s.page))), treeState(original))
    assert.deepEqual(treeState(await evaluate(read(s.destination))), treeState(dest))
  }

  async function duplicateDatabase(s) {
    const bundle = format => 'window.topia.getDatabaseBundle(' + q(format.collection_id) + ', ' + q(format.view_ids) + ')'
    const originalFormat = (await evaluate(read(s.second))).root.format
    const original = await evaluate(bundle(originalFormat))
    await key('d', 'KeyD', 68, mod)
    await until(read(s.page) + '.then(s => s.root.content.length === 6)')
    const {root, blocks} = await evaluate(read(s.page))
    const [, , , firstCopy, dbCopy] = root.content
    assert.deepEqual(root.content, [s.before, s.first, s.second, firstCopy, dbCopy, s.after])
    await selected(s.page, [firstCopy, dbCopy])
    const copyFormat = blocks[dbCopy].format
    assert.notEqual(copyFormat.collection_id, original.collection.id)
    const copy = await evaluate(bundle(copyFormat))
    assert.equal(copy.collection.id, copyFormat.collection_id)
    assert.equal(copy.collection.parent_id, dbCopy)
    assert.deepEqual(copy.collection.schema, original.collection.schema)
    assert.equal(copy.views.length, 1)
    const [view] = copy.views
    assert.deepEqual(copyFormat.view_ids, [view.id])
    assert.ok(!originalFormat.view_ids.includes(view.id))
    assert.equal(view.collection_id, copy.collection.id)
    assert.equal(view.type, original.views[0].type)
    assert.equal(copy.rows.length, 2)
    const copiedIds = new Set(copy.rows.map(row => row.id))
    assert.equal(copiedIds.size, 2)
    for (const source of original.rows) {
      assert.ok(!copiedIds.has(source.id), 'Source and copied row IDs must be disjoint')
      const clone = copy.rows.find(row => row.properties.note === source.properties.note)
      assert.ok(clone)
      assert.deepEqual(clone.properties, source.properties)
      assert.equal(clone.parent_id, copy.collection.id)
    }

    const record = copy.rows.find(row => row.properties.note === 'Original note')
    const cell = find('[data-block-id="' + dbCopy + '"] [data-row-id="' + record.id + '"][data-property-id="note"]')
    await clickControl(cell)
    await key('Enter', 'Enter', 13)
    await until('document.activeElement === ' + cell + '.querySelector("textarea[data-cell-editor]")')
    await key('a', 'KeyA', 65, mod)
    await command('Input.insertText', {text: 'Edited copy'})
    await key('Enter', 'Enter', 13)
    await until(bundle(copyFormat) + `.then(b => b.rows.find(r => r.id === ${q(record.id)}).properties.note === "Edited copy")`)
    assert.deepEqual((await evaluate(bundle(originalFormat))).rows, original.rows)
  }

  const failures = []
  for (const [name, backwards, fixture, exercise] of [
    ['Mod+D', false, false, s => duplicate(s, 'shortcut')],
    ['Mod+/ menu Duplicate', true, false, s => duplicate(s, 'menu')],
    ['Selected handle Duplicate', true, false, s => duplicate(s, 'handle')],
    ['Rapid duplicates follow both generations through history', false, false, s => duplicateHistory(s, false)],
    ['Manual selection survives both duplicate history entries', true, false, s => duplicateHistory(s, true)],
    ['Tab indent', true, false, s => indent(s, false)],
    ['Shift+Tab outdent', false, 'nested', s => indent(s, true)],
    ['Move up and top boundary', true, false, s => reorder(s, false)],
    ['Move down and bottom boundary', false, false, s => reorder(s, true)],
    ['Group menu label and Escape', true, false, dismissMenu],
    ['Menu Delete and Undo', false, false, deleteGroup],
    ['Menu Color and Undo', true, false, colorGroup],
    ['Menu Move to and Undo', true, 'move', moveGroup],
    ['Duplicate group with inline database', false, 'database', duplicateDatabase],
    ['Drag selection into a closed toggle and undo', true, 'drag', s => dragGroupIntoToggle(s, false)],
    ['Alt-drag selection copies into a closed toggle', false, 'drag', s => dragGroupIntoToggle(s, true)],
    ['Drag selection into one column and undo', false, false, dragGroupIntoColumn],
    ['Drag ordered selection to a sidebar page and undo', true, 'move', s => dragGroupToPage(s, false)],
    ['Alt-drag ordered selection to a favorite page and undo', false, 'move-favorite', s => dragGroupToPage(s, true)]
  ]) {
    try {
      const s = await evaluate(`(${seedPage.toString()})(${q('Block group ' + name)}, ${q(fixture)})`)
      await select(s, backwards)
      await exercise(s)
      console.log('PASS: ' + name)
    } catch (cause) {
      console.error('FAIL: ' + name, cause)
      failures.push(new Error(name, {cause}))
    }
  }
  if (failures.length) throw new AggregateError(failures, failures.map(f => f.message).join(', '))
}
