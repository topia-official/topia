const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')

module.exports = async function ({ evaluate, until, point, move, click, command, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Header fixture' })
    const body = await api.createBlock({ parentId: page.id, type: 'text', title: 'Header body' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: 'Header records' })
    const original = [['记录 '], ['粗体', [['b']]], [' 与 '], ['指南', [['a', 'https://example.org/guide']]], ['旧']]
    const row = await api.createDatabaseRow(db.collection.id, { title: original })
    return { page: page.id, row: row.id, body: body.id, original }
  })()`)
  const q = JSON.stringify
  const select = selector => 'document.querySelector(' + q(selector) + ')'
  const tree = id => 'window.topia.getBlockSubtree(' + q(id) + ')'
  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  await press(select(`[data-sidebar-page-id="${seed.page}"]`))

  const cell = `[role="gridcell"][data-row-id="${seed.row}"][data-property-id="title"]`
  const cellInput = select(cell + ' [data-cell-editor]')
  await press(select(cell))
  await key('F2', 'F2', 113)
  await until(`document.activeElement === ${cellInput} && ${select(cell)}.dataset.editing === 'true'`)
  await evaluate(`${cellInput}.setSelectionRange(0, 0)`)
  await command('Input.insertText', { text: '新 ' })
  await evaluate(`(() => { const field = ${cellInput}; field.setSelectionRange(field.value.length - 1, field.value.length) })()`)
  await command('Input.insertText', { text: '稿' })
  await key('Tab', 'Tab', 9)
  const gridTitle = [['新 记录 '], ...seed.original.slice(1, -1), ['稿']]
  await until(`${tree(seed.row)}.then(s => JSON.stringify(s.root.properties.title) === ${q(q(gridTitle))})`)

  for (const [id, inDrawer] of [[seed.page, false], [seed.row, true]]) {
    if (inDrawer) await press(select(`[role="gridcell"][data-row-id="${id}"] button[aria-label="Open record"]`))
    const root = `[data-page-header="${id}"]`
    const field = select(root + ' textarea[aria-label="Page title"]')
    const el = suffix => select(root + ' ' + suffix)
    const button = label => `[...document.querySelectorAll(${q(root + ' button')})].find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === ${q(label)})`
    const read = tree(id)
    await press(field)
    if (inDrawer) {
      await until(`${field}.value === '新 记录 粗体 与 指南稿'`)
      await evaluate(`${field}.setSelectionRange(6, 6)`)
      await command('Input.insertText', { text: '加' })
      await evaluate(`${field}.blur()`)
      const renamed = gridTitle.map(([text, marks]) => text === '粗体' ? ['粗加体', marks] : marks ? [text, marks] : [text])
      await until(`${read}.then(s => JSON.stringify(s.root.properties.title) === ${q(q(renamed))})`)
      await press(field)
    }
    const baseHeight = await evaluate(field + '.clientHeight')
    const long = '跨语言标题 Long title 🚀 '.repeat(16)
    await evaluate(field + '.select()')
    await command('Input.insertText', { text: long })
    await until(`${field}.clientHeight > ${baseHeight} * 2 && ${field}.scrollHeight <= ${field}.clientHeight + 1`)
    await evaluate(`${field}.setSelectionRange(0, 0)`)
    await key('ArrowDown', 'ArrowDown', 40)
    await until(`document.activeElement === ${field} && ${field}.selectionStart > 0 && ${field}.selectionStart < ${field}.value.length`)
    await key('ArrowDown', 'ArrowDown', 40, 8)
    await until(`document.activeElement === ${field} && ${field}.selectionEnd > ${field}.selectionStart`)
    await evaluate(`${field}.setSelectionRange(${field}.value.length, ${field}.value.length)`)

    // Use Chromium's composition pipeline, then probe both navigation keys while preedit is active.
    await command('Input.imeSetComposition', { text: '输入', selectionStart: 2, selectionEnd: 2 })
    await until(field + '.value.endsWith("输入")')
    await evaluate(`(() => {
      for (const [key, code] of [['Enter', 13], ['ArrowDown', 40]]) {
        const event = new KeyboardEvent('keydown', { key, keyCode: code, bubbles: true, cancelable: true })
        if (!${field}.dispatchEvent(event)) throw new Error('Title consumed a composing ' + key)
      }
    })()`)
    await until('document.activeElement === ' + field)
    await command('Input.insertText', { text: '输入法' })
    const expected = long + '输入法'
    await until(field + '.value === ' + q(expected))
    await key(inDrawer ? 'ArrowDown' : 'Enter', inDrawer ? 'ArrowDown' : 'Enter', inDrawer ? 40 : 13)
    await until(read + '.then(s => s.root.properties.title?.[0]?.[0] === ' + q(expected) + ')')
    const bodyId = inDrawer
      ? await evaluate(read + '.then(s => s.root.content.length === 1 && s.root.content[0])')
      : seed.body
    assert.ok(bodyId, 'Empty record must create exactly one body block')
    const body = select(`[data-block-id="${bodyId}"] .ln-pm-editor`)
    await until('document.activeElement === ' + body)

    // Shortening the draft also shrinks the header. Exercise the other key with an existing body.
    await press(field)
    await evaluate(field + '.select()')
    await command('Input.insertText', { text: 'Short' })
    await until(field + '.clientHeight <= ' + (baseHeight + 1))
    await key(inDrawer ? 'Enter' : 'ArrowDown', inDrawer ? 'Enter' : 'ArrowDown', inDrawer ? 13 : 40)
    await until('document.activeElement === ' + body)
    await until(read + '.then(s => s.root.properties.title?.[0]?.[0] === "Short")')

    await press(field)
    await evaluate(`window.topia.updateBlockProperties(${q(id)}, { title: [['External title']] })`)
    await until(`${field}.defaultValue === 'External title' && ${field}.value === 'Short'`)
    await press(body)
    assert.equal(await evaluate(`${read}.then(s => s.root.properties.title[0][0])`), 'External title')

    await press(button('Add icon'))
    const iconDialog = root + ' [role="dialog"][aria-label="Choose icon"]'
    const search = select(iconDialog + ' input[type="search"]')
    const options = 'Array.from(document.querySelectorAll(' + q(iconDialog + ' [data-icon-value]') + '), b => b.dataset.iconValue)'
    await until('document.activeElement === ' + search)
    assert.equal(await evaluate('getComputedStyle(' + select(iconDialog + ' [data-icon-value]') + ').fontSize'), '24px')
    for (const [query, firstMatch] of [
      ['火箭', '🚀'], ['  RoCkEt  ', '🚀'], ['🗂', '🗂️'], ['不存在的表情', null], ['🚀', '🚀']
    ]) {
      await evaluate(search + '.select()')
      await command('Input.insertText', { text: query })
      try {
        await until(firstMatch ? `${options}[0] === ${q(firstMatch)}` : `${options}.length === 0`)
      } catch (error) {
        console.error('Icon query and first results:', query, await evaluate(search + '.value'), (await evaluate(options)).slice(0, 10))
        throw error
      }
      const empty = select(iconDialog + ' [role="status"]')
      if (firstMatch) assert.equal(await evaluate('Boolean(' + empty + ')'), false)
      else assert.equal(await evaluate(empty + '?.textContent'), 'No matching emoji')
    }
    await press(select(iconDialog + ' [data-icon-value="🚀"]'))
    await until(read + '.then(s => s.root.format.page_icon === "🚀")')
    const hero = el('[data-page-hero-icon]')
    await until(`${hero}?.getBoundingClientRect().width === 78 && ${hero}.getBoundingClientRect().height === 78`)
    const colors = await evaluate(`(() => {
      const icon = ${hero}
      const original = icon.style.colorScheme
      const colors = ['light', 'dark'].map(theme => {
        icon.style.colorScheme = theme
        return getComputedStyle(icon).color
      })
      icon.style.colorScheme = original
      return colors
    })()`)
    for (const color of colors) assert.match(color, /^rgb\(/, 'The page icon must use opaque foreground color in ' + root)
    await press(button('Change icon'))
    await escape()
    await until(`!${el('[role="dialog"]')} && document.activeElement === ${button('Change icon')}`)

    await press(button('Add cover'))
    await press(button('Ocean'))
    await until(read + '.then(s => s.root.format.page_cover?.includes("#2c3e50"))')
    const bannerSelector = `button[data-page-cover="${id}"]`
    const banner = select(bannerSelector)
    const coverDialog = el('[role="dialog"][aria-label="Choose cover"]')
    await until(`${banner}?.style.backgroundImage.startsWith('linear-gradient')`)
    if (!inDrawer && await evaluate('document.documentElement.dataset.desktopAppearance === "soft"')) {
      await until(`(() => {
        const banner = ${banner}, icon = ${hero}
        const cover = banner.getBoundingClientRect()
        const badge = icon.getBoundingClientRect()
        const title = ${field}.getBoundingClientRect()
        return getComputedStyle(banner).borderTopLeftRadius === '15px' &&
          Math.abs(cover.left - title.left) <= 1 && Math.abs(cover.right - title.right) <= 1 &&
          cover.top < badge.top && badge.top < cover.bottom && badge.bottom < title.top
      })()`)
    }
    await press(banner)
    await until(`Boolean(${coverDialog}) && ${banner}.getAttribute('aria-expanded') === 'true'`)
    await escape()
    await until(`!${coverDialog} && document.activeElement === ${banner}`)

    // Supply a real file to the Chromium chooser without opening a system dialog.
    const pngPath = join(process.env.TOPIA_SMOKE_DIR, 'cover.png')
    writeFileSync(pngPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwSrkEAAI0AWmdKfYNAAAAAElFTkSuQmCC', 'base64'))
    await press(banner)
    await command('Page.setInterceptFileChooserDialog', { enabled: true })
    try {
      await press(button('Upload image'))
      const { root: doc } = await command('DOM.getDocument')
      const { nodeId } = await command('DOM.querySelector', { nodeId: doc.nodeId, selector: root + ' input[type=file]' })
      await command('DOM.setFileInputFiles', { nodeId, files: [pngPath] })
    } finally {
      await command('Page.setInterceptFileChooserDialog', { enabled: false })
    }
    await until(read + '.then(s => s.root.format.page_cover?.startsWith("topia-asset://"))')
    const uploaded = await evaluate(read + '.then(s => s.root.format.page_cover)')
    const image = select(bannerSelector + ' img')
    await until(`${image}?.complete && ${image}.naturalWidth > 0`)
    await press(image)
    await until('Boolean(' + coverDialog + ')')

    // Lock while the picker is open, then attempt to reopen it with a native pointer click.
    await evaluate(`window.topia.updateBlockFormat(${q(id)}, { page_locked: true })`)
    await until(`${banner}?.disabled && !${coverDialog} && ${field}.readOnly`)
    await press(image)
    assert.equal(await evaluate('Boolean(' + coverDialog + ')'), false, 'Locked cover opened a picker in ' + root)
    assert.equal(await evaluate(read + '.then(s => s.root.format.page_cover)'), uploaded)

    await evaluate(`window.topia.updateBlockFormat(${q(id)}, { page_locked: false })`)
    await until(`!${banner}.disabled && !${field}.readOnly`)
    await press(image)
    await until('Boolean(' + coverDialog + ')')
    await press(button('Mint'))
    await until(read + '.then(s => s.root.format.page_cover?.includes("#84fab0"))')
    await until(`!${image} && !${coverDialog}`)
    await press(button('Change cover'))
    await until('Boolean(' + el('[role="dialog"]') + ')')
    await click(await point(field, 'right'))
    await until(`!${el('[role="dialog"]')} && document.activeElement === ${field}`)
    await press(button('Change cover'))
    await press(button('Remove cover'))
    await until(read + '.then(s => !s.root.format.page_cover)')
    // A persisted write can precede the renderer's subtree refresh. Wait for the
    // same header to render without its cover before measuring the icon trigger.
    await until(`Boolean(${button('Add cover')}) && !${el('[role="dialog"]')}`)
    const opener = button('Change icon')
    await until(`${opener}?.getAttribute('aria-expanded') === 'false'`)
    const pos = await point(opener)
    await move(pos)
    const hit = await evaluate(`(() => {
      const target = document.elementFromPoint(${pos.x}, ${pos.y})
      return ${opener}?.contains(target) ? 'icon trigger' : target?.outerHTML.slice(0, 180)
    })()`)
    assert.equal(hit, 'icon trigger', 'Change icon hit target after removing the cover in ' + root)
    await click(pos)
    await until(`${opener}?.getAttribute('aria-expanded') === 'true' && Boolean(${select(iconDialog)})`)
    assert.equal(await evaluate(search + '.value'), '', 'Reopening starts with all emoji')
    await press(button('Remove icon'))
    await until(read + '.then(s => !s.root.format.page_icon)')

    if (inDrawer) continue
    const option = value => select(iconDialog + ' [data-icon-value=' + q(value) + ']')
    const categories = iconDialog + ' [aria-label="Icon categories"]'
    const category = label => '[...document.querySelectorAll(' + q(categories + ' button') + ')].find(b => b.textContent.trim() === ' + q(label) + ')'
    const setSelect = async (label, value) => {
      const selectBox = select(iconDialog + ' select[aria-label=' + q(label) + ']')
      await until('Boolean(' + selectBox + ')')
      await evaluate(`${selectBox}.value = ${q(value)}; ${selectBox}.dispatchEvent(new Event('change', { bubbles: true }))`)
    }
    await press(button('Add icon'))
    await press(category('Recent'))
    await until('Boolean(' + option('🚀') + ')')
    await press(button('Random icon'))
    await until(read + '.then(s => s.root.format.page_icon === "🚀")')
    assert.equal(await evaluate(select(iconDialog) + '.matches(":popover-open")'), true)
    await press(category('Food & Drink'))
    await until('Boolean(' + option('🍇') + ')')
    await press(button('Random icon'))
    await until(read + '.then(s => Boolean(s.root.format.page_icon && s.root.format.page_icon !== "🚀"))')
    await press(category('People'))
    await setSelect('Skin tone', '3')
    await press(search)
    await command('Input.insertText', { text: '挥手' })
    await until('Boolean(' + option('👋🏽') + ')')
    await key('Enter', 'Enter', 13)
    await until(read + '.then(s => s.root.format.page_icon === "👋🏽")')

    await press(button('Change icon'))
    await press(button('Icons'))
    await setSelect('Icon color', 'blue')
    await press(search)
    await command('Input.insertText', { text: 'book open' })
    const book = option('lucide:book-open:blue')
    await until('Boolean(' + book + '?.querySelector(".ln-page-icon-symbol"))')
    await press(book)
    await until(read + '.then(s => s.root.format.page_icon === "lucide:book-open:blue")')
    const sidebarIcon = select(`[data-sidebar-page-id="${id}"] .ln-page-icon-symbol`)
    const breadcrumbIcon = select(`[aria-current="page"][data-breadcrumb-id="${id}"] .ln-page-icon-symbol`)
    await until(`Boolean(${sidebarIcon} && ${breadcrumbIcon})`)
    await until(`document.fonts.load('16px "Topia Lucide"').then(faces => faces.some(face => face.status === 'loaded'))`)

    await press(button('Change icon'))
    await press(button('Upload'))
    await command('Page.setInterceptFileChooserDialog', { enabled: true })
    try {
      await press(button('Choose image file'))
      const { root: doc } = await command('DOM.getDocument')
      const { nodeId } = await command('DOM.querySelector', { nodeId: doc.nodeId, selector: iconDialog + ' [data-page-icon-file]' })
      await command('DOM.setFileInputFiles', { nodeId, files: [pngPath] })
    } finally {
      await command('Page.setInterceptFileChooserDialog', { enabled: false })
    }
    await press(select(iconDialog + ' input[type=checkbox]'))
    const customName = select(iconDialog + ' input[required]')
    await press(customName)
    await command('Input.insertText', { text: '测试徽标' })
    await press(button('Use image'))
    await until(read + '.then(s => s.root.format.page_icon?.startsWith("topia-asset://"))')
    const headingImage = select(root + ' .ln-page-icon-image')
    await until(`${headingImage}?.complete && ${headingImage}.naturalWidth > 0`)
    await press(button('Change icon'))
    await press(button('Emoji'))
    await press(category('Custom'))
    await until('Boolean(' + select(iconDialog + ' button[aria-label="测试徽标"] img') + ')')
    await press(button('Remove icon'))
    await until(read + '.then(s => !s.root.format.page_icon)')
  }
}
