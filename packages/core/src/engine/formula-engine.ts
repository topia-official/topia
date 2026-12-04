import { richTextToPlainText, type BlockRecord } from '../types/block.js'
import type { CollectionRecord, PropertySchema } from '../types/collection.js'
import { civilDay, filterNumber } from './filter-operators.js'
import { aggregationValueKey } from './column-aggregation.js'
import { FORMULA_FUNCTIONS } from './formula-functions.js'
import {
  databaseDateText, databaseDateTimestamp, formulaCurrentDate, formulaDateDifference, formulaDateEndpoint,
  formulaDateFromTimestamp, formulaDateRange, isDatabaseDate, parseFormulaDate, readFormulaDate, shiftFormulaDate
} from './formula-dates.js'

export function getStoredPropertyValue(row: BlockRecord, prop: PropertySchema): unknown {
  if (prop.type === 'title') {
    return richTextToPlainText(row.properties.title)
  }
  if (prop.type === 'created_time') {
    return row.created_time
  }
  if (prop.type === 'last_edited_time') {
    return row.last_edited_time
  }
  return row.properties[prop.id]
}

export interface FormulaContext {
  row: BlockRecord
  schema: Record<string, PropertySchema>
  relatedRowsById?: Record<string, BlockRecord>
  relatedCollectionsById?: Record<string, CollectionRecord>
  visitedFormulas?: Set<string>
  now?: number
}

interface FormulaRuntimeContext extends FormulaContext {
  activeFormulas: ReadonlySet<string>
}

class FormulaPage {
  constructor(readonly collectionId: string, readonly id = '', readonly title = '') {}
}

export function isFormulaPage(value: unknown): value is FormulaPage {
  return value instanceof FormulaPage
}

function listItemShape(items: unknown[]): unknown {
  const first = items[0]
  if (!isFormulaPage(first)) return unknownFormulaValue
  return items.every(item => isFormulaPage(item) && item.collectionId === first.collectionId) ? first : unknownFormulaValue
}

export interface FormulaResult {
  value: unknown
  display: string
  error?: string
}

export interface FormulaDiagnostic {
  message: string
  offset: number
}

class FormulaError extends Error {
  constructor(message: string, readonly offset: number) {
    super(message)
  }
}

interface FormulaValidationContext {
  schema: FormulaContext['schema']
  relatedCollectionsById?: FormulaContext['relatedCollectionsById']
  visitedFormulas: Set<string>
  checkedFormulas: Set<string>
}
interface FormulaReference {
  name: string
  from: number
  to: number
  quoted: boolean
  collectionId?: string
}

interface FormulaReferenceContext {
  schema: FormulaContext['schema']
  relatedCollectionsById?: FormulaContext['relatedCollectionsById']
  onReference: (reference: FormulaReference) => void
}

const unknownFormulaValue = Symbol('unknown formula value')
const functionHelp = new Map(FORMULA_FUNCTIONS.map(info => [info.name, info]))

type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'lbracket'
  | 'rbracket'
  | 'comma'
  | 'dot'
  | 'question'
  | 'colon'
  | 'eof'

type Token = {
  value: string
  pos: number
} & ({ type: 'string'; end: number } | { type: Exclude<TokenType, 'string'> })

function tokenize(source: string): Token[] {
  const tokens: Token[] = []
  const identifier = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy
  let i = 0

  while (i < source.length) {
    const ch = source[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch
      const start = i
      i++
      let str = ''
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          i++
          const esc = source[i]
          if (esc === 'n') str += '\n'
          else if (esc === 't') str += '\t'
          else if (esc === 'r') str += '\r'
          else if (esc === 'b') str += '\b'
          else if (esc === 'f') str += '\f'
          else if (esc === 'u' && /^[a-f\d]{4}$/i.test(source.slice(i + 1, i + 5))) {
            str += String.fromCharCode(Number.parseInt(source.slice(i + 1, i + 5), 16))
            i += 4
          }
          else str += esc
        } else {
          str += source[i]
        }
        i++
      }
      if (i >= source.length) {
        throw new FormulaError('Unterminated string', start)
      }
      i++ // closing quote
      tokens.push({ type: 'string', value: str, pos: start, end: i })
      continue
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
      const start = i
      let num = ''
      let hasDot = false
      while (i < source.length && (/[0-9]/.test(source[i]) || (!hasDot && source[i] === '.'))) {
        if (source[i] === '.') hasDot = true
        num += source[i]
        i++
      }
      tokens.push({ type: 'number', value: num, pos: start })
      continue
    }

    const three = source.slice(i, i + 3)
    if (three === '===' || three === '!==') {
      tokens.push({ type: 'op', value: three, pos: i })
      i += 3
      continue
    }

    // Two-character operators
    const two = source.slice(i, i + 2)
    if (['==', '!=', '>=', '<=', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two, pos: i })
      i += 2
      continue
    }

    // Single-character punctuation & operators
    if ('+-*/%><!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch, pos: i })
      i++
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, pos: i++ })
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, pos: i++ })
      continue
    }
    if (ch === '[') {
      tokens.push({ type: 'lbracket', value: ch, pos: i++ })
      continue
    }
    if (ch === ']') {
      tokens.push({ type: 'rbracket', value: ch, pos: i++ })
      continue
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, pos: i++ })
      continue
    }
    if (ch === '.') {
      tokens.push({ type: 'dot', value: ch, pos: i++ })
      continue
    }
    if (ch === '?') {
      tokens.push({ type: 'question', value: ch, pos: i++ })
      continue
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ch, pos: i++ })
      continue
    }

    // Identifier
    identifier.lastIndex = i
    const ident = identifier.exec(source)
    if (ident) {
      tokens.push({ type: 'ident', value: ident[0], pos: i })
      i = identifier.lastIndex
      continue
    }

    throw new FormulaError('Unexpected character "' + ch + '"', i)
  }

  tokens.push({ type: 'eof', value: '', pos: i })
  return tokens
}

