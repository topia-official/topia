const assert = require('node:assert/strict')

module.exports = async function emojiInteractions({ command, evaluate, until, point, click, key, escape }) {
  const q = JSON.stringify
  const find = selector => `document.querySelector(${q(selector)})`
  const { page, first, second } = await evaluate(`(async () => {
    const api = window.topia
    const [space] = (await api.getSnapshot()).spaces
    const page = await api.createPage({ parentId: space.id, parentTable: 'space', title: 'Emoji 实窗测试' })
    const first = await api.createBlock({ parentId: page.id, type: 'text' })
    const second = await api.createBlock({ parentId: page.id, type: 'text' })
    return { page: page.id, first: first.id, second: second.id }
  })()`)
  const pm = id => find(`[data-block-id="${id}"] .ln-pm-editor`)
  const menu = find('[data-editor-menu="emoji"]')
  const slash = find('[data-editor-menu="slash"]')
  const search = find('[aria-label="搜索 Emoji"]')
  const emojiCommand = find('[data-editor-menu="slash"] [data-command="emoji"]')
  const option = emoji => find(`[data-editor-menu="emoji"] [data-inline-emoji="${emoji}"]`)
  const stored = blockId => `window.topia.getBlock(${q(blockId)}).then(block => block.properties.title.map(([text]) => text).join(''))`
  const insert = text => command('Input.insertText', { text })
  async function press(target) {
    await until(`Boolean(${target})`)
    await click(await point(target))
  }

  await press(find(`[data-sidebar-page-id="${page}"]`))
  await press(pm(first))
  async function openPicker() {
    await until(`${emojiCommand}?.getAttribute('aria-selected') === 'true'`)
    await key('Enter', 'Enter', 13)
    await until(`${menu} && document.activeElement === ${search}`)
  }

  await insert('计划 /emoji')
  await openPicker()
  await insert('rocket')
  await until(`${option('🚀')}?.getAttribute('aria-selected') === 'true'`)
  await key('ArrowDown', 'ArrowDown', 40)
  await key('ArrowUp', 'ArrowUp', 38)
  await until(`${option('🚀')}?.getAttribute('aria-selected') === 'true'`)
  await key('Enter', 'Enter', 13)
  await until(stored(first) + '.then(text => text === "计划 🚀")')
  assert.ok(await evaluate(`!${menu} && document.activeElement === ${pm(first)}`))

  const mod = process.platform === 'darwin' ? 4 : 2
  await key('z', 'KeyZ', 90, mod)
  await until(`${pm(first)}.textContent === '计划 /emoji' && !${menu}`)
  await key('z', 'KeyZ', 90, mod | 8)
  await until(`${pm(first)}.textContent === '计划 🚀'`)

  await press(pm(second))
  await insert('10:30 :rocket')
  assert.equal(await evaluate(`Boolean(${menu} || ${slash})`), false)
  await insert(' /表情')
  await openPicker()
  await until(`${menu}?.textContent.includes('最近使用') && Boolean(${option('🚀')})`)
  await press(find('[data-editor-menu="emoji"] button[aria-label="Nature"]'))
  await until(`Boolean(${option('🐶')})`)
  await escape()
  await until(`!${menu} && document.activeElement === ${pm(second)} && ${pm(second)}.textContent === '10:30 :rocket /表情'`)
  await insert(' /emoji')
  await openPicker()
  const beforeComposition = await evaluate(`${pm(second)}.textContent`)
  await command('Input.imeSetComposition', { text: '火箭', selectionStart: 2, selectionEnd: 2 })
  assert.equal(await evaluate(`${pm(second)}.textContent`), beforeComposition)
  await command('Input.insertText', { text: '火箭' })
  await until(`${search}.value === '火箭' && ${option('🚀')}?.getAttribute('aria-selected') === 'true'`)
  await press(option('🚀'))
  await until(`!${menu} && document.activeElement === ${pm(second)}`)
  await insert('继续写')
  try {
    await until(stored(second) + '.then(text => text === "10:30 :rocket /表情 🚀继续写")')
  } catch (cause) {
    throw new Error(JSON.stringify({ beforeComposition, after: await evaluate(stored(second)) }), { cause })
  }

  await insert(' /emoji')
  await openPicker()
  await press(pm(first))
  await until(`!${menu} && document.activeElement === ${pm(first)}`)
  assert.ok(await evaluate(stored(second) + '.then(text => text.endsWith(" /emoji"))'))

  await press(find(`[data-block-id="${first}"] button[title*="插入块"]`))
  await until(`document.activeElement === ${find('[aria-label="Filter block commands"]')}`)
  await insert('emoji')
  await openPicker()
  await press(option('🚀'))
  await until(`window.topia.getBlockSubtree(${q(page)}).then(({ root, blocks }) =>
    root.content.length === 3 && blocks[root.content[1]]?.properties.title[0][0] === '🚀')`)
}
