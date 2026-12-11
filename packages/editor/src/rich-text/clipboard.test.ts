// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { ClipboardParagraph, DateMention } from '@topia/core/shared'
import { readRichClipboard, writeRichClipboard } from './clipboard.js'

function transfer(html = '', plain = '') {
  const fields = new Map([['text/html', html], ['text/plain', plain]])
  return { getData: (key: string) => fields.get(key) ?? '', setData: (key: string, value: string) => fields.set(key, value) } as DataTransfer
}

describe('rich clipboard', () => {
  it('interprets Markdown in unformatted external HTML and preserves native literal content', () => {
    const html = '<p>**大注** 和 1**°**</p><p><code>**源码**</code></p>'
    expect(readRichClipboard(transfer(html), true)).toEqual([
      { type: 'text', title: [['大注', [['b']]], [' 和 1'], ['°', [['b']]]] },
      { type: 'text', title: [['**源码**', [['c']]]] }
    ])
    const data = transfer()
    const literal: ClipboardParagraph[] = [{ type: 'text', title: [['**大注**']] }]
    writeRichClipboard(data, literal)
    expect(readRichClipboard(data, true)).toEqual(literal)
  })

  it('keeps web bookmarks as blocks on rich paste and drops invalid bookmark semantics', () => {
    const blocks: ClipboardParagraph[] = [{ type: 'bookmark', title: [['网页', [['a', 'https://example.org/?x=1&y=2']]]] }]
    const data = transfer()
    writeRichClipboard(data, blocks)
    expect(readRichClipboard(data)).toEqual(blocks)
    expect(readRichClipboard(transfer('<p data-ln-type="bookmark"><a href="mailto:a@example.org">单独文字</a></p>'))?.[0].type)
      .toBe('text')
    expect(readRichClipboard(transfer('<p data-ln-type="bookmark"><a href="javascript:alert(1)">危险网址</a></p>')))
      .toEqual([{ type: 'text', title: [['危险网址']] }])
  })

  it('keeps trusted font IDs and CSS font stacks alongside other inline marks', () => {
    const data = transfer()
    const content: ClipboardParagraph[] = [{ type: 'text', title: [['原文 '], ['楷体', [['b'], ['f', 'cjkKai']]]] }]
    writeRichClipboard(data, content)
    expect(data.getData('text/html')).toContain('data-ln-font="cjkKai"')
    expect(data.getData('text/html')).toContain('font-family:')
    expect(readRichClipboard(data)).toEqual(content)
    expect(readRichClipboard(transfer('<p><span data-ln-font="invalid" style="font-family:Unknown">原文</span></p>')))
      .toEqual([{ type: 'text', title: [['原文']] }])
  })

  it('preserves standalone page links without accepting a link block with missing metadata', () => {
    const id = '5054173b-6923-47ea-9462-c40279f04689'
    const blocks: ClipboardParagraph[] = [{ type: 'link_to_page', title: [['目标页', [['p', id, '目标页']]]] }]
    const data = transfer()
    writeRichClipboard(data, blocks)
    expect(readRichClipboard(data)).toEqual(blocks)
    expect(readRichClipboard(transfer('<p data-ln-type="link_to_page">无目标</p>')))
      .toEqual([{ type: 'text', title: [['无目标']] }])
  })

  it('preserves an inline date range without adding date metadata to adjacent text', () => {
    const date: DateMention = { type: 'datetimerange', start_date: '2026-12-03', end_date: '2026-12-05', start_time: '09:00', end_time: '10:30' }
    const content: ClipboardParagraph[] = [{ type: 'text', title: [['会议 '], ['12 月 3–5 日', [['d', date]]], [' 见附件']] }]
    const data = transfer()
    writeRichClipboard(data, content)
    expect(data.getData('text/html')).toContain('datetime="2026-12-03"')
    expect(readRichClipboard(data)).toEqual(content)
    expect(readRichClipboard(transfer('<time data-ln-date=invalid>日期</time>'))).toEqual([{ type: 'text', title: [['日期']] }])
  })

  it('round-trips multi-block marks, Unicode whitespace, list levels and task state through semantic HTML', () => {
    const paragraphs: ClipboardParagraph[] = [
      { type: 'header', title: [[' 项目 👩🏽‍💻  ', [['b'], ['_']]]] },
      { type: 'bulleted_list', title: [['中文', [['i'], ['s']]]] },
      { type: 'to_do', checked: true, depth: 1, title: [['a\nb', [['c']]]] },
      { type: 'numbered_list', depth: 2, format: {list_format: 'letters'}, title: [['规格', [['h', 'blue_background'], ['a', 'https://example.org/spec?a=1&b=2']]]] },
      { type: 'to_do', checked: false, depth: 1, title: [] },
      { type: 'quote', title: [['“引文”']] },
      { type: 'text', title: [] },
      { type: 'text', title: [['\n']] },
      { type: 'text', title: [['\t末尾  \n\n']] }
    ]
    const data = transfer()
    writeRichClipboard(data, paragraphs)
    expect(data.getData('text/plain')).toBe(' 项目 👩🏽‍💻  \n中文\na\nb\n规格\n\n“引文”\n\n\n\n\t末尾  \n\n')
    const template = document.createElement('template')
    template.innerHTML = data.getData('text/html')
    expect(template.content.querySelector('h1 strong u')?.textContent).toContain('项目')
    expect(template.content.querySelector('ul > li > ul > li > ol > li a')?.getAttribute('href')).toBe('https://example.org/spec?a=1&b=2')
    expect(template.content.querySelectorAll('input[type=checkbox][checked]')).toHaveLength(1)
    expect(readRichClipboard(data)).toEqual(paragraphs)
  })

  it('reads pasted lists with separate sibling lists, checkboxes and nested paragraph wrappers', () => {
    const html = '<h2>进度</h2><ul class="to-do-list">\n<li><span class="checkbox checkbox-on"></span> 整理' +
      '<ol><li><p>A</p></li><li>B</li></ol></li><li><input type=checkbox> 校对</li></ul>' +
      '<blockquote><p><span style="font-weight:700;color:blue">注意</span>  <del>旧</del></p></blockquote>'
    expect(readRichClipboard(transfer(html))).toEqual([
      { type: 'sub_header', title: [['进度']] }, { type: 'to_do', checked: true, title: [['整理']] },
      { type: 'numbered_list', depth: 1, title: [['A']] }, { type: 'numbered_list', depth: 1, title: [['B']] },
      { type: 'to_do', checked: false, title: [['校对']] },
      { type: 'quote', title: [['注意', [['b'], ['h', 'blue']]], [' '], ['旧', [['s']]]] }
    ])
  })

  it('keeps line breaks within paragraphs, browser filler paragraphs and indented HTML boundaries distinct', () => {
    expect(readRichClipboard(transfer(' <div> A <span> B </span> C<br> D<br><br>E</div>\n<p><br></p><p></p>'))).toEqual([
      { type: 'text', title: [['A B C\nD\n\nE']] }, { type: 'text', title: [] }, { type: 'text', title: [] }
    ])
  })

  it('preserves columns, empty cells, row boundaries and inline formatting when pasting a table', () => {
    const html = '<p>前文</p><table><tr><th>甲</th><th></th><th>乙</th></tr>' +
      '<tr><td><p><b>x</b></p><p>y</p></td><td>z</td><td><br></td></tr></table><p>后文</p>'
    expect(readRichClipboard(transfer(html))).toEqual([
      { type: 'text', title: [['前文']] },
      { type: 'table', title: [['甲\t\t乙\n"x\ny"\tz\t']], table: {
        columns: [{}, {}, {}], headerRow: true, headerColumn: false, fitWidth: false, merges: [],
        rows: [[{ value: [['甲']] }, { value: [] }, { value: [['乙']] }],
          [{ value: [['x', [['b']]], ['\ny']] }, { value: [['z']] }, { value: [] }]]
      } },
      { type: 'text', title: [['后文']] }
    ])
  })

  it('places merged cells into the correct grid positions within their row groups', () => {
    const html = '<table><thead><tr><td colspan="2">标题</td></tr></thead>' +
      '<tbody><tr><th scope="row" rowspan="0">分组</th><td>A</td></tr><tr><td>B</td></tr></tbody>' +
      '<tbody><tr><td>C</td><td>D</td></tr></tbody></table>'
    expect(readRichClipboard(transfer(html))).toMatchObject([{ type: 'table', table: {
      headerRow: true,
      rows: [[{ value: [['标题']] }, { value: [] }], [{ value: [['分组']] }, { value: [['A']] }],
        [{ value: [] }, { value: [['B']] }], [{ value: [['C']] }, { value: [['D']] }]],
      merges: [{ top: 0, bottom: 0, left: 0, right: 1 }, { top: 1, bottom: 2, left: 0, right: 0 }]
    } }])
  })

  it('retains visible mention text while omitting IDs, local URLs, unsafe links and resource markup', () => {
    const data = transfer()
    writeRichClipboard(data, [{ type: 'text', title: [
      ['项目', [['p', 'private-id'], ['a', 'https://example.org/private-id'], ['b']]],
      ['<img src=x>', [['a', 'javascript:alert(1)'], ['h', 'x" onload="x']]]
    ] }])
    expect(data.getData('text/html')).not.toMatch(/private-id|javascript:|onload|<img/)
    expect(readRichClipboard(data)).toEqual([{ type: 'text', title: [['项目', [['b']]], ['<img src=x>']] }])
    expect(readRichClipboard(transfer('<script>bad()</script><iframe src="https://invalid.test/frame"></iframe>' +
      '<a href="topia://other">本地</a><span data-ln-mention-page="id"><a href="https://invalid.test/page">提及</a></span>' +
      '<img src="https://invalid.test/image" onerror="bad()" alt="照片"><unknown>标题</unknown><b hidden>秘密</b>'))).toEqual([
      { type: 'text', title: [['本地提及照片标题']] }
    ])
  })

  it('keeps nested list depth through a layout wrapper and ignores editor-only trailing breaks', () => {
    const html = '<ul><li><div>Parent<ul><li>Child<br><br class="ProseMirror-trailingBreak"></li></ul></div></li></ul>'
    expect(readRichClipboard(transfer(html))).toEqual([
      { type: 'bulleted_list', title: [['Parent']] }, { type: 'bulleted_list', depth: 1, title: [['Child\n']] }
    ])
  })

  it('round-trips empty list parents with typed non-list children', () => {
    const blocks: ClipboardParagraph[] = [
      { type: 'numbered_list', title: [] }, { type: 'text', title: [['子段']], depth: 1 },
      { type: 'toggle_header_1', title: [['折叠标题']] }, { type: 'callout', title: [['子提示']], depth: 1 }
    ]
    const data = transfer()
    writeRichClipboard(data, blocks)
    expect(readRichClipboard(data)).toEqual(blocks)
  })

  it('preserves internal links and mentions through rich copy with a validated workspace URL', () => {
    const page = 'c8385589-6d0a-45dd-b3b9-312cae7443bb'
    const block = '07e79914-6876-4e85-9362-e8caec8a4dde'
    const content: ClipboardParagraph[] = [{ type: 'text', title: [['项目', [['p', page, '项目']]], [' '],
      ['段落', [['b'], ['a', 'topia://' + page + '#' + block]]]] }]
    const data = transfer()
    writeRichClipboard(data, content)
    expect(readRichClipboard(data)).toEqual(content)
    expect(readRichClipboard(transfer('<span data-ln-workspace-link="javascript:alert(1)">plain</span>')))
      .toEqual([{ type: 'text', title: [['plain']] }])
  })

  it('prefers usable HTML and otherwise falls back to plain Unicode paragraphs and trailing blanks', () => {
    expect(readRichClipboard(transfer('<style>body{}</style>', '甲\r\n\r\n乙\u2029'))).toEqual([
      { type: 'text', title: [['甲']] }, { type: 'text', title: [] }, { type: 'text', title: [['乙']] }, { type: 'text', title: [] }
    ])
    expect(readRichClipboard(transfer('<p></p>', 'fallback'))).toEqual([{ type: 'text', title: [] }])
    expect(readRichClipboard(transfer())).toBeUndefined()
  })
})