function isEmpty(val: unknown): boolean {
  if (val === null || val === undefined || val === '' || val === false) return true
  if (Array.isArray(val)) return val.length === 0
  return false
}

function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isNaN(val) ? 0 : val
  if (typeof val === 'boolean') return val ? 1 : 0
  if (typeof val === 'string') {
    const n = Number(val)
    return Number.isNaN(n) ? 0 : n
  }
  if (isDatabaseDate(val)) return databaseDateTimestamp(val) ?? 0
  return 0
}

function equalFormulaValues(left: unknown, right: unknown, strict = false): boolean {
  if (isFormulaPage(left)) left = left.id
  if (isFormulaPage(right)) right = right.id
  if (isDatabaseDate(left) || isDatabaseDate(right)) {
    const first = databaseDateTimestamp(left)
    if (first === undefined || first !== databaseDateTimestamp(right)) return false
    const hasLeftEnd = isDatabaseDate(left) && Boolean(left.end)
    const hasRightEnd = isDatabaseDate(right) && Boolean(right.end)
    if (!hasLeftEnd && !hasRightEnd) return true
    if (!hasLeftEnd || !hasRightEnd) return false
    const end = databaseDateTimestamp(formulaDateEndpoint(left, true))
    return end !== undefined && end === databaseDateTimestamp(formulaDateEndpoint(right, true))
  }
  return strict ? left === right : left == right
}

export function formatFormulaValue(val: unknown): string {
  if (val === null || val === undefined) return ''
  if (typeof val === 'boolean') return val ? 'true' : 'false'
  if (typeof val === 'number') {
    if (Number.isNaN(val) || !Number.isFinite(val)) return ''
    return Number.isInteger(val) ? String(val) : String(Number(val.toFixed(4)))
  }
  if (Array.isArray(val)) {
    return val.map((v) => formatFormulaValue(v)).join(', ')
  }
  if (isDatabaseDate(val)) return databaseDateText(val)
  if (isFormulaPage(val)) return val.title
  return String(val)
}

function findFormulaProperty(schema: FormulaContext['schema'], nameOrId: string): PropertySchema | undefined {
  if (Object.hasOwn(schema, nameOrId)) return schema[nameOrId]
  const name = nameOrId.toLowerCase()
  return Object.values(schema).find(property => property.name.toLowerCase() === name)
}

function formulaPropertyKey(property: PropertySchema, schema: FormulaContext['schema']): string {
  return findFormulaProperty(schema, property.name)?.id === property.id ? property.name : property.id
}

export function formulaPropertyReference(property: PropertySchema, schema: FormulaContext['schema']): string {
  return 'prop(' + JSON.stringify(formulaPropertyKey(property, schema)) + ')'
}

class FormulaParser {
  private readonly tokens: Token[]
  private readonly ctx: FormulaRuntimeContext | FormulaValidationContext | FormulaReferenceContext
  private readonly validating: boolean
  private readonly locals: Map<string, unknown>[] = []
  private pos = 0
  private skipping = false

  constructor(tokens: Token[], ctx: FormulaRuntimeContext | FormulaValidationContext | FormulaReferenceContext) {
    this.tokens = tokens
    this.ctx = ctx
    this.validating = !('row' in ctx)
  }

  private get evaluating(): boolean {
    return !this.validating && !this.skipping
  }

  private parseBranch(parse: () => unknown, selected: boolean): unknown {
    if (selected || !this.evaluating) return parse()
    // Consume the inactive expression to keep precedence and syntax checks,
    // without accessing values or evaluating nested formulas for this row.
    this.skipping = true
    try {
      return parse()
    } finally {
      this.skipping = false
    }
  }

  private withLocals(frame: Map<string, unknown>, parse: () => unknown): unknown {
    this.locals.push(frame)
    try {
      return parse()
    } finally {
      this.locals.pop()
    }
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { type: 'eof', value: '', pos: 0 }
  }

