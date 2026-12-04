const assert = require('node:assert/strict')

module.exports = async function tableConvert({ command, evaluate, until, point, click, key }) {
  const f = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentTable:'space',parentId:space.id,title:'表格转换'})
    const table = await api.createSimpleTable({parentId:page.id})
    const { root } = await api.getBlockSubtree(table.id)
    const values = [['事项','负责人','备注'],['检查错别字','小林','已校对'],['整理会议纪要','','']]
    const cols = root.format.table_block_column_order
    for (const [i,id] of root.content.entries()) {
      const properties = {}
      cols.forEach((column, j) => { properties[column] = [[values[i][j]]] })
      await api.updateBlockProperties(id, properties)
    }
    await api.updateBlockFormat(table.id,{table_block_header_row:true})
    return {page:page.id,table:table.id}
  })()`)
  const q = JSON.stringify
  const find = selector => 'document.querySelector('+q(selector)+')'
  const press = async el => { await until('Boolean('+el+')'); await click(await point(el)) }
  await press(find('[data-sidebar-page-id="'+f.page+'"]'))
  const section = '[data-block-id="'+f.table+'"] '
  const note = find(section+'[data-simple-table-text][aria-label="Row 3, column 3"]')
  await press(note)
  await command('Input.insertText',{text:'待复查'})
  await press(find(section+'summary[aria-label="Table options"]'))
  await press('[...document.querySelectorAll('+q(section+'details button')+')].find(b=>b.textContent==="Turn into database")')
  const grid = find(section+'table[role=grid]')
  await until(grid+'?.tBodies[0].rows.length === 2')
  assert.deepEqual(await evaluate('[...'+grid+'.tHead.querySelectorAll("[data-column-id] > button")].map(b=>b.textContent)'),['事项','负责人','备注'])
  assert.ok(await evaluate(grid+'.tBodies[0].rows[0].textContent.includes("检查错别字")'))
  assert.ok(await evaluate(grid+'.tBodies[0].rows[1].textContent.includes("待复查")'))
  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z','KeyZ',90,mod)
  await until(note+'?.textContent === "待复查"')
  assert.equal(await evaluate('document.querySelectorAll('+q(section+'[data-simple-table] [data-simple-table-text]')+').length'),9)
  await key('z','KeyZ',90,mod|8)
  await until(grid+'?.tBodies[0].rows.length === 2')
  assert.ok(await evaluate(grid+'.textContent.includes("待复查")'))
}
