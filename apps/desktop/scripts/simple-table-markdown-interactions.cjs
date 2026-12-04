const assert = require('node:assert/strict')
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { dialog } = require('electron')

module.exports = async function simpleTableMarkdown({ command, evaluate, until, point, click, key, delay }) {
  const fixture = process.env.TOPIA_SMOKE_DIR
  const source = join(fixture, 'table-markdown-source'), output = join(fixture, 'table-markdown-output')
  mkdirSync(source)
  mkdirSync(output)
  const name = 'Markdown 表格迁移', importedCopy = 'Markdown 往返副本'
  const exportedPath = join(output, importedCopy + '.md')
  writeFileSync(join(source, name + '.md'), [
    '# ' + name, '', '| 名称 | 说明 | 数量 |', '| :--- | :---: | ---: |',
    '| 合并标题 | | **项目** 余 `git` [手册](https://example.org/guide) |', '| | | 45 |'
  ].join('\n'))

  let pickedFolder = source
  let opens = 0, saves = 0
  const originalOpen = dialog.showOpenDialog, originalSave = dialog.showSaveDialog
  dialog.showOpenDialog = async (_window, options) => {
    assert.ok(options.properties.includes('openDirectory'))
    opens++
    return { canceled: false, filePaths: [pickedFolder] }
  }
  dialog.showSaveDialog = async (_window, options) => {
    assert.ok(options.filters.some(filter => filter.extensions.includes('md')))
    saves++
    return { canceled: false, filePath: exportedPath }
  }

  const q = JSON.stringify
  const el = selector => `document.querySelector(${q(selector)})`
  const settings = el('button[title="Settings"]')
  const close = el('dialog[open] button[aria-label="关闭设置弹窗"]')
  const importButton = el('dialog[open] [data-settings-action="import"]')
  const pageMenu = el('button[title="页面样式与设置"]')
  const exportButton = `[...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Export as Markdown')`
  const sidebar = title => `[...document.querySelectorAll('[data-sidebar-page-id]')].find(node => node.textContent.includes(${q(title)}))`
  const table = el('main [data-simple-table] table')
  const field = (r, c) => el(`main [data-simple-table] [data-simple-table-text][aria-label="Row ${r}, column ${c}"]`)
  const importDone = `[...document.querySelectorAll('dialog[open]')].some(node => node.textContent.includes('导入完成'))`
  const mod = process.platform === 'darwin' ? 4 : 2
  const select = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod }
  async function selectAll() {
    await command('Input.dispatchKeyEvent', { ...select, type: 'keyDown', commands: ['selectAll'] })
    await command('Input.dispatchKeyEvent', { ...select, type: 'keyUp' })
  }

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  async function importFolder(title) {
    await press(settings)
    await press(el('dialog[open] [data-settings-section="data"]'))
    await press(importButton)
    await until(`${importDone} && Boolean(${sidebar(title)})`)
    await press(close)
    await until(`!${close}`)
    await press(sidebar(title))
    await until(`Boolean(${table})`)
    return evaluate(`${sidebar(title)}.dataset.sidebarPageId`)
  }

  try {
    const pageId = await importFolder(name)
    await until(`${table}.rows.length === 3 && ${table}.rows[0].cells[0].matches('th[scope="col"]') && getComputedStyle(${field(2, 3)}).textAlign === 'right'`)
    const tableId = await evaluate(`${table}.closest('[data-block-id]').dataset.blockId`)
    const subtree = `window.topia.getBlockSubtree(${q(pageId)})`
    const stored = row => `${subtree}.then(s => s.blocks[s.blocks[${q(tableId)}].content[${row - 1}]].properties.col_3)`
    const original = [['项目', [['b']]], [' 余 '], ['git', [['c']]], [' '], ['手册', [['a', 'https://example.org/guide']]]]
    const edited = [['项新目', [['b']]], ...original.slice(1)]
    const richCell = field(2, 3)
    assert.equal(await evaluate(`${richCell}.querySelector('strong').textContent`), '项目')
    assert.equal(await evaluate(`${richCell}.querySelector('code').textContent`), 'git')
    assert.equal(await evaluate(`${richCell}.querySelector('a').href`), 'https://example.org/guide')
    await point(richCell)
    const boldOffset = await evaluate(`(() => {
      const node = ${richCell}.querySelector('strong').firstChild
      const range = document.createRange()
      range.setStart(node, 0)
      range.setEnd(node, 1)
      const rect = range.getBoundingClientRect()
      return { x: rect.right - 2, y: rect.top + rect.height / 2 }
    })()`)
    await click(boldOffset)
    await until(`document.activeElement === ${richCell} && getSelection().anchorOffset === 1 && getSelection().anchorNode.parentElement.matches('strong')`)
    await command('Input.imeSetComposition', { text: '新', selectionStart: 1, selectionEnd: 1 })
    await delay(320)
    assert.deepEqual(await evaluate(stored(2)), original, 'An IME candidate must stay out of storage')
    await command('Input.insertText', { text: '新' })
    await key('Tab', 'Tab', 9)
    await until(`${stored(2)}.then(value => JSON.stringify(value) === ${q(q(edited))})`)
    await key('z', 'KeyZ', 90, mod)
    await until(`${stored(2)}.then(value => JSON.stringify(value) === ${q(q(original))})`)
    await key('z', 'KeyZ', 90, mod | 8)
    await until(`${stored(2)}.then(value => JSON.stringify(value) === ${q(q(edited))})`)

    await press(richCell)
    await selectAll()
    const copied = await evaluate(`(() => {
      const clipboardData = new DataTransfer()
      ${richCell}.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }))
      return { html: clipboardData.getData('text/html'), text: clipboardData.getData('text/plain') }
    })()`)
    assert.equal(copied.text, '项新目 余 git 手册')
    assert.match(copied.html, /<strong>项新目<\/strong>/u)
    assert.match(copied.html, /<code>git<\/code>/u)
    await press(field(3, 3))
    await selectAll()
    await evaluate(`(() => {
      const clipboardData = new DataTransfer()
      clipboardData.setData('text/html', ${q(copied.html)})
      clipboardData.setData('text/plain', ${q(copied.text)})
      ${field(3, 3)}.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    })()`)
    await until(`${stored(3)}.then(value => JSON.stringify(value) === ${q(q(edited))})`)
    await selectAll()
    await key('Backspace', 'Backspace', 8)
    // Break out of the marks inherited from the text just deleted.
    await key('ArrowLeft', 'ArrowLeft', 37)
    await command('Input.insertText', { text: '后来修改的数值' })
    await selectAll()
    await key('b', 'KeyB', 66, mod)
    assert.equal(await evaluate(`${field(3, 3)}.querySelector('strong')?.textContent`), '后来修改的数值')
    await key('k', 'KeyK', 75, mod)
    const linkInput = el('[data-editor-menu="link"] input')
    await until(`document.activeElement === ${linkInput}`)
    const newLink = 'https://example.org/updated'
    await command('Input.insertText', { text: newLink })
    await key('Enter', 'Enter', 13)
    await until(`document.activeElement === ${field(3, 3)} && !${linkInput}`)
    await key('Tab', 'Tab', 9, 8)
    const final = [['后来修改的数值', [['b'], ['a', newLink]]]]
    await until(`${stored(3)}.then(value => JSON.stringify(value) === ${q(q(final))})`)

    await evaluate(`(async () => {
      const api = window.topia
      const table = (await ${subtree}).blocks[${q(tableId)}]
      const merged = await api.editSimpleTable(table.id, { type: 'merge', range: { rowIds: table.content.slice(1), columnIds: ['col_1', 'col_2'] } })
      await api.editSimpleTable(table.id, { type: 'colorCells', expectedVersion: merged.version, channel: 'background', color: 'green',
        range: { rowIds: [table.content[2]], columnIds: ['col_3'] } })
      await api.updateBlockFormat(table.id, { table_block_header_row: false, table_block_header_column: true,
        table_block_column_widths: { col_3: 162 } })
    })()`)
    await until(`${field(2, 1)}.parentElement.rowSpan === 2 && ${field(3, 3)}.parentElement.classList.contains('ln-color-green_background')`)
    await press(pageMenu)
    await press(exportButton)
    for (let i = 0; i < 100 && !existsSync(exportedPath); i++) await delay(30)
    const markdown = readFileSync(exportedPath, 'utf8')
    assert.match(markdown, /data-cell-merges=/)
    assert.match(markdown, /data-header-row="false"/)
    assert.match(markdown, /后来修改的数值/)

    pickedFolder = output
    const copiedPage = await importFolder(importedCopy)
    assert.notEqual(copiedPage, pageId)
    await until(`${table}.rows.length === 3 && ${field(2, 1)}.parentElement.rowSpan === 2 && ${field(2, 1)}.parentElement.colSpan === 2`)
    assert.equal(await evaluate(`${field(3, 3)}.textContent`), '后来修改的数值')
    assert.equal(await evaluate(`${field(3, 3)}.querySelector('strong a').href`), newLink)
    assert.equal(await evaluate(`getComputedStyle(${field(3, 3)}).textAlign`), 'right')
    assert.ok(await evaluate(`${field(3, 3)}.parentElement.classList.contains('ln-color-green_background')`))
    assert.ok(await evaluate(`${table}.rows[0].cells[0].matches('th[scope="row"]')`))
    assert.ok(await evaluate(`Math.abs(${field(3, 3)}.parentElement.getBoundingClientRect().width - 162) < 2`))
    assert.equal(opens, 2)
    assert.equal(saves, 1)
  } finally {
    dialog.showOpenDialog = originalOpen
    dialog.showSaveDialog = originalSave
  }
}
