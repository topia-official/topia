const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')

module.exports = async function codeBlockStyle({ win, command, evaluate, until, point, click, move }) {
  const q = JSON.stringify
  const source = ['// Print a message', 'fn main() {', '    let count = 2;', '    println!("<script>你好</script>", count);', '}'].join('\n')
  const fixture = await evaluate(`(async () => {
    const api = window.topia
    const space = (await api.getSnapshot()).spaces[0]
    const page = await api.createPage({ parentTable: 'space', parentId: space.id, title: 'Code style fixture' })
    const code = await api.createBlock({ parentId: page.id, type: 'code', properties: {
      title: [[${q(source)}]], language: [['rs']]
    } })
    const empty = await api.createBlock({ parentId: page.id, type: 'code' })
    return { page: page.id, code: code.id, empty: empty.id }
  })()`)
  const find = selector => 'document.querySelector(' + q(selector) + ')'
  const row = id => '[data-block-id="' + id + '"]'
  const block = find(row(fixture.code) + ' [data-code-block]')
  const empty = find(row(fixture.empty) + ' [data-code-block]')
  const editor = find(row(fixture.code) + ' [data-code-editor]')
  const preview = find(row(fixture.code) + ' .ln-code-preview')
  const language = find(row(fixture.code) + ' select[aria-label="代码语言"]')
  const copy = find(row(fixture.code) + ' button[aria-label="复制代码"]')
  const stored = 'window.topia.getBlockSubtree(' + q(fixture.code) + ').then(tree => tree.root.properties)'

  async function press(expr) {
    await until('Boolean(' + expr + ')')
    await click(await point(expr))
  }
  await press(find('[data-sidebar-page-id="' + fixture.page + '"]'))
  await until(preview + '?.querySelector(".hljs-comment")')
  assert.equal(await evaluate(language + '.selectedOptions[0].textContent'), 'Rust')
  assert.equal(await evaluate(preview + '.querySelector("code").textContent'), source)
  assert.equal(await evaluate('Boolean(' + preview + '.querySelector("script"))'), false)
  assert.equal(await evaluate('getComputedStyle(' + preview + '.querySelector(".hljs-comment")).fontStyle'), 'italic')
  const colors = '["comment","keyword","string","number"].map(name => getComputedStyle(' + preview + '.querySelector(".hljs-" + name)).color)'
  await until(empty + '?.dataset.empty === "true"')
  assert.notEqual(await evaluate('getComputedStyle(' + empty + ').borderRadius'), '0px')

  const capture = async path => {
    if (!path) return
    const rect = await evaluate(`(() => {
      const box = ${block}.getBoundingClientRect()
      return { x: Math.floor(box.left), y: Math.floor(box.top), width: Math.ceil(box.width), height: Math.ceil(box.height) }
    })()`)
    writeFileSync(path, (await win.webContents.capturePage(rect)).toPNG())
  }
  await move(await point(editor))
  await until('getComputedStyle(' + copy + ').opacity === "1"')
  const originalScheme = await evaluate('document.querySelector(\'meta[name="color-scheme"]\')?.content ?? null')
  async function scheme(value) {
    await evaluate(`(() => {
      const existing = document.querySelector('meta[name="color-scheme"]')
      if (${q(value)} === null) { existing?.remove(); return }
      const meta = existing ?? document.createElement('meta')
      meta.name = 'color-scheme'
      meta.content = ${q(value)}
      if (!existing) document.head.append(meta)
    })()`)
  }
  try {
    await scheme('light')
    await until('getComputedStyle(document.documentElement).colorScheme === "light"')
    const light = await evaluate(colors)
    assert.equal(new Set(light).size, 4)
    await capture(process.env.TOPIA_CODE_LIGHT_PREVIEW)
    await scheme('dark')
    await until('getComputedStyle(document.documentElement).colorScheme === "dark"')
    const dark = await evaluate(colors)
    assert.equal(new Set(dark).size, 4)
    assert.notDeepEqual(dark, light)
    await capture(process.env.TOPIA_CODE_DARK_PREVIEW)
  } finally {
    await scheme(originalScheme)
  }

  await evaluate('Object.defineProperty(navigator.clipboard, "writeText", { configurable: true, value: async value => { window.__copiedCode = value } })')
  try {
    await press(copy)
    await until('window.__copiedCode === ' + q(source))
    await until('Boolean(' + find(row(fixture.code) + ' [aria-label="已复制代码"]') + ')')
  } finally {
    await evaluate('delete navigator.clipboard.writeText; delete window.__copiedCode')
  }

  await press(editor)
  await until('document.activeElement === ' + editor)
  await evaluate(editor + '.setSelectionRange(0, 0)')
  await evaluate(editor + '.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }))')
  await until(preview + '?.parentElement.dataset.highlighted === undefined')
  await evaluate(editor + '.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }))')
  await until(preview + '?.parentElement.dataset.highlighted === "true"')
  await command('Input.insertText', { text: '// 新注释\n' })
  await until(stored + '.then(props => props.title[0][0].startsWith("// 新注释"))')
  await until(preview + '.querySelector(".hljs-comment").textContent === "// 新注释"')

  await evaluate(`(() => {
    const select = ${language}
    select.value = 'plain text'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await until(stored + '.then(props => props.language[0][0] === "plain text")')
  await until(preview + '?.parentElement.dataset.highlighted === undefined')
  await evaluate('window.topia.undo()')
  await until(preview + '?.parentElement.dataset.highlighted === "true"')

  await evaluate('window.topia.updateBlockProperties(' + q(fixture.code) + ', {title: [[Array(96).fill("let y = 42;").join("\\n") + "\\n"]]})')
  await until(editor + '?.scrollHeight > ' + editor + '?.clientHeight')
  await evaluate(editor + '.scrollTop = 350')
  await until('Number.parseFloat(' + preview + '.parentElement.style.getPropertyValue("--ln-code-scroll-y")) === -' + editor + '.scrollTop')
  assert.ok(await evaluate(editor + '.scrollTop > 0'))
}
