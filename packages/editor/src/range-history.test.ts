import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { TopiaEngine, richTextToPlainText } from '@topia/core'
import { bindRangeHistory } from './range-history.js'

function shortcut(shiftKey = false) {
  return Object.assign(new Event('keydown', { cancelable: true }), { key: 'z', metaKey: true, shiftKey })
}

it.each(['before commit', 'before IPC reply', 'before focus transfer'])(
  'routes undo %s from the selection textarea to one workspace transaction', async phase => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-range-history-'))
    const engine = new TopiaEngine({ workspaceDir: dir })
    try {
      const parentId = engine.getSpaces()[0].pages[0]
      const lines = ['清晨记下想法', '午后核对记录', '傍晚整理笔记']
      const ids = lines.map(title => engine.createBlock({ parentId, type: 'text', title }).id)
      const read = () => engine.getBlock(parentId)!.content.slice(-3).map(id =>
        richTextToPlainText(engine.getBlock(id)!.properties.title))
      const paste = () => engine.replaceTextRange(ids, 2, 2, '合并甲\n\n合并乙')
      const reply = Promise.withResolvers<void>()
      const bridge = new EventTarget()
      let pending: Promise<void> | null = reply.promise
      const run = vi.fn((redo: boolean) => redo ? engine.redo() : engine.undo())
      bindRangeHistory(bridge, () => pending, run)
      if (phase !== 'before commit') paste()
      if (phase === 'before focus transfer') pending = null
      expect(bridge.dispatchEvent(shortcut())).toBe(false)
      if (pending) expect(run).not.toHaveBeenCalled()
      if (phase === 'before commit') paste()
      reply.resolve()
      await reply.promise
      expect(run).toHaveBeenCalledTimes(1)
      expect(read()).toEqual(lines)
      pending = null
      expect(bridge.dispatchEvent(shortcut(true))).toBe(false)
      expect(read()).toEqual(['清晨合并甲', '', '合并乙整理笔记'])
    } finally {
      engine.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
)

it('claims the native menu command and leaves earlier edits intact on paste failure', async () => {
  const reply = Promise.withResolvers<void>()
  const run = vi.fn()
  const bridge = new EventTarget()
  const cleanup = bindRangeHistory(bridge, () => reply.promise, run)
  const menu = () => new Event('topia:workspace-undo', { cancelable: true })
  expect(bridge.dispatchEvent(menu())).toBe(false)
  reply.reject(new Error('rejected paste'))
  await reply.promise.catch(() => {})
  expect(run).not.toHaveBeenCalled()
  cleanup()
  expect(bridge.dispatchEvent(menu())).toBe(true)
})
