export type Flyout = 'none' | 'turnInto' | 'color'

export function createSubmenuHover() {
  let pending: { target: Flyout; timer: ReturnType<typeof setTimeout> } | undefined

  function cancel() {
    if (pending) clearTimeout(pending.timer)
    pending = undefined
  }

  function schedule(target: Flyout, apply: () => void) {
    if (pending?.target === target) return
    cancel()
    const timer = setTimeout(() => {
      pending = undefined
      apply()
    }, 180)
    pending = { target, timer }
  }

  return { schedule, cancel }
}
