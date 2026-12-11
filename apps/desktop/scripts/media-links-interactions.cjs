const assert = require('node:assert/strict')
const { existsSync, readFileSync } = require('node:fs')
const { basename, join } = require('node:path')
const { clipboard, dialog, net, shell } = require('electron')

function twoPagePdf() {
  const stream = command => `<< /Length ${command.length} >>\nstream\n${command}\nendstream`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[5, 6].map(id => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 144 144] /Resources << >> /Contents ${id} 0 R >>`),
    stream('1 0 0 rg 0 0 144 144 re f'),
    stream('0 0 1 rg 0 0 144 144 re f')
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = pdf.length
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
    return String(offset).padStart(10, '0') + ' 00000 n \n'
  })
  return pdf + `xref\n0 7\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`
}

function waveFixture() {
  const rate = 8000, length = rate * 2, buffer = Buffer.alloc(44 + length * 2)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(buffer.length - 8, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(rate, 24)
  buffer.writeUInt32LE(rate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(length * 2, 40)
  return [...buffer]
}

module.exports = async function mediaAndLinks({ command, evaluate, until, point, click, drag, move, key, escape, delay }) {
  const q = JSON.stringify
  const href = 'https://example.org/资料?from=topia'
  const data = await evaluate(`(async () => {
    const api = window.topia
    const parentId = (await api.getSnapshot()).spaces[0].id
    const page = await api.createPage({parentId, parentTable: 'space', title: '媒体与链接实测'})
    const target = await api.createPage({parentId, parentTable: 'space', title: 'Workflow'})
    await api.updateBlockFormat(target.id, {page_icon: '📓'})
    const block = async (type, properties) => (await api.createBlock({parentId: page.id, type, properties})).id
    const mention = await block('text', {title: [['Workflow', [['p', target.id]]]]})
    const external = await block('text', {title: [['数据集整理', [['a', ${q(href)}]]]]})
    const toggle = await block('text', {title: [['> '], ['⚡充电菜单', [['b']]]]})
    const item = await block('bulleted_list', {title: [['特殊类']]})
    const following = await block('text', {title: [['后续正文']]})
    const canvas = document.createElement('canvas')
    canvas.width = 640; canvas.height = 200
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#2a638e'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    const image = await api.uploadAsset({filename:'fixture.png', mimeType:blob.type, bytes:new Uint8Array(await blob.arrayBuffer())})
    const picture = await block('image', {title:[['测试图片']],source:[['localnotion-asset://' + image.id]]})
    const table = await api.createSimpleTable({parentId: page.id})
    await api.updateBlockProperties(table.content[0], {col_1: [['外部资料', [['a', ${q(href)}]]]]})
    return { page:page.id, target:target.id, mention, external, toggle, item, following, picture, row:table.content[0] }
  })()`)
  const el = selector => 'document.querySelector(' + q(selector) + ')'
  const block = id => '[data-block-id="' + id + '"]'
  const get = id => 'window.topia.getBlockSubtree(' + q(id) + ').then(s => s.root)'
  const mention = el(block(data.mention) + ' .ln-page-mention')
  const ext = el(block(data.external) + ' a')
  const mod = process.platform === 'darwin' ? 4 : 2
  const header = id => el('[data-page-header="' + id + '"]')
  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const position = await point(expr)
    const hit = 'document.elementFromPoint(' + position.x + ',' + position.y + ')'
    assert.ok(await evaluate('(' + expr + ').contains(' + hit + ')'),
      'Control is not reachable: ' + expr + ' → ' + await evaluate(hit + '?.outerHTML.slice(0, 180)'))
    await click(position)
  }
  const action = (selector, label) => el(selector + ' button[aria-label="' + label + '"]')
  const mediaOption = label => 'Array.from(document.querySelectorAll("[data-editor-menu=media-actions]:popover-open button")).find(b => b.textContent.trim() === ' + q(label) + ')'
  async function hoverTools(selector) {
    const tools = el(selector + ' .ln-media-tools')
    await until('Boolean(' + tools + ')')
    await move(await point(el(selector + ' .ln-media-content')))
    await until('Number(getComputedStyle(' + tools + ').opacity) === 1')
  }
  async function replace(selector, mime, filename, data) {
    const field = el(selector + ' input[aria-label="选择替换文件"]')
    await evaluate(field + '.click = function () { this.dataset.testPicker = this.accept }; true')
    await hoverTools(selector)
    await press(action(selector, '更多媒体操作'))
    await press(mediaOption('替换附件'))
    await until(field + '?.dataset.testPicker.includes(' + q(mime) + ')')
    await evaluate(`(() => {
      const field = ${field}
      const transfer = new DataTransfer()
      transfer.items.add(new File([Uint8Array.from(${q(data)})], ${q(filename)}))
      field.files = transfer.files
      field.dispatchEvent(new Event('change', {bubbles: true}))
      delete field.click
    })()`)
  }
  async function download(selector, filename, source, cancel = false) {
    const output = join(process.env.TOPIA_SMOKE_DIR, 'saved-' + (cancel ? 'cancel-' : '') + filename)
    const save = dialog.showSaveDialog
    let alert
    let suggested
    dialog.showSaveDialog = async (_window, options) => {
      suggested = basename(options.defaultPath)
      return { canceled: cancel, filePath: output }
    }
    try {
      if (await evaluate('Boolean(' + el(selector + ' .ln-media-tools') + ')')) await hoverTools(selector)
      await press(action(selector, '下载附件'))
      for (let i = 0; i < 80 && (cancel ? !suggested : !existsSync(output)); i++) await delay(25)
      assert.equal(suggested, filename)
      if (cancel) {
        assert.equal(existsSync(output), false)
        return
      }
      const original = Buffer.from(await (await net.fetch(source)).arrayBuffer())
      for (let i = 0; i < 80; i++) {
        if (existsSync(output) && readFileSync(output).equals(original)) return
        await delay(25)
      }
      alert = await evaluate('document.querySelector("[role=alert]")?.textContent')
      assert.deepEqual(existsSync(output) && readFileSync(output), original, alert)
    } finally {
      dialog.showSaveDialog = save
    }
  }

  await press(el('[data-sidebar-page-id="' + data.page + '"]'))
  await until(`${mention} && getComputedStyle(${mention}, '::before').content === '"📓"'`)
  assert.equal(await evaluate(mention + '.textContent'), 'Workflow')
  assert.deepEqual(await evaluate(`(() => {
    const style = getComputedStyle(${mention})
    return [style.backgroundColor, style.padding, style.textDecorationLine,
      style.textDecorationColor === getComputedStyle(${ext}).textDecorationColor]
  })()`), ['rgba(0, 0, 0, 0)', '0px', 'underline', true])
  await evaluate('window.topia.updateBlockFormat(' + q(data.target) + ', {page_icon:"⚡"})')
  await until(`${mention} && getComputedStyle(${mention}, '::before').content === '"⚡"'`)

  const openExternal = shell.openExternal
  const opened = []
  shell.openExternal = async url => { opened.push(url) }
  try {
    await press(ext)
    for (let i = 0; !opened.length && i < 40; i++) await delay(25)
    assert.deepEqual(opened, [new URL(href).href])
    await press(el('[data-table-row="' + data.row + '"] [data-simple-table-text] a'))
    for (let i = 0; opened.length < 2 && i < 40; i++) await delay(25)
    assert.deepEqual(opened, [new URL(href).href, new URL(href).href])
    assert.ok(await evaluate('Boolean(' + header(data.page) + ')'))
    assert.equal(await evaluate('window.topia.openExternalLink("file:///tmp/example")'), false)
    assert.equal(await evaluate('window.topia.openExternalLink("javascript:alert(1)")'), false)
  } finally {
    shell.openExternal = openExternal
  }

  await press(el(block(data.toggle) + ' [aria-label="转换并收起折叠块"]'))
  await until(get(data.toggle) + '.then(b => b.type === "toggle" && b.format.toggle_collapsed && b.content[0] === ' + q(data.item) + ')')
  await until('!' + el(block(data.item)) + ' && Boolean(' + el(block(data.following)) + ')')
  await press(el(block(data.toggle) + ' [aria-expanded="false"]'))
  await until('Boolean(' + el(block(data.item)) + ')')

  const img = el(block(data.picture) + ' img')
  const width = () => evaluate(img + '.getBoundingClientRect().width')
  await until(img + '?.naturalWidth === 640')
  const original = await width()
  const handle = el(block(data.picture) + ' [data-media-resize="right"]')
  const position = await point(handle)
  await move(position)
  await until(`Number(getComputedStyle(${handle}).opacity) === 1`)
  await drag(position, { x: position.x - 90, y: position.y })
  await until(get(data.picture) + '.then(b => b.format.block_width > 0)')
  assert.ok(await width() <= original - 150)
  const picture = block(data.picture)
  const align = action(picture, '图片对齐')
  await hoverTools(picture)
  await press(align)
  await until(action(picture, '居中') + '?.getAttribute("aria-pressed") === "true"')
  await escape()
  await until('document.activeElement === ' + align + ' && ' + align + '.ariaExpanded === "false"')
  for (const [value, label] of [['right', '居右'], ['left', '居左'], ['center', '居中']]) {
    await hoverTools(picture)
    await press(align)
    await press(action(picture, label))
    await until(get(data.picture) + '.then(b => b.format.media_alignment === ' + q(value) + ')')
    await until('document.activeElement === ' + align + ' && ' + el(picture + ' .ln-media-block') + '.dataset.mediaAlign === ' + q(value))
    const gaps = await evaluate(`(() => {
      const range = ${el(picture + ' .ln-media-block')}.getBoundingClientRect()
      const actual = ${img}.getBoundingClientRect()
      return {left: actual.left - range.left, right: range.right - actual.right}
    })()`)
    if (value === 'center') assert.ok(Math.abs(gaps.left - gaps.right) <= 1, q({ value, gaps }))
    else assert.ok(gaps[value] <= 1 && gaps[value === 'left' ? 'right' : 'left'] > 80, q({ value, gaps }))
  }
  const write = clipboard.write
  let copied
  clipboard.write = async ([item]) => { copied = Buffer.from(await (await item.getType('image/png')).arrayBuffer()) }
  try {
    await hoverTools(picture)
    await press(action(picture, '复制图片'))
    for (let i = 0; !copied && i < 80; i++) await delay(25)
    assert.ok(copied, await evaluate('document.querySelector("[role=alert]")?.textContent'))
    assert.deepEqual([copied.readUInt32BE(16), copied.readUInt32BE(20)], [640, 200])
  } finally {
    clipboard.write = write
  }
  await download(picture, 'fixture.png', await evaluate(img + '.src'), true)
  await download(picture, 'fixture.png', await evaluate(img + '.src'))

  const more = action(picture, '更多媒体操作')
  const captionInput = el(picture + ' textarea[aria-label="媒体说明"]')
  const captionButton = action(picture, '编辑媒体说明')
  const caption = '图一｜局部预览'
  await hoverTools(picture)
  await press(more)
  await press(mediaOption('添加说明'))
  await until('document.activeElement === ' + captionInput)
  await command('Input.insertText', { text: caption })
  await key('Enter', 'Enter', 13)
  await until(captionButton + '?.textContent === ' + q(caption))
  await until('window.topia.search("局部预览").then(items => items.some(item => item.blockId === ' + q(data.picture) + '))')
  await press(captionButton)
  await command('Input.insertText', { text: ' 临时改动' })
  await escape()
  await until('document.activeElement === ' + more + ' && ' + captionButton + '?.textContent === ' + q(caption))

  await press(more)
  await key('Home', 'Home', 36)
  await until('document.activeElement === ' + mediaOption('查看大图'))
  await key('Enter', 'Enter', 13)
  const preview = el('dialog.ln-image-preview:modal')
  await until(preview + '?.querySelector("img").naturalWidth === 640')
  assert.equal(await evaluate(preview + '.querySelector("figcaption").textContent'), caption)
  assert.ok(await evaluate(preview + '.querySelector("img").getBoundingClientRect().width') > await width())
  await escape()
  await until('!' + preview + ' && document.activeElement === ' + more)

  const oldSource = await evaluate(img + '.src')
  const oldWidth = await width()
  const replacementImage = await evaluate(`(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 280; canvas.height = 170
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#a33'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const blob = await new Promise(resolve => canvas.toBlob(resolve))
    return [...new Uint8Array(await blob.arrayBuffer())]
  })()`)
  await replace(picture, 'image/*', '替换图.png', replacementImage)
  await until(img + '?.naturalWidth === 280 && ' + img + '.src !== ' + q(oldSource))
  assert.equal(await width(), oldWidth)
  assert.equal(await evaluate(captionButton + '.textContent'), caption)
  await key('z', 'KeyZ', 90, mod)
  await until(img + '?.src === ' + q(oldSource) + ' && ' + img + '.naturalWidth === 640')
  await key('z', 'KeyZ', 90, mod)
  await until('!' + captionButton)
  await key('z', 'KeyZ', 90, mod)
  await until(get(data.picture) + '.then(b => b.format.media_alignment === "left")')
  for (let i = 0; i < 2; i++) await key('z', 'KeyZ', 90, mod)
  await key('z', 'KeyZ', 90, mod)
  await until(get(data.picture) + '.then(b => b.format.block_width === undefined)')
  await until(img + '.getBoundingClientRect().width === ' + original)

  const empty = await evaluate(`window.topia.createBlock({parentId:${q(data.page)}, type:'text'}).then(b => b.id)`)
  await press(el(block(empty) + ' .ln-pm-editor'))
  await evaluate(`(() => {
    const input = document.querySelector('main input[type="file"][multiple]')
    input.click = () => { input.dataset.testPicked = input.accept }
  })()`)
  await command('Input.insertText', { text: '/video' })
  const videoOption = el('[data-editor-menu="slash"] [role="option"]')
  await until(videoOption + '?.textContent.includes("Video")')
  await key('Enter', 'Enter', 13)
  const fileInput = el('main input[type="file"][multiple]')
  await until(fileInput + '?.dataset.testPicked?.includes(".mov")')
  await evaluate('delete ' + fileInput + '.click')

  // Record a temporary clip in the real renderer, then feed it through the normal page drop handler.
  const clips = await evaluate(`(async () => {
    async function clip(mimeType, color) {
      if (!MediaRecorder.isTypeSupported(mimeType)) throw new Error('Missing test encoder for ' + mimeType)
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 64
      const stream = canvas.captureStream(12)
      const ctx = canvas.getContext('2d')
      const recorder = new MediaRecorder(stream, {mimeType})
      const chunks = []
      const stopped = new Promise((resolve, reject) => {
        recorder.ondataavailable = event => chunks.push(event.data)
        recorder.onstop = resolve
        recorder.onerror = reject
      })
      let i = 0
      function draw() {
        ctx.fillStyle = i++ % 2 ? color : '#181818'
        ctx.fillRect(0, 0, 64, 64)
      }
      recorder.start()
      draw()
      const timer = setInterval(draw, 85)
      await new Promise(resolve => setTimeout(resolve, 1500))
      clearInterval(timer)
      recorder.stop()
      await stopped
      stream.getTracks().forEach(track => track.stop())
      return new Blob(chunks, {type:mimeType})
    }
    const [mp4, webm] = await Promise.all([clip('video/mp4', '#a62'), clip('video/webm', '#368')])
    const drop = new DataTransfer()
    drop.items.add(new File([mp4], '实测.mp4', {type: 'video/mp4'}))
    drop.items.add(new File([webm], '实测.webm', {type: ''}))
    document.querySelector('[data-editor-page-id="' + ${q(data.page)} + '"]').dispatchEvent(
      new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer:drop}))
    return {mp4:mp4.size, webm:webm.size}
  })()`)
  assert.ok(clips.mp4 > 200 && clips.webm > 200)
  const mp4 = el('video[aria-label="实测.mp4"]')
  const webm = el('video[aria-label="实测.webm"]')
  for (const video of [mp4, webm]) {
    await until(video + '?.readyState >= 2 && ' + video + '.videoWidth === 64')
    await evaluate(video + '.play().then(() => true)')
    await until(video + '.currentTime > 0.12')
    await evaluate(video + '.pause()')
  }
  await evaluate(mp4 + '.currentTime = 1')
  await until('!' + mp4 + '.seeking && ' + mp4 + '.currentTime >= 0.95')
  const source = await evaluate(mp4 + '.src')
  const videoBlock = await evaluate(mp4 + '.closest("[data-block-id]").dataset.blockId')
  await download(block(videoBlock), '实测.mp4', source)
  const range = await net.fetch(source, { headers: { Range: 'bytes=0-15' } })
  assert.deepEqual([range.status, range.headers.get('Content-Range'), (await range.arrayBuffer()).byteLength],
    [206, 'bytes 0-15/' + clips.mp4, 16])
  const invalidRange = await net.fetch(source, { headers: { Range: 'bytes=' + clips.mp4 + '-' } })
  assert.equal(invalidRange.status, 416)
  assert.equal(invalidRange.headers.get('Content-Range'), 'bytes */' + clips.mp4)
  const webmAsset = await evaluate(webm + '.src')
  const webmBytes = new Uint8Array(await (await net.fetch(webmAsset)).arrayBuffer())
  await replace(block(videoBlock), 'video/*', '替换视频.webm', [...webmBytes])
  const replacedVideo = el(block(videoBlock) + ' video')
  await until(replacedVideo + '?.src === ' + q(webmAsset) + ' && ' + replacedVideo + '.readyState >= 2')
  await key('z', 'KeyZ', 90, mod)
  await until(replacedVideo + '?.src === ' + q(source) + ' && ' + replacedVideo + '.readyState >= 2')

  // A synthetic QuickTime/H.264 fixture exercises a legacy file block with a generic MIME type.
  const bytes = q([...readFileSync(join(__dirname, 'fixtures', 'legacy-h264.mov'))])
  const legacy = await evaluate(`(async () => {
    const api = window.topia
    const asset = await api.uploadAsset({filename:'旧录像.mov', mimeType:'application/octet-stream', bytes:${bytes}})
    return (await api.createBlock({type:'file', parentId:${q(data.page)},
      properties:{title:[['旧录像.mov']],source:[['topia-asset://' + asset.id]]}})).id
  })()`)
  const legacyVideo = el(block(legacy) + ' video')
  await until(legacyVideo + '?.readyState >= 1')
  await evaluate(legacyVideo + '.play().then(() => true)')
  await until(legacyVideo + '.currentTime > 0.12')
  await evaluate(legacyVideo + '.pause()')

  const old = await evaluate(`(async () => {
    const api = window.topia
    const asset = await api.uploadAsset({filename:'1.mov', mimeType:'application/octet-stream', bytes:[1,2,3,4]})
    return (await api.createBlock({type:'file', parentId:${q(data.page)},
      properties:{title:[['1.mov']],source:[['topia-asset://' + asset.id]]}})).id
  })()`)
  await until('Boolean(' + el(block(old) + ' .ln-media-fallback button') + ')')
  const file = await evaluate(`(async () => {
    const api = window.topia
    const asset = await api.uploadAsset({filename:'附件.txt', mimeType:'text/plain', bytes:[97,98,99]})
    const source = 'topia-asset://' + asset.id
    const item = await api.createBlock({type:'file', parentId:${q(data.page)}, properties:{title:[['附件.txt']], source:[[source]]}})
    return { id: item.id, source }
  })()`)
  await download(block(file.id), '附件.txt', file.source)

  const input = el('main input[type="file"][multiple]')
  async function chooseMedia(query, filename, bytes, accept) {
    const anchor = await evaluate(`window.topia.createBlock({parentId:${q(data.page)}, type:'text'}).then(b => b.id)`)
    await press(el(block(anchor) + ' .ln-pm-editor'))
    await evaluate(`(() => { const field = ${input}; field.click = () => { field.dataset.testPicked = field.accept } })()`)
    await command('Input.insertText', { text: '/' + query })
    await until(`Boolean(${el('[data-command="upload_' + query + '"][aria-selected=true]')})`)
    await key('Enter', 'Enter', 13)
    await until(`${input}.dataset.testPicked.includes(${q(accept)})`)
    await evaluate(`(() => {
      const field = ${input}, data = new DataTransfer()
      data.items.add(new File([Uint8Array.from(${q(bytes)})], ${q(filename)}, {type: ''}))
      field.files = data.files
      field.dispatchEvent(new Event('change', {bubbles: true}))
      delete field.click
    })()`)
    await until(`window.topia.getBlockSubtree(${q(data.page)}).then(tree =>
      tree.blocks[tree.root.content[tree.root.content.indexOf(${q(anchor)}) + 1]]?.type === ${q(query)})`)
  }

  const svgBytes = [...Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32" width="48" height="32"><rect width="48" height="32" fill="royalblue"/></svg>')]
  await chooseMedia('image', '矢量图.svg', svgBytes, '.svg')
  const svg = el('img[alt="矢量图.svg"]')
  await until(`${svg}?.complete && ${svg}.naturalWidth === 48 && ${svg}.naturalHeight === 32`)
  const svgHeaders = await evaluate(`fetch(${svg}.src).then(response =>
    ['content-type','content-security-policy'].map(name => response.headers.get(name)))`)
  assert.equal(svgHeaders[0], 'image/svg+xml')
  assert.ok(svgHeaders[1].includes('sandbox'))

  const pasteAnchor = await evaluate(`window.topia.createBlock({parentId:${q(data.page)}, type:'text'}).then(b => b.id)`)
  await press(el(block(pasteAnchor) + ' .ln-pm-editor'))
  await evaluate(`(() => {
    const data = new DataTransfer()
    data.items.add(new File([Uint8Array.from(${q(svgBytes)})], '粘贴.svg'))
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData:data}))
  })()`)
  await until(`window.topia.getBlockSubtree(${q(data.page)}).then(tree => {
    const block = tree.blocks[tree.root.content[tree.root.content.indexOf(${q(pasteAnchor)}) + 1]]
    return block?.type === 'image' && block.format.display_source === ${svg}.getAttribute('src')
  })`)

  const svgHTML = '<img src="data:image/svg+xml;base64,' + Buffer.from(svgBytes).toString('base64') + '">'
  const embeddedAnchor = await evaluate(`window.topia.createBlock({parentId:${q(data.page)}, type:'text'}).then(b => b.id)`)
  const embeddedEditor = el(block(embeddedAnchor) + ' .ln-pm-editor')
  await press(embeddedEditor)
  await evaluate(`(() => {
    const transfer = new DataTransfer()
    transfer.setData('text/html', ${q(svgHTML)})
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', {bubbles:true, cancelable:true, clipboardData:transfer}))
  })()`)
  await until(`window.topia.getBlockSubtree(${q(data.page)}).then(tree => {
    const block = tree.blocks[tree.root.content[tree.root.content.indexOf(${q(embeddedAnchor)}) + 1]]
    return block?.type === 'image' && block.format.display_source === ${svg}.getAttribute('src')
  })`)
  await until(`document.querySelector('img[alt="Image.svg"]')?.naturalWidth === 48`)

  const dropMarkup = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="12"><rect width="22" height="12"/></svg>'
  const dropPoint = await point(embeddedEditor)
  const browserDrop = { items: [{ mimeType: 'text/html', data: dropMarkup }], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) await command('Input.dispatchDragEvent', { type, ...dropPoint, data: browserDrop })
  await until('Array.from(document.querySelectorAll(\'img[alt="Image.svg"]\')).some(image => image.naturalWidth === 22 && image.naturalHeight === 12)')

  await chooseMedia('pdf', '两页.pdf', [...Buffer.from(twoPagePdf())], '.pdf')
  const pdf = el('[data-pdf-preview][aria-label="两页.pdf"]')
  await until(`Boolean(${pdf})`)
  await evaluate(`${pdf}.scrollIntoView({block: 'start'})`)
  const canvas = `${pdf}?.querySelector('canvas')`
  function renderedPdf(page, rgba) {
    return until(`(() => {
      const rendered = ${canvas}
      if (rendered?.dataset.renderedPage !== '${page}') return false
      return String([...rendered.getContext('2d').getImageData(8, 8, 1, 1).data]) === ${q(String(rgba))}
    })()`)
  }
  try {
    await renderedPdf(1, [255, 0, 0, 255])
  } catch (cause) {
    const state = await evaluate(`(() => {
      const canvas = ${pdf}.querySelector('canvas')
      return { text: ${pdf}.textContent, page: canvas?.dataset.renderedPage, color: canvas?.getContext('2d')?.getImageData(8, 8, 1, 1).data.toString() }
    })()`)
    throw new Error('PDF preview did not render: ' + q(state), { cause })
  }
  await press(el('[data-pdf-preview] button[aria-label="PDF 下一页"]'))
  await renderedPdf(2, [0, 0, 255, 255])
  await press(el('[data-pdf-preview] button[aria-label="PDF 上一页"]'))
  await renderedPdf(1, [255, 0, 0, 255])
  const pdfId = await evaluate(pdf + '.closest("[data-block-id]").dataset.blockId')
  const pdfSource = await evaluate(get(pdfId) + '.then(b => b.format.display_source)')

  const card = el(block(pdfId) + ' [data-pdf-card]')
  const cardOpener = el(block(pdfId) + ' [data-pdf-card-open]')
  const thumbnail = el(block(pdfId) + ' [data-pdf-thumbnail]')
  const reader = el('dialog[data-pdf-reader][open]')
  async function setPdfDisplay(mode) {
    const figure = el(block(pdfId) + ' figure')
    await move(await point(figure))
    await press(el(block(pdfId) + ' > div > button[draggable]'))
    const menu = el('[data-editor-menu="block"]')
    const toggle = el('[data-editor-menu="block"] [data-action="pdf_display"]')
    await until(`${toggle}?.textContent.trim() === ${q(mode === 'card' ? '显示为卡片' : '显示为内嵌预览')}`)
    await press(toggle)
    await until(`!${menu} && ${get(pdfId)}.then(b => b.format.pdf_display === ${q(mode)} && b.format.display_source === ${q(pdfSource)})`)
  }
  await setPdfDisplay('card')
  await until(`${thumbnail}?.complete && ${thumbnail}.naturalWidth > 0 &&
    ${card}.querySelector('[data-pdf-card-detail]').textContent === 'PDF · 2 页'`)
  assert.deepEqual(await evaluate(`(() => {
    const image = ${thumbnail}
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    return [...ctx.getImageData(8, 8, 1, 1).data]
  })()`), [255, 0, 0, 255])
  await press(cardOpener)
  await until(`${reader}?.querySelector('canvas')?.dataset.renderedPage === '1'`)
  await press(action('dialog[data-pdf-reader][open]', 'PDF 下一页'))
  await until(`${reader}?.querySelector('canvas')?.dataset.renderedPage === '2'`)
  await escape()
  await until(`!${reader} && document.activeElement === ${cardOpener}`)
  await download(block(pdfId), '两页.pdf', pdfSource)
  await setPdfDisplay('inline')
  await renderedPdf(1, [255, 0, 0, 255])
  await key('z', 'KeyZ', 90, mod)
  await until(`Boolean(${card}) && ${get(pdfId)}.then(b => b.format.pdf_display === 'card')`)

  await chooseMedia('audio', '录音.wav', waveFixture(), '.wav')
  const player = el('audio[aria-label="录音.wav"]')
  await until(`${player}?.readyState >= 2 && ${player}.duration === 2`)
  // The WAV fixture is silent. Verify decoding and timing without opening the host audio device.
  await evaluate(player + '.muted = true; ' + player + '.play().then(() => true)')
  try {
    await until(player + '.currentTime > 0.12')
  } catch (error) {
    const state = await evaluate(`(() => {
      const audio = ${player}
      return { time: audio.currentTime, duration: audio.duration, paused: audio.paused, ready: audio.readyState,
        network: audio.networkState, error: audio.error?.message, visibility: document.visibilityState }
    })()`)
    throw new Error('Audio did not advance: ' + q(state), {cause: error})
  }
  await evaluate(player + '.pause(); ' + player + '.currentTime = 1')
  await until('!' + player + '.seeking && ' + player + '.currentTime === 1')
  const audioId = await evaluate(player + '.closest("[data-block-id]").dataset.blockId')
  await download(block(audioId), '录音.wav', await evaluate(player + '.src'))

  const broken = await evaluate(`(async () => {
    const api = window.topia
    const asset = await api.uploadAsset({filename:'损坏.pdf', mimeType:'application/pdf', bytes:[1,2,3,4]})
    return (await api.createBlock({type:'file', parentId:${q(data.page)}, format:{pdf_display:'card'},
      properties:{title:[['损坏.pdf']], source:[['topia-asset://' + asset.id]]}})).id
  })()`)
  const brokenCard = el(block(broken) + ' [data-pdf-card]')
  await until(`Boolean(${brokenCard})`)
  await evaluate(`${brokenCard}.scrollIntoView({block:'center'})`)
  const openPath = shell.openPath
  const openedPdfs = []
  shell.openPath = async path => { openedPdfs.push(path); return '' }
  try {
    const button = el(block(broken) + ' [data-pdf-card-open]')
    await until(`Boolean(${brokenCard}?.querySelector('[data-pdf-card-icon]'))`)
    // If thumbnail decoding is still finishing, the in-app reader is also allowed to show the fallback.
    await press(button)
    if (await evaluate(`Boolean(${reader})`)) {
      await until(`Boolean(${reader}?.querySelector('.ln-media-fallback'))`)
      await press(action('dialog[data-pdf-reader][open]', '在外部打开 PDF'))
      await escape()
    }
    for (let i = 0; !openedPdfs.length && i < 100; i++) await delay(20)
    assert.equal(openedPdfs.length, 1)
  } finally {
    shell.openPath = openPath
  }
  await command('Page.reload')
  await until(`Boolean(${card}) && ${get(pdfId)}.then(b => b.format.pdf_display === 'card')`)
  await evaluate(`${card}.scrollIntoView({block:'center'})`)
  await until(`${thumbnail}?.naturalWidth > 0`)

  const layout = await evaluate(`(async () => {
    const api = window.topia
    const [space] = (await api.getSnapshot()).spaces
    const {id: page} = await api.createPage({parentId:space.id, parentTable:'space', title:'并排媒体'})
    const add = async (type, title, source) => (await api.createBlock({
      parentId:page, type, title, format:source ? {display_source:source} : {}
    })).id
    const images = []
    for (let i = 1; i <= 3; i++) images.push(await add('image', '图片 ' + i, ${q(oldSource)}))
    const divider = await add('text', '图片区与视频区之间')
    const videos = [await add('video', '第一段.mp4', ${q(source)}), await add('video', '第二段.webm', ${q(webmAsset)})]
    return {page, images, divider, videos}
  })()`)
  await press(el('[data-sidebar-page-id="' + layout.page + '"]'))
  const layoutRoot = el('[data-editor-page-id="' + layout.page + '"]')
  const readLayout = 'window.topia.getBlockSubtree(' + q(layout.page) + ')'
  async function arrange(ids, kind) {
    const first = el(block(ids[0]) + ' > [tabindex="-1"]')
    await until(`Boolean(${first})`)
    await evaluate(`${first}.focus()`)
    await escape()
    for (let index = 1; index < ids.length; index++) await key('ArrowDown', 'ArrowDown', 40, 8)
    await key('/', 'Slash', 191, mod)
    await press(el('[data-editor-menu="block"] [data-action="arrange_media"]'))
    await until(`${layoutRoot}?.querySelector('[data-media-columns="${kind}"]')?.children.length === ${ids.length}`)
  }
  const columns = kind => `${layoutRoot}.querySelector('[data-media-columns="${kind}"]')`
  const tops = kind => `[...${columns(kind)}.children].map(col => col.getBoundingClientRect().top)`
  const distinctTops = kind => `new Set(${tops(kind)}).size`
  await arrange(layout.images, 'images')
  await arrange(layout.videos, 'videos')
  await until(`${distinctTops('images')} === 1 && ${distinctTops('videos')} === 1`)
  assert.ok(await evaluate(`(() => {
    const widths = [...${columns('images')}.children].map(col => col.getBoundingClientRect().width)
    return Math.max(...widths) - Math.min(...widths) < 1
  })()`))
  assert.equal(await evaluate(`${readLayout}.then(s => s.root.content[1])`), layout.divider)
  await command('Emulation.setDeviceMetricsOverride', { width: 820, height: 600, deviceScaleFactor: 1, mobile: false })
  try {
    await until(`${distinctTops('images')} === 2 && ${distinctTops('videos')} === 2`)
  } finally {
    await command('Emulation.clearDeviceMetricsOverride')
  }
  await until(`${distinctTops('images')} === 1 && ${distinctTops('videos')} === 1`)
  await key('z', 'KeyZ', 90, mod)
  await until(`${readLayout}.then(s => JSON.stringify(s.root.content.slice(-2)) === ${q(q(layout.videos))})`)
  await key('z', 'KeyZ', 90, mod)
  await until(`${readLayout}.then(s => JSON.stringify(s.root.content) === ${q(q([...layout.images, layout.divider, ...layout.videos]))})`)
}