  private consume(expectedType?: TokenType, expectedValue?: string): Token {
    const tok = this.peek()
    if (expectedType && tok.type !== expectedType) {
      const label = ({ lparen: '(', rparen: ')', rbracket: ']', colon: ':' } as Partial<Record<TokenType, string>>)[expectedType]
      throw new FormulaError('Expected ' + (label ? '"' + label + '"' : expectedType), tok.pos)
    }
    if (expectedValue !== undefined && tok.value !== expectedValue) {
      throw new FormulaError(`Expected "${expectedValue}"`, tok.pos)
    }
    this.pos++
    return tok
  }

  parseExpression(): unknown {
    const val = this.parseTernary()
    if (this.peek().type !== 'eof') {
      throw new FormulaError(`Unexpected token "${this.peek().value}"`, this.peek().pos)
    }
    return val
  }

  private parseTernary(): unknown {
    const cond = this.parseOr()
    if (this.peek().type === 'question') {
      this.consume('question')
      const truthy = this.parseBranch(() => this.parseTernary(), Boolean(cond))
      this.consume('colon')
      const falsy = this.parseBranch(() => this.parseTernary(), !cond)
      return this.evaluating ? (cond ? truthy : falsy) : unknownFormulaValue
    }
    return cond
  }

  private parseOr(): unknown {
    let left = this.parseAnd()
    while (this.peek().type === 'op' && this.peek().value === '||') {
      this.consume('op')
      const right = this.parseBranch(() => this.parseAnd(), !left)
      left = this.evaluating ? Boolean(left) || Boolean(right) : unknownFormulaValue
    }
    return left
  }

  private parseAnd(): unknown {
    let left = this.parseEquality()
    while (this.peek().type === 'op' && this.peek().value === '&&') {
      this.consume('op')
      const right = this.parseBranch(() => this.parseEquality(), Boolean(left))
      left = this.evaluating ? Boolean(left) && Boolean(right) : unknownFormulaValue
    }
    return left
  }

  private parseEquality(): unknown {
    let left = this.parseComparison()
    while (this.peek().type === 'op' && ['==', '!=', '===', '!=='].includes(this.peek().value)) {
      const op = this.consume('op').value
      const right = this.parseComparison()
      left = this.evaluating ? equalFormulaValues(left, right, op.length === 3) === (op[0] === '=') : unknownFormulaValue
    }
    return left
  }

  private parseComparison(): unknown {
    let left = this.parseAdditive()
    while (
      this.peek().type === 'op' &&
      ['>', '>=', '<', '<='].includes(this.peek().value)
    ) {
      const op = this.consume('op').value
      const right = this.parseAdditive()
      if (!this.evaluating) { left = unknownFormulaValue; continue }
      const comparingDates = isDatabaseDate(left) || isDatabaseDate(right)
      const a = comparingDates ? databaseDateTimestamp(left) : toNumber(left)
      const b = comparingDates ? databaseDateTimestamp(right) : toNumber(right)
      if (a === undefined || b === undefined) { left = false; continue }
      if (op === '>') left = a > b
      else if (op === '>=') left = a >= b
      else if (op === '<') left = a < b
      else left = a <= b
    }
    return left
  }

