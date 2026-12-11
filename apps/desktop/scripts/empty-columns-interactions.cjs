const assert = require('node:assert/strict')

module.exports = async function emptyColumns({ evaluate, until, click, point }) {
  const { page, headings, columns, right } = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = (await api.createPage({ parentId: space.id, parentTable: 'space', title: '分栏间距' })).id
    const heading = async title => (await api.createBlock({
      parentId: page, type: 'toggle_header_3', title, format: { toggle_collapsed: true }
    })).id
    const headings = [await heading('一、核心退场逻辑'), await heading('二、开会打法')]
    const columns = (await api.createBlock({ parentId: page, type: 'column_list' })).id
    await api.createBlock({ parentId: columns, type: 'column' })
    const right = (await api.createBlock({ parentId: columns, type: 'column' })).id
    headings.push(await heading('三、后续闭环'))
    return { page, headings, columns, right }
  })()`)
  const sidebar = `document.querySelector('[data-sidebar-page-id="${page}"]')`
  await until('Boolean(' + sidebar + ')')
  await click(await point(sidebar))
  const block = id => `document.querySelector('[data-editor-page-id="${page}"] [data-block-id="${id}"]')`
  await until('Boolean(' + block(headings[2]) + ')')
  async function checkSpacing() {
    const [first, second, third] = headings.map(id => block(id) + '.getBoundingClientRect()')
    const gaps = await evaluate(`[${second}.top - ${first}.bottom, ${third}.top - ${second}.bottom]`)
    assert.equal(gaps[1], gaps[0], 'folded heading gaps in CSS pixels: ' + gaps.join(', '))
    console.log('Collapsed heading gaps (CSS px):', gaps.join(', '))
  }
  await checkSpacing()

  // An editable blank paragraph is already a row and must remain reachable.
  const child = await evaluate(`window.topia.createBlock({ parentId: '${right}', type: 'text' }).then(b => b.id)`)
  const visibleParagraph = block(child) + '?.getBoundingClientRect().height > 0'
  await until(visibleParagraph)
  assert.equal(await evaluate(block(columns) + '.querySelectorAll("[data-selection-column]").length'), 2)
  await evaluate(`window.topia.trashBlock('${child}')`)
  await until('!' + block(child))
  await checkSpacing()
  await evaluate('window.topia.undo()')
  await until(visibleParagraph)
}
