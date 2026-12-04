const assert = require('node:assert/strict')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { basename, join } = require('node:path')
const { dialog, net } = require('electron')

module.exports = async function databaseAttachments({ command, evaluate, until, point, click, key, escape, delay }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '附件管理回归' })
    const db = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '附件库', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      uploads: { id: 'uploads', name: 'Evidence', type: 'files' }
    } })
    const row = await api.createDatabaseRow(db.collection.id, {}, 'First record')
    const form = await api.createDatabaseView(db.collection.id, db.block.id, 'Upload form', 'form')
    return { page: page.id, block: db.block.id, collection: db.collection.id, row: row.id, form: form.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const db = '[data-block-id="' + fixture.block + '"] '
  const row = '[data-row-id="' + fixture.row + '"]'
  const cell = find(db + row + '[data-property-id="uploads"]')
  const popover = '[data-db-popup="files"]:popover-open'
  const popupButton = label => find(popover + ' button[aria-label="' + label + '"]')
  const preview = 'dialog[data-attachment-preview]:modal'
  const response = db + '[data-database-form-response]'
  const getBundle = 'window.topia.getDatabaseBundle(' + q(fixture.collection) + ')'
  const stored = getBundle + '.then(bundle => bundle.rows.find(row => row.id === ' + q(fixture.row) + ').properties.uploads)'
  const mod = process.platform === 'darwin' ? 4 : 2

  async function press(expr) {
    await until('Boolean(' + expr + ') && !(' + expr + ').matches(":disabled")')
    const position = await point(expr)
    const hit = 'document.elementFromPoint(' + position.x + ',' + position.y + ')'
    assert.ok(await evaluate('(' + expr + ').contains(' + hit + ')'),
      expr + ' → ' + await evaluate(hit + '?.outerHTML.slice(0, 250)'))
    await click(position)
  }

  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await until('Boolean(' + cell + ')')
  await evaluate(cell + '.focus()')
  await key('Enter', 'Enter', 13)
  await until('Boolean(' + find(popover) + ')')

  const upload = 'Array.from(' + find(popover) + '.querySelectorAll("button")).find(button => button.textContent.trim() === "Upload files")'
  const field = cell + '.querySelector("input[type=file]")'
  await evaluate(field + '.click = function () { this.dataset.pickerOpened = "true" }; true')
  await press(upload)
  await until(field + '.dataset.pickerOpened === "true"')
  await evaluate(`(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 32; canvas.height = 24
    canvas.getContext('2d').fillRect(0, 0, 32, 24)
    const png = await new Promise(resolve => canvas.toBlob(resolve))
    const transfer = new DataTransfer()
    transfer.items.add(new File([png], 'evidence.png', { type: 'image/png' }))
    const input = ${field}
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    delete input.click
  })()`)
  await until(stored + '.then(files => files?.length === 1)')
  await until('Boolean(' + popupButton('Open evidence.png') + ')')
  const [image] = await evaluate(stored)

  await evaluate(`(() => {
    const files = new DataTransfer()
    files.items.add(new File(['数据库附件'], 'report.txt', { type: 'text/plain' }))
    ${cell}.querySelector('[data-files-drop-target]').dispatchEvent(
      new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files }))
  })()`)
  await until(stored + '.then(files => files?.length === 2)')
  assert.ok(await evaluate('window.topia.getBlockSubtree(' + q(fixture.page) + ').then(({ blocks }) => !Object.values(blocks).some(block => block.type === "file" || block.type === "image"))'))
  const [, report] = await evaluate(stored)

  const url = 'https://example.test/shared-notes.pdf'
  // A native chooser can leave the popover visible after the grid cell loses focus.
  await evaluate('document.activeElement.blur()')
  const urlField = find(popover + ' input[aria-label="Attachment URL"]')
  await press(urlField)
  assert.ok(await evaluate('document.activeElement === ' + urlField))
  await command('Input.insertText', { text: url })
  await press(find(popover + ' button[type="submit"]'))
  await until(stored + '.then(files => files?.[2] === ' + q(url) + ')')
  await press(popupButton('Open evidence.png'))
  await until(find(preview + ' img') + '?.naturalWidth === 32')
  await escape()
  await until('!' + find(preview))
  if (!await evaluate('Boolean(' + find(popover) + ')')) await press(find(db + row + '[data-property-id="uploads"] [data-layer-trigger]'))

  const originalSave = dialog.showSaveDialog
  const output = join(process.env.TOPIA_SMOKE_DIR, 'saved-evidence.png')
  let suggested
  dialog.showSaveDialog = async (_window, options) => {
    suggested = basename(options.defaultPath)
    return { canceled: false, filePath: output }
  }
  try {
    await press(popupButton('Download evidence.png'))
    for (let i = 0; !existsSync(output) && i < 80; i++) await delay(25)
    assert.equal(suggested, 'evidence.png')
    assert.deepEqual(readFileSync(output), Buffer.from(await (await net.fetch(image)).arrayBuffer()))
  } finally {
    dialog.showSaveDialog = originalSave
  }
  await press(popupButton('Move up: report.txt'))
  await until(stored + '.then(files => files?.[0] === ' + q(report) + ')')
  await press(popupButton('Remove report.txt'))
  await until(stored + '.then(files => files?.length === 2 && files[0] === ' + q(image) + ')')
  await escape()
  await until('!' + find(popover))
  await evaluate(cell + '.focus()')
  await key('z', 'KeyZ', 90, mod)
  await until(stored + '.then(files => files?.[0] === ' + q(report) + ')')

  await press(find(db + row + ' button[aria-label="Open record"]'))
  const record = find('aside[data-record-peek="side"] [data-record-property="uploads"] button[aria-label="Evidence"]')
  await until(record + '?.textContent.includes("report.txt")')
  await press(record)
  await until('Boolean(' + popupButton('Download evidence.png') + ')')
  await escape()
  await escape()
  await until('!' + find('aside[data-record-peek="side"]'))

  await press(find(db + '[data-view-tab][title="Upload form"]'))
  await press(find(response + ' [aria-label="Name"]'))
  await command('Input.insertText', { text: '带文件的答卷' })
  await evaluate(`(() => {
    const files = new DataTransfer()
    files.items.add(new File(['表单文件内容'], 'answer.txt', { type: 'text/plain' }))
    const field = ${find(response + ' input[aria-label="Upload Evidence"]')}
    field.files = files.files
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await until(find(response) + '?.textContent.includes("answer.txt")')
  assert.equal(await evaluate(getBundle + '.then(bundle => bundle.rows.length)'), 1)
  await evaluate(`(() => {
    const button = ${find(response + ' button[aria-label="Evidence"]')}
    button.focus()
    const files = new DataTransfer()
    files.items.add(new File(['粘贴到表单'], 'form-paste.txt', { type: 'text/plain' }))
    button.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: files }))
  })()`)
  await until(find(response) + '?.textContent.includes("form-paste.txt")')
  await press(find(response + ' button[type="submit"]'))
  await until(getBundle + `.then(bundle => {
    const answer = bundle.rows.find(row => row.properties.title?.[0]?.[0] === '带文件的答卷')
    return answer?.properties.uploads?.map(source => bundle.attachmentsBySource[source]?.name).join(',') === 'answer.txt,form-paste.txt'
  })`)

  const tab = title => find(db + '[data-view-tab][title="' + title + '"]')
  await press(tab('Table'))
  await until('Boolean(' + cell + ')')
  await evaluate(cell + '.focus()')
  await evaluate(`(() => {
    const files = new DataTransfer()
    files.items.add(new File(['粘贴到表格'], 'table-paste.txt', { type: 'text/plain' }))
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: files }))
  })()`)
  await until(stored + '.then(files => files?.length === 4)')
  assert.equal(await evaluate('Boolean(' + find(popover) + ')'), false)
  await until(cell + '?.getAttribute("aria-label").includes("table-paste.txt")')
  await key('z', 'KeyZ', 90, mod)
  await until(stored + '.then(files => files?.length === 3)')

  const views = await evaluate(`(async () => {
    const api = window.topia
    await api.addDatabaseProperty(${q(fixture.collection)}, { id: 'cover_art', type: 'files', name: 'Cover art' })
    const create = (name, type) => api.createDatabaseView(${q(fixture.collection)}, ${q(fixture.block)}, name, type)
    const gallery = await create('Attachment gallery', 'gallery')
    const board = await create('Attachment board', 'board')
    return { gallery: gallery.id, board: board.id }
  })()`)
  const galleryCard = find(db + '[data-gallery-card="' + fixture.row + '"]')
  const dragFile = async (target, path) => {
    await until('Boolean(' + target + ')')
    const position = await point(target)
    const data = { items: [], files: [path], dragOperationsMask: 1 }
    await command('Input.dispatchDragEvent', { type: 'dragEnter', ...position, data })
    await command('Input.dispatchDragEvent', { type: 'dragOver', ...position, data })
    await until(target + '?.dataset.cardAttachmentDrop === "true"')
    await command('Input.dispatchDragEvent', { type: 'drop', ...position, data })
    await until(target + '?.dataset.cardAttachmentDrop === undefined')
  }

  await press(tab('Attachment gallery'))
  await press(tab('Attachment gallery'))
  await press(find(db + '[data-db-popup="viewTab"]:popover-open [data-gallery-layout-trigger]'))
  const previewSelect = find(db + '[data-gallery-layout] select[aria-label="Card preview"]')
  await until('Boolean(' + previewSelect + ')')
  await evaluate(`(() => {
    const select = ${previewSelect}
    select.value = 'files:cover_art'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await until(getBundle + '.then(bundle => bundle.views.find(view => view.id === ' + q(views.gallery) + ')?.format.cover_source === "files:cover_art")')
  await escape()
  await escape()
  const localPng = join(process.env.TOPIA_SMOKE_DIR, 'gallery-cover.png')
  writeFileSync(localPng, readFileSync(output))
  await dragFile(galleryCard, localPng)
  await until(galleryCard + '?.querySelector(' + q('[data-gallery-preview="files:cover_art"] img') + ')?.naturalWidth === 32')
  assert.equal(await evaluate(stored + '.then(files => files.length)'), 3)

  await press(tab('Attachment board'))
  const boardCard = find(db + '[data-board-row="' + fixture.row + '"]')
  const localText = join(process.env.TOPIA_SMOKE_DIR, 'board-notes.txt')
  writeFileSync(localText, '拖入看板')
  await dragFile(boardCard, localText)
  await until(getBundle + `.then(bundle => {
    const row = bundle.rows.find(row => row.id === ${q(fixture.row)})
    return row.properties.uploads?.length === 4 &&
      bundle.attachmentsBySource[row.properties.uploads[3]]?.name === 'board-notes.txt'
  })`)
  assert.ok(await evaluate('window.topia.getBlockSubtree(' + q(fixture.page) + ').then(({ blocks }) => !Object.values(blocks).some(block => block.type === "file" || block.type === "image"))'))
}
