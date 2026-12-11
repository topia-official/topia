const assert = require('node:assert/strict')
const { createServer } = require('node:http')
const { once } = require('node:events')

module.exports = async function aiSidebar({ win, evaluate, command, until, key }) {
  const page = await evaluate('document.querySelector("[data-editor-page-id]").dataset.editorPageId')
  const server = createServer()
  const calls = []
  let disconnected = false
  let mode = 'interactive'
  server.on('request', async (req, res) => {
    let data = ''
    for await (const part of req) data += part
    if (!data) { res.end('{"data":[]}'); return }
    const body = JSON.parse(data)
    calls.push(body)
    if (mode === 'json') {
      if (body.stream) {
        res.writeHead(400)
        res.end('Streaming is unsupported')
      } else {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ choices: [{message: {content: 'JSON response'}}] }))
      }
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const frame = delta => res.write('data: ' + JSON.stringify({ choices: [{ delta }] }) + '\r\n\r\n')
    if (mode === 'rounds') {
      if (body.tools) frame({ tool_calls: [{index: 0, id: 'read' + calls.length, function: {name: 'get_page_tree', arguments: '{}'}}] })
      else frame({ content: 'Final summary' })
      res.end('data: [DONE]\n\n')
      return
    }
    if (calls.length === 1) {
      const args = JSON.stringify({ operations: [{ op: 'insert', parentId: page, text: 'AI test block' }] })
      frame({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'edit_', arguments: args.slice(0, 12) } }] })
      frame({ tool_calls: [{ index: 0, function: { name: 'blocks', arguments: args.slice(12) } }] })
      res.end('data: [DONE]\n\n')
    } else {
      frame({ content: '正在输出' })
      res.on('close', () => { disconnected = true })
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const old = await evaluate('window.topia.getAiConfig()')
  const url = 'http://127.0.0.1:' + server.address().port
  const drawer = 'document.querySelector("[data-ai-sidebar]")'
  const find = predicate => `[...${drawer}.querySelectorAll('button')].find(b => ${predicate})`
  try {
    await evaluate(`window.topia.saveAiConfig(${JSON.stringify({ ...old, enabled: true, baseUrl: url, apiKey: '', model: 'test' })})`)
    await evaluate(`document.querySelector('button[title*="Topia AI"]').click()`)
    await until(`!!${drawer}?.querySelector('textarea')`)
    await evaluate(`${drawer}.querySelector('textarea').focus()`)
    await command('Input.insertText', { text: 'Test request' })
    await key('Enter', 'Enter', 13)
    await until(`${drawer}.innerText.includes('正在输出')`)
    assert.equal(calls.length, 2)
    assert(calls.every(call => call.stream))
    assert(calls[1].messages.some(m => m.role === 'tool' && m.tool_call_id === 'c1'))
    assert.equal(await evaluate(`${drawer}.querySelector('details').open`), false)
    await evaluate(`${drawer}.querySelector('details > summary').click()`)
    await until(`${drawer}.innerText.includes('AI test block')`)
    await evaluate(`${drawer}.querySelector('textarea').focus()`)
    await command('Input.insertText', { text: 'next question' })
    await evaluate(find('/New tab|新建对话标签/.test(b.title)') + '.click()')
    await until(`!${drawer}.innerText.includes('正在输出')`)
    await evaluate(find("b.title === 'Test request'") + '.click()')
    await until(`${drawer}.querySelector('textarea').value === 'next question'`)
    await evaluate(find("/Stop|停止/.test(b.getAttribute('aria-label'))") + '.click()')
    await until(`/Stopped|已停止/.test(${drawer}.innerText) && ${drawer}.innerText.includes('正在输出')`)
    await until(`window.topia.getBlockSubtree(${JSON.stringify(page)}).then(s => Object.values(s.blocks).some(b => b.properties?.title?.[0]?.[0] === 'AI test block'))`)
    assert(disconnected)
    assert.equal(calls.length, 2)
    const path = await evaluate('window.topia.getSnapshot().then(s => s.workspacePath)')
    const history = await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify('topia-ai-sessions-v1:' + path)}))`)
    const answer = history.tabs[0].messages.at(-1)
    assert.equal(answer.content, '正在输出')
    assert(answer.toolCalls[0].changedBlocks.some(b => b.pageId === page))
    assert.equal(await evaluate(`window.topia.aiComplete({requestId:'stale', workspacePath:'wrong',messages:[]}).then(()=>false,e=>e.message.includes('Workspace changed'))`), true)
    const finish = () => evaluate(`window.topia.aiComplete({
      requestId:crypto.randomUUID(), workspacePath:${JSON.stringify(path)}, enableTools:true,
      messages:[{role:'user',content:'test'}]
    })`)
    mode = 'rounds'
    const result = await finish()
    assert.equal(calls.length, 8)
    assert.equal(calls.at(-1).tools, undefined)
    assert.equal(result.content, 'Final summary')
    assert.equal(result.toolCalls.length, 5)
    mode = 'json'
    assert.equal((await finish()).content, 'JSON response')
    assert(calls.at(-1).tools.length > 0)
    // The desktop workspace switcher reloads the renderer after switching engines.
    const otherPath = require('node:path').join(process.env.TOPIA_SMOKE_DIR, 'other-workspace')
    async function switchAndOpen(target) {
      await evaluate(`window.topia.switchWorkspace(${JSON.stringify(target)})`)
      const ready = once(win.webContents, 'did-finish-load')
      win.webContents.reload()
      await ready
      await until(`!!document.querySelector('button[title*="Topia AI"]')`)
      await evaluate(`document.querySelector('button[title*="Topia AI"]').click()`)
      await until(`!!${drawer}?.querySelector('textarea')`)
    }
    mode = 'interactive'
    await evaluate(`${drawer}.querySelector('textarea').focus()`)
    await key('Enter', 'Enter', 13)
    await until(`${drawer}.querySelectorAll('button[aria-label="Stop"],button[aria-label="停止"]').length > 0 &&
      ${drawer}.innerText.split('正在输出').length >= 3`)
    await switchAndOpen(otherPath)
    assert.equal(await evaluate(`${drawer}.innerText.includes('Test request')`), false)
    assert.equal(await evaluate(`${drawer}.querySelector('textarea').value`), '')
    await switchAndOpen(path)
    await until(`${drawer}.innerText.includes('Test request')`)
  } finally {
    server.closeAllConnections()
    server.close()
    await evaluate(`window.topia.saveAiConfig(${JSON.stringify(old)})`)
  }
}
