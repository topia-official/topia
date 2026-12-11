const assert = require('node:assert/strict')

module.exports = async function rangeFormat({evaluate, until, point, click, drag, key, command, escape, delay}) {
  const q = JSON.stringify
  const mod = process.platform === 'darwin' ? 4 : 2
  const old = 'https://example.invalid/original'
  const source = [
    [['前',[['h','red']]], ['甲',[['b'],['i']]], ['乙',[['_']]]],
    [['丙',[['a',old]]], ['丁',[['h','yellow_background']]], ['后',[['b']]]]
  ]
  const {page, ids} = await evaluate(`(async () => {
    const api = window.topia, space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentTable:'space',parentId:space.id,title:'跨段格式实窗'})
    const ids = []
    for (const title of ${q([...source,[['下一段']]])}) {
      ids.push((await api.createBlock({parentId:page.id,type:'text',properties:{title}})).id)
    }
    return {page:page.id,ids}
  })()`)
  const find = selector => `document.querySelector(${q(selector)})`
  const root = `[data-editor-page-id="${page}"]`
  const pm = index => find(`${root} [data-block-id="${ids[index]}"] .ln-pm-editor`)
  const bridge = find(`${root} textarea[aria-label="跨段文字选区"]`)
  const bubble = '[data-editor-menu="bubble"][data-range-format="true"]'
  const text = '甲乙\n丙丁'
  const history = 'window.topia.getRecentTransactions(2).then(rows=>rows.map(row=>row.id))'
  const titleState = `window.topia.getBlockSubtree(${q(page)}).then(s=>s.root.content.map(id=>s.blocks[id].properties.title))`
  // Normalize segment grouping and mark order, but compare every character (including both unselected tails).
  function characters(title) {
    return title.flatMap(([run,marks=[]])=>Array.from(run,ch=>[ch, marks.map(mark=>q(mark)).sort()]))
  }
  const original = source.map(characters)
  const edits = new Set(['甲','乙','丙','丁'])
  function format(rows, name, value) {
    return rows.map(row=>row.map(([ch,marks])=>{
      if (!edits.has(ch)) return [ch,marks]
      const next = marks.filter(mark=>JSON.parse(mark)[0] !== name)
      if (value) next.push(q(value))
      return [ch,next.sort()]
    }))
  }
  async function read() {
    const titles = await evaluate(titleState)
    assert.equal(titles.length,3)
    assert.deepEqual(titles[2],[['下一段']])
    return titles.slice(0,2).map(characters)
  }
  async function expectState(expected) {
    // Wait for the persisted shape, including asynchronously committed shortcut operations.
    const expr = titleState + `.then(rows=>JSON.stringify(rows.slice(0,2).map(title=>title.flatMap(([s,m=[]])=>
      Array.from(s,c=>[c,m.map(v=>JSON.stringify(v)).sort()])))) === ${q(q(expected))})`
    try { await until(expr) } catch (cause) {
      assert.deepEqual(await read(),expected, 'Unexpected persisted rich text: '+cause.message)
      throw cause
    }
    assert.deepEqual(await read(),expected)
  }
  async function hit(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  const shortcut = (letter, extra=0) => key(letter,'Key'+letter.toUpperCase(),letter.toUpperCase().charCodeAt(0),mod|extra)
  const step = forward => key(forward?'ArrowRight':'ArrowLeft',forward?'ArrowRight':'ArrowLeft',forward?39:37,8)
  function selected(backward, label=text) {
    return until(`(() => {const b=${bridge};return b && document.activeElement === b && b.value===${q(label)} &&
      b.selectionStart===0 && b.selectionEnd===b.value.length && b.selectionDirection===${q(backward?'backward':'forward')}})()`)
  }
  async function glyph(index, offset, after=false) {
    return evaluate(`(() => {
      const el=${pm(index)}, walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
      let n=${offset}
      for(let node=walk.nextNode();node;node=walk.nextNode()){
        if(n>=node.length){n-=node.length;continue}
        const r=document.createRange();r.setStart(node,n);r.setEnd(node,n+1)
        const box=r.getBoundingClientRect(),x=box.left+box.width*${after?0.8:0.2},y=box.top+box.height/2
        return {x,y,hit:el.contains(document.elementFromPoint(x,y))}
      }
    })()`)
  }
  let previousPress
  async function select(backward, mouse) {
    // A fresh gesture must start on exposed text, with any earlier formatting popover dismissed.
    if (await evaluate(`Boolean(${find(bubble)})`)) await escape()
    await point(pm(0))
    const start=()=>glyph(backward?1:0,backward?2:1)
    let from=await start()
    if (previousPress && Math.hypot(from.x-previousPress.x,from.y-previousPress.y)<5) {
      const remaining=510-(performance.now()-previousPress.time)
      if (remaining>0) { await delay(Math.ceil(remaining)); from=await start() }
    }
    const to=await glyph(backward?0:1,backward?1:2)
    assert.ok(from?.hit && to?.hit,'Both partial endpoints must be visible')
    previousPress={...from,time:performance.now()}
    if (mouse) {
      if (backward) {
        // Make a native character selection before crossing the row boundary.
        // A toolbar appearing during this pause would cover the release point.
        await command('Input.dispatchMouseEvent',{type:'mousePressed',x:from.x,y:from.y,button:'left',buttons:1,clickCount:1})
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:from.x-17,y:from.y,button:'left',buttons:1})
        await until('!getSelection().isCollapsed')
        await delay(80)
        assert.equal(await evaluate(`Boolean(document.querySelector('[data-editor-menu="bubble"]'))`), false)
        await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:to.x,y:to.y,button:'left',buttons:1})
        await command('Input.dispatchMouseEvent',{type:'mouseReleased',x:to.x,y:to.y,button:'left',buttons:0,clickCount:1})
      } else await drag({x:from.x,y:from.y},{x:to.x,y:to.y})
    } else {
      await click({x:from.x,y:from.y})
      for (let i=0;i<5;i++) await step(!backward)
    }
    try { await selected(backward) } catch (cause) {
      const observed=await evaluate(`(() => {const s=getSelection(), b=${bridge}
        return {native:s.toString(),bridge:b?.value,direction:b?.selectionDirection,
          focus:document.activeElement?.outerHTML.slice(0,120)}
      })()`)
      throw new Error('Failed '+(mouse?'drag':'Shift+Arrow')+' '+(backward?'backward':'forward')+
        ' from '+q(from)+' to '+q(to)+'; observed '+q(observed),{cause})
    }
  }
  async function copy(expected) {
    const actual=await evaluate(`(() => {
      const data=new DataTransfer(), event=new ClipboardEvent('copy',{clipboardData:data,bubbles:true,cancelable:true})
      document.activeElement.dispatchEvent(event)
      const doc=new DOMParser().parseFromString(data.getData('text/html'),'text/html')
      const rows=[...doc.body.children].map(block=>{
        const walk=doc.createTreeWalker(block,NodeFilter.SHOW_TEXT), chars=[]
        for(let n=walk.nextNode();n;n=walk.nextNode()){
          const el=n.parentElement, tags=[]
          for(const [sel, mark] of [['strong,b','b'],['i,em','i'],['u','_'],['s,del,strike','s'],['code','c']]){
            if(el.closest(sel))tags.push([mark])
          }
          if(el.closest('a'))tags.push(['a',el.closest('a').getAttribute('href')])
          if(el.closest('[data-ln-color]'))tags.push(['h',el.closest('[data-ln-color]').dataset.lnColor])
          if(el.closest('[data-ln-font]'))tags.push(['f',el.closest('[data-ln-font]').dataset.lnFont])
          chars.push(...Array.from(n.data,c=>[c,tags.map(v=>JSON.stringify(v)).sort()]))
        }
        return chars
      })
      return {handled:event.defaultPrevented,plain:data.getData('text/plain'),rows}
    })()`)
    assert.deepEqual(actual,{handled:true,plain:text,rows:expected.map(row=>row.filter(([c])=>edits.has(c)))})
  }
  async function paste(plain, html='', asText=false) {
    const handled = await evaluate(`(() => {
      const el=document.activeElement, data=new DataTransfer()
      data.setData('text/plain',${q(plain)})
      if (${q(html)}) data.setData('text/html',${q(html)})
      const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})
      const modifiers={key:'v',code:'KeyV',shiftKey:true,metaKey:${mod===4},ctrlKey:${mod===2},bubbles:true,cancelable:true}
      if (${asText}) el.dispatchEvent(new KeyboardEvent('keydown',modifiers))
      try { el.dispatchEvent(event) }
      finally { if (${asText}) el.dispatchEvent(new KeyboardEvent('keyup',modifiers)) }
      return event.defaultPrevented
    })()`)
    assert.ok(handled,'The focused selection must consume the private paste payload')
  }
  async function replacement(plain,html,asText,titles) {
    const [before]=await evaluate(history)
    await paste(plain,html,asText)
    const plainTitles=titleState+'.then(rows=>rows.map(row=>row.map(s=>s[0]).join("")))'
    await until(plainTitles+'.then(rows=>JSON.stringify(rows)==='+q(q([...titles,'下一段']))+')')
    const actual=(await evaluate(titleState)).slice(0,-1).map(characters)
    assert.equal((await evaluate(history))[1],before,'Paste should have exactly one undo entry')
    await shortcut('z')
    await expectState(colored)
    await until(pm(1)+'?.textContent==="丙丁后"')
    return actual
  }
  async function write(action, expected, backward) {
    const [previous]=await evaluate(history)
    await action()
    await expectState(expected)
    await selected(backward)
    await copy(expected)
    const [next,parent]=await evaluate(history)
    assert.notEqual(next,previous)
    assert.equal(parent,previous,'A single gesture must commit exactly one transaction')
  }
  const btn = title => find(`${bubble} button[title="${title}"]`)
  const pressed = (title,value)=>until(`${btn(title)}?.getAttribute("aria-pressed") === ${q(value)}`)
  const boldTitle='Bold (⌘B)'
  const input=find(`${bubble} input[type=url], [data-editor-menu="link"] input[type=url]`)
  async function openLink(existing, keyboard=false) {
    if(keyboard) await shortcut('k')
    else await hit(btn('Link'))
    await until(`${input} && document.activeElement===${input} && ${input}.value===${q(existing)}`)
  }
  async function enterUrl(url, submitWithButton=false) {
    await command('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:mod,commands:['selectAll']})
    await command('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',windowsVirtualKeyCode:65,modifiers:mod})
    await command('Input.insertText',{text:url})
    await until(`${input}?.value===${q(url)}`)
    if (submitWithButton) await hit(panelButton('Apply'))
    else await key('Enter','Enter',13)
  }
  const firstLink='https://example.invalid/range', secondLink='https://example.invalid/updated'
  const panelButton = name=>`[...${find(bubble)}.querySelectorAll('button')].find(b=>b.textContent.trim()===${q(name)})`
  await hit(find(`[data-sidebar-page-id="${page}"]`))
  await until(`${pm(2)}?.textContent==='下一段'`)
  await expectState(original)

  // A paragraph boundary on its own has no characters to format.
  await point(pm(0))
  const edge=await glyph(0,2,true)
  assert.ok(edge.hit)
  await click({x:edge.x,y:edge.y})
  await step(true)
  await selected(false,'\n')
  const [zeroBefore]=await evaluate(history)
  await shortcut('b')
  await selected(false,'\n')
  assert.equal(await evaluate(`Boolean(${find(bubble)})`),false)
  assert.equal((await evaluate(history))[0],zeroBefore)
  await escape()

  // Keyboard forward and backward across mixed marks; Undo and Redo restore exact snapshots.
  const bold=format(original,'b',['b']), unbold=format(original,'b',null)
  await select(false,false)
  await pressed(boldTitle,'mixed')
  await write(()=>shortcut('b'),bold,false)
  await pressed(boldTitle,'true')
  await write(()=>shortcut('b'),unbold,false)
  await pressed(boldTitle,'false')
  await shortcut('z')
  await expectState(bold)
  await shortcut('z')
  await expectState(original)
  await shortcut('z',8)
  await expectState(bold)
  await shortcut('z')
  await expectState(original)

  await select(true,false)
  const italic=format(original,'i',['i'])
  await write(()=>shortcut('i'),italic,true)
  const underline=format(italic,'_',['_'])
  await write(()=>shortcut('u'),underline,true)
  const strike=format(underline,'s',['s'])
  await write(()=>shortcut('s',8),strike,true)
  const code=format(strike,'c',['c'])
  await write(()=>shortcut('e'),code,true)
  for (const expected of [strike,underline,italic]) {
    await shortcut('z')
    await expectState(expected)
  }
  await shortcut('z')
  await expectState(original)

  // Mouse forward: compare complete selected marks after every operation, including URLs and colors.
  await select(false,true)
  await write(()=>hit(btn(boldTitle)),bold,false)
  await openLink('')
  const linked=format(bold,'a',['a',firstLink])
  await write(()=>enterUrl(firstLink,true),linked,false)
  await openLink(firstLink)
  const relinked=format(linked,'a',['a',secondLink])
  await write(()=>enterUrl(secondLink),relinked,false)
  await openLink(secondLink,true)
  const thirdLink='https://example.invalid/keyboard'
  await write(()=>enterUrl(thirdLink),format(relinked,'a',['a',thirdLink]),false)
  await openLink(thirdLink)
  const unlinked=format(relinked,'a',null)
  await write(()=>hit(panelButton('Remove')),unlinked,false)
  const colored=format(unlinked,'h',['h','blue'])
  await hit(btn('Text & Highlight color'))
  await write(()=>hit(find(`${bubble} [data-color-id=blue]`)),colored,false)

  await select(true,true)
  const highlighted=format(colored,'h',['h','yellow_background'])
  await hit(btn('Text & Highlight color'))
  await write(()=>hit(find(`${bubble} [data-color-id=yellow_background]`)),highlighted,true)
  await shortcut('z')
  await expectState(colored)
  await select(true,false)
  await write(()=>shortcut('h',8),highlighted,true)
  await shortcut('z')
  await expectState(colored)

  await select(true,false)
  await hit(btn('字体'))
  const fontSearch = find(`${bubble} input[aria-label="搜索字体"]`)
  await until('document.activeElement === ' + fontSearch)
  await command('Input.insertText', { text: '楷体' })
  await until('Boolean(' + find(`${bubble} [data-font-choice="cjkKai"]`) + ')')
  const kai = format(colored,'f',['f','cjkKai'])
  await write(()=>key('Enter','Enter',13),kai,true)
  await until(pm(0) + '?.querySelector(' + q('[data-ln-font="cjkKai"]') + ')?.style.fontFamily.includes("Kaiti")')
  await hit(btn('字体'))
  await write(()=>hit(find(`${bubble} [data-font-choice="system"]`)),colored,true)
  await shortcut('z')
  await expectState(kai)
  await shortcut('z')
  await expectState(colored)
  await escape()

  const pastedUrl='https://example.invalid/pasted'
  await select(true,true)
  await write(()=>paste(pastedUrl),format(colored,'a',['a',pastedUrl]),true)
  await shortcut('z')
  await expectState(colored)

  await select(false,false)
  const literal=await replacement(pastedUrl,'',true,['前'+pastedUrl+'后'])
  assert.ok(literal[0].slice(1,-1).every(([,marks])=>!marks.some(mark=>JSON.parse(mark)[0]==='a')))

  await select(false,true)
  const structured=await replacement(pastedUrl,'<p><strong>结构</strong></p><p><em>保留</em></p>',false,['前结构','保留后'])
  assert.deepEqual(structured,[ [colored[0][0],...characters([['结构',[['b']]]])],
    [...characters([['保留',[['i']]]]),colored[1][2]] ])

  // A URL pasted over just the paragraph boundary replaces that boundary as literal text.
  await point(pm(0))
  const end=await glyph(0,2,true)
  assert.ok(end.hit)
  await click({x:end.x,y:end.y})
  await step(true)
  await selected(false,'\n')
  const boundary=await replacement(pastedUrl,'',false,['前甲乙'+pastedUrl+'丙丁后'])
  assert.deepEqual(boundary[0].slice(0,3),colored[0])
  assert.deepEqual(boundary[0].slice(-3),colored[1])

  // Select only the first character in a normal editor and search from the floating toolbar.
  await pressSingleFont()
  async function pressSingleFont() {
    await escape()
    await point(pm(0))
    const start = await glyph(0,0)
    assert.ok(start.hit)
    await click({x:start.x,y:start.y})
    await step(true)
    const single = '[data-editor-menu="bubble"]:not([data-range-format])'
    await hit(find(`${single} [aria-label="字体"]`))
    const search = find(`${single} [aria-label="搜索字体"]`)
    await until('document.activeElement === ' + search)
    assert.ok(await evaluate('CSS.highlights.has("ln-font-selection")'))
    await command('Input.insertText', { text: 'Georgia' })
    await hit(find(`${single} [data-font-choice=georgia]`))
    const changed = colored.map((row, index) => index === 0 ?
      [[row[0][0], [...row[0][1], q(['f','georgia'])].sort()], ...row.slice(1)] : row)
    await expectState(changed)
    await until('!CSS.highlights.has("ln-font-selection")')
    await until(pm(0) + '?.querySelector(' + q('[data-ln-font="georgia"]') + ')?.textContent === "前"')
    await shortcut('z')
    await expectState(colored)
    await escape()
  }

  // Lock through the page menu. Rich copying remains available on a locked cross-block range.
  const settings=find('main button:is([title="页面操作"], [title="Page actions"]):not([aria-haspopup])')
  await hit(settings)
  await hit(`[...document.querySelectorAll('button')].find(b=>['Lock page','锁定页面'].includes(b.querySelector('span')?.textContent.trim()))`)
  await until(`Boolean(${find(`${root}[data-editor-readonly], ${root} [data-editor-readonly]`)})`)
  if (await evaluate(`Boolean([...document.querySelectorAll('button')].find(b=>['Unlock page','解锁页面'].includes(b.querySelector('span')?.textContent.trim())))`)) await hit(settings)
  const [lockedBefore]=await evaluate(history)
  await select(true,true)
  await shortcut('b')
  await shortcut('h',8)
  await selected(true)
  assert.equal(await evaluate(`Boolean(${find(bubble)})`),false)
  await copy(colored)
  await expectState(colored)
  assert.equal((await evaluate(history))[0],lockedBefore)
}
