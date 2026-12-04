const assert = require('node:assert/strict')

module.exports = async function linkedDatabaseInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const sourceName = 'Linked picker source fixture'
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const { id: spaceId } = (await api.getSnapshot()).spaces[0]
    const pages = {}
    for (const title of ['Cancel', 'Default', 'Existing', 'Gutter']) {
      pages[title] = (await api.createPage({
        parentTable: 'space', parentId: spaceId, title: title + ' linked database fixture'
      })).id
    }
    const anchor = await api.createBlock({ parentId: pages.Gutter, type: 'text', title: 'Keep this paragraph' })
    const next = await api.createBlock({ parentId: pages.Gutter, type: 'text', title: 'Next paragraph' })
    const { block, collection, view } = await api.createDatabase({
      parentTable: 'space', parentId: spaceId, inline: false, name: ${q(sourceName)}, schema: {
        title: { id: 'title', type: 'title', name: 'Name' },
        rank: { id: 'rank', type: 'number', name: 'Rank' }
      }
    })
    const custom = await api.createDatabaseView(collection.id, block.id, 'Filtered by name', 'table')
    const savedView = await api.updateDatabaseView(custom.id, {
      query: {
        filter: { operator: 'and', filters: [{ property: 'title', operator: 'contains', value: 'Visible' }] },
        sorts: [{ property: 'rank', direction: 'descending' }]
      }
    })
    const rows = []
    for (const [title, rank] of [['Visible A', 1], ['Visible B', 2], ['Excluded C', 3]]) {
      rows.push((await api.createDatabaseRow(collection.id, { rank }, title)).id)
    }
    return { pages, anchor: anchor.id, next: next.id, sourceBlock: block.id, collection: collection.id, defaultView: view.id, savedView, rows }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const editor = id => '[data-editor-page-id="' + id + '"]'
  const picker = 'dialog[data-linked-db-picker][open]'
  const search = picker + ' input[aria-label="Search databases"]'
  const sourceOption = picker + ' button[data-linked-source="' + seed.collection + '"]'
  const viewOption = id => picker + ' [data-linked-source-view="' + id + '"]'
  const openSource = 'button[aria-label="Open source database"]'
  const linkedBlocks = pageId => `window.topia.getBlockSubtree(${q(pageId)}).then(s =>
    s.root.content.map(id => s.blocks[id]).filter(b =>
      b?.alive && (b.type === 'collection_view' || b.type === 'collection_view_page')))`
  const bundle = blockId => 'window.topia.getDatabaseBundle(' + q(seed.collection) + ', undefined, ' + q(blockId) + ')'
  const sourceBundle = bundle(seed.sourceBlock)
  const collectionIds = 'window.topia.listCollections().then(items => items.map(item => item.id).sort())'
  const viewIds = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.views.map(view => view.id).sort())'
  const initialSource = await evaluate(sourceBundle)
  const initialCollections = await evaluate(collectionIds)
  const initialViews = await evaluate(viewIds)

  async function press(selector) {
    const element = find(selector)
    await until('Boolean(' + element + ')')
    await click(await point(element))
  }

  async function openPicker(pageId, anchorId) {
    const page = editor(pageId)
    const slash = page + ' [data-editor-menu="slash"]'
    const selectedCommand = find(slash + ' [role="option"][aria-selected="true"]')
    await press('[data-sidebar-page-id="' + pageId + '"]')
    if (anchorId) {
      const row = page + ' [data-block-id="' + anchorId + '"]'
      await press(row + ' .ln-pm-editor')
      await press(row + ' button[title*="插入块"]')
      const field = find(slash + ' input[aria-label="Filter block commands"]')
      await until('document.activeElement === ' + field)
      await command('Input.insertText', { text: 'linked' })
    } else {
      await press(page + ' [class*="min-h-[180px]"]')
      await until('document.activeElement === ' + find(page + ' .ln-pm-editor') + ' && getSelection().isCollapsed')
      await command('Input.insertText', { text: '/linked' })
    }
    await until(selectedCommand + '?.textContent.includes("Linked database view")')
    await key('Enter', 'Enter', 13)
    await until(find(picker) + '?.matches(":modal") && Boolean(' + find(search) + ')')
    await press(search)
    await command('Input.insertText', { text: sourceName })
    await until(find(search) + '?.value === ' + q(sourceName))
    await press(sourceOption)
    await until('Boolean(' + find(viewOption(seed.savedView.id)) + ' && ' + find(viewOption('')) + ')')
  }

  async function insert(pageId, viewId, anchorId) {
    await openPicker(pageId, anchorId)
    await press(viewOption(viewId))
    await until('!' + find(picker))
    await until(linkedBlocks(pageId) + '.then(blocks => blocks.length === 1)')
    const [block] = await evaluate(linkedBlocks(pageId))
    assert.equal(block.type, 'collection_view')
    assert.equal(block.format.is_linked_view, true)
    assert.equal(block.format.collection_id, seed.collection)
    assert.equal(block.format.view_ids.length, 1)
    const root = editor(pageId) + ' [data-block-id="' + block.id + '"] [data-database-view]'
    await until('Boolean(' + find(root + ' ' + openSource) + ')')
    return { block, root, viewId: block.format.view_ids[0] }
  }

  function expectRows(root, ids) {
    const rows = 'Array.from(document.querySelectorAll(' + q(root + ' table [data-table-row-id]') + '), row => row.dataset.tableRowId)'
    return until('JSON.stringify(' + rows + ') === ' + q(q(ids)))
  }

  await openPicker(seed.pages.Cancel)
  await escape()
  await until('Boolean(' + find(search) + ')')
  await escape()
  await until('!' + find(picker))
  assert.deepEqual(await evaluate(linkedBlocks(seed.pages.Cancel)), [])
  assert.equal(await evaluate('Boolean(' + find(editor(seed.pages.Cancel) + ' [data-database-view]') + ')'), false)
  assert.deepEqual(await evaluate(collectionIds), initialCollections)
  assert.deepEqual(await evaluate(viewIds), initialViews)

  const fresh = await insert(seed.pages.Default, '')
  const freshBundle = await evaluate(bundle(fresh.block.id))
  assert.equal(freshBundle.views[0].id, fresh.viewId)
  assert.deepEqual(freshBundle.rows, initialSource.rows)
  await expectRows(fresh.root, await evaluate(sourceBundle + '.then(b => b.rows.map(row => row.id))'))
  assert.ok(await evaluate('window.topia.undo()'), 'Expected one insertion to undo')
  await until(linkedBlocks(seed.pages.Default) + '.then(blocks => blocks.length === 0)')
  await until('!' + find(fresh.root))
  assert.deepEqual(await evaluate(viewIds), initialViews)
  assert.deepEqual(await evaluate(collectionIds), initialCollections)
  assert.deepEqual(await evaluate(sourceBundle), initialSource)

  const gutter = await insert(seed.pages.Gutter, '', seed.anchor)
  await until('window.topia.getBlockSubtree(' + q(seed.pages.Gutter) + ').then(s => ' +
    'JSON.stringify(s.root.content) === ' + q(q([seed.anchor, gutter.block.id, seed.next])) + ' && ' +
    's.blocks[' + q(seed.anchor) + '].properties.title[0][0] === "Keep this paragraph")')
  assert.ok(await evaluate('window.topia.undo()'))
  await until(linkedBlocks(seed.pages.Gutter) + '.then(blocks => blocks.length === 0)')

  const linked = await insert(seed.pages.Existing, seed.savedView.id)
  const linkedBundle = bundle(linked.block.id)
  const copy = await evaluate(linkedBundle)
  assert.deepEqual(copy.rows, initialSource.rows)
  assert.deepEqual(copy.views.map(view => view.id), [linked.viewId])
  assert.ok(!initialViews.includes(linked.viewId), 'The linked tab should have its own view ID')
  assert.deepEqual(copy.views[0].query, seed.savedView.query)
  await expectRows(linked.root, [seed.rows[1], seed.rows[0]])

  const renamed = 'Independent linked tab'
  await evaluate(`window.topia.updateDatabaseView(${q(linked.viewId)}, { name: ${q(renamed)} })`)
  const linkedTab = '[data-view-tab="' + linked.viewId + '"]'
  await until(find(linked.root + ' ' + linkedTab) + '?.title === ' + q(renamed))
  assert.equal((await evaluate(linkedBundle)).views[0].name, renamed)
  assert.deepEqual(await evaluate(sourceBundle), initialSource)

  // Change the rank of a record rendered by the linked view, then open the source.
  const rank = linked.root + ' [data-table-row-id="' + seed.rows[0] + '"] [data-property-id="rank"]'
  await press(rank)
  await key('Enter', 'Enter', 13)
  await until(find(rank) + '?.dataset.editing === "true"')
  await command('Input.insertText', { text: '4' })
  await key('Enter', 'Enter', 13)
  await expectRows(linked.root, [seed.rows[0], seed.rows[1]])
  const updatedSource = await evaluate(sourceBundle)
  assert.equal(updatedSource.rows.find(item => item.id === seed.rows[0]).properties.rank, 4)
  assert.deepEqual(updatedSource.views, initialSource.views)
  assert.deepEqual((await evaluate(linkedBundle)).rows, updatedSource.rows)

  await press(linked.root + ' ' + openSource)
  await until('Boolean(' + find('main [data-page-header="' + seed.sourceBlock + '"]') + ') && !' + find(editor(seed.pages.Existing)))
  const sourceRoot = 'main [data-database-view]'
  await until('Boolean(' + find(sourceRoot + ' [data-view-tab="' + seed.defaultView + '"]') + ')')
  const sourceTab = sourceRoot + ' [data-view-tab="' + seed.savedView.id + '"]'
  await press(sourceTab)
  await until(find(sourceTab) + '?.matches(\'[aria-selected="true"]\')')
  assert.equal(await evaluate(find(sourceTab) + '.title'), seed.savedView.name)
  assert.equal(await evaluate('Boolean(' + find(sourceRoot + ' ' + linkedTab) + ')'), false)
  await expectRows(sourceRoot, [seed.rows[0], seed.rows[1]])

  await press('[data-sidebar-page-id="' + seed.pages.Existing + '"]')
  await expectRows(linked.root, [seed.rows[0], seed.rows[1]])
  await evaluate('window.topia.trashBlock(' + q(seed.sourceBlock) + ')')
  await until(find(editor(seed.pages.Existing)) + '?.textContent.includes("The source database is unavailable.") && !' + find(linked.root))
  await evaluate('window.topia.restoreBlock(' + q(seed.sourceBlock) + ')')
  await expectRows(linked.root, [seed.rows[0], seed.rows[1]])
}