  private parseAdditive(): unknown {
    let left = this.parseMultiplicative()
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.consume('op').value
      const right = this.parseMultiplicative()
      if (!this.evaluating) { left = unknownFormulaValue; continue }
      if (op === '+') {
        if (typeof left === 'string' || typeof right === 'string') {
          left = `${formatFormulaValue(left)}${formatFormulaValue(right)}`
        } else {
          left = toNumber(left) + toNumber(right)
        }
      } else {
        left = toNumber(left) - toNumber(right)
      }
    }
    return left
  }

  private parseMultiplicative(): unknown {
    let left = this.parseUnary()
    while (
      this.peek().type === 'op' &&
      (this.peek().value === '*' || this.peek().value === '/' || this.peek().value === '%')
    ) {
      const op = this.consume('op').value
      const right = this.parseUnary()
      if (!this.evaluating) { left = unknownFormulaValue; continue }
      const a = toNumber(left)
      const b = toNumber(right)
      if (op === '*') left = a * b
      else if (op === '/') left = b === 0 ? 0 : a / b
      else left = b === 0 ? 0 : a % b
    }
    return left
  }

  private parseUnary(): unknown {
    if (this.peek().type === 'op' && this.peek().value === '!') {
      this.consume('op')
      const value = this.parseUnary()
      return this.evaluating ? !value : unknownFormulaValue
    }
    if (this.peek().type === 'op' && this.peek().value === '-') {
      this.consume('op')
      const value = this.parseUnary()
      return this.evaluating ? -toNumber(value) : unknownFormulaValue
    }
    return this.parsePostfix()
  }

  private parsePostfix(): unknown {
    const start = this.pos
    let val = this.parsePrimary()
    // Formula method chaining: expr.round(), expr.upper(), expr.length(), etc.
    while (this.peek().type === 'dot') {
      const receiverEnd = this.pos
      this.consume('dot')
      const method = this.consume('ident')
      if (method.value === 'prop' && this.tokens[this.pos + 1]?.type === 'rparen') this.readLiteralReference(start, receiverEnd)
      val = this.parseCall(method, { value: val })
    }
    return val
  }

  private readLiteralReference(start: number, end: number, collectionId?: string | null): void {
    if (!('onReference' in this.ctx)) return
    while (end - start > 2 && this.tokens[start].type === 'lparen' && this.tokens[end - 1].type === 'rparen') {
      start++
      end--
    }
    const token = this.tokens[start]
    if (end - start === 1 && token.type === 'string' && collectionId !== null) {
      this.ctx.onReference({ name: token.value, from: token.pos, to: token.end, quoted: true, collectionId })
    }
  }

  private parseArgList(name: string, args: unknown[] = [], referenceCollection?: string | null): unknown[] {
    this.consume('lparen')
    let evaluateNext = true
    let foundMatch = false
    const advance = (index: number, value: unknown) => {
      switch (name) {
        case 'if':
          evaluateNext = index === 0 ? Boolean(value) : index === 1 && !args[0]
          break
        case 'ifs':
          // The final unpaired argument is a fallback when no condition matched.
          if (index % 2 === 1 && evaluateNext) foundMatch = true
          evaluateNext = !foundMatch && (index % 2 === 1 || Boolean(value))
          break
        case 'and':
          evaluateNext &&= Boolean(value)
          break
        case 'or':
          evaluateNext &&= !value
          break
      }
    }
    if (args.length) advance(0, args[0])
    if (this.peek().type !== 'rparen') {
      while (true) {
        const index = args.length
        const start = this.pos
        const value = this.parseBranch(() => this.parseTernary(), evaluateNext)
        args.push(value)
        if (index === 0 && name === 'prop') this.readLiteralReference(start, this.pos, referenceCollection)
        advance(index, value)
        if (this.peek().type !== 'comma') break
        this.consume('comma')
      }
    }
    this.consume('rparen')
    return args
  }

  private parseCall(token: Token, receiver?: { value: unknown }): unknown {
    const { value: name, pos } = token
    switch (name) {
      case 'prop':
        if (receiver && this.tokens[this.pos + 1]?.type !== 'rparen') return this.parsePageProperty(receiver.value, pos)
        break
      case 'let': case 'lets':
        if (receiver) throw new FormulaError('Use ' + functionHelp.get(name)!.signature, pos)
        return this.parseBindings(name)
      case 'map': case 'filter': case 'find': case 'findIndex': case 'some': case 'every':
        return this.parseListCall(name, pos, receiver)
    }
    return this.callFunction(name, this.parseArgList(name, receiver ? [receiver.value] : []), pos)
  }

  private parsePageProperty(receiver: unknown, pos: number): unknown {
    const page = isFormulaPage(receiver) ? receiver : undefined
    const args = this.parseArgList('prop', [], page?.collectionId ?? null)
    if (args.length !== 1 || (typeof args[0] !== 'string' && args[0] !== unknownFormulaValue)) {
      throw new FormulaError('Expected page.prop("name")', pos)
    }
    if (this.skipping || receiver === unknownFormulaValue) return unknownFormulaValue
    if (!page) {
      if (receiver == null) return null
      if ('onReference' in this.ctx) return unknownFormulaValue
      throw new FormulaError('prop() needs a related page', pos)
    }
    const collection = this.ctx.relatedCollectionsById?.[page.collectionId]
    const prop = typeof args[0] === 'string' && collection?.alive ? findFormulaProperty(collection.schema, args[0]) : undefined
    if (!collection?.alive || args[0] === unknownFormulaValue) return this.evaluating ? null : unknownFormulaValue
    if (!prop) {
      if ('onReference' in this.ctx) return unknownFormulaValue
      throw new FormulaError('Unknown property in ' + collection.name + ': ' + args[0], pos)
    }
    if (!('row' in this.ctx)) return this.propertyShape(prop)
    const row = page.id === this.ctx.row.id ? this.ctx.row : this.ctx.relatedRowsById?.[page.id]
    return row?.alive && row.parent_table === 'collection' && row.parent_id === collection.id
      ? this.evaluateProperty(this.ctx, row, collection.schema, prop, pos) : null
  }

  private parseBindings(name: string): unknown {
    this.consume('lparen')
    const frame = new Map<string, unknown>()
    return this.withLocals(frame, () => {
      do {
        const token = this.peek()
        if (token.type !== 'ident' || ['true', 'false', 'null'].includes(token.value)) {
          throw new FormulaError('Expected a variable name', token.pos)
        }
        this.consume('ident')
        this.consume('comma')
        const value = this.parseTernary()
        this.consume('comma')
        frame.set(token.value, value)
      } while (name === 'lets' && this.peek().type === 'ident' && this.tokens[this.pos + 1]?.type === 'comma')
      const result = this.parseTernary()
      this.consume('rparen')
      return result
    })
  }

  private listValue(value: unknown, name: string, pos: number): unknown[] {
    if (Array.isArray(value)) return value
    if (value == null || value === '') return []
    throw new FormulaError(name + '() expects a list', pos)
  }

  private parseListCall(name: 'map' | 'filter' | 'find' | 'findIndex' | 'some' | 'every', pos: number, receiver?: { value: unknown }): unknown {
    this.consume('lparen')
    const input = receiver ? receiver.value : this.parseTernary()
    if (!receiver) this.consume('comma')
    const bodyStart = this.pos
    const current = !this.evaluating && Array.isArray(input) ? listItemShape(input) : unknownFormulaValue
    const frame = new Map<string, unknown>([['current', current], ['index', unknownFormulaValue]])
    return this.withLocals(frame, () => {
      // Read the expression once even for an empty list, so validation and
      // reference rewriting see the body without treating its locals as properties.
      const bodyShape = this.parseBranch(() => this.parseTernary(), false)
      this.consume('rparen')
      if (!this.evaluating) {
        if (name === 'filter') return input
        if (name === 'map') return [bodyShape]
        if (name === 'find') return current
        return unknownFormulaValue
      }
      const next = this.pos
      const list = this.listValue(input, name, pos)
      const visit = (item: unknown, index: number) => {
        frame.set('current', item)
        frame.set('index', index)
        this.pos = bodyStart
        return this.parseTernary()
      }
      try {
        switch (name) {
          case 'map': return list.map(visit)
          case 'filter': return list.filter(visit)
          case 'find': return list.find(visit) ?? null
          case 'findIndex': return list.findIndex(visit)
          case 'some': return list.some(visit)
          case 'every': return list.every(visit)
        }
      } finally {
        this.pos = next
      }
    })
  }

  private parsePrimary(): unknown {
    const tok = this.peek()

    if (tok.type === 'number') {
      this.consume('number')
      return Number(tok.value)
    }

    if (tok.type === 'string') {
      this.consume('string')
      return tok.value
    }

    if (tok.type === 'lparen') {
      this.consume('lparen')
      const val = this.parseTernary()
      this.consume('rparen')
      return val
    }

    if (tok.type === 'lbracket') {
      this.consume('lbracket')
      const items: unknown[] = []
      if (this.peek().type !== 'rbracket') {
        items.push(this.parseTernary())
        while (this.peek().type === 'comma') {
          this.consume('comma')
          items.push(this.parseTernary())
        }
      }
      this.consume('rbracket')
      return items
    }

    if (tok.type === 'ident') {
      const name = this.consume('ident').value
      if (name === 'true') return true
      if (name === 'false') return false
      if (name === 'null') return null
      if (this.peek().type === 'lparen') return this.parseCall(tok)
      for (let index = this.locals.length - 1; index >= 0; index--) {
        const frame = this.locals[index]
        if (frame.has(name)) return frame.get(name)
      }
      // Bare identifier fallback: try matching property by id or name
      if ('onReference' in this.ctx) {
        this.ctx.onReference({ name, from: tok.pos, to: tok.pos + name.length, quoted: false })
      }
      return this.resolveProperty(name, tok.pos)
    }

    throw new FormulaError(tok.type === 'eof' ? 'Expected an expression' : `Unexpected token "${tok.value}"`, tok.pos)
  }

  private resolveProperty(nameOrId: string, offset: number): unknown {
    if (this.skipping) return unknownFormulaValue
    const prop = findFormulaProperty(this.ctx.schema, nameOrId)
    if ('onReference' in this.ctx) return this.propertyShape(prop)
    if (!prop) {
      if (this.validating) throw new FormulaError(`Unknown property: ${nameOrId}`, offset)
      return null
    }
    if (!('row' in this.ctx)) {
      if (prop.type === 'formula' && this.ctx.visitedFormulas.has(prop.id)) {
        throw new FormulaError('Circular formula reference: ' + prop.name, offset)
      }
      if (prop.type === 'formula' && prop.formula?.expression && !this.ctx.checkedFormulas.has(prop.id)) {
        this.ctx.visitedFormulas.add(prop.id)
        try {
          new FormulaParser(tokenize(prop.formula.expression), this.ctx).parseExpression()
          this.ctx.checkedFormulas.add(prop.id)
        } catch (cause) {
          throw new FormulaError(cause instanceof Error ? cause.message : String(cause), offset)
        } finally {
          this.ctx.visitedFormulas.delete(prop.id)
        }
      }
      return this.propertyShape(prop)
    }
    return this.evaluateProperty(this.ctx, this.ctx.row, this.ctx.schema, prop, offset)
  }

  private propertyShape(prop: PropertySchema | undefined): unknown {
    return prop?.type === 'relation' && prop.relation?.collection_id
      ? [new FormulaPage(prop.relation.collection_id)] : unknownFormulaValue
  }

  private evaluateProperty(
    ctx: FormulaRuntimeContext, row: BlockRecord, schema: FormulaContext['schema'], prop: PropertySchema, offset: number
  ): unknown {
    if (prop.type === 'formula' && prop.formula?.expression) {
      const key = JSON.stringify([row.id, prop.id])
      if (ctx.activeFormulas.has(key)) throw new FormulaError('Circular formula reference: ' + prop.name, offset)
      const activeFormulas = new Set(ctx.activeFormulas).add(key)
      const nested = evaluateWithContext(prop.formula.expression, { ...ctx, row, schema, activeFormulas })
      if (nested.error) throw new FormulaError(nested.error, offset)
      return nested.value
    }

    if (prop.type === 'rollup') {
      return computeRollupValue(row, prop, schema, ctx.relatedRowsById ?? {})
    }

    const stored = getStoredPropertyValue(row, prop)
    if (prop.type === 'relation' && prop.relation?.collection_id) {
      const collectionId = prop.relation.collection_id
      const ids = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
      const related = ctx.relatedRowsById
      if (!related) return ids
      return [...new Set(ids)].flatMap(id => {
        const page = id === row.id ? row : related[id]
        return page?.alive && page.parent_table === 'collection' && page.parent_id === collectionId
          ? [new FormulaPage(collectionId, id, richTextToPlainText(page.properties.title) || 'Untitled')] : []
      })
    }
    if (prop.type === 'date') return readFormulaDate(stored)
    if (prop.type === 'created_time' || prop.type === 'last_edited_time') return formulaDateFromTimestamp(stored, false)
    return stored
  }

  private callFunction(name: string, args: unknown[], offset: number): unknown {
    if (this.skipping) return unknownFormulaValue
    if (this.validating) {
      const readingReferences = 'onReference' in this.ctx
      if (!readingReferences) {
        const help = functionHelp.get(name)
        if (!help) throw new FormulaError(`Unknown function: ${name}()`, offset)
        if (args.length < help.min || (help.max !== undefined && args.length > help.max)) {
          throw new FormulaError('Expected ' + help.signature, offset)
        }
      }
      if (name === 'prop') {
        if (typeof args[0] === 'string') return this.resolveProperty(args[0], offset)
        if (!readingReferences && args[0] !== unknownFormulaValue) throw new FormulaError('Expected prop("name")', offset)
      }
      if (Array.isArray(args[0])) {
        if (['first', 'last', 'at'].includes(name)) return listItemShape(args[0])
        if (['slice', 'reverse', 'unique'].includes(name)) return args[0]
        if (name === 'flat') return args[0].flat()
        if (name === 'concat' && args.every(Array.isArray)) return args.flat()
      }
      return unknownFormulaValue
    }
    switch (name) {
      case 'prop':
        return this.resolveProperty(String(args[0] ?? ''), offset)
      case 'if':
        return args[0] ? args[1] : args[2]
      case 'ifs': {
        for (let i = 0; i + 1 < args.length; i += 2) {
          if (args[i]) return args[i + 1]
        }
        return args.length % 2 === 1 ? args[args.length - 1] : null
      }
      case 'empty':
        return isEmpty(args[0])
      case 'not':
        return !args[0]
      case 'and':
        return args.every(Boolean)
      case 'or':
        return args.some(Boolean)
      case 'round':
        return Math.round(toNumber(args[0]))
      case 'floor':
        return Math.floor(toNumber(args[0]))
      case 'ceil':
        return Math.ceil(toNumber(args[0]))
      case 'abs':
        return Math.abs(toNumber(args[0]))
      case 'toNumber':
        return toNumber(args[0])
      case 'min': {
        const flat = args.flat().map(toNumber)
        return flat.length > 0 ? Math.min(...flat) : 0
      }
      case 'max': {
        const flat = args.flat().map(toNumber)
        return flat.length > 0 ? Math.max(...flat) : 0
      }
      case 'sum': {
        const flat = args.flat().map(toNumber)
        return flat.reduce((a, b) => a + b, 0)
      }
      case 'mean': {
        const flat = args.flat().map(toNumber)
        return flat.length > 0 ? flat.reduce((a, b) => a + b, 0) / flat.length : 0
      }
      case 'concat':
        return args.length && args.every(Array.isArray) ? args.flat() : args.map(formatFormulaValue).join('')
      case 'format':
        return formatFormulaValue(args[0])
      case 'lower':
        return formatFormulaValue(args[0]).toLowerCase()
      case 'upper':
        return formatFormulaValue(args[0]).toUpperCase()
      case 'length':
        if (Array.isArray(args[0])) return args[0].length
        return formatFormulaValue(args[0]).length
      case 'contains': {
        const haystack = args[0]
        const needle = args[1]
        if (Array.isArray(haystack)) return haystack.some(value => equalFormulaValues(value, needle, true))
        return formatFormulaValue(haystack)
          .toLowerCase()
          .includes(formatFormulaValue(needle).toLowerCase())
      }
      case 'replace':
        return formatFormulaValue(args[0]).replace(
          formatFormulaValue(args[1]),
          formatFormulaValue(args[2])
        )
      case 'repeat': {
        const value = formatFormulaValue(args[0])
        const count = Math.max(0, Math.trunc(toNumber(args[1])))
        if (!value || !count) return ''
        if (value.length * count > 100_000) throw new FormulaError('Repeated text is too long', offset)
        return value.repeat(count)
      }
      case 'join': {
        const list = Array.isArray(args[0]) ? args[0] : [args[0]]
        const sep = args[1] !== undefined ? String(args[1]) : ', '
        return list.map(formatFormulaValue).join(sep)
      }
      case 'first':
        return Array.isArray(args[0]) ? args[0][0] ?? null : args[0] ?? null
      case 'last':
        return Array.isArray(args[0]) ? args[0][args[0].length - 1] ?? null : args[0] ?? null
      case 'unique':
        return Array.isArray(args[0]) ? [...new Map(args[0].map(value => [isFormulaPage(value) ? value.id : value, value])).values()] : [args[0]]
      case 'includes':
        return Array.isArray(args[0]) && args[0].some(value => equalFormulaValues(value, args[1], true))
      case 'id':
        if (isFormulaPage(args[0])) return args[0].id
        if (args[0] === undefined && 'row' in this.ctx) return this.ctx.row.id
        return null
      case 'at':
        return this.listValue(args[0], name, offset).at(toNumber(args[1])) ?? null
      case 'slice':
        return this.listValue(args[0], name, offset).slice(toNumber(args[1]), args[2] === undefined ? undefined : toNumber(args[2]))
      case 'flat':
        return this.listValue(args[0], name, offset).flat()
      case 'reverse':
        return [...this.listValue(args[0], name, offset)].reverse()
      case 'split':
        return formatFormulaValue(args[0]).split(formatFormulaValue(args[1]))
      case 'now': case 'today':
        return formulaCurrentDate(name === 'now', 'row' in this.ctx ? this.ctx.now ?? Date.now() : Date.now())
      case 'parseDate':
        return parseFormulaDate(args[0])
      case 'dateStart': case 'dateEnd':
        return formulaDateEndpoint(args[0], name === 'dateEnd')
      case 'dateRange':
        return formulaDateRange(args[0], args[1])
      case 'timestamp':
        return databaseDateTimestamp(args[0]) ?? null
      case 'fromTimestamp':
        return formulaDateFromTimestamp(args[0])
      case 'dateBetween':
        return formulaDateDifference(args[0], args[1], String(args[2] ?? 'days'))
      case 'dateAdd': case 'dateSubtract':
        return shiftFormulaDate(args[0], toNumber(args[1]) * (name === 'dateAdd' ? 1 : -1), String(args[2] ?? 'days')) ?? ''
      default:
        throw new FormulaError(`Unknown function: ${name}()`, offset)
    }
  }
}

