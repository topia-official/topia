import { afterEach, expect, it, vi } from 'vitest'
import { createSubmenuHover } from './submenu-hover.js'

afterEach(() => { vi.useRealTimers() })

it('gives diagonal travel a grace period and cancels a switch on submenu entry', () => {
  vi.useFakeTimers()
  const hover = createSubmenuHover()
  const apply = vi.fn()
  hover.schedule('color', apply)
  vi.advanceTimersByTime(120)
  expect(apply).not.toHaveBeenCalled()
  hover.cancel()
  vi.runAllTimers()
  expect(apply).not.toHaveBeenCalled()
})

it('keeps the first deadline while moving within a row and replaces an obsolete exit', () => {
  vi.useFakeTimers()
  const hover = createSubmenuHover()
  const exit = vi.fn(), switchRow = vi.fn()
  hover.schedule('none', exit)
  vi.advanceTimersByTime(100)
  hover.schedule('turnInto', switchRow)
  vi.advanceTimersByTime(120)
  hover.schedule('turnInto', switchRow)
  vi.advanceTimersByTime(60)
  expect(exit).not.toHaveBeenCalled()
  expect(switchRow).toHaveBeenCalledTimes(1)
})
