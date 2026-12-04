const assert = require('node:assert/strict')

module.exports = async function keyboardRange({evaluate, until, point, click, drag, key, command, escape, delay}) {
  const q = JSON.stringify
  const emoji = '👩‍💻', accent = 'e\u0301'
  const first = '甲链接正文尾', second = emoji + accent + '乙丙'
  const wrap = '山水天地'.repeat(37), last = '春夏秋冬天地山河'
  const tallText = '远山溪流'.repeat(900)
  const href = 'https://example.invalid/keyboard-range'
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const page = await api.createPage({parentTable:'space',parentId:(await api.getSnapshot()).spaces[0].id,title:'跨段键盘选区'})
    const block = async (type,title) => (await api.createBlock({parentId:page.id,type,properties:{title}})).id
    return {page:page.id,
      a:await block('text',[['甲'],['链接正文',[['b'],['a',${q(href)}]]],['尾',[['i']]]]),
      b:await block('text',[[${q(emoji)},[['b']]],[${q(accent)},[['i']]],['乙丙']]),
      barrier:await block('divider',[]), c:await block('text',[['边界之后']]),
      wrap:await block('text',[[${q(wrap)}]]), last:await block('text',[[${q(last)}]]), tall:await block('text',[[${q(tallText)}]])}
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const page = '[data-editor-page-id="' + seed.page + '"]'
  const pm = id => find(page + ' [data-block-id="' + id + '"] .ln-pm-editor')
  const bridge = find(page + ' textarea[aria-label="跨段文字选区"]')
  const state = `window.topia.getBlockSubtree(${q(seed.page)}).then(s => s.root.content.map(id => {
    const b = s.blocks[id]; return {id,type:b.type,title:b.properties.title ?? [],content:b.content}
  }))`
  const recent = 'window.topia.getRecentTransactions(2)'
  const shift = arrow => key(arrow,arrow,{ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40}[arrow],8)
  const pair = (id, anchor, head) => until(`(() => {
    const el = ${pm(id)}, s = getSelection()
    if (!el || document.activeElement !== el || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return false
    function offset(node,n) { const r = document.createRange(); r.selectNodeContents(el); r.setEnd(node,n); return r.toString().length }
    return offset(s.anchorNode,s.anchorOffset) === ${anchor} && offset(s.focusNode,s.focusOffset) === ${head}
  })()`)
  function selected(text) {
    return until(`(() => {const b = ${bridge}; return b && document.activeElement === b &&
      b.value.slice(b.selectionStart,b.selectionEnd) === ${q(text)} && b.value === ${q(text)} })()`)
  }
  function copy() {
    return evaluate(`(() => {
      const data = new DataTransfer(), event = new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data})
      document.activeElement.dispatchEvent(event)
      const doc = new DOMParser().parseFromString(data.getData('text/html'),'text/html')
      return {handled:event.defaultPrevented,plain:data.getData('text/plain'),
        links:[...doc.querySelectorAll('a')].map(a => [a.textContent,a.getAttribute('href')]),
        bold:[...doc.querySelectorAll('strong,b')].map(b => b.textContent),
        italic:[...doc.querySelectorAll('em,i')].map(i => i.textContent)}
    })()`)
  }
  // Choose an interior pixel on the correct side of a glyph. Never press exactly on a mark boundary.
  async function glyph(id, offset, after = false) {
    const result = await evaluate(`(() => {
      const el = ${pm(id)}, nodes = document.createTreeWalker(el,NodeFilter.SHOW_TEXT)
      let n = ${offset}
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        if (n >= node.length) { n -= node.length; continue }
        const cluster = new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(node.data).containing(n)
        const r = document.createRange()
        r.setStart(node,cluster.index); r.setEnd(node,cluster.index+cluster.segment.length)
        const box = r.getBoundingClientRect()
        const x = box.left + box.width * ${after ? 0.85 : 0.15}, y = box.top + box.height/2
        const hit = document.elementFromPoint(x,y)
        if (!box.width || !el.contains(hit)) return {error:'Glyph is covered', x,y, box:box.toJSON(),
          target:hit?.outerHTML.slice(0,200), toolbar:hit?.closest('[role=toolbar], [data-floating-menu]')?.outerHTML.slice(0,150)}
        return {x,y}
      }
      return {error:'No glyph at requested offset',text:el.textContent}
    })()`)
    assert.ok(!result.error, 'Block ' + id + ', offset ' + offset + ': ' + JSON.stringify(result))
    return result
  }
  let lastClick
  async function place(id, index, after = false) {
    await point(pm(id))
    let target = await glyph(id, index, after)
    if (target.x === lastClick?.x && target.y === lastClick.y) {
      // PM recognises repeated clicks at one position as a word-selection gesture.
      const remaining = 510 - (performance.now() - lastClick.time)
      if (remaining > 0) {
        await delay(Math.ceil(remaining))
        target = await glyph(id, index, after)
      }
    }
    await click(target)
    lastClick = {...target,time:performance.now()}
    // The 'after' placements in this fixture use single-unit Han characters.
    const pos = index + Number(after)
    try {
      await pair(id,pos,pos)
    } catch (cause) {
      const actual = await evaluate(`(() => {const s=getSelection(), active=document.activeElement;
        return {block:active.closest('[data-block-id]')?.dataset.blockId,anchor:s.anchorOffset,head:s.focusOffset,
          selected:s.toString(), hit:document.elementFromPoint(${target.x},${target.y})?.closest('[data-block-id]')?.dataset.blockId}
      })()`)
      throw new Error('Expected caret ' + id + '@' + pos + ' after click ' + JSON.stringify(target) + ', observed ' + JSON.stringify(actual),{cause})
    }
  }

  const sidebar = find('[data-sidebar-page-id="' + seed.page + '"]')
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  await until(pm(seed.last) + '?.textContent === ' + q(last))
  const original = await evaluate(state)

  // Selecting only the paragraph boundary must copy one newline and shrink to the original native caret.
  await place(seed.a,first.length-1,true)
  const breakMarker = '[data-selected-paragraph-break]'
  const markerOnFirst = `(() => {
    const el = ${pm(seed.a)}
    if (!el.matches(${q(breakMarker)})) return false
    const marker = getComputedStyle(el,'::after')
    return marker.content !== 'none' && marker.content !== 'normal' && marker.display !== 'none' &&
      marker.visibility === 'visible' && parseFloat(marker.width) > 0 && parseFloat(marker.height) > 0
  })()`
  const noMarkers = '!' + find(page + ' ' + breakMarker)
  const boxSize = `(() => { const {width,height} = ${pm(seed.a)}.getBoundingClientRect(); return [width,height] })()`
  const lineSize = await evaluate(boxSize)
  await shift('ArrowRight')
  await selected('\n')
  await until(markerOnFirst)
  assert.equal(await evaluate(pm(seed.b) + ".matches(" + q(breakMarker) + ")"),false)
  assert.deepEqual(await evaluate(boxSize),lineSize,'The visible break marker must preserve line geometry')
  assert.equal((await copy()).plain,'\n')
  await shift('ArrowLeft')
  await pair(seed.a,first.length,first.length)
  await until(noMarkers)

  await shift('ArrowRight')
  await selected('\n')
  await key('a', 'KeyA', 65, process.platform === 'darwin' ? 4 : 2)
  await until(`(() => {
    const editor = ${find(page)}
    const selectedRows = [...editor.querySelectorAll('[data-block-row]')]
      .filter(row => row.classList.contains('bg-[var(--accent-blue)]/14'))
    return document.activeElement === editor && selectedRows.length === 7
  })()`)
  await until(noMarkers)
  await escape()
  await place(seed.a,first.length-1,true)

  // Start inside an italic run, cross the paragraph, then consume entire graphemes from distinct marks.
  await key('ArrowLeft','ArrowLeft',37)
  await pair(seed.a,first.length-1,first.length-1)
  await shift('ArrowRight')
  await pair(seed.a,first.length-1,first.length)
  for (const text of ['尾\n','尾\n'+emoji,'尾\n'+emoji+accent]) {
    await shift('ArrowRight')
    await selected(text)
  }
  const formatted = await copy()
  assert.ok(formatted.handled)
  assert.equal(formatted.plain,'尾\n'+emoji+accent)
  assert.ok(formatted.bold.includes(emoji) && formatted.italic.includes('尾') && formatted.italic.includes(accent))
  await shift('ArrowLeft')
  await selected('尾\n'+emoji)
  await shift('ArrowLeft')
  await selected('尾\n')
  await shift('ArrowLeft')
  await pair(seed.a,first.length-1,first.length)
  await shift('ArrowLeft')
  await pair(seed.a,first.length-1,first.length-1)

  // A backwards selection must retain its origin when it shrinks and then changes direction.
  const bOffset = (emoji+accent).length
  await place(seed.b,bOffset)
  await shift('ArrowLeft')
  await pair(seed.b,bOffset,emoji.length)
  await shift('ArrowLeft')
  await pair(seed.b,bOffset,0)
  await shift('ArrowLeft')
  await selected('\n'+emoji+accent)
  await shift('ArrowLeft')
  await selected('尾\n'+emoji+accent)
  await shift('ArrowRight')
  await selected('\n'+emoji+accent)
  await shift('ArrowRight')
  await pair(seed.b,bOffset,0)
  for (const off of [emoji.length,bOffset,bOffset+1]) {
    await shift('ArrowRight')
    await pair(seed.b,bOffset,off)
  }

  // Finish the previous gesture so its formatting toolbar no longer covers the link above it.
  await key('ArrowRight','ArrowRight',39)
  await pair(seed.b,bOffset+1,bOffset+1)
  await until('!' + find('[data-editor-menu="bubble"]'))

  // The drag starts inside the anchor itself. Capture any desktop open request without launching a browser.
  const {shell} = require('electron')
  const descriptor = Object.getOwnPropertyDescriptor(shell,'openExternal')
  const attempts = []
  Object.defineProperty(shell,'openExternal',{configurable:true,value:async url => { attempts.push(url) }})
  try {
    await evaluate(pm(seed.a) + '.scrollIntoView({block:"center",behavior:"instant"})')
    await point(pm(seed.a))
    const from = await glyph(seed.a,2), to = await glyph(seed.b,bOffset)
    assert.equal(await evaluate(`document.elementFromPoint(${from.x},${from.y})?.closest('a')?.getAttribute('href')`),href)
    await drag(from,to)
    const prefix = '接正文尾\n'+emoji+accent
    await selected(prefix)
    await shift('ArrowLeft')
    await selected('接正文尾\n'+emoji)
    await shift('ArrowRight')
    await selected(prefix)
    await shift('ArrowRight')
    await selected(prefix+'乙')
    const clip = await copy()
    assert.ok(clip.handled)
    assert.equal(clip.plain,prefix+'乙')
    assert.deepEqual(clip.links,[['接正文',href]])
    assert.ok(clip.bold.includes('接正文') && clip.bold.includes(emoji))
    const beforeReplace = await evaluate(recent+'.then(t=>t[0].id)')
    await command('Input.insertText',{text:'新'})
    await until(state + '.then(r => r.length === 6 && r[0].title.map(s=>s[0]).join("") === "甲链新丙")')
    const replaced = await evaluate(state)
    assert.equal(replaced[0].id,seed.a)
    assert.ok(replaced[0].title.some(([text,marks]) => text === '链' && marks?.some(m => m[0] === 'a' && m[1] === href)))
    assert.deepEqual(replaced.slice(1), original.slice(2))
    assert.equal(await evaluate(recent+'.then(t=>t[1].id)'),beforeReplace)
    await key('z','KeyZ',90,process.platform === 'darwin' ? 4 : 2)
    await until(pm(seed.b) + '?.textContent === ' + q(second))
    assert.deepEqual(await evaluate(state),original)
    assert.deepEqual(attempts,[],'Link dragging must not open an external URL')
  } finally {
    if (descriptor) Object.defineProperty(shell,'openExternal',descriptor)
    else delete shell.openExternal
  }

  // Shift selection stops at both faces of a non-text block.
  await place(seed.b,second.length-1,true)
  await shift('ArrowRight')
  await pair(seed.b,second.length,second.length)
  await place(seed.c,0)
  await shift('ArrowLeft')
  await pair(seed.c,0,0)

  // Measure actual wrapped lines at this window size; all characters here have the same advance.
  await point(pm(seed.wrap))
  const starts = await evaluate(`(() => {
    const node = ${pm(seed.wrap)}.firstChild, starts = []
    const r = document.createRange()
    let previous
    for (let i = 0; i < node.length; i++) {
      r.setStart(node,i); r.setEnd(node,i+1)
      const y = r.getBoundingClientRect().top
      if (previous === undefined || Math.abs(y-previous)>1) starts.push(i)
      previous = y
    }
    return starts
  })()`)
  assert.ok(starts.length >= 2,'Fixture must contain a soft-wrapped paragraph')
  const col = Math.min(2,wrap.length-starts.at(-1))
  await place(seed.wrap,col)
  for (const start of starts.slice(1)) {
    await shift('ArrowDown')
    await pair(seed.wrap,col,start+col)
  }
  await shift('ArrowDown')
  await selected(wrap.slice(col)+'\n'+last.slice(0,col))
  await shift('ArrowUp')
  await pair(seed.wrap,col,starts.at(-1)+col)
  await place(seed.last,col)
  await shift('ArrowUp')
  await selected(wrap.slice(starts.at(-1)+col)+'\n'+last.slice(0,col))
  await shift('ArrowUp')
  await selected(wrap.slice(starts.at(-2)+col)+'\n'+last.slice(0,col))
  await escape()
  await until(noMarkers)

  // Starting the same gesture in the gutter selects whole rows and never enters the text bridge.
  await evaluate(pm(seed.a) + '.scrollIntoView({block:"center",behavior:"instant"})')
  await point(pm(seed.a))
  const a = await glyph(seed.a,0), b = await glyph(seed.b,bOffset)
  const gutter = await evaluate(`(() => {
    const row = ${pm(seed.a)}.closest('[data-block-id]')
    for (let x = Math.floor(${a.x}) - 1; x >= row.getBoundingClientRect().left; x--) {
      const target = document.elementFromPoint(x,${a.y})
      if (row.contains(target) && !target.closest('button,[contenteditable]')) return {x,y:${a.y}}
    }
    throw new Error('No draggable gutter next to the first test paragraph')
  })()`)
  await drag(gutter,b)
  const marked = `[...${find(page)}.querySelectorAll('[data-block-id]')]
    .filter(el => el.classList.contains('bg-[var(--accent-blue)]/14')).map(el => el.dataset.blockId)`
  await until('JSON.stringify(' + marked + ') === ' + q(q([seed.a,seed.b])))
  assert.equal(await evaluate('document.activeElement === ' + bridge),false)
  await escape()
  await until(marked + '.length === 0')
  assert.deepEqual(await evaluate(state),original)

  // Exercise the actual scroll container with a keyboard-only selection into a tall paragraph.
  const tallId = seed.tall
  await place(seed.last,2)
  const scroller = pm(tallId) + '.closest(".topia-scroller")'
  const beforeScroll = await evaluate(`(() => {
    const el = ${pm(tallId)}, pane = ${scroller}, box = el.getBoundingClientRect()
    return {top:pane.scrollTop,height:pane.clientHeight,paragraph:box.height,step:parseFloat(getComputedStyle(el).lineHeight)}
  })()`)
  assert.ok(beforeScroll.paragraph > beforeScroll.height * 2, 'Fixture must extend well beyond the viewport')
  const prefix = last.slice(2) + '\n'
  const headGeometry = `(() => {
    const input = ${bridge}, pane = ${scroller}, pm = ${pm(tallId)}
    const offset = input.value.length - ${prefix.length}
    if (document.activeElement !== input || !input.value.startsWith(${q(prefix)}) || offset <= 0) return null
    const r = document.createRange()
    r.setStart(pm.firstChild,offset); r.collapse(true)
    const head = r.getBoundingClientRect(), viewport = pane.getBoundingClientRect()
    const top = viewport.top + pane.clientTop
    return {offset,top:head.top,bottom:head.bottom,viewportTop:Math.max(0,top),
      viewportBottom:Math.min(innerHeight,top + pane.clientHeight),scroll:pane.scrollTop}
  })()`
  let previous = 0, head, reached = false
  async function stepTall(direction) {
    const oldScroll = await evaluate(scroller + '.scrollTop')
    await shift(direction)
    const forward = direction === 'ArrowDown'
    await until(`(() => { const h = ${headGeometry}; return h && h.offset ${forward ? '>' : '<'} ${previous} })()`)
    head = await evaluate(headGeometry)
    await selected(prefix + tallText.slice(0,head.offset))
    previous = head.offset
    const delta = head.scroll - oldScroll
    const wasAlreadyVisible = head.top + delta >= head.viewportTop && head.bottom + delta <= head.viewportBottom
    if (wasAlreadyVisible) assert.equal(delta,0,'An already visible selection head should not scroll')
    assert.ok(head.top >= head.viewportTop - 1 && head.bottom <= head.viewportBottom + 1,
      'Selection head left the scrollport on ' + direction + ': ' + JSON.stringify(head))
  }
  for (let i = 0; i < Math.ceil(beforeScroll.height / beforeScroll.step) + 4; i++) {
    await stepTall('ArrowDown')
    // This head would be below the bottom edge if the container still had its initial scroll position.
    if (head.bottom + head.scroll - beforeScroll.top > head.viewportBottom + beforeScroll.step) {
      assert.ok(head.scroll > beforeScroll.top,'Viewport must have followed the selection')
      reached = true
      break
    }
  }
  assert.ok(reached, 'Keyboard selection must reach a line originally below the viewport: ' + JSON.stringify(head))
  await stepTall('ArrowUp')
  await stepTall('ArrowUp')
  await escape()
  await until(noMarkers)
}