export function rewriteFormulaPropertyReferences(
  expression: string, source: CollectionRecord, renamed: CollectionRecord,
  after: FormulaContext['schema'], relatedCollectionsById: Record<string, CollectionRecord>
): string {
  const edits: { from: number; to: number; text: string }[] = []
  try {
    new FormulaParser(tokenize(expression), {
      schema: source.schema,
      relatedCollectionsById,
      onReference: ({ name, from, to, quoted, collectionId }) => {
        if ((collectionId ?? source.id) !== renamed.id) return
        const previous = findFormulaProperty(renamed.schema, name)
        if (!previous || name === previous.id || !Object.hasOwn(after, previous.id)) return
        const property = after[previous.id]
        if (property.name === previous.name && findFormulaProperty(after, name)?.id === previous.id) return
        const key = formulaPropertyKey(property, after)
        const text = quoted ? JSON.stringify(key) : formulaPropertyReference(property, after)
        edits.push({ from, to, text })
      }
    }).parseExpression()
  } catch {
    // Keep legacy expressions with syntax errors intact so they can still be edited.
    return expression
  }
  edits.sort((a, b) => a.from - b.from)
  let result = ''
  let offset = 0
  for (const edit of edits) {
    result += expression.slice(offset, edit.from) + edit.text
    offset = edit.to
  }
  return result + expression.slice(offset)
}

