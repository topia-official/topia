import { describe, expect, it } from 'vitest'
import { planPropertyConversion, type ConvertiblePropertyType } from './property-conversion.js'
import type { BlockRecord } from '../types/block.js'
import type { PropertySchema, PropertyType } from '../types/collection.js'

const prop = (type: PropertyType): PropertySchema => ({id: 'p', name: '字段', type})

function row(value: unknown, i = 0): BlockRecord {
  return {id: String(i), properties: value === undefined ? {} : {p: value}, type: 'page', parent_table: 'collection',
    parent_id: 'db', content: [], format: {}, alive: true, version: 1, created_time: 0, last_edited_time: 0}
}

function conversion(source: PropertyType, target: PropertyType, ...values: unknown[]) {
  const plan = planPropertyConversion(prop(source), target, values.map(row))
  const output = [...values]
  for (const change of plan.changes) output[Number(change.rowId)] = change.value
  return {output, ...plan}
}

describe('property conversion values', () => {
  it.each(['text', 'url', 'email', 'phone_number'] as const)('retains exact Unicode text for %s', target => {
    const values = ['  中文，保留标点。\n下一行📝  ', '部门+通知@例子.公司', '+86 010-1234']
    const plan = conversion('select', target, ...values)
    expect(plan.output).toEqual(values)
    expect(plan).toMatchObject({rowsAffected: 3, valuesCleared: 0, changes: []})
  })

  it('requires the whole decimal and rejects precision loss, overflow and underflow', () => {
    const good = [' +42 ', '-.5', '1.2e-3', '0', '0.1000']
    const bad = ['   ', '12元', '1,234', '0x10', 'NaN', 'Infinity', '9007199254740993',
      '0.123456789012345678901', '1e999', '1e-999', '1.2.3']
    const plan = conversion('text', 'number', ...good, ...bad)
    expect(plan.valuesCleared).toBe(bad.length)
    expect(plan.output).toEqual([42, -0.5, 0.0012, 0, 0.1, ...bad.map(() => null)])
  })

  it('distinguishes explicit true/false in both languages from unknown labels', () => {
    const result = conversion('text', 'checkbox', ' 是 ', '否', 'CHECKED', '☐', '1', '0', 'true-ish', '进行中')
    expect(result.output).toEqual([true, false, true, false, true, false, null, null])
    expect(result.valuesCleared).toBe(2)
    expect(conversion('number', 'checkbox', 0, 1, -1, 2).output).toEqual([false, true, null, null])
    expect(conversion('checkbox', 'number', true, false).output).toEqual([1, 0])
    expect(conversion('checkbox', 'text', false).output).toEqual(['false'])
  })

  it('round-trips ISO ranges including offsets and named zones, and rejects invalid calendar days', () => {
    const range = {start: '2024-02-29T19:30:00+08:00', end: '2024-03-01T01:15:00+08:00', time_zone: 'Asia/Shanghai'}
    const date = conversion('date', 'text', range, {start: '2025-01-02'}, '2026-07-01')
    expect(date.output).toEqual(['2024-02-29T19:30:00+08:00 → 2024-03-01T01:15:00+08:00 [Asia/Shanghai]',
      '2025-01-02', '2026-07-01'])
    expect(conversion('text', 'date', ...date.output).output).toEqual([range, {start:'2025-01-02'}, {start:'2026-07-01'}])
    const invalid = ['2025-02-29', '2025-02-31T08:00:00Z', '2025-03-02 → 2025-03-01', '2026-01-01T24:00Z', 'tomorrow']
    expect(conversion('text', 'date', ...invalid).valuesCleared).toBe(invalid.length)
    expect(conversion('date', 'text', {...range, reminder: '提前提醒'}).valuesCleared).toBe(1)
  })

  it.each(['select', 'status', 'number', 'checkbox', 'date', 'url', 'email', 'phone_number'] as ConvertiblePropertyType[])(
    'does not choose an arbitrary label when converting multiple labels to %s', type => {
      expect(conversion('multi_select', type, ['甲', '乙'])).toMatchObject({output: [null], valuesCleared: 1})
    })

  it('round-trips label punctuation, quotes, line breaks and edge whitespace through text', () => {
    const values = [['设计', '开发'], ['研发,测试'], [' [方案] ', '“引号”', '换\n行', '"原文"']]
    const text = conversion('multi_select', 'text', ...values)
    expect(text.output[0]).toBe('设计, 开发')
    expect(conversion('text', 'multi_select', ...text.output).output).toEqual(values)
    expect(conversion('text', 'multi_select', '甲, 甲', '["A","A"]').output).toEqual([['甲, 甲'], ['["A","A"]']])
    expect(conversion('select', 'multi_select', '研发,测试').output).toEqual([['研发,测试']])
    expect(conversion('multi_select', 'status', ['已完成']).output).toEqual(['已完成'])
  })

  it('retains existing option IDs/colors and group membership, deterministically allocates new IDs', () => {
    const existing = [{id:'p_option_2', value:'归档', color:'purple'}, {id:'a', value:'开发', color:'blue'}]
    const groups = [{id:'s', name:'排期中', color:'pink', optionIds:['a', 'p_option_2']}]
    const source = {...prop('select'), options: existing, groups}
    const rows = ['甲', '乙', '开发', '甲'].map(row)
    const next = planPropertyConversion(source, 'status', rows).property
    expect(next.options?.slice(0, 2)).toEqual(existing)
    expect(new Set(next.options?.map(option => option.id)).size).toBe(4)
    expect(next.groups?.[0].optionIds).toEqual([...groups[0].optionIds, ...next.options!.slice(2).map(option => option.id)])
    expect(next).toEqual(planPropertyConversion(source, 'status', [...rows].reverse()).property)
    expect(groups[0].optionIds).toEqual(['a', 'p_option_2'])
    expect(existing).toHaveLength(2)
    const intermediate = planPropertyConversion(next, 'text', rows).property
    expect(planPropertyConversion(intermediate, 'select', rows).property.options).toEqual(next.options)
  })

  it('skips missing and null cells, normalizes explicit empties, and includes trashed rows', () => {
    const trashed = {...row('无法识别', 3), alive: false}
    const rows = [row(undefined), row(null, 1), row('', 2), trashed]
    expect(planPropertyConversion(prop('text'), 'number', rows)).toMatchObject({
      rowsAffected: 2, valuesCleared: 1, atRisk: [{id:'3',raw:'无法识别'}], changes: [
        {rowId:'2',propertyId:'p',value:null}, {rowId:'3',propertyId:'p',value:null}
      ]
    })
    expect(planPropertyConversion(prop('text'), 'text', rows)).toMatchObject({changes: [], atRisk: [], rowsAffected: 0, valuesCleared: 0})
    expect(() => planPropertyConversion(prop('formula'), 'formula', [])).toThrow(/unsupported/i)
    expect(() => planPropertyConversion(prop('title'), 'text', [])).toThrow(/unsupported/i)
    expect(() => planPropertyConversion(prop('text'), 'rollup', [])).toThrow(/unsupported/i)
  })
})
