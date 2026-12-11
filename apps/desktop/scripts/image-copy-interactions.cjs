const assert = require('node:assert/strict')
const { clipboard, ClipboardItem } = require('electron')

module.exports = async function imageCopy({ win, command, evaluate, until, point, click, key, delay }) {
  const linkedUrl = 'https://test.invalid/figure.png'
  const ids = await evaluate(`(async () => {
    const api = window.topia
    const parentId = (await api.getSnapshot()).spaces[0].id
    const page = await api.createPage({ parentId, parentTable: 'space', title: 'Image copy test' })
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 140
    canvas.getContext('2d').fillRect(0, 0, 320, 140)
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    const asset = await api.uploadAsset({filename:'image.png', mimeType:blob.type, bytes:new Uint8Array(await blob.arrayBuffer())})
    const image = await api.createBlock({parentId:page.id, type:'image', properties:{source:[['topia-asset://' + asset.id]]}})
    const linked = await api.createBlock({parentId:page.id, type:'image', properties:{source:[[ ${JSON.stringify(linkedUrl)} ]]}})
    canvas.width = 211
    canvas.height = 87
    canvas.getContext('2d').fillRect(0, 0, 211, 87)
    const linkedBytes = canvas.toDataURL().split(',')[1]
    const text = await api.createBlock({parentId:page.id, type:'text', title:'Paste here'})
    return {page:page.id, image:image.id, linked:linked.id, linkedBytes, text:text.id}
  })()`)
  const el = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const block = id => '[data-block-id="' + id + '"]'
  const img = el(block(ids.image) + ' img')
  const original = await clipboard.read()
  const saved = []
  for (const entry of original) {
    const formats = {}
    for (const type of entry.types) formats[type] = await entry.getType(type)
    saved.push(new ClipboardItem(formats))
  }
  const fulfillImage = (_event, method, params) => {
    if (method === 'Fetch.requestPaused') void command('Fetch.fulfillRequest', {
      requestId: params.requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'image/png' }], body: ids.linkedBytes
    })
  }
  win.webContents.debugger.on('message', fulfillImage)
  try {
    await command('Fetch.enable', { patterns: [{ urlPattern: linkedUrl }] })
    await click(await point(el('[data-sidebar-page-id="' + ids.page + '"]')))
    await until(img + '?.naturalWidth === 320')
    async function verifyCopy(copy, size = [320, 140]) {
      await clipboard.writeText('image copy test')
      await copy()
      for (let i = 0; i < 100 && !await clipboard.has('image/png'); i++) await delay(25)
      const entry = (await clipboard.read()).find(item => item.types.includes('image/png'))
      assert.ok(entry, 'Expected PNG on system clipboard')
      const bytes = Buffer.from(await (await entry.getType('image/png')).arrayBuffer())
      assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], size)
    }
    await verifyCopy(async () => {
      await click(await point(img))
      await until('document.activeElement === ' + img)
      await key('c', 'KeyC', 67, process.platform === 'darwin' ? 4 : 2)
    })
    await verifyCopy(() => win.webContents.copy())
    const button = el(block(ids.image) + ' button[aria-label="复制图片"]')
    await verifyCopy(async () => click(await point(button)))
    await verifyCopy(async () => {
      const position = await point(img)
      for (const type of ['mousePressed', 'mouseReleased']) {
        await command('Input.dispatchMouseEvent', { type, ...position, button:'right', clickCount:1 })
      }
      const item = el('[data-text-context-menu] [data-action="copyImage"]')
      await until('Boolean(' + item + ')')
      await click(await point(item))
    })
    for (const [id, size] of [[ids.image, [320, 140]], [ids.linked, [211, 87]]]) {
      const more = el(block(id) + ' button[aria-label="更多媒体操作"]')
      await until(el(block(id) + ' img') + '?.naturalWidth === ' + size[0])
      await verifyCopy(async () => {
        await click(await point(more))
        const item = 'Array.from(document.querySelectorAll("[data-editor-menu=media-actions]:popover-open button")).find(b => b.textContent.trim() === "复制图片")'
        await until('Boolean(' + item + ')')
        await click(await point(item))
      }, size)
    }
    await click(await point(el(block(ids.text) + ' .ln-pm-editor')))
    win.webContents.paste()
    await until('document.querySelectorAll(".ln-media-content > img").length === 3')
  } finally {
    win.webContents.debugger.off('message', fulfillImage)
    await command('Fetch.disable')
    if (saved.length) await clipboard.write(saved)
    else clipboard.clear()
  }
}
