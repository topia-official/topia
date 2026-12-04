const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')

module.exports = async function tableLayout({ win, command, evaluate, until, point, click, key, escape }) {
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '工作手记' })
    const status = ['待安排','进行中','完成'].map((value,i) => ({ id: 's'+i, value, color: ['gray','blue','green'][i] }))
    const topics = ['编辑器','表格','设计'].map((value,i) => ({id:'p'+i, value, color:['purple','orange','pink'][i]}))
    const db = await api.createDatabase({ parentTable: 'block', parentId: page.id, inline: true, name:'产品迭代', schema:{
      title: {id:'title',type:'title',name:'任务'},
      status: {id:'status',type:'status',name:'状态',options:status},
      tags: {id:'tags',type:'multi_select',name:'主题',options:topics},
      due: {id:'due',type:'date',name:'计划日期'},
      done: {id:'done',type:'checkbox',name:'已验收'}
    }})
    for (const [i,title] of ['核对中文输入','整理单元格样式','复查快捷键','记录用户反馈'].entries()) {
      await api.createDatabaseRow(db.collection.id,{ status: status[i % 3].value, tags:[topics[i%3].value],
        due:{start:'2026-12-0'+(i+1)},done: i===2 },title)
    }
    return {page:page.id, database:db.block.id,collection:db.collection.id}
  })()`)
  const find = sel => 'document.querySelector(' + JSON.stringify(sel) + ')'
  const press = async el => { await until('Boolean('+el+')'); await click(await point(el)) }
  await press(find('[data-sidebar-page-id="'+seed.page+'"]'))
  const section = find('main [data-database-view]')
  const grid = section+'?.querySelector("table[role=grid]")'
  await until(grid+'?.tBodies[0].rows.length === 4')
  const width = await evaluate(section+'.clientWidth')
  await press(section+'.querySelector(\'button[aria-label="Open as full page"]\')')
  const header = find('main [data-page-header="'+seed.database+'"]')
  await until('Boolean('+header+') && Boolean('+grid+')')
  assert.equal(await evaluate(section+'.querySelector(\'[aria-label="Database title"]\')'), null)
  assert.ok(await evaluate(section+'.clientWidth')>width,'Expanded database should have more room than the inline table')
  const bounds = await evaluate(`(() => { const h=${header}.getBoundingClientRect(), s=${section}.getBoundingClientRect()
    return {x:Math.floor(Math.max(0,s.left-15)), y:Math.floor(Math.max(0,h.top-5)),
      width:Math.floor(Math.min(innerWidth-s.left+15,s.width+30)),
      height:Math.floor(Math.min(innerHeight,s.bottom+15)-Math.max(0,h.top-5))} })()`)
  if (process.env.TOPIA_TABLE_PREVIEW) {
    await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:4,y:4})
    const image = await win.webContents.capturePage(bounds)
    writeFileSync(process.env.TOPIA_TABLE_PREVIEW,image.toPNG())
  }
  const firstStatus = grid+'.tBodies[0].querySelector(\'[data-property-id="status"]\')'
  await press(firstStatus)
  const popup = section+'.querySelector(\'[data-db-popup="status"]:popover-open\')'
  await until('Boolean('+popup+') && document.activeElement.getAttribute("role")==="combobox"')
  assert.ok(await evaluate('(() => { const r = '+popup+'.getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight && '+popup+'.contains(document.elementFromPoint(r.left+12,r.bottom-10)) })()'))
  await command('Input.imeSetComposition',{text:'jin',selectionStart:3,selectionEnd:3})
  await command('Input.insertText',{text:'进行'})
  await until(popup+'.querySelector("[data-active=true]")?.textContent.includes("进行中")')
  await key('Enter','Enter',13)
  await until(firstStatus+'.textContent.includes("进行中") && !'+popup)
  await press(firstStatus)
  await key('ArrowDown','ArrowDown',40)
  await escape()
  await until('!'+popup+' && '+firstStatus+'.contains(document.activeElement)')
  await press(section+'.querySelector(\'button[title="搜索数据库"]\')')
  await command('Input.insertText',{text:'快捷键'})
  await until(grid+'.tBodies[0].rows.length === 1 && '+grid+'.textContent.includes("复查快捷键")')
  await escape()
  await until(grid+'.tBodies[0].rows.length === 4')
  await press('[...'+section+'.querySelectorAll("button")].find(b=>b.textContent.trim()==="New")')
  await until('Boolean(document.querySelector(\'main aside textarea[aria-label="Page title"]\'))')
  const drawerTitle = find('main aside textarea[aria-label="Page title"]')
  await press(drawerTitle)
  await command('Input.insertText',{text:'侧览新记录'})
  await key('Enter','Enter',13)
  await until('window.topia.getDatabaseBundle('+JSON.stringify(seed.collection)+').then(b=>b.rows.some(r=>r.properties.title?.[0]?.[0]==="侧览新记录"))')
}
