const assert = require('node:assert/strict')

module.exports = async function tablePasteInteractions({ evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '表格粘贴回归' })
    const { collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true,
      name: '表格粘贴测试', schema: {
        title: { id: 'title', name: '记录', type: 'title' },
        phase: { id: 'phase', name: '阶段', type: 'select', options: [{ id: 'review', value: 'Review', color: 'blue' }] },
        tags: { id: 'tags', name: '标签', type: 'multi_select', options: [{ id: 'design', value: 'Design', color: 'green' }] },
        state: { id: 'state', name: '状态', type: 'status', options: [{ id: 'todo', value: 'To-do', color: 'gray' }] }
      }
    })
    const row = await api.createDatabaseRow(collection.id, { phase: 'Review', tags: ['Design'], state: 'To-do' }, '原记录')
    return { page: page.id, db: collection.id, row: row.id }
  })()`)
  const grid = 'document.querySelector(\'table[aria-label="表格粘贴测试"]\')'
  const cell = (row, prop) => grid + '.tBodies[0].rows[' + row + '].querySelector("[data-property-id=' + prop + ']")'
  const choicePicker = row => cell(row, 'phase') + '.querySelector(' + q('[data-db-popup="select"]:popover-open') + ')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(fixture.db) + ')'
  const baseline = await evaluate(bundle)
  const state = b => ({
    options: Object.values(b.collection.schema).map(p => p.options),
    rows: b.rows.map(r => ({ id: r.id, properties: r.properties }))
  })
  const mod = process.platform === 'darwin' ? 4 : 2
  const paste = (value, type = 'text/plain') => evaluate(`(() => {
    const data = new DataTransfer()
    data.setData(${q(type)}, ${q(value)})
    return !document.activeElement.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }))
  })()`)
  const tsv = lines => lines.map(line => line.map(value => /["\t\r\n]/.test(value)
    ? '"' + value.replaceAll('"', '""') + '"' : value).join('\t')).join('\n')

  await click(await point('document.querySelector(' + q('[data-sidebar-page-id="' + fixture.page + '"]') + ')'))
  await until(grid + '?.tBodies[0]?.rows.length === 1')
  await click(await point(cell(0, 'title'), 'left'))
  await paste(tsv([
    ['中文记录甲', ' 发布 ', 'Design,优先,"华东, 华南",优先', '未知状态'],
    ['中文记录乙', '发布', '"华东, 华南",Design', 'To-do'],
    ['中文记录丙', 'review', 'design,优先', 'To-do']
  ]))
  await until(bundle + '.then(b => b.rows.length === 3 && b.rows[1].properties.phase === "发布")')
  const imported = await evaluate(bundle)
  assert.deepEqual(imported.rows.map(r => [r.properties.title[0][0], r.properties.phase, r.properties.tags, r.properties.state]), [
    ['中文记录甲', '发布', ['Design', '优先', '华东, 华南'], 'To-do'],
    ['中文记录乙', '发布', ['华东, 华南', 'Design'], 'To-do'],
    ['中文记录丙', 'Review', ['Design', '优先'], 'To-do']
  ])
  assert.deepEqual(imported.collection.schema.phase.options.map(o => o.value), ['Review', '发布'])
  assert.deepEqual(imported.collection.schema.tags.options.map(o => o.value), ['Design', '优先', '华东, 华南'])
  assert.deepEqual(imported.collection.schema.state.options, baseline.collection.schema.state.options)
  await until(cell(0, 'tags') + '.textContent.includes("华东, 华南")')
  await key('z', 'KeyZ', 90, mod)
  await until(bundle + '.then(b => b.rows.length === 1 && b.collection.schema.tags.options.length === 1)')
  assert.deepEqual(state(await evaluate(bundle)), state(baseline))
  await until(grid + '.tBodies[0].rows.length === 1 && ' + cell(0, 'phase') + '.textContent.includes("Review")')
  await key('z', 'KeyZ', 90, mod | 8)
  await until(bundle + '.then(b => b.rows.length === 3 && b.collection.schema.tags.options.length === 3)')
  assert.deepEqual(state(await evaluate(bundle)), state(imported))

  // Copy the stored tag with a comma, then paste the real grid's clipboard payload.
  await until(grid + '.tBodies[0].rows.length === 3')
  await click(await point(cell(1, 'phase')))
  await until('Boolean(' + choicePicker(1) + ') && ' + choicePicker(1) + '.contains(document.activeElement)')
  await key('Escape', 'Escape', 27)
  await until('!' + choicePicker(1) + ' && document.activeElement === ' + cell(1, 'phase'))
  await key('ArrowRight', 'ArrowRight', 39)
  await until('document.activeElement === ' + cell(1, 'tags'))
  const copied = await evaluate(`(() => {
    const data = new DataTransfer()
    document.activeElement.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: data }))
    return data.getData('text/plain')
  })()`)
  assert.ok(copied.includes('华东, 华南'))
  await key('ArrowDown', 'ArrowDown', 40)
  await paste(copied)
  await until(bundle + '.then(b => b.rows[2].properties.tags.join("|") === "华东, 华南|Design")')
  assert.deepEqual((await evaluate(bundle)).collection.schema.tags.options, imported.collection.schema.tags.options)

  // Clicking a choice cell opens its picker. A rectangle still starts at the clicked cell.
  await click(await point(cell(0, 'phase')))
  const picker = choicePicker(0)
  await until('Boolean(' + picker + ') && ' + picker + '.contains(document.activeElement)')
  const beforePickerPaste = await evaluate(bundle)
  await paste('单个搜索词')
  await until('Boolean(' + picker + ') && ' + picker + '.contains(document.activeElement)')
  await paste(tsv([['计划', '首批'], ['执行', '第一组,第二组']]))
  await until('!' + picker + ' && document.activeElement === ' + cell(0, 'phase'))
  await until(bundle + '.then(b => b.rows[1].properties.phase === "执行")')
  const pickerPaste = await evaluate(bundle)
  assert.deepEqual(pickerPaste.rows.slice(0, 2).map(r => [r.properties.phase, r.properties.tags]), [
    ['计划', ['首批']], ['执行', ['第一组', '第二组']]
  ])
  await key('z', 'KeyZ', 90, mod)
  await until(bundle + '.then(b => b.rows[0].properties.phase === "发布")')
  assert.deepEqual(state(await evaluate(bundle)), state(beforePickerPaste))

  const title = cell(0, 'title')
  await click(await point(title, 'left'))
  await key('F2', 'F2', 113)
  await until(title + '.dataset.editing === "true" && document.activeElement.matches("[data-cell-editor]")')
  const html = '<table><tr><td>第一行<br>第二行<span hidden>隐藏内容</span></td><td rowspan="2"><span>计划</span></td></tr>' +
    '<tr><td>第二笔</td></tr></table>'
  assert.equal(await paste('备注第一行\n备注第二行'), false, 'Multiline prose stays in the editor')
  await key('ArrowLeft', 'ArrowLeft', 37)
  assert.equal(await paste(html, 'text/html'), false, 'Insertion at a caret stays in the editor')
  await evaluate('document.activeElement.select()')
  assert.equal(await paste(html, 'text/html'), true, 'Spreadsheet blocks paste into the grid when the untouched value is selected')
  await until(bundle + '.then(b => b.rows[1].properties.title[0][0] === "第二笔")')
  const htmlPaste = await evaluate(bundle)
  assert.deepEqual(htmlPaste.rows.slice(0, 2).map(row => [row.properties.title[0][0], row.properties.phase]), [
    ['第一行\n第二行', '计划'], ['第二笔', null]
  ])
  await until(title + '.dataset.editing === "false" && ' + title + '.contains(document.activeElement)')
  await key('z', 'KeyZ', 90, mod)
  await until(bundle + '.then(b => b.rows[0].properties.phase === "发布")')
  assert.deepEqual(state(await evaluate(bundle)), state(beforePickerPaste))
}
