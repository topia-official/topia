const assert = require('node:assert/strict')
const { once } = require('node:events')

module.exports = async function recordPeekResizeInteractions({ win, command, evaluate, until, point, click, escape, key }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '侧滑预览尺寸回归' })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: '侧滑预览测试',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        notes: { id: 'notes', name: 'Notes', type: 'text' }
      }
    })
    const row = await api.createDatabaseRow(collection.id, { notes: '一段需要在窄窗口内正常查看的属性文字' }, '预览记录')
    return { page: page.id, block: block.id, row: row.id }
  })()`)
  const find = selector => 'document.querySelector(' + JSON.stringify(selector) + ')'
  const sidebarPage = find('[data-sidebar-page-id="' + seed.page + '"]')
  const sidebarGrip = find('aside > [role="separator"]:not([data-record-peek-resize])')
  const opener = find('[data-block-id="' + seed.block + '"] [data-table-row-id="' + seed.row + '"] button[aria-label="Open record"]')
  const side = find('aside[data-record-peek="side"]')
  const handle = side + '?.querySelector("[data-record-peek-resize]")'
  const grip = handle + '?.querySelector("svg")'
  const notes = side + '?.querySelector(\'[data-record-property="notes"]\')'
  const close = side + '.querySelector(\'button[aria-label="Close record"]\')'
  const fullPage = side + '?.querySelector(\'button[aria-label="Open as full page"]\')'
  const commentsButton = find('button[title="页面评论"]')
  const commentInput = find('input[placeholder="Add a comment..."]')
  const pageSettings = find('button[title="页面样式与设置"]')
  const historyItem = '[...document.querySelectorAll("button")].find(button => button.textContent.trim() === "Page history")'
  const history = find('aside[aria-label="Page history"]')
  const width = side + '?.getBoundingClientRect().width'
  const available = '(' + side + '?.parentElement.clientWidth - 64)'
  const savedWidth = 'window.topia.getKvState("desktop_tab_session_v1").then(session => session?.recordPeekWidth ?? null)'
  const near = (actual, expected) => 'Math.abs((' + actual + ') - (' + expected + ')) < 2'
  const columns = 'getComputedStyle(' + notes + ').gridTemplateColumns.split(" ").length'

  async function openPeek() {
    await until('Boolean(' + opener + ')')
    await click(await point(opener))
    await until('Boolean(' + side + '?.querySelector(' + JSON.stringify('[data-page-header="' + seed.row + '"]') + '))')
  }

  async function dragPeek(delta, expected, cancel = false) {
    const before = await evaluate(width)
    const savedBefore = await evaluate(savedWidth)
    const start = await point(grip)
    const left = await evaluate(side + '.getBoundingClientRect().left')
    assert.ok(Math.abs(start.x - left) <= 2, 'Visible grip should be centered on the side peek edge')
    for (const x of [left - 8, left + 8]) {
      assert.equal(await evaluate(`document.elementFromPoint(${x}, ${start.y})?.closest("[data-record-peek-resize]") === ${handle}`), true,
        'The drag target should span both sides of the edge')
    }
    const mouse = (type, x, buttons) => command('Input.dispatchMouseEvent', {
      type, x, y: start.y, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1
    })
    await mouse('mouseMoved', start.x, 0)
    await mouse('mousePressed', start.x, 1)
    let x = start.x
    try {
      for (const offset of [delta / 2, delta]) {
        x = start.x + offset
        await mouse('mouseMoved', x, 1)
        await until(near(width, before - offset))
        assert.equal(await evaluate(savedWidth), savedBefore, 'Dragging must leave the stored width untouched')
      }
      if (cancel) {
        await escape()
        await until(near(width, before))
        assert.equal(await evaluate(savedWidth), savedBefore, 'Escape must leave the stored width untouched')
      }
    } finally {
      await mouse('mouseReleased', x, 0)
    }
    await until(near(width, expected))
    if (cancel) {
      assert.equal(await evaluate(savedWidth), savedBefore, 'Releasing after Escape must leave the stored width untouched')
    } else {
      await until(savedWidth + '.then(value => value !== null && ' + near('value', expected) + ')')
    }
  }

  async function resizeSidebar(targetWidth) {
    const start = await point(sidebarGrip)
    for (const [type, x, buttons] of [['mousePressed', start.x, 1], ['mouseMoved', targetWidth, 1], ['mouseReleased', targetWidth, 0]]) {
      await command('Input.dispatchMouseEvent', { type, x, y: start.y, buttons, button: 'left', clickCount: 1 })
    }
    await until(near(sidebarGrip + '.parentElement.getBoundingClientRect().width', targetWidth))
  }

  await until('Boolean(' + sidebarPage + ')')
  await click(await point(sidebarPage))
  await openPeek()
  await until(near(width, 'Math.min(560, ' + available + ')'))
  await until('Boolean(' + handle + ')')
  assert.equal(await evaluate(handle + '.getAttribute("role")'), 'separator')
  assert.ok(await evaluate(handle + '.tabIndex >= 0'), 'Resize separator should be keyboard focusable')
  assert.equal(await evaluate('getComputedStyle(' + handle + ').cursor'), 'col-resize')
  const initial = await evaluate(width)
  await dragPeek(-112, initial + 112)
  await dragPeek(32, initial + 80)
  await dragPeek(64, initial + 80, true)

  await click(await point(close))
  await until('!' + side)
  await openPeek()
  await until(near(width, initial + 80))

  const [originalWidth, originalHeight] = win.getContentSize()
  const originalViewport = await evaluate('innerWidth')
  let preferredWidth = await evaluate(savedWidth)
  try {
    // At this window size the old 200 px background reservation pinned the preview at its maximum on open.
    win.setContentSize(1000, originalHeight)
    await until('innerWidth === 1000')
    await dragPeek(-24, preferredWidth + 24)
    preferredWidth += 24

    win.setContentSize(820, originalHeight)
    await until('innerWidth < ' + originalViewport + ' && ' + available + ' < ' + preferredWidth + ' - 2')
    await until(near(width, available))
    assert.equal(await evaluate(savedWidth), preferredWidth, 'A narrow window must preserve the stored preference')

    await click(await point(commentsButton))
    await until('Boolean(' + commentInput + ')')
    assert.ok(await evaluate(commentInput + '.getBoundingClientRect().right <= innerWidth'),
      'Comments must be accessible when opened from a narrow record preview')
    await click(await point(commentInput))
    await command('Input.insertText', { text: '未发送的评论草稿' })
    await openPeek()
    await until('!' + commentInput)
    await until(near(width, available))
    preferredWidth = await evaluate(available) - 32
    await dragPeek(32, preferredWidth)

    await click(await point(commentsButton))
    await until('Boolean(' + commentInput + ') && !' + side)
    assert.equal(await evaluate(commentInput + '.value'), '未发送的评论草稿')
    await openPeek()

    await click(await point(pageSettings))
    await until('Boolean(' + historyItem + ')')
    await click(await point(historyItem))
    await until('Boolean(' + history + ') && !' + side)
    await openPeek()
    await until('!' + history + ' && ' + near(width, preferredWidth))
  } finally {
    win.setContentSize(originalWidth, originalHeight)
    await until('innerWidth === ' + originalViewport)
  }
  await until(near(width, preferredWidth))

  await until(savedWidth + '.then(value => ' + near('value', preferredWidth) + ')')
  const loaded = once(win.webContents, 'did-finish-load')
  win.webContents.reload()
  await loaded
  await openPeek()
  await until(near(width, preferredWidth))
  await until('Boolean(' + notes + ') && ' + columns + ' === 2')

  await evaluate(handle + '.focus()')
  assert.equal(await evaluate('document.activeElement === ' + handle), true)
  await key('ArrowLeft', 'ArrowLeft', 37)
  await until(width + ' > ' + preferredWidth + ' + 2')
  await key('End', 'End', 35)
  await until(near(width, available))
  await key('Home', 'Home', 36)
  await until(near(width, '320'))

  const sidebarWidth = await evaluate(sidebarGrip + '.parentElement.getBoundingClientRect().width')
  try {
    win.setContentSize(820, originalHeight)
    await until('innerWidth === 820')
    await resizeSidebar(420)
    await evaluate(handle + '.focus()')
    await key('End', 'End', 35)
    await until(near(width, available))
    await until(savedWidth + '.then(value => ' + near('value', available) + ')')
    const expanded = await evaluate(width)
    await dragPeek(64, expanded - 64)
    await until('Boolean(' + notes + ') && ' + columns + ' === 1')
    await dragPeek(-48, expanded - 16)

    win.webContents.setZoomFactor(1.2)
    await until('innerWidth < 720 && ' + width + ' < 260')
    const zoomed = await evaluate(width)
    assert.ok(await evaluate('Number(' + handle + '.getAttribute("aria-valuemax")) - Number(' + handle + '.getAttribute("aria-valuemin")) >= 32'),
      'The left edge must still have meaningful travel with a wide sidebar at 120% zoom')
    assert.ok(await evaluate('Number(' + handle + '.getAttribute("aria-valuemax")) - ' + width + ' < 2'))
    await dragPeek(32, zoomed - 32)
    assert.equal(await evaluate('getComputedStyle(' + fullPage + '.querySelector("span")).display'), 'none')
    const openPoint = await point(fullPage)
    assert.equal(await evaluate(`document.elementFromPoint(${openPoint.x}, ${openPoint.y})?.closest("button") === ${fullPage}`), true,
      'The compact full-page button must remain clickable')

    win.webContents.setZoomFactor(2)
    await until('innerWidth === 410')
    await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))')
    const zoomedWidth = await evaluate(width)
    assert.ok(zoomedWidth >= 120, `The sidebar should leave room for the preview at 200% zoom, got ${zoomedWidth}px`)
    await dragPeek(20, zoomedWidth - 20)
    const zoomedOpen = await point(fullPage)
    assert.equal(await evaluate(`document.elementFromPoint(${zoomedOpen.x}, ${zoomedOpen.y})?.closest("button") === ${fullPage}`), true)
  } finally {
    win.webContents.setZoomFactor(1)
    await until('innerWidth === 820')
    await until(near(sidebarGrip + '.parentElement.getBoundingClientRect().width', 420))
    await resizeSidebar(sidebarWidth)
    win.setContentSize(originalWidth, originalHeight)
    await until('innerWidth === ' + originalViewport)
  }
  await click(await point(close))
  await until('!' + side)
}
