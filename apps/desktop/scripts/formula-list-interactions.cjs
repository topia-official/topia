const assert = require('node:assert/strict')

module.exports = async function formulaListInteractions({ command, evaluate, until, point, click, key }) {
  const q = JSON.stringify
  const seed = await evaluate('(' + (async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: '列表公式实窗回归' })
    const { block, collection } = await api.createDatabase({
      parentTable: 'block', parentId: page.id, inline: true, name: '发布清单', schema: {
        title: { id: 'title', name: '名称', type: 'title' },
        prefix: { id: 'prefix', name: '前缀', type: 'text' },
        tags: { id: 'tags', name: '标签', type: 'multi_select', options: [
          { id: 'preparation', value: '准备', color: 'blue' },
          { id: 'archived', value: '归档', color: 'gray' },
          { id: 'publish', value: '发布', color: 'green' }
        ] },
        summary: { id: 'summary', name: '有效标签', type: 'formula', formula: { expression: '' } }
      }
    })
    const published = await api.createDatabaseRow(collection.id, { prefix: '#', tags: ['准备', '归档', '发布'] }, '已发布')
    const archived = await api.createDatabaseRow(collection.id, { prefix: '@', tags: ['归档'] }, '旧记录')
    return { page: page.id, block: block.id, collection: collection.id, published: published.id, archived: archived.id }
  }).toString() + ')()')

  const find = css => 'document.querySelector(' + q(css) + ')'
  const scope = '[data-block-id="' + seed.block + '"] '
  const cell = id => find(scope + '[role="gridcell"][data-row-id="' + id + '"][data-property-id="summary"]')
  const pub = cell(seed.published), old = cell(seed.archived)
  const popup = '[data-db-popup="formula"]:popover-open'
  const editor = find(popup + ' textarea')
  const search = find(popup + ' input[type="search"]')
  const preview = find(popup + ' [data-formula-preview] output')
  const mod = process.platform === 'darwin' ? 4 : 2
  const expression = 'let(前缀, prop("前缀"), prop("标签").filter(current != "归档").map(前缀 + format(index + 1) + " " + current).join(" / "))'
  const expected = '#1 准备 / #2 发布'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    const p = await point(expr)
    assert.ok(await evaluate(expr + '.contains(document.elementFromPoint(' + p.x + ', ' + p.y + '))'),
      'Control must be reachable: ' + expr)
    await click(p)
  }

  await press(find('[data-sidebar-page-id="' + seed.page + '"]'))
  await until('Boolean(' + pub + ')')
  await evaluate(pub + '.focus()')
  await key('F2', 'F2', 113)
  await until('document.activeElement === ' + editor)
  await key('Tab', 'Tab', 9)
  await until('document.activeElement === ' + search)
  await command('Input.insertText', { text: 'filter' })
  await press(find(popup + ' [data-formula-insert-function="filter"]'))
  await until('document.activeElement === ' + editor + ' && ' + editor + '.value === "filter()"')
  assert.equal(await evaluate(editor + '.selectionStart'), 7)

  await evaluate(editor + '.select()')
  await command('Input.insertText', { text: expression })
  await until(preview + '?.textContent.trim() === ' + q(expected))
  await key('Enter', 'Enter', 13, mod)
  await until('!' + editor + ' && ' + pub + '?.textContent.trim() === ' + q(expected))
  await until(old + '?.textContent.trim() === "—"')

  await press(find(scope + '[data-column-id="prefix"] button[data-layer-trigger]'))
  const columnName = find('[data-db-popup="column"]:popover-open input[aria-label="Column name"]')
  await until('Boolean(' + columnName + ')')
  await evaluate(columnName + '.select()')
  await command('Input.insertText', { text: '展示前缀' })
  await key('Enter', 'Enter', 13)
  const updated = expression.replace('prop("前缀")', 'prop("展示前缀")')
  const stored = 'window.topia.getDatabaseBundle(' + q(seed.collection) + ').then(b => b.collection.schema.summary.formula.expression)'
  await until(stored + '.then(value => value === ' + q(updated) + ')')
  await until('!' + columnName + ' && ' + pub + '?.textContent.trim() === ' + q(expected))
}
