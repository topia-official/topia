// Runs in the harness's disposable workspace, after table and before handle interactions.
const dragCalendarDay = require('./calendar-drag.cjs')

module.exports = async function ({ evaluate, until, point, click, drag }) {
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const title = 'Record regression ' + crypto.randomUUID()
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title })
    const { block, collection } = await api.createDatabase({
      parentId: page.id, parentTable: 'block', inline: true, name: 'Records',
      schema: {
        title: { id: 'title', name: 'Name', type: 'title' },
        date: { id: 'date', name: 'Dates', type: 'date' },
        done: { id: 'done', name: 'Done', type: 'checkbox' }
      }
    })
    const today = new Date()
    const month = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0')
    const row = await api.createDatabaseRow(collection.id, {
      date: { start: month + '-04', end: month + '-06', time_zone: 'UTC' }
    }, 'Range record')
    const anchor = await api.createBlock({ type: 'text', parentId: row.id, title: 'Paste here' })
    const next = await api.createBlock({ type: 'text', parentId: row.id, title: 'After image' })
    await api.createDatabaseView(collection.id, block.id, 'Record calendar', 'calendar')
    return { page: page.id, database: block.id, row: row.id, anchor: anchor.id, next: next.id, month }
  })()`)
  const q = JSON.stringify
  const select = selector => 'document.querySelector(' + q(selector) + ')'
  const sidebarPage = select(`[data-sidebar-page-id="${fixture.page}"]`)
  const database = `main [data-block-id="${fixture.database}"]`
  const anchor = `[data-block-id="${fixture.anchor}"]`
  const drawer = `main aside:has(${anchor})`
  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  const persisted = 'window.topia.getBlockSubtree(' + q(fixture.row) + ')'
  async function checkDate(start, end) {
    await until(`${persisted}.then(({ root }) => {
      const d = root.properties.date
      return d.start === ${q(fixture.month + start)} && d.end === ${q(fixture.month + end)} && d.time_zone === 'UTC'
    })`)
  }

  await press(sidebarPage)
  const rowOpen = select(`${database} [role="gridcell"][data-row-id="${fixture.row}"] button[aria-label="Open record"]`)
  await press(rowOpen)
  const editor = select(`${drawer} ${anchor} .ln-pm-editor`)
  await press(editor)
  await evaluate(`(() => {
    const transfer = new DataTransfer()
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='), c => c.charCodeAt(0))
    transfer.items.add(new File([png], 'record-paste.png', { type: 'image/png' }))
    ${editor}.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }))
  })()`)
  await until(`${persisted}.then(({ root, blocks }) => {
    const i = root.content.indexOf(${q(fixture.anchor)})
    const image = blocks[root.content[i + 1]]
    return image?.type === 'image' && image.parent_id === root.id && root.content[i + 2] === ${q(fixture.next)}
  })`)
  await until(`window.topia.getBlockSubtree(${q(fixture.page)}).then(s =>
    !Object.values(s.blocks).some(b => b.type === 'image' && b.parent_id === s.root.id))`)

  const fields = 'fieldset[aria-label="Record properties"]'
  await press(select(drawer + ' ' + fields + ' input[type="checkbox"]'))
  await until(persisted + '.then(s => s.root.properties.done === true)')
  await press(select(`${drawer} button[title="全屏打开为页面"]`))
  const pageAnchor = select('main ' + anchor + ' .ln-pm-editor')
  await until(`Boolean(${pageAnchor}) && !${pageAnchor}.closest('aside')`)
  const fullDate = select('main ' + fields + ' button[aria-label="Dates"]')
  await until(`Boolean(${fullDate}) && !${fullDate}.closest('aside') && ${select('main ' + fields + ' input[type="checkbox"]')}.checked`)
  await press(fullDate)
  const datePanel = select('main ' + fields + ' [data-db-popup="date"]:popover-open')
  await until('Boolean(' + datePanel + ')')
  await press(datePanel + '.querySelector(' + q('button[aria-label="' + fixture.month + '-05"]') + ')')
  await press('Array.from(' + datePanel + '.querySelectorAll("button")).find(b => b.textContent.trim() === "Save")')
  await checkDate('-05', '-07')

  await press(sidebarPage)
  const tab = `[...document.querySelectorAll(${q(database + ' button')})].find(b => b.textContent.trim() === 'Record calendar')`
  await press(tab)
  const firstSegment = day => select(database + ' [data-calendar-row="' + fixture.row +
    '"][data-segment-start="' + fixture.month + day + '"]')
  await until(firstSegment('-05') + '?.textContent.includes("Range record")')
  await dragCalendarDay({evaluate, until, drag}, database, fixture.row, fixture.month + '-05', fixture.month + '-06')
  await checkDate('-06', '-08')
  await until('Boolean(' + firstSegment('-06') + ') && !' + firstSegment('-05'))
}
