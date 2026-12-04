const assert = require('node:assert/strict')

module.exports = async function pageOutline({ command, evaluate, until, point, click, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '长页面目录' })
    const add = (parentId, type, title, format) => api.createBlock({ parentId, type, title, format })
    const outline = await add(page.id, 'table_of_contents')
    const first = await add(page.id, 'header', '第一节')
    const subpage = await api.createPage({ parentId: page.id, parentTable: 'block', title: '独立子页' })
    const excluded = await add(subpage.id, 'header', '独立子页的章节')
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '项目记录' })
    const row = await api.createDatabaseRow(collection.id, {}, '预览里的长文')
    await add(row.id, 'header', '记录第一节')
    for (let i = 0; i < 40; i++) {
      await add(page.id, 'text', '正文段落 ' + i)
      await add(row.id, 'text', '记录段落 ' + i)
    }
    const outer = await add(page.id, 'toggle', '折叠外层', {toggle_collapsed: true})
    const inner = await add(outer.id, 'toggle', '折叠内层', {toggle_collapsed: true})
    const target = await add(inner.id, 'heading_4', '隐藏章节')
    const rowLast = await add(row.id, 'sub_header', '记录第二节')
    for (let i = 0; i < 20; i++) {
      await add(page.id, 'text', '正文附录 ' + i)
      await add(row.id, 'text', '记录附录 ' + i)
    }
    return { page: page.id, first: first.id, outline: outline.id, excluded: excluded.id, outer: outer.id, inner: inner.id,
      target: target.id, database: block.id, row: row.id, rowLast: rowLast.id }
  })()`)
  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const editor = id => `[data-editor-page-id="${id}"]`
  const block = id => `[data-block-id="${id}"]`
  const main = editor(seed.page)
  const peek = editor(seed.row)
  const pane = name => el(`[data-page-find-scope="${name}"]`)
  const trigger = scope => el(`${scope} [data-page-outline]`)
  const panel = scope => `${scope} nav[aria-label="On this page"]`
  const link = (scope, id) => el(`${scope} [data-outline-link="${id}"]`)
  const inline = `${main} ${block(seed.outline)} [data-inline-outline]`
  const headingBody = id => el(`${block(id)} > [tabindex="-1"]`)
  const subtree = `window.topia.getBlockSubtree(${q(seed.page)})`
  const latestTransaction = 'window.topia.getRecentTransactions(1).then(records => records[0].id)'
  const active = expr => `document.activeElement === ${expr}`
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }

  function visible(expr, scroller) {
    return `(() => {
      const target = ${expr}?.getBoundingClientRect()
      const viewport = ${scroller}.getBoundingClientRect()
      return target && target.top >= viewport.top && target.bottom <= viewport.bottom
    })()`
  }

  await command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  try {
    await press(el(`[data-sidebar-page-id="${seed.page}"]`))
    await until(`Boolean(${trigger(main)}) && Boolean(${link(inline, seed.target)})`)
    assert.equal(await evaluate(link(inline, seed.excluded)), null)
    assert.ok(await evaluate(`parseFloat(getComputedStyle(${link(inline, seed.target)}).paddingInlineStart) >
      parseFloat(getComputedStyle(${link(inline, seed.first)}).paddingInlineStart)`))
    assert.equal(await evaluate(headingBody(seed.target)), null)
    const originalTxn = await evaluate(latestTransaction)
    await press(link(inline, seed.target))
    await until(`${active(headingBody(seed.target))} && ${visible(headingBody(seed.target), pane('page'))}`)
    await until(el(block(seed.target)) + '?.dataset.outlineHeading === "4"')
    const saved = await evaluate(subtree)
    assert.equal(saved.blocks[seed.outer].format.toggle_collapsed, true)
    assert.equal(saved.blocks[seed.inner].format.toggle_collapsed, true)
    assert.equal(await evaluate(latestTransaction), originalTxn, 'Reading the outline must leave history alone')

    await press(trigger(main))
    await until(`${link(panel(main), seed.target)}?.getAttribute('aria-current') === 'location'`)
    await escape()
    await until(`${active(trigger(main))} && !${el(panel(main))}`)
    await key('Enter', 'Enter', 13)
    await until(`Boolean(${el(panel(main))})`)
    await key('Tab', 'Tab', 9)
    await until(active(link(panel(main), seed.first)))
    await key('ArrowDown', 'ArrowDown', 40)
    await until(active(link(panel(main), seed.target)))
    await key('Home', 'Home', 36)
    await key('Enter', 'Enter', 13)
    await until(`${active(headingBody(seed.first))} && !${el(panel(main))}`)

    await press(link(inline, seed.target))
    await press(el(`${block(seed.target)} .ln-pm-editor`))
    await escape()
    await key('d', 'KeyD', 68, mod)
    await until(`${subtree}.then(tree => tree.blocks[${q(seed.inner)}].content.length === 2)`)
    await key('z', 'KeyZ', 90, mod)
    await until(`${subtree}.then(tree => tree.blocks[${q(seed.inner)}].content.length === 1)`)
    await press(el(`${block(seed.outer)} button[aria-expanded="true"]`))
    await until(`!${headingBody(seed.target)}`)
    assert.equal((await evaluate(subtree)).blocks[seed.outer].format.toggle_collapsed, true)

    await evaluate(`window.topia.updateBlockProperties(${q(seed.target)}, { title: [['改名后的三级标题']] })`)
    await until(`${link(inline, seed.target)}?.textContent === '改名后的三级标题'`)
    const ordered = `${el(inline)}.querySelector('button')?.dataset.outlineLink`
    await evaluate(`window.topia.moveBlock({ blockId: ${q(seed.first)}, targetParentId: ${q(seed.page)},
      targetParentTable: 'block', afterId: ${q(seed.outer)} })`)
    await until(`${ordered} === ${q(seed.target)}`)
    await evaluate(`window.topia.moveBlock({ blockId: ${q(seed.first)}, targetParentId: ${q(seed.page)},
      targetParentTable: 'block', afterId: ${q(seed.outline)} })`)
    await until(`${ordered} === ${q(seed.first)}`)
    await evaluate(`window.topia.updateBlockFormat(${q(seed.page)}, { page_locked: true })`)
    await until(`!${el(`${block(seed.first)} .ln-pm-editor[contenteditable="true"]`)}`)
    await press(link(inline, seed.target))
    await until(active(headingBody(seed.target)))
    await evaluate(`window.topia.updateBlockFormat(${q(seed.page)}, { page_locked: false })`)
    await until(`!${headingBody(seed.target)} && Boolean(${el(`${block(seed.first)} .ln-pm-editor[contenteditable="true"]`)})`)

    const menu = el('button[title="页面样式与设置"]')
    const outlineSetting = '[...document.querySelectorAll("button[aria-pressed]")].find(button => button.textContent.startsWith("Page outline"))'
    await press(menu)
    await press(outlineSetting)
    await until(`!${trigger(main)} && Boolean(${link(inline, seed.target)})`)
    assert.equal((await evaluate(subtree)).root.format.page_hide_outline, true)
    await press(outlineSetting)
    await escape()
    await until(`Boolean(${trigger(main)})`)

    await evaluate(`${pane('page')}.scrollTop = 0`)
    const recordOpener = el(`${block(seed.database)} [data-table-row-id="${seed.row}"] button[aria-label="Open record"]`)
    const recordPoint = await point(recordOpener)
    const hit = `document.elementFromPoint(${recordPoint.x}, ${recordPoint.y})`
    assert.equal(await evaluate(`${recordOpener}.contains(${hit})`), true,
      'Expected the record opener at the pointer, hit ' + await evaluate(`${hit}?.outerHTML.slice(0, 180)`))
    await click(recordPoint)
    await until(`Boolean(${trigger(peek)})`)
    const pageScroll = await evaluate(`${pane('page')}.scrollTop`)
    await press(trigger(peek))
    assert.equal(await evaluate(link(panel(peek), seed.target)), null, 'Record lists only its own headings')
    await press(link(panel(peek), seed.rowLast))
    await until(`${active(headingBody(seed.rowLast))} && ${visible(headingBody(seed.rowLast), pane('peek'))}`)
    assert.equal(await evaluate(`${pane('page')}.scrollTop`), pageScroll, 'Record navigation scrolled the underlying page')
    await press(trigger(main))
    await press(link(panel(main), seed.first))
    await until(active(headingBody(seed.first)))
    assert.ok(await evaluate(visible(headingBody(seed.rowLast), pane('peek'))), 'Main navigation scrolled the record')
    await press(el('aside[data-record-peek="side"] button[aria-label="Close record"]'))
    await until(`!${el('aside[data-record-peek="side"]')}`)
  } finally {
    await command('Emulation.setEmulatedMedia', { features: [] })
  }
}
