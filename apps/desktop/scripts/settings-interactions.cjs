const assert = require('node:assert/strict')
const { writeFileSync, readdirSync, existsSync } = require('node:fs')
const { join } = require('node:path')

module.exports = async function settingsInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const find = selector => `document.querySelector(${q(selector)})`
  const byText = (scope, text) => `[...${scope}.querySelectorAll('button')].find(button => button.textContent.trim() === ${q(text)})`
  const dialog = find('dialog[data-desktop-settings][open]')
  const search = find('dialog[data-desktop-settings] [data-settings-search]')
  const section = id => find(`dialog[open] [data-settings-section="${id}"]`)
  const settingsButton = find('[data-open-settings]')
  const workspaceName = find('[data-workspace-name]')
  const workspaceAvatar = variant => find(`[data-workspace-avatar="${variant}"]`)
  const avatarPreview = variant => workspaceAvatar(variant) + '?.querySelector("[data-workspace-avatar-preview]")'
  const avatarPicker = find('[data-workspace-avatar-picker]:popover-open')
  const iconState = 'window.topia.getSnapshot().then(s => s.spaces[0].icon)'
  const saved = 'window.topia.getKvState("ui.desktop-settings.v1")'
  const appearance = find('[data-desktop-appearance-setting]')
  const activeAppearance = 'document.documentElement.dataset.desktopAppearance'
  const softTabs = `getComputedStyle(${find('[data-desktop-tabbar] [role="tab"][aria-selected="true"]')}).borderBottomLeftRadius === '8px'`
  const mod = process.platform === 'darwin' ? 4 : 2
  const snapshot = await evaluate('window.topia.getSnapshot()')
  const initialSettings = await evaluate(saved) ?? {}
  const initialSession = await evaluate('window.topia.getKvState("desktop_tab_session_v1")') ?? {}
  const initialTheme = await evaluate('localStorage.getItem("color-scheme")')
  const mappings = {
    '界面对比度': 'more', '日期格式': 'iso', '时间格式': '12', '默认周起始日': '1'
  }

  async function press(expr) {
    await until(`Boolean(${expr})`)
    await click(await point(expr))
  }
  async function insert(text) {
    await command('Input.insertText', { text })
  }
  async function choose(label, value) {
    const expr = `[...${dialog}.querySelectorAll('label')].find(label => label.querySelector('span')?.textContent.startsWith(${q(label)}))?.querySelector('select')`
    await chooseSelect(expr, value)
  }
  async function chooseSelect(expr, value) {
    await until(`Boolean(${expr}) && !${expr}.disabled`)
    await evaluate(`(() => {
      const field = ${expr}
      field.value = ${q(value)}
      field.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await until(`${expr}.value === ${q(value)} && !${expr}.disabled`)
  }
  async function selectAll() {
    const shortcut = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: mod }
    await command('Input.dispatchKeyEvent', { ...shortcut, type: 'keyDown', commands: ['selectAll'] })
    await command('Input.dispatchKeyEvent', { ...shortcut, type: 'keyUp' })
  }

  await until(`${avatarPreview('sidebar')}?.textContent === Array.from(${q(snapshot.spaces[0].name)})[0]`)
  await press(workspaceAvatar('sidebar'))
  await until(`${avatarPicker}?.contains(document.activeElement) && document.activeElement.matches('[data-icon-initial-focus]')`)
  await insert('rocket')
  await press(find('[data-workspace-avatar-picker] [data-icon-value="🚀"]'))
  await until(`${avatarPreview('sidebar')}?.textContent === '🚀' && !${avatarPicker}`)
  assert.equal(await evaluate(iconState), '🚀')
  await press(workspaceAvatar('sidebar'))
  await until(`${avatarPicker}?.contains(document.activeElement) && document.activeElement.matches('[data-icon-initial-focus]')`)
  await escape()
  await until(`!${avatarPicker} && document.activeElement === ${workspaceAvatar('sidebar')}`)

  await press(settingsButton)
  await until(`document.activeElement === ${search}`)
  await command('Emulation.setDeviceMetricsOverride', { width: 600, height: 510, deviceScaleFactor: 1, mobile: false })
  await until(`(() => {
    const layout = ${dialog}.querySelector('.ln-settings-layout')
    const bounds = ${dialog}.getBoundingClientRect()
    return innerWidth === 600 && getComputedStyle(layout).gridTemplateColumns.split(' ').length === 1 &&
      bounds.width <= innerWidth && bounds.height <= innerHeight
  })()`)
  const compactNav = find('.ln-settings-compact-nav select')
  assert.equal(await evaluate(`${compactNav}.options.length`), 7)
  await chooseSelect(compactNav, 'workspace')
  await until(`${dialog}.querySelector('h2').textContent === '工作区'`)
  await chooseSelect(compactNav, 'preferences')
  await command('Emulation.clearDeviceMetricsOverride')
  await insert('无匹配的测试设置')
  await until(`${dialog}.querySelector('[role="status"]')?.textContent.includes('没有匹配的设置')`)
  await escape()
  await until(`${search}?.value === '' && Boolean(${dialog})`)
  await insert('显示名称')
  await until(`${dialog}.querySelector('h2').textContent === '个人资料' && Boolean(${section('profile')}) && !${section('workspace')}`)
  await key('Enter', 'Enter', 13)
  await press(find('dialog[open] input[placeholder="本地用户"]'))
  await insert('设置测试用户')
  const photo = join(process.env.TOPIA_SMOKE_DIR, 'avatar-fixture.png')
  writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMwSrkEAAI0AWmdKfYNAAAAAElFTkSuQmCC', 'base64'))
  const { root } = await command('DOM.getDocument', { depth: 0 })
  const { nodeId } = await command('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[aria-label="选择头像文件"]' })
  await command('DOM.setFileInputFiles', { nodeId, files: [photo] })
  await until(`${dialog}.querySelector('.ln-settings-profile img')?.naturalWidth === 1`)
  await press(byText(dialog, '保存资料'))
  await until(`${saved}.then(s => s?.profile.name === '设置测试用户' && s.profile.avatar?.startsWith('topia-asset://'))`)
  await until(`${section('profile')}?.querySelector('img')?.naturalWidth === 1`)

  await press(section('preferences'))
  await chooseSelect(appearance, 'soft')
  await until(`${activeAppearance} === 'soft' && ${softTabs}`)
  const lightTheme = find('[data-settings-theme="light"]')
  await press(lightTheme)
  await until(`${lightTheme}.querySelector('input').checked && ${lightTheme}.hasAttribute('data-selected') &&
    ${dialog}.querySelectorAll('[data-settings-theme][data-selected]').length === 1 &&
    document.querySelector('meta[name="color-scheme"]').content === 'light'`)
  await key('ArrowRight', 'ArrowRight', 39)
  await until(`${find('[data-settings-theme="dark"] input')}?.checked`)
  for (const [label, value] of Object.entries(mappings)) await choose(label, value)
  await until(`document.querySelector('meta[name="color-scheme"]').content === 'dark' && document.documentElement.dataset.contrast === 'more'`)
  await until(`${saved}.then(s => JSON.stringify(s.dates) === ${q(q({ dateFormat: 'iso', hourCycle: '12', weekStart: 1 }))})`)
  await chooseSelect(appearance, 'classic')
  await until(`${activeAppearance} === 'classic' && !(${softTabs}) && ${saved}.then(s => s.appearance === 'classic')`)

  await press(section('workspace'))
  await until(`${avatarPreview('settings')}?.textContent === '🚀'`)
  await press(workspaceAvatar('settings'))
  await until(`Boolean(${avatarPicker})`)
  await escape()
  await until(`!${avatarPicker} && Boolean(${dialog}) && document.activeElement === ${workspaceAvatar('settings')}`)
  await press(workspaceAvatar('settings'))
  await press(byText(avatarPicker, 'Upload'))
  const pickerRoot = await command('DOM.getDocument', { depth: 0 })
  const avatarFile = await command('DOM.querySelector', { nodeId: pickerRoot.root.nodeId,
    selector: '[data-workspace-avatar-picker] [data-page-icon-file]' })
  await command('DOM.setFileInputFiles', { nodeId: avatarFile.nodeId, files: [photo] })
  await press(byText(avatarPicker, 'Use image'))
  await until(`!${avatarPicker} && Boolean(${dialog}) &&
    ${avatarPreview('settings')}?.querySelector('img')?.naturalWidth === 1 &&
    ${avatarPreview('sidebar')}?.querySelector('img')?.naturalWidth === 1`)
  assert.match(await evaluate(iconState), /^topia-asset:\/\//)
  assert.equal(await evaluate(`getComputedStyle(${avatarPreview('sidebar')}.querySelector('img')).objectFit`), 'cover')
  await press(find('dialog[open] input[name="workspaceName"]'))
  await selectAll()
  await insert('设置回归工作区')
  await press(byText(dialog, '保存名称'))
  await until(`${workspaceName}.textContent.trim() === '设置回归工作区'`)
  assert.deepEqual((await evaluate('window.topia.getSnapshot()')).spaces[0].pages, snapshot.spaces[0].pages)

  await press(section('sidebar'))
  await choose('收藏', 'closed')
  await until(`${find('[data-sidebar-section-toggle="favorites"]')}.getAttribute('aria-expanded') === 'false'`)
  await press(section('data'))
  await press(find('[data-settings-action="backup"]'))
  await until(`${dialog}.querySelector('[role="status"]')?.textContent.includes('已创建工作区备份')`)
  const backups = join(snapshot.workspacePath, 'snapshots')
  assert.ok(readdirSync(backups).some(dir => existsSync(join(backups, dir, 'workspace.sqlite'))))
  await press(section('activity'))
  await until(`${dialog}.querySelector('time')?.textContent.match(/^[0-9]{4}-[0-9]{2}-[0-9]{2}/)`)
  await press(section('shortcuts'))
  await until(`${dialog}.textContent.includes('桃源 ') && ${dialog}.textContent.includes('/emoji')`)
  await escape()
  await until(`!${dialog} && document.activeElement === ${settingsButton}`)

  await command('Page.reload')
  await until(`${workspaceName}?.textContent.trim() === '设置回归工作区' && document.documentElement.dataset.contrast === 'more' && ${activeAppearance} === 'classic'`)
  await until(`${avatarPreview('sidebar')}?.querySelector('img')?.naturalWidth === 1`)
  await press(workspaceAvatar('sidebar'))
  await press(byText(avatarPicker, 'Remove icon'))
  await until(`!${avatarPicker} && ${avatarPreview('sidebar')}?.textContent === '设'`)
  assert.equal(await evaluate(iconState), undefined)
  await key(',', 'Comma', 188, mod)
  await until(`document.activeElement === ${search} && Boolean(${dialog})`)
  await press(section('profile'))
  await until(`${dialog}.querySelector('input[placeholder="本地用户"]')?.value === '设置测试用户' && ${section('profile')}.querySelector('img')?.naturalWidth === 1`)
  await escape()
  await until(`!${dialog}`)
  await press(byText('document.querySelector("aside")', '主页'))
  await until(`document.querySelector('main h1')?.textContent.includes('设置测试用户')`)

  const seed = await evaluate(`(async () => {
    const api = window.topia
    const page = await api.createPage({ parentId: ${q(snapshot.spaces[0].id)}, parentTable: 'space', title: '设置联动' })
    const paragraph = await api.createBlock({ parentId: page.id, type: 'text' })
    const { block, collection } = await api.createDatabase({ parentId: page.id, parentTable: 'block', inline: true, name: '日期',
      schema: { title: { id: 'title', type: 'title', name: '名称' }, due: { id: 'due', type: 'date', name: '日期' } } })
    const view = await api.createDatabaseView(collection.id, block.id, '设置日历', 'calendar')
    const row = await api.createDatabaseRow(collection.id, { due: { start: '2028-02-28T17:45:31+08:00', time_zone: 'Asia/Shanghai' } }, '保留时区')
    return { page: page.id, paragraph: paragraph.id, view: view.id, row: row.id }
  })()`)
  await press(find(`[data-sidebar-page-id="${seed.page}"]`))
  const cell = find(`[data-row-id="${seed.row}"][data-property-id="due"]`)
  await until(`${cell}?.textContent.includes('2028-02-28 5:45:31 PM +08:00')`)
  await press(cell)
  await until(`new Date('2028-01-03T00:00:00Z').toLocaleDateString(undefined, { weekday: 'long', timeZone: 'UTC' }) ===
    ${find('[data-db-popup="date"] [role="columnheader"]')}?.getAttribute('aria-label')`)
  await escape()
  await press(find(`[data-view-tab="${seed.view}"]`))
  const day = find('[data-calendar-weekday]')
  await until(`${day}?.dataset.calendarWeekday === 'Mon'`)
  await evaluate(`window.topia.updateCalendarLayout(${q(seed.view)}, {kind: 'week_start', day: 0})`)
  await until(`${day}?.dataset.calendarWeekday === 'Sun'`)
  await evaluate(`window.topia.updateCalendarLayout(${q(seed.view)}, {kind: 'week_start', day: null})`)
  await until(`${day}?.dataset.calendarWeekday === 'Mon'`)

  await press(settingsButton)
  await press(section('preferences'))
  await chooseSelect(appearance, 'soft')
  await until(`${activeAppearance} === 'soft' && ${softTabs}`)
  const language = find('[data-settings-language]')
  await chooseSelect(language, 'en-US')
  await until(`document.documentElement.lang === 'en-US' && document.title === 'Topia' && ${search}?.placeholder === 'Search settings…' &&
    ${settingsButton}.textContent.trim() === 'Settings'`)
  await press(section('data'))
  await until(`${find('[data-settings-action="backup"]')}?.textContent === 'Create backup'`)
  await escape()
  await command('Page.reload')
  await until(`document.documentElement.lang === 'en-US' && ${settingsButton}?.textContent.trim() === 'Settings' &&
    ${activeAppearance} === 'soft' && ${softTabs}`)
  await press(settingsButton)
  await press(section('preferences'))
  await chooseSelect(language, 'zh-CN')
  await until(`document.documentElement.lang === 'zh-CN' && document.title === '桃源' && ${search}?.placeholder === '搜索设置…' &&
    ${find('[data-sidebar-section-toggle="favorites"]')}?.textContent.trim() === '收藏'`)
  await escape()
  await until(`!${dialog}`)
  const editor = find(`[data-block-id="${seed.paragraph}"] .ln-pm-editor`)
  await press(editor)
  await insert('/标题')
  await until(`${find('[data-editor-menu="slash"] [data-command="header"]')}?.textContent.includes('一级标题')`)
  await escape()

  // The shared harness runs other suites against the same fixture.
  await evaluate(`(async () => {
    const api = window.topia
    await api.renameSpace(${q(snapshot.spaces[0].id)}, ${q(snapshot.spaces[0].name)})
    await api.setSpaceIcon(${q(snapshot.spaces[0].id)}, ${q(snapshot.spaces[0].icon ?? '')})
    await api.setKvState('ui.desktop-settings.v1', ${q(initialSettings)})
    await api.setKvState('desktop_tab_session_v1', ${q(initialSession)})
    if (${q(initialTheme)} === null) localStorage.removeItem('color-scheme')
    else localStorage.setItem('color-scheme', ${q(initialTheme)})
  })()`)
  await command('Page.reload')
  await until(`${workspaceName}?.textContent.trim() === ${q(snapshot.spaces[0].name)}`)
}
