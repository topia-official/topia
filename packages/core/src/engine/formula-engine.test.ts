import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  computeRollupValue,
  computeColumnAggregation,
  queryDatabaseRows,
  evaluateFormula,
  formulaPropertyReference,
  getRowPropertyRawValue,
  validateFormula,
  type PropertySchema,
  TopiaEngine
} from '../index.js'

describe('Formula 2.0, Bidirectional Relation & Rollup', () => {
  let tmpDir: string
  let engine: TopiaEngine

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'topia-m3-test-'))
    engine = new TopiaEngine({ workspaceDir: tmpDir })
  })

  afterEach(() => {
    engine.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('validates syntax and references without requiring a sample row', () => {
    const schema = {
      amount: { id: 'amount', type: 'number', name: '实际 "金额" \\ 本月' },
      net: { id: 'net', type: 'formula', name: 'Net', formula: { expression: 'prop("A")' } },
      a: { id: 'a', type: 'formula', name: 'A', formula: { expression: '' } }
    } satisfies Record<string, PropertySchema>
    const reference = formulaPropertyReference(schema.amount, schema)
    expect(validateFormula(reference + '.round()', schema)).toBeUndefined()
    expect(validateFormula('or(false, and(true, true))', schema)).toBeUndefined()
    expect(validateFormula('  \n  prop("Missing")', schema)).toEqual({ offset: 5, message: 'Unknown property: Missing' })
    expect(validateFormula('round(4', schema)).toEqual({ offset: 7, message: 'Expected ")"' })
    expect(validateFormula('prop(false)', schema)?.message).toBe('Expected prop("name")')
    expect(validateFormula('if(true, 1)', schema)?.message).toMatch(/Expected if/)
    expect(validateFormula('mystery()', schema)?.message).toMatch(/Unknown function/)
    expect(validateFormula('prop("Net")', schema, 'a')?.message).toBe('Circular formula reference: A')
    expect(validateFormula('prop("A")', schema, 'a')?.message).toBe('Circular formula reference: A')
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Amounts', schema })
    const row = engine.createDatabaseRow(collection.id, { amount: 7.5 }, 'April')
    expect(evaluateFormula(reference, { row, schema }).value).toBe(7.5)
    expect(evaluateFormula('or(false, and(true, true))', { row, schema }).value).toBe(true)
  })

  it('writes only the edited formula, rejects stale drafts, and preserves independent schema updates on undo', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Formula writes' })
    const formula = (expression: string) => ({ id: 'score', name: 'Score', type: 'formula', formula: { expression } }) satisfies PropertySchema
    const schema = () => engine.getDatabaseBundle(collection.id)!.collection.schema
    expect(() => engine.createDatabaseFormula(collection.id, formula('prop("Score")'))).toThrow(/Circular/)
    expect(schema().score).toBeUndefined()
    engine.createDatabaseFormula(collection.id, formula('1'))
    engine.addDatabaseProperty(collection.id, { id: 'notes', name: 'Notes', type: 'text' })
    expect(() => engine.updateDatabaseFormula(collection.id, 'score', 'prop("Unlisted")', '1')).toThrow(/Unknown property/)
    engine.updateDatabaseFormula(collection.id, 'score', '2', '1')
    expect(() => engine.updateDatabaseFormula(collection.id, 'score', '3', '1')).toThrow(/Formula changed/)
    expect(schema().score.formula?.expression).toBe('2')
    expect(schema().notes.name).toBe('Notes')
    engine.undo()
    expect(schema().score.formula?.expression).toBe('1')
    expect(schema().notes.name).toBe('Notes')
    engine.redo()
    expect(schema().score.formula?.expression).toBe('2')
    engine.updateDatabaseFormula(collection.id, 'score', '', '2')
    expect(schema().score.formula?.expression).toBe('')
  })

  it('rewrites static references on rename while preserving string literals, IDs, and invalid legacy source', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Renames', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      amount: { id: 'amount', name: 'Cost', type: 'number' }
    } })
    const row = engine.createDatabaseRow(collection.id, { amount: 5 }, 'June')
    const formula = (id: string, expression: string) => ({ id, name: id, type: 'formula', formula: { expression } }) satisfies PropertySchema
    const expression = 'prop ( "cOsT" ) + ("Cost").prop() + prop(( "Cost" )) + Cost + amount + prop("amount")'
    const label = 'concat("Cost", format(prop("Cost")))'
    const invalid = 'prop("Cost") +'
    engine.createDatabaseFormula(collection.id, formula('total', expression))
    engine.createDatabaseFormula(collection.id, formula('label', label))
    engine.createDatabaseFormula(collection.id, formula('guarded', 'if(false, prop("Cost"), 1)'))
    engine.addDatabaseProperty(collection.id, formula('legacy', invalid))
    const schema = () => engine.getDatabaseBundle(collection.id)!.collection.schema
    const value = (id: string) => getRowPropertyRawValue(row, id, schema())
    const newName = '实付 "金额" \\ 本月'
    expect(value('total')).toBe(30)
    engine.renameDatabaseProperty(collection.id, 'amount', '  ' + newName + '  ', 'Cost')
    const quoted = JSON.stringify(newName)
    expect(schema().amount.name).toBe(newName)
    expect(schema().total.formula?.expression).toBe(
      'prop ( ' + quoted + ' ) + (' + quoted + ').prop() + prop(( ' + quoted + ' )) + prop(' + quoted + ') + amount + prop("amount")'
    )
    expect(schema().label.formula?.expression).toBe('concat("Cost", format(prop(' + quoted + ')))')
    expect(schema().guarded.formula?.expression).toBe('if(false, prop(' + quoted + '), 1)')
    expect(schema().legacy.formula?.expression).toBe(invalid)
    expect(value('total')).toBe(30)
    expect(value('label')).toBe('Cost5')
    expect(() => engine.renameDatabaseProperty(collection.id, 'amount', 'Stale', 'Cost')).toThrow(/name changed/)
    engine.undo()
    expect(schema().amount.name).toBe('Cost')
    expect(schema().total.formula?.expression).toBe(expression)
    expect(schema().label.formula?.expression).toBe(label)
    expect(value('total')).toBe(30)
    engine.redo()
    expect(schema().amount.name).toBe(newName)
    expect(value('total')).toBe(30)
  })

  it('preserves the identity of both referenced properties when their names collide', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Colliding names', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      first: { id: 'first', name: 'Subtotal', type: 'number' },
      second: { id: 'second', name: 'Gross', type: 'number' }
    } })
    const row = engine.createDatabaseRow(collection.id, { first: 2, second: 7 }, 'July')
    engine.createDatabaseFormula(collection.id, {
      id: 'result', name: 'Difference', type: 'formula', formula: { expression: 'prop("Gross") - prop("Subtotal")' }
    })
    engine.renameDatabaseProperty(collection.id, 'first', 'Gross', 'Subtotal')
    const schema = engine.getDatabaseBundle(collection.id)!.collection.schema
    expect(schema.result.formula?.expression).toBe('prop("second") - prop("Gross")')
    expect(getRowPropertyRawValue(row, 'result', schema)).toBe(5)
  })

  it('evaluates only selected conditional branches while checking their syntax and references', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Guarded formulas' })
    const row = engine.createDatabaseRow(collection.id, {}, 'Example')
    const schema = {
      ...collection.schema,
      optional: { id: 'optional', name: 'Optional', type: 'formula',
        formula: { expression: 'dateAdd(parseDate("2026-01-31"), 1, "invalid unit")' } }
    } satisfies Record<string, PropertySchema>
    const unavailable = 'prop("Optional")'
    const run = (expression: string) => evaluateFormula(expression, { row, schema })
    const cases: [string, unknown][] = [
      ['if(false, ' + unavailable + ', "fallback")', 'fallback'],
      ['true.if(12, ' + unavailable + ')', 12],
      ['ifs(false, ' + unavailable + ', true, 3, ' + unavailable + ', ' + unavailable + ', ' + unavailable + ')', 3],
      ['false.ifs(' + unavailable + ', "last")', 'last'],
      ['ifs(false, ' + unavailable + ')', null],
      ['false ? ' + unavailable + ' : true ? 4 : ' + unavailable, 4],
      ['true || false && ' + unavailable, true],
      ['false && ' + unavailable + ' || true', true],
      ['or(true, ' + unavailable + ')', true],
      ['false.and(' + unavailable + ')', false],
      ['if(true, [1, 2, 3], ' + unavailable + ').length()', 3],
      ['3 + if(false, ' + unavailable + ', 2) * 7', 17]
    ]
    for (const [expression, value] of cases) {
      expect(validateFormula(expression, schema), expression).toBeUndefined()
      const result = run(expression)
      expect(result.error, expression).toBeUndefined()
      expect(result.value, expression).toEqual(value)
    }
    expect(run('if(true, ' + unavailable + ', "fallback")').error).toContain('Unknown date unit')
    expect(run('ifs(false, 1, ' + unavailable + ')').error).toContain('Unknown date unit')
    expect(run('true && ' + unavailable).error).toContain('Unknown date unit')
    expect(run('false || ' + unavailable).error).toContain('Unknown date unit')
    expect(run('if(true, 1, 2 + )').error).toContain('Unexpected token')
    expect(validateFormula('true ? 1 : prop("Renamed")', schema)?.message).toContain('Unknown property')
    expect(validateFormula('or(true, missingFunction())', schema)?.message).toContain('Unknown function')
    expect(validateFormula('if(false, prop("Optional"), 1)', schema, 'optional')?.message).toContain('Circular')
  })

  it('binds variables lexically and evaluates list callbacks with their own item and index', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'List formulas', schema: {
      threshold: { id: 'threshold', name: 'Threshold', type: 'number' },
      current: { id: 'current', name: 'current', type: 'number' }
    } })
    const row = engine.createDatabaseRow(collection.id, { threshold: 3, current: 10 }, 'Example')
    const schema = collection.schema
    const cases: [string, unknown][] = [
      ['let(阈值, prop("Threshold") + 1, [2, 5, 7].filter(current > 阈值).map(current * 2 + index))', [10, 15]],
      ['lets(Threshold, 5, adjusted, Threshold + 2, adjusted + prop("Threshold"))', 10],
      ['let(x, 2, let(x, x + 1, x) * 10 + x)', 32],
      ['[10, 20].map(let(outer, current, [1, 2].map(outer + current + index))).flat()', [11, 13, 21, 23]],
      ['[1].map(current + prop("current")).first()', 11],
      ['map([4, 9], current - index).join(",")', '4,8'],
      ['find([1, 5, 7], current > 3)', 5],
      ['find([1], current > 3)', null],
      ['[1, 5, 7].findIndex(current == 7)', 2],
      ['findIndex([], current == 7)', -1],
      ['some([1, 2], current == 1 || dateAdd(today(), 1, "invalid"))', true],
      ['every([1, 2], current > 1 && dateAdd(today(), 1, "invalid"))', false],
      ['[1, 2, 3].reverse().slice(0, 2).at(1)', 2],
      ['concat([1, 2], [3]).map(current + 1)', [2, 3, 4]],
      ['"周一,周二".split(",").at(1)', '周二'],
      ['let(done, [true, false, true].filter(current).length(), "🟢".repeat(done) + repeat("⚪️", 3 - done))', '🟢🟢⚪️'],
      ['repeat("x", -3)', '']
    ]
    for (const [expression, value] of cases) {
      expect(validateFormula(expression, schema), expression).toBeUndefined()
      const result = evaluateFormula(expression, { row, schema })
      expect(result.error, expression).toBeUndefined()
      expect(result.value, expression).toEqual(value)
    }
    expect(validateFormula('let(x, 1, x) + x', schema)?.message).toContain('Unknown property')
    expect(validateFormula('[].map(prop("Missing"))', schema)?.message).toContain('Unknown property')
    expect(validateFormula('lets(x, 1, y, 2)', schema)?.message).toContain('Expected')
    expect(validateFormula('let("x", 1, 2)', schema)?.message).toContain('variable name')
    expect(evaluateFormula('map(123, current)', { row, schema }).error).toContain('expects a list')
    expect(evaluateFormula('repeat("x", 100001)', { row, schema }).error).toContain('too long')
    expect(evaluateFormula('map([], current + )', { row, schema }).error).toContain('Unexpected token')
  })

  it('renames property references in scoped expressions without rewriting local variables', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Scoped names', schema: {
      limit: { id: 'limit', name: 'Limit', type: 'number' },
      current: { id: 'current', name: 'current', type: 'number' }
    } })
    const row = engine.createDatabaseRow(collection.id, { limit: 2, current: 7 }, 'Example')
    const expression = 'let(Limit, Limit + 1, [4, 5].map(current + Limit + prop("Limit"))).sum() + current'
    engine.createDatabaseFormula(collection.id, {
      id: 'result', name: 'Result', type: 'formula', formula: { expression }
    })
    engine.renameDatabaseProperty(collection.id, 'limit', '数量', 'Limit')
    engine.renameDatabaseProperty(collection.id, 'current', 'Outside current', 'current')
    const schema = engine.getDatabaseBundle(collection.id)!.collection.schema
    expect(schema.result.formula?.expression)
      .toBe('let(Limit, prop("数量") + 1, [4, 5].map(current + Limit + prop("数量"))).sum() + current')
    expect(getRowPropertyRawValue(row, 'result', schema)).toBe(26)
  })

  it('projects fields from linked pages, follows nested relations, and keeps cross-database references on rename', () => {
    const space = engine.getSpaces()[0]
    const suppliers = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Suppliers' }).collection
    const supplier = engine.createDatabaseRow(suppliers.id, {}, '海风供应商')
    const unused = engine.createDatabaseRow(suppliers.id, {}, 'Unrelated')
    const items = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Items', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      amount: { id: 'amount', name: '金额', type: 'number' },
      status: { id: 'status', name: '状态', type: 'select' },
      supplier: { id: 'supplier', name: '供应商', type: 'relation', relation: { collection_id: suppliers.id } },
      total: { id: 'total', name: '成本', type: 'formula', formula: { expression: 'prop("金额") * 2' } }
    } }).collection
    const current = engine.createDatabaseRow(items.id, { amount: 13, status: '启用', supplier: [supplier.id] }, '当前明细')
    const canceled = engine.createDatabaseRow(items.id, { amount: 9, status: '取消' }, '取消明细')
    const orders = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Orders', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      items: { id: 'items', name: '明细', type: 'relation', relation: { collection_id: items.id } }
    } }).collection
    const order = engine.createDatabaseRow(orders.id, { items: [current.id, canceled.id] }, '订单')
    const empty = engine.createDatabaseRow(orders.id, {}, '新订单')
    const subtotal = 'prop("明细").filter(current.prop("状态") !== "取消").map(current.prop("成本")).sum()'
    const vendor = 'prop("明细").first().prop("供应商").first().prop("Name")'
    const add = (id: string, expression: string) =>
      engine.createDatabaseFormula(orders.id, { id, name: id, type: 'formula', formula: { expression } })
    expect(() => add('bad', 'prop("明细").map(current.prop("不存在"))')).toThrow(/Unknown property in Items/)
    add('total', subtotal)
    add('vendor', vendor)
    const read = () => engine.getDatabaseBundle(orders.id)!
    const original = read()
    expect(original.relatedRowsById?.[supplier.id]).toBeDefined()
    expect(original.relatedRowsById?.[unused.id]).toBeUndefined()
    const ctx = { row: order, schema: original.collection.schema, relatedRowsById: original.relatedRowsById,
      relatedCollectionsById: original.relatedCollectionsById }
    expect(evaluateFormula(subtotal, ctx).value).toBe(26)
    expect(evaluateFormula(vendor, ctx).value).toBe('海风供应商')
    expect(evaluateFormula('prop("明细").map(current.id()).first()', ctx).value).toBe(current.id)
    expect(evaluateFormula('prop("明细").filter(current.prop("状态") === "启用")', ctx).display).toBe('当前明细')
    expect(evaluateFormula('prop("明细").first().prop("金额")', { ...ctx, row: empty }).value).toBeNull()
    const query = (bundle: typeof original, input: Parameters<typeof queryDatabaseRows>[2]) =>
      queryDatabaseRows(bundle.rows, bundle.collection, input, bundle.relatedRowsById, undefined, bundle.relatedCollectionsById).map(row => row.id)
    expect(query(original, { search_query: '海风供应商' })).toEqual([order.id])
    expect(query(original, { sorts: [{ property: 'total', direction: 'descending' }] })).toEqual([order.id, empty.id])
    expect(query(original, { filter: { operator: 'and', filters: [{ property: 'total', operator: 'gt', value: 10 }] } })).toEqual([order.id])
    engine.renameDatabaseProperty(items.id, 'total', '结算价', '成本')
    expect(read().collection.schema.total.formula?.expression).toBe(subtotal.replace('"成本"', '"结算价"'))
    expect(query(read(), { search_query: '26' })).toEqual([order.id])
    engine.undo()
    expect(read().collection.schema.total.formula?.expression).toBe(subtotal)
    engine.batchTrashBlocks([current.id])
    expect(query(read(), { search_query: '海风供应商' })).toEqual([])
  })

  it('detects relation formula cycles by row and property rather than by the column alone', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Dependents' })
    engine.addDatabaseProperty(collection.id, { id: 'parent', name: 'Parent', type: 'relation', relation: { collection_id: collection.id } })
    engine.addDatabaseProperty(collection.id, { id: 'cost', name: 'Cost', type: 'number' })
    const parent = engine.createDatabaseRow(collection.id, { cost: 10 }, 'Parent')
    const child = engine.createDatabaseRow(collection.id, { parent: [parent.id], cost: 20 }, 'Child')
    const expression = 'if(empty(prop("Parent")), prop("Cost"), prop("Parent").first().prop("Total") + prop("Cost"))'
    engine.createDatabaseFormula(collection.id, { id: 'total', type: 'formula', name: 'Total', formula: { expression } })
    function evaluateChild() {
      const bundle = engine.getDatabaseBundle(collection.id)!
      return evaluateFormula(expression, {
        row: bundle.rows.find(row => row.id === child.id)!, schema: bundle.collection.schema,
        relatedRowsById: bundle.relatedRowsById, relatedCollectionsById: bundle.relatedCollectionsById,
        visitedFormulas: new Set(['total'])
      })
    }
    expect(evaluateChild().value).toBe(30)
    engine.setDatabaseRelationLink(parent.id, 'parent', child.id, true)
    expect(evaluateChild().error).toMatch(/Circular formula reference: Total/)
  })

  it('evaluates date comparisons, ranges, calendar shifts and instant conversions', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Date formulas', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      deadline: { id: 'deadline', name: 'Deadline', type: 'date' },
      zoned: { id: 'zoned', name: 'Local appointment', type: 'date' },
      imported: { id: 'imported', name: 'Imported date', type: 'date' }
    } })
    const row = engine.createDatabaseRow(collection.id, {
      deadline: { start: '2026-01-31T11:00+08:00', end: '2026-02-02T15:30+08:00' },
      zoned: { start: '2026-03-07T12:00', time_zone: 'America/New_York' },
      imported: '2024-02-29'
    }, 'Appointment')
    const now = Date.parse('2026-01-30T12:00:45.500Z')
    const schema = collection.schema
    const run = (expression: string) => {
      expect(validateFormula(expression, schema)).toBeUndefined()
      const result = evaluateFormula(expression, { schema, row, now })
      expect(result.error).toBeUndefined()
      return result.value
    }
    expect(run('now() < prop("Deadline")')).toBe(true)
    expect(run('prop("Deadline").dateEnd() == parseDate("2026-02-02T07:30Z")')).toBe(true)
    expect(run('prop("Imported date").dateAdd(1, "years")')).toEqual({ start: '2025-02-28' })
    expect(run('prop("Deadline").dateAdd(1, "months")')).toEqual({
      start: '2026-02-28T11:00+08:00', end: '2026-03-02T15:30+08:00'
    })
    expect(run('dateSubtract(parseDate("2026-05-31"), 1, "quarters")')).toEqual({ start: '2026-02-28' })
    expect(run('dateRange(today(), dateEnd(prop("Deadline")))')).toMatchObject({ end: '2026-02-02T15:30+08:00' })
    expect(run('dateRange(parseDate("2026-01-01"), parseDate("2026-01-03"))')).toEqual({ start: '2026-01-01', end: '2026-01-03' })
    expect(run('dateRange(today(), parseDate("2026-02-01")) == dateRange(today(), parseDate("2026-02-02"))')).toBe(false)
    expect(run('dateBetween(dateEnd(prop("Deadline")), dateStart(prop("Deadline")), "minutes")')).toBe(3150)
    expect(run('dateBetween(parseDate("2026-01-31"), parseDate("2026-02-28"), "months")')).toBe(-1)
    expect(run('dateBetween(dateAdd(prop("Local appointment"), 1, "days"), prop("Local appointment"), "hours")')).toBe(23)
    expect(run('dateBetween(dateAdd(prop("Local appointment"), 1, "days"), prop("Local appointment"), "days")')).toBe(1)
    expect(run('dateAdd(prop("Local appointment"), 24, "hours")')).toEqual({
      start: '2026-03-08T13:00:00-04:00', time_zone: 'America/New_York'
    })
    expect(run('timestamp(fromTimestamp(timestamp(now())))')).toBe(now - 45_500)
    expect(run('toNumber(now()) == timestamp(now())')).toBe(true)
    expect(run('parseDate("2026-02-30")')).toBeNull()
    expect(run('dateAdd(prop("Deadline"), 1, "minutes") > prop("Deadline")')).toBe(true)
  })

  it('sorts, filters and searches date formula results using their date values', () => {
    const space = engine.getSpaces()[0]
    const { collection } = engine.createDatabase({ parentId: space.id, parentTable: 'space', name: 'Date order', schema: {
      title: { id: 'title', name: 'Name', type: 'title' },
      due: { id: 'due', name: 'Due', type: 'date' },
      reminder: { id: 'reminder', name: 'Reminder', type: 'formula',
        formula: { expression: 'dateSubtract(prop("Due"), 1, "days")' } }
    } })
    const later = engine.createDatabaseRow(collection.id, { due: { start: '2026-03-03T09:00Z' } }, 'Later')
    const earlier = engine.createDatabaseRow(collection.id, { due: { start: '2026-03-03T10:00+08:00' } }, 'Earlier')
    const tomorrow = engine.createDatabaseRow(collection.id, { due: { start: '2026-03-04' } }, 'Tomorrow')
    const empty = engine.createDatabaseRow(collection.id, {}, 'Unset')
    const rows = [later, earlier, empty, tomorrow]
    const query = (input: Parameters<typeof queryDatabaseRows>[2]) => queryDatabaseRows(rows, collection, input).map(item => item.id)
    expect(query({ sorts: [{ property: 'reminder', direction: 'ascending' }] })).toEqual([earlier.id, later.id, tomorrow.id, empty.id])
    expect(query({ filter: { operator: 'and', filters: [{ property: 'reminder', operator: 'date_on', value: '2026-03-02' }] } }))
      .toEqual([later.id, earlier.id])
    expect(query({ search_query: '2026-03-02' })).toEqual([later.id, earlier.id])
    expect(query({ search_query: '[object Object]' })).toEqual([])
  })

  it('evaluates Formula 2.0 expressions, chaining, conditionals, and detects cycles', () => {
    const space = engine.getSpaces()[0]
    const page = engine.createPage({ parentId: space.id, parentTable: 'space', title: 'Calc' })
    const { collection } = engine.createDatabase({ withExamples: true,
      parentId: page.id,
      parentTable: 'block',
      name: 'Budget',
      inline: true
    })

    engine.addDatabaseProperty(collection.id, {
      id: 'formula_status',
      name: 'Health',
      type: 'formula',
      formula: {
        expression: 'ifs(prop("Progress") >= 80, "On Track", prop("Progress") >= 40, "In Flight", "Early")'
      }
    })
    engine.addDatabaseProperty(collection.id, {
      id: 'formula_chain',
      name: 'Label',
      type: 'formula',
      formula: {
        expression: 'concat(prop("Name").upper(), " - ", (prop("Progress") / 10).round())'
      }
    })

    const bundle = engine.getDatabaseBundle(collection.id)!
    const row = bundle.rows[0] // Progress = 70

    const health = evaluateFormula(bundle.collection.schema.formula_status.formula!.expression, {
      row,
      schema: bundle.collection.schema
    })
    expect(health.error).toBeUndefined()
    expect(health.display).toBe('In Flight')

    const chained = evaluateFormula(bundle.collection.schema.formula_chain.formula!.expression, {
      row,
      schema: bundle.collection.schema
    })
    expect(chained.error).toBeUndefined()
    expect(chained.display).toContain('- 7')

    // Circular formula detection
    engine.addDatabaseProperty(collection.id, {
      id: 'f_a',
      name: 'A',
      type: 'formula',
      formula: { expression: 'prop("B") + 1' }
    })
    engine.addDatabaseProperty(collection.id, {
      id: 'f_b',
      name: 'B',
      type: 'formula',
      formula: { expression: 'prop("A") + 1' }
    })
    const updatedBundle = engine.getDatabaseBundle(collection.id)!
    const cyclic = evaluateFormula('prop("A")', {
      row: updatedBundle.rows[0],
      schema: updatedBundle.collection.schema
    })
    expect(cyclic.error).toMatch(/Circular formula/)
  })

  it('uses calculated values for filtering, sorting, searching and column aggregation', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ withExamples: true, parentId, parentTable: 'block' })
    const linked = engine.createRelationProperty(collection.id, collection.id, 'Dependencies', false)
    const rel = Object.values(linked.schema).find(prop => prop.type === 'relation')!
    engine.addDatabaseProperty(collection.id, {
      id: 'total', name: 'Total', type: 'rollup',
      rollup: { relation_property_id: rel.id, target_property_id: 'progress', aggregation: 'sum' }
    })
    engine.addDatabaseProperty(collection.id, {
      id: 'calc', name: 'Calculated', type: 'formula', formula: { expression: 'prop("Total") * 10' }
    })
    const [a, b] = engine.getDatabaseBundle(collection.id)!.rows
    engine.updateDatabaseRowProperty(a.id, rel.id, [b.id])
    engine.updateDatabaseRowProperty(b.id, rel.id, [a.id])
    const { rows, collection: db, relatedRowsById } = engine.getDatabaseBundle(collection.id)!
    for (const [property, scale] of [['total', 1], ['calc', 10]] as const) {
      const sorted = queryDatabaseRows(rows, db, {
        sorts: [{ property, direction: 'descending' }]
      }, relatedRowsById)
      expect(sorted.map(row => row.id)).toEqual([b.id, a.id])
      const filtered = queryDatabaseRows(rows, db, {
        filter: { operator: 'or', filters: [{ property, operator: 'gt', value: 50 * scale }] }
      }, relatedRowsById)
      expect(filtered.map(row => row.id)).toEqual([b.id])
      expect(computeColumnAggregation(rows, property, 'sum', db.schema, relatedRowsById))
        .toBe(String(95 * scale))
    }
    expect(queryDatabaseRows(rows, db, { search_query: b.id }, relatedRowsById)).toEqual([])
    expect(queryDatabaseRows(rows, db, { search_query: 'Side Peek' }, relatedRowsById).map(row => row.id))
      .toEqual([a.id, b.id])
    expect(queryDatabaseRows(rows, db, { search_query: '700' }, relatedRowsById).map(row => row.id))
      .toEqual([b.id])
  })

  it('pastes and clears a rectangle as two separately undoable edits', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const { collection } = engine.createDatabase({ withExamples: true, parentId, parentTable: 'block' })
    const rows = engine.getDatabaseBundle(collection.id)!.rows.slice(0, 2)
    const snapshot = () => rows.map(row => engine.getBlock(row.id)!.properties)
    const original = snapshot()
    let notifications = 0
    engine.subscribe(() => notifications++)
    engine.updateDatabaseRowProperties(collection.id, rows.flatMap((row, index) => [
      { rowId: row.id, propertyId: 'title', value: '项目' + index },
      { rowId: row.id, propertyId: 'progress', value: String(index) }
    ]))
    const pasted = snapshot()
    expect(pasted.map(row => [row.title, row.progress])).toEqual([[[['项目0']], 0], [[['项目1']], 1]])
    engine.updateDatabaseRowProperties(collection.id, rows.flatMap(row => [
      { rowId: row.id, propertyId: 'title', value: null },
      { rowId: row.id, propertyId: 'progress', value: null }
    ]))
    expect(snapshot().every(row => !row.title?.length && row.progress === null)).toBe(true)
    expect(notifications).toBe(2)
    engine.undo()
    expect(snapshot()).toEqual(pasted)
    engine.undo()
    expect(snapshot()).toEqual(original)
    engine.redo()
    expect(snapshot()).toEqual(pasted)
  })

  it('rolls back relation mirrors, history and notifications when a later cell is invalid', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const makeDb = () => engine.createDatabase({ withExamples: true, parentId, parentTable: 'block' }).collection.id
    const source = makeDb()
    const target = makeDb()
    const linked = engine.createRelationProperty(source, target, 'Links')
    const rel = Object.values(linked.schema).find(prop => prop.type === 'relation')!
    const back = rel.relation!.synced_property_id!
    const [a, b] = engine.getDatabaseBundle(source)!.rows
    const [other] = engine.getDatabaseBundle(target)!.rows
    const cells = [a, b].map(row => ({ rowId: row.id, propertyId: rel.id, value: [other.id] }))
    const latest = () => engine.tx.getRecentTransactions(1)[0].id
    const before = latest()
    let notifications = 0
    engine.subscribe(() => notifications++)
    for (const invalid of [
      { rowId: a.id, propertyId: 'progress', value: 'abc' },
      { rowId: a.id, propertyId: 'status', value: 'nonexistent' },
      { rowId: other.id, propertyId: 'title', value: 'wrong database' },
      { rowId: a.id, propertyId: rel.id, value: [a.id] }
    ]) {
      expect(() => engine.updateDatabaseRowProperties(source, [...cells, invalid])).toThrow()
      expect(engine.getBlock(other.id)!.properties[back]).toBeUndefined()
      expect(engine.getBlock(a.id)!.properties[rel.id]).toBeUndefined()
      expect(latest()).toBe(before)
    }
    expect(notifications).toBe(0)
    engine.updateDatabaseRowProperties(source, cells)
    expect(engine.getBlock(other.id)!.properties[back]).toEqual([a.id, b.id])
    engine.undo()
    expect(engine.getBlock(other.id)!.properties[back]).toBeUndefined()
    expect(engine.getBlock(b.id)!.properties[rel.id]).toBeUndefined()
  })

  it('validates relation membership and deletes both property definitions in one undoable edit', () => {
    const parentId = engine.getSpaces()[0].pages[0]
    const makeDb = () => engine.createDatabase({ withExamples: true, parentId, parentTable: 'block' }).collection.id
    const source = makeDb()
    const target = makeDb()
    const linked = engine.createRelationProperty(source, target, 'Links')
    const rel = Object.values(linked.schema).find(prop => prop.type === 'relation')!
    const back = rel.relation!.synced_property_id!
    const [row, wrong] = engine.getDatabaseBundle(source)!.rows
    const [valid] = engine.getDatabaseBundle(target)!.rows
    expect(() => engine.updateDatabaseRowProperty(row.id, rel.id, [valid.id, wrong.id])).toThrow(/target/i)
    expect(engine.getBlock(valid.id)?.properties[back]).toBeUndefined()
    expect(engine.getBlock(row.id)?.properties[rel.id]).toBeUndefined()
    engine.updateDatabaseRowProperty(row.id, rel.id, [valid.id])
    engine.deleteDatabaseProperty(source, rel.id)
    const schema = (id: string) => engine.getDatabaseBundle(id)!.collection.schema
    expect(schema(target)[back]).toBeUndefined()
    expect(schema(source)[rel.id]).toBeUndefined()
    engine.undo()
    expect(schema(target)[back].relation?.synced_property_id).toBe(rel.id)
    expect(schema(source)[rel.id]).toEqual(rel)
    expect(engine.getBlock(valid.id)?.properties[back]).toEqual([row.id])
  })

  it('syncs bidirectional relations atomically and computes rollups across databases', () => {
    const space = engine.getSpaces()[0]
    const hub = engine.createPage({ parentId: space.id, parentTable: 'space', title: 'Hub' })

    const { collection: projects } = engine.createDatabase({ withExamples: true,
      parentId: hub.id,
      parentTable: 'block',
      name: 'Projects',
      inline: true
    })
    const { collection: tasks } = engine.createDatabase({ withExamples: true,
      parentId: hub.id,
      parentTable: 'block',
      name: 'Tasks',
      inline: true
    })

    const updatedProjects = engine.createRelationProperty(projects.id, tasks.id, 'Tasks', true)
    const relProp = Object.values(updatedProjects.schema).find((p) => p.type === 'relation')!
    const syncedBackId = relProp.relation!.synced_property_id!

    // Add Rollup summing related tasks' Progress
    engine.addDatabaseProperty(projects.id, {
      id: 'avg_progress',
      name: 'Avg Task Progress',
      type: 'rollup',
      rollup: {
        relation_property_id: relProp.id,
        target_property_id: 'progress',
        aggregation: 'average'
      }
    })

    const projRow = engine.getDatabaseBundle(projects.id)!.rows[0]
    const taskRows = engine.getDatabaseBundle(tasks.id)!.rows // Progress: 70 and 25

    // Link both tasks to projRow -> target tasks should automatically get back-link!
    engine.updateDatabaseRowProperty(
      projRow.id,
      relProp.id,
      taskRows.map((t) => t.id)
    )

    expect(engine.getBlock(taskRows[0].id)?.properties[syncedBackId]).toEqual([projRow.id])
    expect(engine.getBlock(taskRows[1].id)?.properties[syncedBackId]).toEqual([projRow.id])

    // Compute Rollup average of 70 and 25 = 47.5
    const projBundle = engine.getDatabaseBundle(projects.id)!
    const rollupVal = computeRollupValue(
      projBundle.rows[0],
      projBundle.collection.schema.avg_progress,
      projBundle.collection.schema,
      projBundle.relatedRowsById ?? {}
    )
    expect(rollupVal).toBe(47.5)

    // Unlink task 1 -> back-link removed automatically!
    engine.updateDatabaseRowProperty(projRow.id, relProp.id, [taskRows[0].id])
    expect(engine.getBlock(taskRows[1].id)?.properties[syncedBackId]).toEqual([])
  })
})
