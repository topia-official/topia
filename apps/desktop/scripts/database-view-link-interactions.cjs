const assert = require('node:assert/strict')
const { realpathSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { dirname, join } = require('node:path')
const { clipboard } = require('electron')

module.exports = async function databaseViewLinkInteractions(harness) {
  const fixture = process.env.TOPIA_SMOKE_DIR
  const workspace = process.env.TOPIA_WORKSPACE_DIR
  assert.ok(fixture && workspace, 'Run in the interaction harness with a temporary workspace')
  const fixturePath = realpathSync(fixture)
  assert.equal(dirname(fixturePath), realpathSync(tmpdir()))
  assert.equal(realpathSync(workspace), join(fixturePath, 'workspace'))

  const writes = []
  const original = Object.getOwnPropertyDescriptor(clipboard, 'writeText')
  Object.defineProperty(clipboard, 'writeText', {
    configurable: original?.configurable ?? true,
    value: text => { writes.push(text) }
  })
  try {
    await verifyViewLinks(harness, writes)
  } finally {
    if (original) Object.defineProperty(clipboard, 'writeText', original)
    else delete clipboard.writeText
  }
}

async function verifyViewLinks({ evaluate, until, point, click, key, delay }, writes) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const { id: spaceId } = (await api.getSnapshot()).spaces[0]
    const page = title => api.createPage({ parentId: spaceId, parentTable: 'space', title })
    const text = (parentId, title) => api.createBlock({ parentId, type: 'text', title })
    const source = await page('View link source')
    const empty = await page('Replace an empty paragraph')
    const filled = await page('Keep a nonempty paragraph')
    const emptyAnchor = await text(empty.id, '')
    const anchor = await text(filled.id, 'Keep this paragraph')
    const next = await text(filled.id, 'Next paragraph')
    const { block, collection } = await api.createDatabase({
      parentId: source.id, parentTable: 'block', inline: true, name: 'View link fixture',
      schema: {
        title: { id: 'title', type: 'title', name: 'Name' },
        rank: { id: 'rank', type: 'number', name: 'Rank' }
      }
    })
    const tab = await api.createDatabaseView(collection.id, block.id, 'Filtered view', 'table')
    const view = await api.updateDatabaseView(tab.id, {
      query: {
        filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: 'Visible' }] },
        sorts: [{ property: 'rank', direction: 'descending' }],
        aggregations: { rank: 'sum' }
      },
      format: { ...tab.format, frozen_through: 'title', properties: [
        { property: 'title', width: 185, visible: true },
        { property: 'rank', visible: false }
      ] }
    })
    const rows = []
    for (const [title, rank] of [['Visible A', 1], ['Visible B', 2], ['Excluded C', 3]]) {
      rows.push((await api.createDatabaseRow(collection.id, { rank }, title)).id)
    }
    return {
      source: source.id, empty: empty.id, filled: filled.id, emptyAnchor: emptyAnchor.id,
      anchor: anchor.id, next: next.id, block: block.id, collection: collection.id, view, rows
    }
  })()`)

  const find = selector => `document.querySelector(${q(selector)})`
  const page = id => `[data-editor-page-id="${id}"]`
  const row = (pageId, blockId) => `${page(pageId)} [data-block-id="${blockId}"]`
  const db = (pageId, blockId) => `${row(pageId, blockId)} [data-database-view]`
  const bundle = blockId => `window.topia.getDatabaseBundle(${q(seed.collection)}, undefined, ${q(blockId)})`
  const tree = pageId => `window.topia.getBlockSubtree(${q(pageId)})`
  const viewIds = `window.topia.getDatabaseBundle(${q(seed.collection)}).then(b => b.views.map(v => v.id).sort())`
  const config = ({ name, type, query, format }) => ({ name, type, query, format })
  const initialSource = await evaluate(bundle(seed.block))

  async function press(element) {
    await until(`Boolean(${element})`)
    await click(await point(element))
  }

  async function openPage(id) {
    await press(find(`[data-sidebar-page-id="${id}"]`))
    await until(`Boolean(${find(page(id))})`)
  }

  async function copyLink(pageId, blockId, viewId) {
    const root = db(pageId, blockId)
    const tab = find(`${root} [data-view-tab="${viewId}"]`)
    if (!(await evaluate(`${tab}?.matches('[aria-selected="true"]')`))) await press(tab)
    await until(`${tab}?.matches('[aria-selected="true"]')`)
    const menu = find(`${root} [data-db-popup="viewTab"]:popover-open`)
    await press(tab)
    const action = `Array.from(${menu}?.querySelectorAll('button:enabled') ?? [])
      .find(button => button.textContent.trim() === 'Copy link to view')`
    const count = writes.length
    await press(action)
    const deadline = Date.now() + 8000
    while (writes.length === count && Date.now() < deadline) await delay(25)
    assert.equal(writes.length, count + 1, 'Copy link to view should write the test clipboard once')
    const link = writes[count]
    assert.equal(typeof link, 'string')
    assert.ok(link.startsWith('topia-view://'))
    assert.ok(link.endsWith('/' + blockId + '/' + viewId), 'The token should identify the active tab')
    return link
  }

  // Dispatch on the focused ProseMirror editor without invoking an OS accelerator.
  async function paste(pageId, blockId, link, plain = false) {
    const editor = find(`${row(pageId, blockId)} .ln-pm-editor`)
    await until(`Boolean(${editor})`)
    await click(await point(editor, 'left'))
    await until(`document.activeElement === ${editor}`)
    if (!await evaluate('getSelection().isCollapsed')) await key('ArrowRight', 'ArrowRight', 39)
    await until(`getSelection().isCollapsed && ${editor}.contains(getSelection().anchorNode)`)
    assert.ok(await evaluate(`(() => {
      const target = document.activeElement
      const data = new DataTransfer()
      data.setData('text/plain', ${q(link)})
      const shortcut = {
        key: 'v', code: 'KeyV', shiftKey: true, bubbles: true, cancelable: true,
        metaKey: ${process.platform === 'darwin'}, ctrlKey: ${process.platform !== 'darwin'}
      }
      if (${plain}) target.dispatchEvent(new KeyboardEvent('keydown', shortcut))
      try {
        return !target.dispatchEvent(new ClipboardEvent('paste', {
          bubbles: true, cancelable: true, clipboardData: data
        }))
      } finally {
        if (${plain}) target.dispatchEvent(new KeyboardEvent('keyup', shortcut))
      }
    })()`), 'The focused editor should consume the paste event')
  }

  async function expectClone(pageId, blockId, original, expectedRows) {
    const root = db(pageId, blockId)
    await until(`Boolean(${find(root)})`)
    const { blocks } = await evaluate(tree(pageId))
    const block = blocks[blockId]
    assert.equal(block.type, 'collection_view')
    assert.equal(block.format.is_linked_view, true)
    assert.equal(block.format.collection_id, seed.collection)
    const actual = await evaluate(bundle(blockId))
    assert.equal(actual.views.length, 1)
    const [clone] = actual.views
    assert.deepEqual(block.format.view_ids, [clone.id])
    assert.notEqual(clone.id, original.id)
    assert.deepEqual(config(clone), config(original))
    assert.deepEqual(actual.rows, (await evaluate(bundle(seed.block))).rows)
    await until(`${find(root + ' [data-view-tab="' + clone.id + '"]')}?.matches('[aria-selected="true"]')`)
    await expectRows(root, expectedRows)
    return clone
  }

  function expectRows(root, ids) {
    return until(`JSON.stringify(Array.from(document.querySelectorAll(${q(root + ' table [data-table-row-id]')}),
      row => row.dataset.tableRowId)) === ${q(q(ids))}`)
  }

  await openPage(seed.source)
  const sourceLink = await copyLink(seed.source, seed.block, seed.view.id)
  assert.deepEqual(await evaluate(bundle(seed.block)), initialSource)

  await openPage(seed.empty)
  await paste(seed.empty, seed.emptyAnchor, sourceLink)
  const clone = await expectClone(seed.empty, seed.emptyAnchor, seed.view, [seed.rows[1], seed.rows[0]])
  await until(`document.activeElement === ${find(row(seed.empty, seed.emptyAnchor) + ' > [tabindex="-1"]')}`)
  assert.deepEqual((await evaluate(tree(seed.empty))).root.content, [seed.emptyAnchor])
  assert.deepEqual(await evaluate(bundle(seed.block)), initialSource)

  // Give the linked tab its own name and sort, then update a shared record at the source.
  await evaluate(`window.topia.updateDatabaseView(${q(clone.id)}, {
    name: 'Independent linked tab',
    query: { ...${q(clone.query)}, sorts: [{ property: 'rank', direction: 'ascending' }] }
  })`)
  const linkedRoot = db(seed.empty, seed.emptyAnchor)
  const linkedTab = find(`${linkedRoot} [data-view-tab="${clone.id}"]`)
  await until(`${linkedTab}?.title === 'Independent linked tab'`)
  await expectRows(linkedRoot, [seed.rows[0], seed.rows[1]])
  assert.deepEqual(await evaluate(bundle(seed.block)), initialSource)
  await evaluate(`window.topia.updateDatabaseRowProperty(${q(seed.rows[0])}, 'rank', 4)`)
  await expectRows(linkedRoot, [seed.rows[1], seed.rows[0]])
  const updatedSource = await evaluate(bundle(seed.block))
  assert.equal(updatedSource.rows.find(record => record.id === seed.rows[0]).properties.rank, 4)
  assert.deepEqual(updatedSource.views, initialSource.views)

  const linkedView = (await evaluate(bundle(seed.emptyAnchor))).views[0]
  const linkedLink = await copyLink(seed.empty, seed.emptyAnchor, linkedView.id)
  assert.notEqual(linkedLink, sourceLink)
  const beforePasteViews = await evaluate(viewIds)
  await openPage(seed.filled)
  await paste(seed.filled, seed.anchor, linkedLink)
  await until(`${tree(seed.filled)}.then(s => s.root.content.length === 3)`)
  const inserted = await evaluate(`${tree(seed.filled)}.then(s => s.root.content[1])`)
  const filledTree = await evaluate(tree(seed.filled))
  assert.deepEqual(filledTree.root.content, [seed.anchor, inserted, seed.next])
  assert.deepEqual(filledTree.blocks[seed.anchor].properties.title, [['Keep this paragraph']])
  await expectClone(seed.filled, inserted, linkedView, [seed.rows[1], seed.rows[0]])

  assert.ok(await evaluate('window.topia.undo()'), 'The paste should be undoable')
  await until(`!${find(row(seed.filled, inserted))}`)
  const undone = await evaluate(tree(seed.filled))
  assert.deepEqual(undone.root.content, [seed.anchor, seed.next])
  assert.deepEqual(undone.blocks[seed.anchor].properties.title, [['Keep this paragraph']])
  assert.deepEqual(await evaluate(viewIds), beforePasteViews)
  assert.deepEqual(await evaluate(bundle(seed.block)), updatedSource)
  assert.deepEqual((await evaluate(bundle(seed.emptyAnchor))).views, [linkedView])

  await paste(seed.filled, seed.anchor, linkedLink, true)
  await until(`${tree(seed.filled)}.then(s =>
    s.blocks[${q(seed.anchor)}].properties.title.map(part => part[0]).join('').includes(${q(linkedLink)}))`)
  assert.deepEqual((await evaluate(tree(seed.filled))).root.content, [seed.anchor, seed.next])
  assert.deepEqual(await evaluate(viewIds), beforePasteViews)
}
