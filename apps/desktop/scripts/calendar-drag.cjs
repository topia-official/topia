// A week segment can cover several day cells. Use the grabbed day's column,
// not the center of the segment, and let the Electron harness deliver a native drag.
module.exports = async function dragCalendarDay({ evaluate, until, drag }, scope, rowId, fromDay, toDay) {
  const find = selector => 'document.querySelector(' + JSON.stringify(scope + ' ' + selector) + ')'
  const fromCell = find('[data-calendar-date="' + fromDay + '"]')
  const toCell = find('[data-calendar-date="' + toDay + '"]')
  const segments = 'Array.from(document.querySelectorAll(' +
    JSON.stringify(scope + ' [data-calendar-row="' + rowId + '"][draggable=true]') + '))'
  const segment = segments + '.find(s => s.dataset.segmentStart <= ' + JSON.stringify(fromDay) +
    ' && s.dataset.segmentEnd >= ' + JSON.stringify(fromDay) + ')'
  await until('Boolean(' + segment + ' && ' + fromCell + ' && ' + toCell + ')')
  const [from, to] = await evaluate(`(async () => {
    const chip = ${segment}, start = ${fromCell}, end = ${toCell}
    chip.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'})
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const s = chip.getBoundingClientRect(), a = start.getBoundingClientRect(), b = end.getBoundingClientRect()
    const from = {x:a.left + a.width / 2, y:s.top + s.height / 2}
    const to = {x:b.left + b.width / 2, y:b.bottom - 5}
    if (!chip.contains(document.elementFromPoint(from.x, from.y)) || !end.contains(document.elementFromPoint(to.x, to.y))) {
      throw Error('Calendar drag endpoint obscured: ' + JSON.stringify({from,to}))
    }
    return [from,to]
  })()`)
  await drag(from, to)
}
