import { plainTextToRichText, type BlockProperties } from '../types/block.js'
import type { PropertySchema, PropertyType } from '../types/collection.js'

function parseRecords(input: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  let started = false
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') value += c
      else if (text[i + 1] === '"') { value += '"'; i++ }
      else quoted = false
    } else if (c === ',' ) {
      row.push(value)
      value = ''
    } else if (c === '\n') {
      if (started) rows.push([...row, value])
      row = []
      value = ''
      started = false
      continue
    } else if (c === '"' && value === '') quoted = true
    else value += c
    started = true
  }
  if (quoted) throw new Error('Unclosed quoted CSV field')
  if (started) rows.push([...row, value])
  return rows
}

function isoDate(value: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value)
    if (Number.isFinite(+date) && date.toISOString().startsWith(value)) return value
  }
  if (/^[A-Za-z]{3,9} \d{1,2}, \d{4}$/.test(value)) {
    const time = Date.parse(value + ' UTC')
    if (Number.isFinite(time)) return new Date(time).toISOString().slice(0, 10)
  }
}

const splitOptions = (value: string) => value.split(/[,;]/).map(v => v.trim()).filter(Boolean)

function inferType(name: string, values: string[]): PropertyType {
  if (!values.length) return 'text'
  if (values.every(v => /^(true|false|yes|no|checked|unchecked|☑|☐)$/i.test(v))) return 'checkbox'
  if (values.every(v => /^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) && Number.isFinite(Number(v)) && Math.abs(Number(v)) <= Number.MAX_SAFE_INTEGER)) return 'number'
  if (values.every(v => isoDate(v))) return 'date'
  if (values.every(v => /^https?:\/\/\S+$/i.test(v))) return 'url'
  if (values.every(v => v.length < 100 && !/[\n.!?]/.test(v))) {
    if (/^(tags?|labels?|multi[ _-]?select|标签)$/i.test(name) ||
        values.every(v => splitOptions(v).length > 1)) return 'multi_select'
    if (/^(status|category|priority|type|select|状态|优先级|类别)$/i.test(name) ||
        new Set(values).size < values.length) return 'select'
  }
  return 'text'
}

export function readDatabaseCsv(input: string) {
  const [headers, ...records] = parseRecords(input)
  if (!headers) throw new Error('CSV has no header')
  if (records.some(row => row.length > headers.length)) throw new Error('CSV row exceeds header width')
  const namedTitle = headers.findIndex(h => /^(name|title|名称|名字|标题)$/i.test(h.trim()))
  const titleIndex = Math.max(0, namedTitle)
  const columns = headers.map((name, index): PropertySchema => {
    const values = records.map(row => row[index]?.trim()).filter((v): v is string => !!v)
    const type = index === titleIndex ? 'title' : inferType(name.trim(), values)
    const id = type === 'title' ? 'title' : 'col_' + (index + 1)
    const column: PropertySchema = { id, name, type }
    if (type === 'multi_select' || type === 'select') {
      const choices = type === 'select' ? values : values.flatMap(splitOptions)
      column.options = [...new Set(choices)].map((value, i) => ({ id: id + '_' + i, value, color: 'gray' }))
    }
    return column
  })
  const rows = records.map(record => {
    const properties: BlockProperties = {}
    columns.forEach(({ type, id }, index) => {
      const raw = record[index] ?? ''
      const value = raw.trim()
      if (type === 'title') properties.title = plainTextToRichText(raw)
      else if (value) {
        switch (type) {
          case 'number': properties[id] = Number(value); break
          case 'checkbox': properties[id] = /^(true|yes|checked|☑)$/i.test(value); break
          case 'date': properties[id] = { start: isoDate(value) }; break
          case 'multi_select': properties[id] = splitOptions(value); break
          case 'select': properties[id] = value; break
          default: properties[id] = raw
        }
      }
    })
    return { title: record[titleIndex] ?? '', properties }
  })
  return { schema: Object.fromEntries(columns.map(p => [p.id, p])), rows }
}
