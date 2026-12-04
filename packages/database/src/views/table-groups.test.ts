import { describe, expect, it } from 'vitest'
import { plainTextToRichText, type BlockRecord, type PropertySchema } from '@topia/core/shared'
import { groupTableRows, tableGroupMoveValue } from './table-groups.js'

function record(id: string, properties: BlockRecord['properties']): BlockRecord {
  return { id, properties, type: 'page', parent_id: 'collection', parent_table: 'collection', alive: true,
    content: [], format: {}, version: 1, created_time: 0, last_edited_time: 0 }
}

describe('table groups', () => {
  it('keeps group identity after a choice rename and counts only matching rows', () => {
    const choice: PropertySchema = { id: 'status', name: 'Status', type: 'status', options: [
      { id: 'one', value: 'Renamed', color: 'blue' }, { id: 'two', value: 'Waiting', color: 'gray' }
    ] }
    const a = record('a', { status: 'Renamed' })
    const b = record('b', { status: 'Waiting' })
    const empty = record('empty', {})
    const groups = groupTableRows({ property: 'status', collapsed: ['option:one'], hide_empty: true }, choice,
      [a, b, empty], [a, empty], { status: choice })
    expect(groups.map(group => [group.key, group.label, group.collapsed, group.rows.length])).toEqual([
      ['option:one', 'Renamed', true, 1], ['empty', 'No Status', false, 1]
    ])
  })

  it('groups dates by their start day and keeps the duration and clock time when moving a record', () => {
    const date: PropertySchema = { id: 'when', name: 'When', type: 'date' }
    const a = record('a', { when: { start: '2026-11-05T11:00', end: '2026-11-07T15:00', time_zone: 'UTC' } })
    const b = record('b', { when: { start: '2026-11-18' } })
    const groups = groupTableRows({ property: 'when' }, date, [a, b], [a, b], { when: date })
    expect(groups.map(group => group.label)).toEqual(['2026-11-05', '2026-11-18'])
    expect(tableGroupMoveValue(a, date, groups[1])).toEqual({ start: '2026-11-18T11:00', end: '2026-11-20T15:00', time_zone: 'UTC' })
  })

  it('sorts numbers numerically and supplies rich text when adding to a title group', () => {
    const rank: PropertySchema = { id: 'rank', name: 'Rank', type: 'number' }
    const title: PropertySchema = { id: 'title', name: 'Name', type: 'title' }
    const a = record('a', { title: plainTextToRichText('标题'), rank: -1 })
    const b = record('b', { title: plainTextToRichText('Other'), rank: -19 })
    const c = record('c', { rank: 0 })
    const rows = [a, b, c]
    const groups = groupTableRows({ property: 'rank' }, rank, rows, rows, { rank })
    expect(groups.map(group => group.label)).toEqual(['-19', '-1', '0'])
    const titled = groupTableRows({ property: 'title' }, title, rows, rows, { title })
    expect(titled.find(group => group.label === '标题')?.initialProperties).toEqual({ title: plainTextToRichText('标题') })
  })
})
