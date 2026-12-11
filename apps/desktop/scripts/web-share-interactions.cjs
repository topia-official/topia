const assert = require('node:assert/strict')
const { readdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { BrowserWindow, app } = require('electron')

module.exports = async function webShare({win, evaluate, until, click, point, delay, command, escape}) {
  // This suite deliberately only sends fixtures to a loopback test service.
  assert.equal(new URL(process.env.TOPIA_SHARE_URL).hostname,'127.0.0.1')
  const {id,asset} = await evaluate(`(async () => {
    const api = window.topia, space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({parentId:space.id,parentTable:'space',title:'网页分享验收'})
    const privatePage = await api.createPage({parentId:page.id,parentTable:'block',title:'子页'})
    await api.createBlock({parentId:privatePage.id,type:'text',title:'Child page contents'})
    const table = await api.createDatabase({parentId:privatePage.id,parentTable:'block',inline:true,name:'示例表'})
    const record = await api.createDatabaseRow(table.collection.id,{},'B record')
    await api.createBlock({parentId:record.id,type:'text',title:'Record details'})
    await api.createDatabaseRow(table.collection.id,{},'A record')
    const folded = await api.createBlock({parentId:page.id,type:'toggle',title:'实验记录'})
    await api.createBlock({parentId:folded.id,type:'equation',title:'m^2'})
    const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kDb4AAAAASUVORK5CYII='), c=>c.charCodeAt(0))
    const asset = await api.uploadAsset({filename:'pixel.png',mimeType:'image/png',bytes})
    await api.createBlock({parentId:page.id,type:'image',format:{display_source:'topia-asset://'+asset.id}})
    return {id:page.id,asset:asset.hash}
  })()`)
  const page = `document.querySelector('[data-sidebar-page-id="${id}"]')`
  await until('!!'+page);await click(await point(page))
  await until(`!!document.querySelector('[data-editor-page-id="${id}"]')`)
  const select = selector => 'document.querySelector('+JSON.stringify(selector)+')'
  const press = async selector => { await until('Boolean('+select(selector)+')'); await click(await point(select(selector))) }
  const expectBadge = state => until('Boolean('+select('[data-page-share-state="'+state+'"]')+')')
  await expectBadge('private')
  await evaluate("window.topia.saveShareService('', '')")
  await press('[data-web-share]')
  await until('Boolean('+select('[data-share-settings]')+')')
  assert.equal(await evaluate('Boolean('+select('[data-publish-page]')+')'),false)
  await press('[data-share-settings]')
  await until('Boolean('+select('[data-settings-section="sharing"][aria-current="page"]')+')')
  await until(select('[data-share-service-form] fieldset')+'.disabled === false')
  const origin = process.env.TOPIA_SHARE_URL
  await press('[data-share-origin]')
  await command('Input.insertText',{text:origin})
  await press('[data-share-service-form] input[type=password]')
  await command('Input.insertText',{text:process.env.TOPIA_SHARE_TOKEN})
  await press('[data-share-test]')
  await until('Boolean('+select('[data-share-service-form] [role=status]')+')')
  await press('[data-share-save]')
  const keyField = select('[data-share-service-form] input[type=password]')
  const showsSavedKey = keyField + '?.matches(":placeholder-shown") && ' + keyField + '.placeholder === "••••••••"'
  await until(showsSavedKey)
  await escape()
  await press('[data-web-share]')
  await press('[data-share-settings]')
  await until(showsSavedKey)
  const config = await evaluate('window.topia.getShareService()')
  assert.equal(config.origin,origin)
  assert.equal(config.configuredKey,true)
  assert.ok(!JSON.stringify(config).includes(process.env.TOPIA_SHARE_TOKEN))
  delete process.env.TOPIA_SHARE_TOKEN
  await evaluate(`window.topia.testShareService(${JSON.stringify(origin)},'')`)
  assert.ok(await evaluate(`window.topia.testShareService(${JSON.stringify(origin)},'invalid').then(()=>false,()=>true)`))
  await escape()
  await press('[data-web-share]')
  const dialog = 'document.querySelector(".topia-share-panel")'
  const publish = dialog+'.querySelector("[data-publish-page]")'
  await until('Boolean('+publish+' && !'+publish+'.disabled)')
  assert.equal(await evaluate('!!document.querySelector("[data-web-share-preview]")'),false)
  assert.equal(await evaluate(dialog+'.querySelectorAll("input:not([type=checkbox])").length'),0)
  assert.equal(await evaluate('document.querySelectorAll("[data-page-navigation] [data-web-share]").length'),1)
  const oldCopyButtons = await evaluate('Array.from(document.querySelectorAll("[data-page-navigation] button")).filter(b=>["Copy page link","复制页面链接"].includes(b.title)).length')
  assert.equal(oldCopyButtons,0)
  assert.ok(await evaluate(dialog+'.querySelector(".share-local").textContent.includes("Topia")'))
  if (process.env.TOPIA_SHARE_SCREENSHOT) {
    const bounds = await evaluate(`(() => {
      const r = ${dialog}.getBoundingClientRect()
      return {x:Math.floor(r.x)-8,y:Math.floor(r.y)-8,width:Math.ceil(r.width)+16,height:Math.ceil(r.height)+16}
    })()`)
    require('node:fs').writeFileSync(process.env.TOPIA_SHARE_SCREENSHOT,(await win.webContents.capturePage(bounds)).toPNG())
  }
  const skip = '.topia-share-panel input[type=checkbox]'
  assert.equal(await evaluate(dialog+'.querySelectorAll("input[type=checkbox]").length'),1)
  assert.equal(await evaluate(select(skip)+'.checked'),false)
  await click(await point(publish))
  const link = dialog+'.querySelector(".share-url")'
  try { await until('!!'+link) } catch(err) { throw new Error('Publish failed: '+await evaluate(dialog+'.textContent'),{cause:err}) }
  await expectBadge('shared')
  await press('.share-revoke')
  await expectBadge('shared')
  await press('.share-revoke')
  await expectBadge('private')
  await until('!'+link)
  await click(await point(publish))
  await expectBadge('shared')
  await until('!!'+link)
  const url = await evaluate(link+'.title')
  const api = url.replace('/s/','/api/')
  const visitor = new BrowserWindow({show:false,width:390,height:800,webPreferences:{partition:'share-reader',sandbox:true}})
  async function visitorHas(expr) {
    for(let i=0;i<100;i++){if(await visitor.webContents.executeJavaScript('Boolean('+expr+')'))return;await delay(50)}
    throw new Error('Viewer timed out: '+expr+'; '+await visitor.webContents.executeJavaScript('document.body.innerText.slice(0,180)'))
  }
  try {
    await visitor.loadURL(url)
    await visitorHas('document.querySelector("article details .katex") && document.querySelector("article img")?.naturalWidth === 1')
    assert.ok((await (await fetch(api)).text()).includes('Child page contents'))
    const assetUrl = api+'/files/'+asset
    assert.equal((await fetch(assetUrl)).status,200)
    const js = code => visitor.webContents.executeJavaScript(code)
    await visitorHas('document.querySelector("a.share-subpage")')
    await js('document.querySelector("a.share-subpage").click()')
    await visitorHas('document.querySelector("article h1").textContent==="子页"')
    await js('document.querySelector("th button").click()')
    await visitorHas('document.querySelector("tbody tr a").textContent==="A record"')
    await js('document.querySelector("input[type=search]").focus()')
    await visitor.webContents.insertText('B record')
    await visitorHas('document.querySelectorAll("tbody tr").length===1 && document.querySelector("tbody tr a").textContent==="B record"')
    await js('document.querySelector("tbody tr a").click()')
    await visitorHas('document.querySelector("article h1").textContent==="B record" && document.querySelector("article p").textContent==="Record details"')
    await press(skip)
    await click(await point(publish))
    await until('window.topia.getPageShareStatus("'+id+'").then(s=>s.omitAttachments===true)')
    assert.equal((await fetch(assetUrl)).status,404)
    assert.ok((await (await fetch(api)).text()).includes('Record details'))
    const deepLink = visitor.webContents.getURL()
    await visitor.loadURL(deepLink)
    await visitorHas('document.querySelector("article h1").textContent==="B record"')
    await js('document.querySelector("nav a").click()')
    await visitorHas('document.querySelector("article h1").textContent==="网页分享验收"')
    await evaluate(`window.topia.createBlock({parentId:"${id}",type:"text",title:"更新后可见"})`)
    assert.ok(!(await (await fetch(api)).text()).includes('更新后可见'))
    await evaluate(`(async()=>{await window.topia.publishPageShare("${id}",{},{days:7,password:'temporary',keepPassword:false})})()`)
    assert.equal((await fetch(assetUrl)).status,401)
    await visitor.reload()
    await visitorHas('document.querySelector("input[type=password]")')
    assert.equal((await fetch(api+'/unlock',{method:'POST',body:'wrong'})).status,403)
    const unlocked = await fetch(api+'/unlock',{method:'POST',body:'temporary'})
    assert.equal(unlocked.status,204)
    const headers = {Cookie:unlocked.headers.get('set-cookie').split(';')[0]}
    assert.ok((await (await fetch(api,{headers})).text()).includes('更新后可见'))
    assert.equal((await fetch(assetUrl,{headers})).status,200)
    // Upgrade a legacy receipt from the isolated profile and preserve its original URL.
    const receiptDir = join(app.getPath('userData'),'web-shares')
    const receiptFile = join(receiptDir,readdirSync(receiptDir).find(name=>name.endsWith('.json')))
    const receipt = JSON.parse(readFileSync(receiptFile,'utf8'))
    delete receipt.workspace
    delete receipt.pageId
    delete receipt.title
    writeFileSync(receiptFile,JSON.stringify(receipt))
    await evaluate("window.topia.saveShareService('', '')")
    await press('[data-share-settings]')
    const row = '[data-published-page="'+id+'"]'
    await until('Boolean('+select(row)+')')
    assert.equal(await evaluate('window.topia.listPublishedShares().then(p=>p[0].url)'),url)
    await evaluate("Object.defineProperty(navigator.clipboard,'writeText',{configurable:true,value:async text=>{window.testCopiedShare=text}})")
    await press(row+' button:first-of-type')
    assert.equal(await evaluate('window.testCopiedShare'),url)
    await press(row+' [data-revoke-share]')
    await until('!'+select(row))
    await expectBadge('private')
    assert.deepEqual(await evaluate('window.topia.listPublishedShares()'),[])
    assert.equal((await fetch(api,{headers})).status,404)
    assert.equal((await fetch(assetUrl,{headers})).status,404)
  } finally { visitor.destroy() }
}
