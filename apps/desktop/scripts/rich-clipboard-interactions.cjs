const assert = require('node:assert/strict')

// Serialized into the renderer for the duration of one selection gesture.
function startRangeTrace(key, firstId, lastId) {
  const controller = new AbortController()
  const events = [], snapshots = {}
  const started = performance.now()
  const elapsed = () => Math.round(performance.now() - started)
  function describe(el) {
    if (!(el instanceof Element)) return el === window ? 'window' : null
    return {tag:el.tagName, block:el.closest('[data-block-id]')?.dataset.blockId,
      editor:el.closest('.ln-pm-editor')?.dataset.placeholder, label:el.getAttribute('aria-label')}
  }
  function viewport() {
    const v = window.visualViewport
    return {windowScroll:[scrollX,scrollY],layout:[innerWidth,innerHeight],
      visual:v && {offset:[v.offsetLeft,v.offsetTop],page:[v.pageLeft,v.pageTop],size:[v.width,v.height],scale:v.scale}}
  }
  function editorBox(id) {
    return document.querySelector('[data-block-id="' + id + '"] .ln-pm-editor')?.getBoundingClientRect().toJSON() ?? null
  }
  let planned, moves = 0
  function snapshot(stage, points) {
    if (points) planned = points
    const s = getSelection()
    snapshots[stage] = {ms:elapsed(),viewport:viewport(),firstRect:editorBox(firstId),lastRect:editorBox(lastId),
      active:describe(document.activeElement),documentFocused:document.hasFocus(),
      selection:s && {collapsed:s.isCollapsed,text:s.toString().slice(0,160)},
      hits:planned?.map(p => ({...p,hit:describe(document.elementFromPoint(p.x,p.y))}))}
  }
  function observe(event) {
    if (event.type === 'mousemove' && ++moves !== 1 && moves % 3 !== 0) return
    const item = {ms:elapsed(),type:event.type,target:describe(event.target),active:describe(document.activeElement)}
    if (event instanceof MouseEvent) {
      Object.assign(item,{client:[event.clientX,event.clientY],page:[event.pageX,event.pageY],buttons:event.buttons,
        hit:describe(document.elementFromPoint(event.clientX,event.clientY))})
    } else {
      item.related = describe(event.relatedTarget)
    }
    events.push(item)
    if (events.length > 64) events.shift()
  }
  window[key] = {snapshot,report:() => ({firstId,lastId,snapshots,moves,events}),stop:() => {
    controller.abort()
    delete window[key]
  }}
  for (const type of ['mousedown','mousemove','mouseup','blur','focus']) {
    window.addEventListener(type,observe,{capture:true,passive:true,signal:controller.signal})
  }
  snapshot('beforeScroll')
}

