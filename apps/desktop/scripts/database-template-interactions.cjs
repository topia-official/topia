const assert = require('node:assert/strict')

module.exports = async function databaseTemplateInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const seed = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: '模板回归' })
    const { block, collection, view } = await api.createDatabase({ parentId: page.id, parentTable: 'block',
      name: '任务模板演练', inline: true, schema: {
        title: { id: 'title', type: 'title', name: '项目' },
        done: { id: 'done', type: 'checkbox', name: '需要复核' },
        date: { id: 'date', type: 'date', name: '日期' }
      }
    })
    await api.setDatabaseViewPeekMode(view.id, 'center')
    return { page: page.id, block: block.id, collection: collection.id, view: view.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const root = find('[data-block-id="' + seed.block + '"] [data-database-view]')
  const home = find('[data-sidebar-page-id="' + seed.page + '"]')
  const trigger = root + '?.querySelector(\'button[aria-label="Database templates"]\')'
  const menu = root + '?.querySelector(\'[data-db-popup="templates"]:popover-open\')'
  const entry = label => 'Array.from(' + menu + '?.querySelectorAll("button") ?? []).find(b => b.textContent.trim() === ' + q(label) + ')'
  const manage = id => menu + '?.querySelector(' + q('[data-manage-template="' + id + '"]') + ')'
  const repeatButton = state => menu + '?.querySelector(' + q('[data-template-repeat-state="' + state + '"]') + ')'
  const bundle = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ')'
  const mod = process.platform === 'darwin' ? 4 : 2
  async function press(expr) { await until('Boolean(' + expr + ')'); await click(await point(expr)) }
  const preview = find('dialog[data-record-peek="center"]:modal')

  await press(home)
  await press(trigger)
  await press(entry('New template'))
  await until(bundle + '.then(b => b.templates.length === 1 && b.rows.length === 0)')
  const template = (await evaluate(bundle)).templates[0]
  const title = find('[data-page-header="' + template.id + '"] textarea[aria-label="Page title"]')
  await until('document.body.textContent.includes("Editing a template in")')
  await press(title)
  await evaluate(title + '.select()')
  await command('Input.insertText', { text: '周报检查' })
  const checkbox = 'document.querySelector(\'fieldset[aria-label="Record properties"] input[type=checkbox]\')'
  await press(checkbox)
  const editor = find('[data-editor-page-id="' + template.id + '"] .ln-pm-editor')
  await press(title)
  await key('Enter', 'Enter', 13)
  await until('Boolean(' + editor + ') && document.activeElement === ' + editor)
  await command('Input.insertText', { text: '核对汇总和结论' })
  const hasBody = id => 'window.topia.getBlockSubtree(' + q(id) + ').then(s => Object.values(s.blocks).some(b => b.properties.title?.[0]?.[0] === "核对汇总和结论"))'
  await until(hasBody(template.id))
  await until(bundle + '.then(b => b.templates[0].properties.done === true && b.templates[0].properties.title[0][0] === "周报检查")')

  await press(home)
  await press(trigger)
  await until('document.activeElement === ' + entry('周报检查'))
  await key('Enter', 'Enter', 13)
  await until(bundle + '.then(b => b.rows.length === 1 && b.templates.length === 1)')
  const row = (await evaluate(bundle)).rows[0]
  assert.deepEqual(row.properties.title, [['周报检查']])
  assert.equal(row.properties.done, true)
  assert.notEqual(row.content[0], (await evaluate(bundle)).templates[0].content[0])
  await until(preview + '?.querySelector(' + q('[data-page-header="' + row.id + '"]') + ') !== null && Boolean(' + preview + ')')
  await until(hasBody(row.id))
  await escape()
  await until('!' + preview)
  await key('z', 'KeyZ', 90, mod)
  await until(bundle + '.then(b => b.rows.length === 0 && b.templates.length === 1)')
  await key('z', 'KeyZ', 90, mod | 8)
  await until(bundle + '.then(b => b.rows.length === 1 && b.rows[0].id === ' + q(row.id) + ')')

  await press(trigger)
  await press(manage(template.id))
  await until(`Boolean(${entry('Edit template')})`)
  await escape()
  await until(`document.activeElement === ${manage(template.id)}`)
  await press(manage(template.id))
  await press(entry('Duplicate template'))
  await until(bundle + '.then(b => b.templates.length === 2 && b.rows.length === 1)')
  const copy = (await evaluate(bundle)).templates.find(item => item.id !== template.id)
  await until(`document.activeElement === ${manage(copy.id)}`)
  assert.deepEqual(copy.properties, (await evaluate(bundle)).templates[0].properties)
  assert.notEqual(copy.content[0], (await evaluate(bundle)).templates[0].content[0])
  await until(hasBody(copy.id))

  await press(manage(template.id))
  await press(entry('Set as default for database'))
  await until(bundle + '.then(b => b.collection.format.default_template_id === ' + q(template.id) + ')')
  await press(manage(template.id))
  await press(entry('Set as default for this view'))
  const viewDefault = value => bundle + '.then(b => b.views.find(v => v.id === ' + q(seed.view) + ').format.default_template_id === ' + value + ')'
  await until(viewDefault(q(template.id)))
  await press(manage(template.id))
  await press(entry('Delete template'))
  await until('Boolean(' + manage(copy.id) + ') && !(' + manage(template.id) + ')')
  await until(bundle + '.then(b => b.templates.length === 1 && b.rows.length === 1 && b.collection.format.default_template_id === undefined)')
  await until(viewDefault('undefined'))
  await until('window.topia.getTrashedPages().then(pages => pages.some(p => p.id === ' + q(template.id) + '))')
  await escape()
  await until('!' + menu)
  await key('z', 'KeyZ', 90, mod)
  await until(bundle + '.then(b => b.templates.length === 2 && b.collection.format.default_template_id === ' + q(template.id) + ')')
  await until(viewDefault(q(template.id)))

  await press(trigger)
  await press(manage(template.id))
  await press(repeatButton('off'))
  await until(`Boolean(${entry('Save repeat')})`)
  await escape()
  await until(`Boolean(${entry('Edit template')})`)
  await press(repeatButton('off'))
  await press(entry('Save repeat'))
  const repeatConfig = bundle + '.then(b => b.templates.find(item => item.id === ' + q(template.id) + ').format.database_template_repeat)'
  await until(repeatConfig + '.then(config => config?.frequency === "day")')
  await until(`Boolean(${repeatButton('on')})`)
  const today = await evaluate(`(() => {
    const now = new Date()
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-')
  })()`)
  const repeat = { ...await evaluate(repeatConfig), startDay: today, time: '00:00', dateProperty: 'date' }
  const saveRepeat = `window.topia.setDatabaseTemplateRepeat(${q(seed.collection)}, ${q(template.id)}, ${q(repeat)})`
  await evaluate(saveRepeat)
  await until(bundle + `.then(b => b.rows.length === 2 && b.rows.some(item => item.properties.date?.start === ${q(today)}))`)
  await evaluate(saveRepeat)
  assert.equal((await evaluate(bundle)).rows.length, 2)
  await press(repeatButton('on'))
  await press(entry('Turn off repeat'))
  await until(repeatConfig + '.then(config => config === undefined)')
  await until(`Boolean(${entry('Edit template')})`)
  await press(entry('Edit template'))
  await until('Boolean(' + title + ')')
}
