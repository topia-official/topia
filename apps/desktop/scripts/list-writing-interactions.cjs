// Run in the shared disposable Electron profile. Only the fixture setup uses direct writes.
module.exports = async function listWritingInteractions({ evaluate, until, point, click, key, command }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '中文列表键盘回归' })
    const other = []
    for (const kind of ['numbered_list', 'to_do']) {
      other.push((await api.createBlock({ parentId: page.id, type: kind })).id)
    }
    const first = await api.createBlock({ parentId: page.id, type: 'bulleted_list', title: '父项' })
    const item = await api.createBlock({ parentId: page.id, type: 'bulleted_list', title: '' })
    return { page: page.id, first: first.id, item: item.id, other }
  })()`)
  const q = JSON.stringify
  const tree = `window.topia.getBlockSubtree(${q(seed.page)})`
  const scope = `[data-editor-page-id="${seed.page}"]`
  const editor = id => `document.querySelector(${q(scope + ' [data-block-id="' + id + '"] .ln-pm-editor')})`
  const mod = await evaluate('window.topia.platform === "darwin" ? 4 : 2')
  const press = (name, code, modifiers = 0) => key(name, name, code, modifiers)
  const undo = () => key('z', 'KeyZ', 90, mod)
  const type = text => command('Input.insertText', { text })
  const title = id => `b[${q(id)}]?.properties.title?.map(s => s[0]).join('')`
  const check = expr => until(`${tree}.then(({ blocks: b, root }) => ${expr})`)
  async function caret(id, offset) {
    await until(`${tree}.then(({ root, blocks }) => {
      const active = document.activeElement, sel = getSelection()
      if (active !== ${editor(id)} || !sel.isCollapsed || !active.contains(sel.anchorNode)) return false
      const row = active.closest('[data-block-id]')
      const parent = row.parentElement.closest('[data-block-id]')?.dataset.blockId ?? root.id
      const block = blocks[${q(id)}]
      const placeholder = { text: 'Press / to insert blocks', to_do: 'To-do', numbered_list: 'List', bulleted_list: 'List' }
      if (parent !== block?.parent_id || active.dataset.placeholder !== placeholder[block.type]) return false
      const prefix = document.createRange()
      prefix.selectNodeContents(active)
      prefix.setEnd(sel.anchorNode, sel.anchorOffset)
      return prefix.toString().length === ${offset}
    })`)
  }
  const sidebar = `document.querySelector('[data-sidebar-page-id="${seed.page}"]')`
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  await until(`(() => {
    const marker = ${editor(seed.item)}?.closest('[data-block-id]')?.querySelector('[data-list-bullet]')
    const box = marker?.getBoundingClientRect()
    return box?.width === 6 && box?.height === 6
  })()`)
  await click(await point(editor(seed.item)))
  await type('甲乙')
  await press('ArrowLeft', 37)
  await press('Tab', 9)
  await check(`b[${q(seed.item)}].parent_id === ${q(seed.first)}`)
  await caret(seed.item, 1)
  await type('中')
  await check(title(seed.item) + ' === "甲中乙"')
  await press('Tab', 9, 8)
  await check(`b[${q(seed.item)}].parent_id === root.id`)
  await caret(seed.item, 2)
  await undo()
  await check(`b[${q(seed.item)}].parent_id === ${q(seed.first)}`)
  await caret(seed.item, 2)
  await type('文')
  await check(title(seed.item) + ' === "甲中文乙"')

  // Split in the middle immediately after input, then undo while the right half is focused.
  await type('字')
  await press('Enter', 13)
  await check(`b[${q(seed.first)}].content.length === 2 && ${title(seed.item)} === "甲中文字"`)
  const right = await evaluate(`${tree}.then(s => s.blocks[${q(seed.first)}].content[1])`)
  await check(`b[${q(right)}].type === "bulleted_list" && ${title(right)} === "乙"`)
  await caret(right, 0)
  await undo()
  await check(`${title(seed.item)} === "甲中文字乙" && !b[${q(right)}]`)
  await caret(seed.item, 4)
  await type('续')
  await check(title(seed.item) + ' === "甲中文字续乙"')

  // At the start of a nested item, Enter inserts a sibling above it.
  for (let i = 0; i < 5; i++) await press('ArrowLeft', 37)
  await caret(seed.item, 0)
  await press('Enter', 13)
  await check(`(() => {
    const [blank, original] = b[${q(seed.first)}].content
    return original === ${q(seed.item)} && b[blank]?.type === 'bulleted_list' &&
      !b[blank].properties.title?.length && ${title(seed.item)} === '甲中文字续乙'
  })()`)
  await caret(seed.item, 0)
  await undo()
  await check(`JSON.stringify(b[${q(seed.first)}].content) === ${q(q([seed.item]))}`)
  await caret(seed.item, 0)

  // Backspace removes the marker in place before a second press removes one indent.
  await press('Backspace', 8)
  await check(`b[${q(seed.item)}].parent_id === ${q(seed.first)} && b[${q(seed.item)}].type === "text" && ${title(seed.item)} === "甲中文字续乙"`)
  await caret(seed.item, 0)
  await press('Backspace', 8)
  await check(`b[${q(seed.item)}].parent_id === root.id && b[${q(seed.item)}].type === "text"`)
  await caret(seed.item, 0)
  await undo()
  await check(`b[${q(seed.item)}].parent_id === ${q(seed.first)} && b[${q(seed.item)}].type === "text"`)
  await caret(seed.item, 0)
  await undo()
  await check(`b[${q(seed.item)}].type === "bulleted_list"`)
  await caret(seed.item, 0)
  await press('Tab', 9, 8)
  await check(`b[${q(seed.item)}].parent_id === root.id`)
  await caret(seed.item, 0)
  await type('首')
  await check(title(seed.item) + ' === "首甲中文字续乙"')

  // Create the next item at the end. An empty nested item exits one level per Enter.
  for (let i = 0; i < 6; i++) await press('ArrowRight', 39)
  await caret(seed.item, 7)
  await press('Enter', 13)
  await check(`root.content.length === ${seed.other.length + 3}`)
  const empty = await evaluate(tree + '.then(s => s.root.content.at(-1))')
  await caret(empty, 0)
  await press('Tab', 9)
  await check(`b[${q(empty)}].parent_id === ${q(seed.item)}`)
  await caret(empty, 0)
  await press('Enter', 13)
  await check(`root.content.at(-1) === ${q(empty)} && b[${q(empty)}].type === "bulleted_list"`)
  await caret(empty, 0)
  await press('Enter', 13)
  await check(`root.content.length === ${seed.other.length + 3} && b[${q(empty)}].type === "text"`)
  await caret(empty, 0)
  await type('已退出')
  await check(title(empty) + ' === "已退出"')

  // A paragraph merged backwards keeps the caret between the two runs of text.
  for (let i = 0; i < 3; i++) await press('ArrowLeft', 37)
  await press('Backspace', 8)
  await check(`!b[${q(empty)}] && ${title(seed.item)} === "首甲中文字续乙已退出"`)
  await caret(seed.item, 7)
  await type('接')
  await check(title(seed.item) + ' === "首甲中文字续乙接已退出"')

  for (const [index, kind] of ['numbered_list', 'to_do'].entries()) {
    const id = seed.other[index]
    await click(await point(editor(id)))
    await type('继续书写')
    await press('Enter', 13)
    await check(`b[root.content[root.content.indexOf(${q(id)}) + 1]]?.type === ${q(kind)} && ${title(id)} === "继续书写"`)
    const next = await evaluate(`${tree}.then(s => s.root.content[s.root.content.indexOf(${q(id)}) + 1])`)
    await caret(next, 0)
    await press('Enter', 13)
    await check(`b[${q(next)}].type === "text"`)
    await caret(next, 0)
    await type('正文')
    await check(title(next) + ' === "正文"')
  }

  const numbered = await evaluate(`(async () => {
    const api = window.topia
    const section = await api.createBlock({parentId: ${q(seed.page)}, type: 'toggle_header_2', title: 'General Response'})
    const add = async (type, title, parentId = section.id) => (await api.createBlock({parentId, type, title})).id
    const first = await add('numbered_list', 'Motivation')
    await add('bulleted_list', 'Evidence')
    await add('bulleted_list', 'Related work')
    const second = await add('numbered_list', 'Evaluation')
    const child = await add('numbered_list', 'Dataset', second)
    await add('bulleted_list', 'Results')
    const third = await add('numbered_list', 'Comparisons')
    await add('text', '例如：AlexNet / NeRF / 3DGS')
    await add('text', '核心价值：创造问题空间。')
    const fourth = await add('numbered_list', '工程实现')
    await add('text', '')
    const restart = await add('numbered_list', 'Follow-up')
    return [first, second, child, third, fourth, restart]
  })()`)
  const markers = numbered.map(id => editor(id) + "?.parentElement?.previousElementSibling?.textContent?.trim()")
  await until(`JSON.stringify([${markers.join(',')}]) === '${JSON.stringify(['1.', '2.', 'a.', '3.', '4.', '1.'])}'`)

  // Type the markers into the editor, including a paragraph that already contains "2.".
  const sequence = await evaluate(`(async () => {
    const api = window.topia
    const section = await api.createBlock({ parentId: ${q(seed.page)}, type: 'toggle', title: '手打编号' })
    const first = await api.createBlock({ parentId: section.id, type: 'text' })
    const bullet = await api.createBlock({ parentId: first.id, type: 'bulleted_list', title: '子项' })
    const second = await api.createBlock({ parentId: section.id, type: 'text', title: '2.' })
    return { first: first.id, bullet: bullet.id, second: second.id }
  })()`)
  async function space() {
    for (const kind of ['keyDown', 'keyUp']) {
      await command('Input.dispatchKeyEvent', {type: kind, key: ' ', code: 'Space', windowsVirtualKeyCode: 32,
        ...(kind === 'keyDown' ? {text: ' '} : {})})
    }
  }
  await click(await point(editor(sequence.first)))
  await type('1.')
  await space()
  await check(`b[${q(sequence.first)}].type === 'numbered_list'`)
  await type('第一项')
  await click(await point(editor(sequence.second), 'right'))
  await caret(sequence.second, 2)
  await space()
  const marker = id => editor(id) + '?.parentElement?.previousElementSibling?.textContent?.trim()'
  await until(marker(sequence.second) + ' === "2."')
  await caret(sequence.second, 0)
  await type('第二项')
  await press('Enter', 13)
  await until(`document.activeElement?.parentElement?.previousElementSibling?.textContent.trim() === '3.'`)
  await check(title(sequence.second) + ' === "第二项"')

  // A blank child bullet under a numbered item loses only its marker on the first Backspace.
  const emptyBullet = await evaluate(`window.topia.createBlock({parentId: ${q(sequence.second)}, type: 'bulleted_list'}).then(b => b.id)`)
  await until(`Boolean(${editor(emptyBullet)})`)
  await click(await point(editor(emptyBullet)))
  await press('Backspace', 8)
  await check(`b[${q(emptyBullet)}].type === "text" && b[${q(emptyBullet)}].parent_id === ${q(sequence.second)}`)
  await caret(emptyBullet, 0)
  await type('继续写')
  await check(title(emptyBullet) + ' === "继续写"')
  const alpha = await evaluate(`window.topia.createBlock({parentId: ${q(seed.page)}, type: 'text',
    format: {block_color: 'blue'}}).then(b => b.id)`)
  await until(`Boolean(${editor(alpha)})`)
  await click(await point(editor(alpha)))
  await type('a.')
  await space()
  await until(marker(alpha) + ' === "a."')
  await until(`getComputedStyle(${editor(alpha)}).color === getComputedStyle(${editor(alpha)}.parentElement.previousElementSibling).color`)
  const activeMarker = 'document.activeElement?.parentElement?.previousElementSibling?.textContent.trim()'
  for (const next of ['b.', 'c.', 'd.']) {
    await type('一项')
    await press('Enter', 13)
    await until(activeMarker + ' === ' + q(next))
  }
  await check(`b[${q(alpha)}].format.list_format === 'letters' &&
    root.content.slice(-4).every(id => b[id].format.list_format === 'letters')`)

  // Start a fresh numbered list and nest it using the same keys as a writer.
  const firstLevel = await evaluate(`(async () => {
    const api = window.topia
    await api.createBlock({parentId: ${q(seed.page)}, type: 'divider'})
    return (await api.createBlock({parentId: ${q(seed.page)}, type: 'numbered_list'})).id
  })()`)
  await until(marker(firstLevel) + ' === "1."')
  await click(await point(editor(firstLevel)))
  for (const [sibling, nested] of [['2.', 'a.'], ['b.', 'i.'], ['ii.', '1.']]) {
    await type('条目')
    await press('Enter', 13)
    await until(activeMarker + ' === ' + q(sibling))
    await press('Tab', 9)
    await until(activeMarker + ' === ' + q(nested))
  }
  await press('Tab', 9, 8)
  await until(activeMarker + ' === "ii."')
  for (const next of ['iii.', 'iv.']) {
    await type('同级')
    await press('Enter', 13)
    await until(activeMarker + ' === ' + q(next))
  }
}