module.exports = async function richClipboard({evaluate, until, point, click, drag, key, delay}) {
  const q = JSON.stringify
  const mac = process.platform === 'darwin'
  const link = 'https://example.org/notes?q=1&lang=zh#part'
  const bold = [['b']], italic = [['i']], underline = [['_']]
  const boldLink = [['b'],['a',link]]
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = async title => (await api.createPage({parentTable:'space',parentId:space.id,title})).id
    const block = async (parentId,type,title,extra={}) => (await api.createBlock({parentId,type,properties:{title,...extra}})).id
    const source = await page('剪贴板来源'), dest = await page('剪贴板目标'), urlPage = await page('粘贴链接回归')
    const first = await block(source,'sub_header',[['弃🧭留'],['中文🔗',${q(boldLink)}]])
    await block(source,'to_do',[['已核对']],{checked:[['Yes']]})
    const parent = await block(source,'bulleted_list',[['父项']])
    await block(parent,'numbered_list',[['子项正文']])
    const last = await block(source,'text',[['尾🌙舍去',${q(italic)}]])
    const target = await block(dest,'text',[['前🌱',${q(italic)}],['后缀',${q(underline)}]])
    const label = await block(urlPage,'text',[['左'],['甲重点乙',${q(bold)}],['右']])
    return {source,dest,urlPage,first,last,target,label}
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const editor = id => find('[data-block-id="' + id + '"] .ln-pm-editor')
  async function open(page) {
    const sidebar = find('[data-sidebar-page-id="' + page + '"]')
    await until('Boolean(' + sidebar + ')')
    await click(await point(sidebar))
    await until('Boolean(' + find('[data-editor-page-id="' + page + '"] .ln-pm-editor') + ')')
  }
  function tree(page) {
    return `window.topia.getBlockSubtree(${q(page)}).then(s => {
      const rows = []
      function visit(parent, depth) {
        for (const id of parent.content) {
          const b = s.blocks[id]
          if (!b?.alive) continue
          if (b.parent_id !== parent.id) throw new Error('Inconsistent parent for ' + id)
          rows.push({id,parent:b.parent_id,depth,type:b.type,title:b.properties.title ?? [],checked:b.properties.checked ?? null})
          visit(b, depth+1)
        }
      }
      visit(s.root,0)
      return rows
    })`
  }
  function shape(page, expected) {
    return until(tree(page) + '.then(rows => JSON.stringify(rows.map(r => [r.depth,r.type,r.title.map(s => s[0]).join("")])) === ' + q(q(expected)) + ')')
  }
  const recent = 'window.topia.getRecentTransactions(2)'
  const head = () => evaluate(recent + '.then(t => t[0].id)')
  const oneWrite = async baseline => assert.equal(await evaluate(recent + '.then(t => t[1].id)'),baseline,'Gesture must commit exactly once')
  const undo = (redo = false) => key('z','KeyZ',90,(mac ? 4 : 2) | (redo ? 8 : 0))
  // Compare marks on every Unicode scalar; equivalent adjacent runs and mark ordering are immaterial.
  function characters(rich) {
    return rich.flatMap(([text,marks=[]]) => Array.from(text,char => [char,marks.map(mark => q(mark)).sort()]))
  }
  function expectRich(row, expected) { assert.deepEqual(characters(row.title), characters(expected)) }
  async function position(id, offset, forClick = false) {
    return evaluate(`(() => {
      const el = ${editor(id)}, nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let remaining = ${offset}
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        if (remaining > node.length) { remaining -= node.length; continue }
        const r = document.createRange()
        r.setStart(node,remaining)
        r.collapse(true)
        const box = r.getBoundingClientRect()
        const p = {x:box.left + 0.1,y:box.top + box.height / 2}
        if (!box.height || !el.contains(document.elementFromPoint(p.x,p.y))) throw new Error('Hidden text endpoint ' + ${q(id)} + ' at ' + ${offset})
        if (${forClick}) {
          const native = document.caretRangeFromPoint(p.x,p.y)
          return {...p,caretRect:box.toJSON(),editorRect:el.getBoundingClientRect().toJSON(),
            editorText:el.textContent,nodeText:node.textContent,nodeOffset:remaining,
            hitTag:document.elementFromPoint(p.x,p.y)?.tagName,
            nativeHit:native && {node:native.startContainer.nodeName,text:native.startContainer.textContent,
              offset:native.startOffset}}
        }
        return p
      }
      throw new Error('Missing text offset ' + ${offset})
    })()`)
  }
  function inspectCaret(id) {
    return evaluate(`(() => {
      const el = ${editor(id)}, s = getSelection(), active = document.activeElement
      const block = node => node?.closest('[data-block-id]')?.dataset.blockId ?? null
      function endpoint(node, offset) {
        if (!node) return null
        const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement
        const pm = element?.closest('.ln-pm-editor')
        let utf16Offset = null
        if (pm) {
          const range = document.createRange()
          range.selectNodeContents(pm)
          range.setEnd(node,offset)
          utf16Offset = range.toString().length
        }
        return {block:block(element),node:node.nodeName,parent:node.parentElement?.tagName,
          nodeText:node.textContent?.slice(0,160),domOffset:offset,utf16Offset}
      }
      return {atMs:performance.now(),targetText:el?.textContent,targetHTML:el?.innerHTML,
        targetRect:el?.getBoundingClientRect().toJSON(),activeTag:active?.tagName,
        activeBlock:block(active),targetFocused:!!el && el === active,
        selection:s && {collapsed:s.isCollapsed,text:s.toString(),rangeCount:s.rangeCount,
          anchor:endpoint(s.anchorNode,s.anchorOffset),focus:endpoint(s.focusNode,s.focusOffset),
          rect:s.rangeCount ? s.getRangeAt(0).getBoundingClientRect().toJSON() : null}}
    })()`)
  }
  async function caret(id, offset, clickInfo) {
    try {
      await until(`(() => {
      const el = ${editor(id)}, s = getSelection()
      if (!el || el !== document.activeElement || !s.isCollapsed || !el.contains(s.anchorNode)) return false
      const r = document.createRange()
      r.selectNodeContents(el)
      r.setEnd(s.anchorNode,s.anchorOffset)
      return r.toString().length === ${offset}
    })()`)
    } catch (cause) {
      const diagnostic = {block:id,expectedUtf16Offset:offset,click:clickInfo,atTimeout:await inspectCaret(id)}
      throw new Error('Caret timeout ' + q(diagnostic), {cause})
    }
  }
  let lastPlacement
  async function place(id, offset) {
    await until('Boolean(' + editor(id) + ')')
    await point(editor(id))
    let target = await position(id,offset,true)
    if (lastPlacement?.x === target.x && lastPlacement.y === target.y) {
      // PM can interpret a second press at this location as a word selection.
      const remaining = 510 - (performance.now() - lastPlacement.at)
      if (remaining > 0) {
        await delay(Math.ceil(remaining))
        target = await position(id,offset,true)
      }
    }
    await click({x:target.x,y:target.y})
    lastPlacement = {x:target.x,y:target.y,at:performance.now()}
    await caret(id,offset,{target,afterClick:await inspectCaret(id)})
  }
  async function selectBlocks(reverse) {
    const center = find('[data-editor-page-id="' + seed.source + '"] [data-block-id] input[type=checkbox]')
    await until('Boolean(' + center + ') && ' + editor(seed.first) + '?.textContent === "弃🧭留中文🔗" && ' +
      editor(seed.last) + '?.textContent === "尾🌙舍去"')
    const traceKey = '__lnRangeDrag_' + seed.source
    const trace = 'window[' + q(traceKey) + ']'
    try {
      await evaluate('(' + startRangeTrace.toString() + ')(' + [traceKey,seed.first,seed.last].map(s => q(s)).join(',') + ')')
      await evaluate(center + '.scrollIntoView({block:"center",behavior:"instant"})')
      await point(center)
      const start = await position(seed.first,'弃🧭'.length), end = await position(seed.last,'尾🌙'.length)
      const from = reverse ? end : start, to = reverse ? start : end
      await evaluate(trace + '.snapshot("beforeDrag",' + q([from,to]) + ')')
      await drag(from,to)
      await evaluate(trace + '.snapshot("afterDrag")')
      await until('document.activeElement === ' + find('[data-editor-page-id="' + seed.source + '"] textarea[aria-label="跨段文字选区"]'))
    } catch (cause) {
      const details = await evaluate('(() => { const t = ' + trace + '; t.snapshot("failure"); return t.report() })()')
        .catch(error => ({diagnosticError:String(error)}))
      throw new Error('Range drag failed ' + q({reverse,...details}), {cause})
    } finally {
      await evaluate(trace + '?.stop()')
    }
  }
  // Dispatch on the actual focused PM editor or cross-block selection bridge. No OS clipboard access.
  function clipboard(type, data = {}, asText = false) {
    return evaluate(`(() => {
      const target = document.activeElement, transfer = new DataTransfer()
      for (const [mime,value] of Object.entries(${q(data)})) transfer.setData(mime,value)
      const evt = new ClipboardEvent(${q(type)}, {bubbles:true,cancelable:true,clipboardData:transfer})
      const shortcut = {key:'v',code:'KeyV',shiftKey:true,metaKey:${mac},ctrlKey:${!mac},bubbles:true,cancelable:true}
      if (${asText}) target.dispatchEvent(new KeyboardEvent('keydown',shortcut))
      try { target.dispatchEvent(evt) }
      finally { if (${asText}) target.dispatchEvent(new KeyboardEvent('keyup',shortcut)) }
      return {handled:evt.defaultPrevented,data:Object.fromEntries(Array.from(transfer.types,t => [t,transfer.getData(t)]))}
    })()`)
  }
  const lines = ['留中文🔗','已核对','父项','子项正文','尾🌙']
  async function expectCopy(event) {
    assert.ok(event.handled)
    assert.equal(event.data['text/plain'],lines.join('\n'))
    const html = event.data['text/html']
    assert.ok(html, 'Copy must include interoperable HTML')
    const semantics = await evaluate(`(() => {
      const doc = new DOMParser().parseFromString(${q(html)},'text/html')
      const h = doc.querySelector('h2'), a = h?.querySelector('a'), bold = h?.querySelector('b,strong')
      const todo = doc.querySelector('input[type=checkbox][checked]')
      const nested = doc.querySelector('ul > li > ol > li')
      return {heading:h?.textContent, href:a?.getAttribute('href'), linkText:a?.textContent, boldText:bold?.textContent,
        todo:todo?.closest('li')?.textContent.trim(), child:nested?.textContent.trim(),
        parent:nested?.closest('ol')?.parentElement?.textContent.trim(), text:doc.body.textContent}
    })()`)
    assert.equal(semantics.heading,lines[0])
    assert.equal(semantics.href,link)
    assert.equal(semantics.boldText,'中文🔗')
    assert.equal(semantics.linkText,'中文🔗')
    assert.equal(semantics.todo,lines[1])
    assert.equal(semantics.child,lines[3])
    assert.ok(semantics.parent?.includes(lines[2]))
    assert.ok(!semantics.text.includes('弃🧭') && !semantics.text.includes('舍去'))
  }

  await open(seed.source)
  const source = await evaluate(tree(seed.source))
  const beforeCopy = await head()
  await selectBlocks(false)
  const forward = await clipboard('copy')
  await expectCopy(forward)
  await key('ArrowLeft','ArrowLeft',37)
  await caret(seed.first,'弃🧭'.length)
  await selectBlocks(true)
  await expectCopy(await clipboard('copy'))
  assert.equal(await head(), beforeCopy)
  await expectCopy(await clipboard('cut'))
  await shape(seed.source,[[0,'sub_header','弃🧭舍去']])
  const cut = await evaluate(tree(seed.source))
  assert.equal(cut[0].id,seed.first)
  expectRich(cut[0],[['弃🧭'],['舍去',italic]])
  await oneWrite(beforeCopy)
  await undo()
  await until(tree(seed.source) + '.then(r => r.length === 5)')
  assert.deepEqual(await evaluate(tree(seed.source)),source)

  // Paste a structured replacement while the cross-block selection bridge owns focus.
  await selectBlocks(false)
  const beforeReplacement = await head()
  await clipboard('paste',{'text/html':'<blockquote><strong>替换段</strong></blockquote>', 'text/plain':'外部纯文'})
  await shape(seed.source,[[0,'sub_header','弃🧭'],[0,'quote','替换段舍去']])
  const replacement = (await evaluate(tree(seed.source)))[1]
  expectRich(replacement,[['替换段',bold],['舍去',italic]])
  await caret(replacement.id,'替换段'.length)
  await oneWrite(beforeReplacement)
  await undo()
  await until(tree(seed.source) + '.then(r => r.length === 5)')
  assert.deepEqual(await evaluate(tree(seed.source)),source)

  await open(seed.dest)
  const destination = await evaluate(tree(seed.dest))
  const plain = forward.data['text/plain']
  const flavors = {'text/plain':plain,'text/html':forward.data['text/html']}
  const originalShape = [[0,'text','前🌱后缀']]
  async function restore() {
    await undo()
    await shape(seed.dest, originalShape)
    await until(editor(seed.target) + '?.textContent === "前🌱后缀"')
    assert.deepEqual(await evaluate(tree(seed.dest)), destination)
  }
  await place(seed.target,'前🌱'.length)
  const beforePaste = await head()
  assert.ok((await clipboard('paste',flavors)).handled)
  const pastedShape = [[0,'text','前🌱'],[0,'sub_header',lines[0]],[0,'to_do',lines[1]],
    [0,'bulleted_list',lines[2]],[1,'numbered_list',lines[3]],[0,'text',lines[4]+'后缀']]
  await shape(seed.dest,pastedShape)
  const pasted = await evaluate(tree(seed.dest))
  assert.equal(pasted[0].id,seed.target)
  assert.equal(pasted[4].parent,pasted[3].id)
  assert.deepEqual(pasted[2].checked,[['Yes']])
  expectRich(pasted[0],[['前🌱',italic]])
  expectRich(pasted[1],[['留'],['中文🔗',boldLink]])
  expectRich(pasted[5],[['尾🌙',italic],['后缀',underline]])
  await caret(pasted[5].id,'尾🌙'.length)
  await oneWrite(beforePaste)
  await restore()
  await undo(true)
  await shape(seed.dest,pastedShape)
  assert.deepEqual(await evaluate(tree(seed.dest)),pasted)
  await restore()

  // Both MIME types remain present. Paste-as-text must discard structure and inserted marks.
  await place(seed.target,'前🌱'.length)
  assert.ok((await clipboard('paste',flavors,true)).handled)
  const plainTitles = lines.map((line,i) => (i === 0 ? '前🌱' : '') + line + (i === lines.length-1 ? '后缀' : ''))
  await shape(seed.dest,plainTitles.map(t => [0,'text',t]))
  const plainRows = await evaluate(tree(seed.dest))
  expectRich(plainRows[0],[['前🌱',italic],[lines[0]]])
  for (let i = 1; i < lines.length-1; i++) expectRich(plainRows[i],[[lines[i]]])
  expectRich(plainRows.at(-1),[[lines.at(-1)],['后缀',underline]])
  await restore()

  // External HTML carries no private metadata. The alternate plain flavor makes a wrong choice visible.
  await place(seed.target,'前🌱'.length)
  await clipboard('paste',{'text/html':'<h4><strong>外部标题</strong></h4><blockquote><em>引文🌙</em></blockquote>','text/plain':'外部纯文'})
  await shape(seed.dest,[[0,'text','前🌱'],[0,'heading_4','外部标题'],[0,'quote','引文🌙后缀']])
  const external = await evaluate(tree(seed.dest))
  expectRich(external[1],[['外部标题',bold]])
  expectRich(external[2],[['引文🌙',italic],['后缀',underline]])
  await caret(external[2].id,'引文🌙'.length)
  await restore()
  await place(seed.target,'前🌱'.length)
  await clipboard('paste',{'text/plain':'普通甲\n普通乙'})
  await shape(seed.dest,[[0,'text','前🌱普通甲'],[0,'text','普通乙后缀']])
  await restore()

  // A URL over only part of an existing bold run should link exactly the selected label.
  await open(seed.urlPage)
  const beforeUrl = await evaluate(tree(seed.urlPage))
  async function selectLabel() {
    const pm = editor(seed.label)
    await until(pm + '?.textContent === "左甲重点乙右"')
    await place(seed.label,1)
    await drag(await position(seed.label,2),await position(seed.label,4))
    await until('getSelection().toString() === "重点" && document.activeElement === ' + pm)
  }
  await selectLabel()
  await clipboard('paste',{'text/plain':link})
  await until(tree(seed.urlPage) + '.then(r => r[0].title.some(s => s[1]?.some(mark => mark[0] === "a")))')
  const linked = (await evaluate(tree(seed.urlPage)))[0]
  expectRich(linked,[['左'],['甲',bold],['重点',boldLink],['乙',bold],['右']])
  const anchor = editor(seed.label) + '?.querySelector("a")'
  await until(anchor + '?.textContent === "重点" && ' + anchor + '.getAttribute("href") === ' + q(link))
  await undo()
  await until(editor(seed.label) + ' && !' + anchor)
  assert.deepEqual(await evaluate(tree(seed.urlPage)),beforeUrl)
  await selectLabel()
  await clipboard('paste',{'text/plain':'替换'})
  await shape(seed.urlPage,[[0,'text','左甲替换乙右']])
  assert.ok(!(await evaluate(tree(seed.urlPage)))[0].title.some(s => s[1]?.some(mark => mark[0] === 'a')))
}
