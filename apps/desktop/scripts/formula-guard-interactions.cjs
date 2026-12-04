const assert = require('node:assert/strict')

module.exports = async function formulaGuardInteractions({ command, evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const calculation = 'dateAdd(prop("排期"), 1, prop("单位"))'
  const seed = await evaluate('(' + (async expression => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '条件公式实窗回归' })
    const { block, collection } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: '计划', schema: {
        title: { id: 'title', name: '项目', type: 'title' },
        enabled: { id: 'enabled', name: '启用', type: 'checkbox' },
        schedule: { id: 'schedule', name: '排期', type: 'date' },
        unit: { id: 'unit', name: '单位', type: 'text' },
        next: { id: 'next', name: '下次排期', type: 'formula', formula: { expression } }
      }
    })
    const ready = await api.createDatabaseRow(collection.id, {
      enabled: true, schedule: { start: '2026-01-31T11:00+08:00' }, unit: 'months'
    }, '启用项目')
    const paused = await api.createDatabaseRow(collection.id, {
      enabled: false, schedule: { start: '2026-01-31T11:00+08:00' }, unit: '待填写'
    }, '暂停项目')
    return { page: page.id, block: block.id, ready: ready.id, paused: paused.id }
  }).toString() + ')(' + q(calculation) + ')')
  const find = css => 'document.querySelector(' + q(css) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const cell = (row, id) => find(scope + '[role="gridcell"][data-row-id="' + row + '"][data-property-id="' + id + '"]')
  const paused = cell(seed.paused, 'next')
  const ready = cell(seed.ready, 'next')
  const editField = find('[data-db-popup="formula"]:popover-open textarea')
  const preview = find('[data-db-popup="formula"]:popover-open [data-formula-preview] output')
  const mod = process.platform === 'darwin' ? 4 : 2

  const sidebarPage = find('[data-sidebar-page-id="' + seed.page + '"]')
  await until('Boolean(' + sidebarPage + ')')
  await click(await point(sidebarPage))
  await until(paused + '?.textContent.includes("Unknown date unit") && ' + ready + '?.textContent.includes("11:00")')
  const activeDisplay = await evaluate(ready + '.textContent.trim()')

  await evaluate(paused + '.focus()')
  await key('F2', 'F2', 113)
  await until('document.activeElement === ' + editField)
  await until(preview + '?.textContent.includes("Unknown date unit")')
  await evaluate(editField + '.select()')
  await command('Input.insertText', { text: 'if(prop("启用"), ' + calculation + ', "已暂停")' })
  await until(preview + '?.textContent.trim() === "已暂停"')
  await key('Enter', 'Enter', 13, mod)
  await until('!' + editField + ' && ' + paused + '?.textContent.trim() === "已暂停"')
  assert.equal(await evaluate(ready + '.textContent.trim()'), activeDisplay)

  const toggle = cell(seed.paused, 'enabled')
  await evaluate(toggle + '.focus()')
  await key(' ', 'Space', 32)
  await until(paused + '?.textContent.includes("Unknown date unit")')
  await key('z', 'KeyZ', 90, mod)
  await until(paused + '?.textContent.trim() === "已暂停"')
}