export function validateFormula(
  expression: string, schema: FormulaContext['schema'], propertyId?: string,
  relatedCollectionsById?: FormulaContext['relatedCollectionsById']
): FormulaDiagnostic | undefined {
  if (!expression.trim()) return
  try {
    const visitedFormulas = new Set(propertyId === undefined ? [] : [propertyId])
    new FormulaParser(tokenize(expression), { schema, relatedCollectionsById, visitedFormulas, checkedFormulas: new Set() }).parseExpression()
  } catch (cause) {
    return {
      message: cause instanceof Error ? cause.message : String(cause),
      offset: cause instanceof FormulaError ? cause.offset : 0
    }
  }
}

export function evaluateFormula(expression: string, ctx: FormulaContext): FormulaResult {
  const activeFormulas = new Set(Array.from(ctx.visitedFormulas ?? [], id => JSON.stringify([ctx.row.id, id])))
  return evaluateWithContext(expression, { ...ctx, now: ctx.now ?? Date.now(), activeFormulas })
}

function evaluateWithContext(expression: string, ctx: FormulaRuntimeContext): FormulaResult {
  const trimmed = expression.trim()
  if (!trimmed) {
    return { value: '', display: '' }
  }
  try {
    const tokens = tokenize(trimmed)
    const parser = new FormulaParser(tokens, ctx)
    const value = parser.parseExpression()
    return {
      value,
      display: formatFormulaValue(value)
    }
  } catch (error) {
    return {
      value: null,
      display: '',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

function rollupEmpty(value: unknown): boolean {
  return value == null || value === '' || (Array.isArray(value) && !value.length)
}

function rollupNumbers(extracted: unknown[], aggregation: string): number | string {
  const values = extracted.flatMap(value => {
    const number = filterNumber(value)
    return number === undefined ? [] : [number]
  })
  if (aggregation === 'sum' || aggregation === 'average') {
    const total = values.reduce((a, b) => a + b, 0)
    return aggregation === 'sum' ? total : values.length ? Number((total / values.length).toFixed(2)) : 0
  }
  if (!values.length) return ''
  if (aggregation === 'median') {
    values.sort((a, b) => a - b)
    const center = Math.floor(values.length / 2)
    return values.length % 2 ? values[center] : values[center - 1] / 2 + values[center] / 2
  }
  const min = values.reduce((a, b) => Math.min(a, b))
  const max = values.reduce((a, b) => Math.max(a, b))
  return aggregation === 'min' ? min : aggregation === 'max' ? max : max - min
}

function rollupDates(values: unknown[], aggregation: string): string {
  let min = Infinity, max = -Infinity
  for (const value of values) {
    const start = civilDay(value)
    const end = value && typeof value === 'object' && 'end' in value ? civilDay(value.end) : undefined
    if (start !== undefined) {
      min = Math.min(min, start)
      max = Math.max(max, start, end ?? start)
    }
  }
  if (min === Infinity) return ''
  if (aggregation === 'date_range') {
    const days = max - min
    return days + (days === 1 ? ' day' : ' days')
  }
  return new Date((aggregation === 'earliest_date' ? min : max) * 86400000).toISOString().slice(0, 10)
}

export function computeRollupValue(
  row: BlockRecord,
  rollupProp: PropertySchema,
  schema: Record<string, PropertySchema>,
  relatedRowsById: Record<string, BlockRecord>
): unknown {
  const cfg = rollupProp.rollup
  if (!cfg) return ''
  const relProp = schema[cfg.relation_property_id]
  if (!relProp || relProp.type !== 'relation') return ''

  const rawIds = row.properties[relProp.id]
  const relatedIds = new Set(Array.isArray(rawIds) ? rawIds.map(String) : [])
  const relatedRows = [...relatedIds]
    .map((id) => relatedRowsById[id])
    .filter((b): b is BlockRecord => Boolean(b?.alive && (!relProp.relation || b.parent_id === relProp.relation.collection_id)))

  const extracted = relatedRows.map((relRow) =>
    cfg.target_property_id === 'title'
      ? richTextToPlainText(relRow.properties.title)
      : relRow.properties[cfg.target_property_id]
  )

  const nonempty = extracted.filter(value => !rollupEmpty(value))
  const unique = () => [...new Map(nonempty.map(value => [aggregationValueKey(value), value])).values()]
  const percent = (count: number) => relatedRows.length ? Math.round(count / relatedRows.length * 100) + '%' : '0%'
  switch (cfg.aggregation) {
    case 'count_all':
      return relatedRows.length
    case 'count_values':
    case 'count_not_empty':
      return nonempty.length
    case 'count_unique':
    case 'count_unique_values':
      return unique().length
    case 'count_empty':
      return relatedRows.length - nonempty.length
    case 'percent_empty':
      return percent(relatedRows.length - nonempty.length)
    case 'percent_not_empty':
      return percent(nonempty.length)
    case 'sum': case 'average': case 'min': case 'max': case 'median': case 'range':
      return rollupNumbers(extracted, cfg.aggregation)
    case 'earliest_date': case 'latest_date': case 'date_range':
      return rollupDates(extracted, cfg.aggregation)
    case 'count_checked': case 'count_unchecked': case 'percent_checked': case 'percent_unchecked': {
      const checked = extracted.filter((v) => v === true).length
      const count = cfg.aggregation.endsWith('_unchecked') ? relatedRows.length - checked : checked
      return cfg.aggregation.startsWith('percent_') ? percent(count) : count
    }
    case 'show_unique_values':
      return unique().map(formatFormulaValue).filter(Boolean).join(', ')
    case 'show_original':
    default:
      return extracted.map(formatFormulaValue).filter(Boolean).join(', ')
  }
}
