import { plainTextToRichText } from '../types/block.js'
import type { PropertySchema } from '../types/collection.js'
import { isValidRichText } from './clipboard-paragraph.js'
import { externalAttachmentUrl, localAttachmentId } from './database-attachments.js'
import { splitEndpoint, validateCalendarRange } from './calendar-endpoints.js'

export function normalizeDatabaseCellDate(value: unknown): { start: string; end?: string; time_zone?: string } | null | undefined {
  if (value === null || value === '') return null
  const range = typeof value === 'string' ? { start: value } : value
  if (!range || typeof range !== 'object' || Array.isArray(range)) return
  const { start, end, time_zone: zone } = range as Record<string, unknown>
  if (typeof start !== 'string' || (end != null && typeof end !== 'string') || (zone != null && typeof zone !== 'string')) return
  try {
    validateCalendarRange(splitEndpoint(start), end == null ? undefined : splitEndpoint(end), zone ?? undefined)
    return { start, ...(end == null ? {} : { end }), ...(zone == null ? {} : { time_zone: zone }) }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
  }
}

export function normalizeBatchCell(prop: PropertySchema, value: unknown): unknown {
  const empty = value === null || value === ''
  const option = (name: string) => prop.options?.some(o => o.value === name)
  switch (prop.type) {
    case 'title':
      if (isValidRichText(value)) return value
      if (empty || typeof value === 'string') return plainTextToRichText(value || '')
      break
    case 'text':
    case 'url':
    case 'email':
    case 'phone_number':
      if (empty || typeof value === 'string') return value
      break
    case 'number': {
      if (empty) return null
      if (typeof value !== 'number' && typeof value !== 'string') break
      if (typeof value === 'string' && !value.trim()) return null
      const number = Number(value)
      if (Number.isFinite(number)) return number
      break
    }
    case 'checkbox':
      if (empty || value === false || value === 0) return false
      if (value === true || value === 1) return true
      if (typeof value === 'string' && /^(true|yes|1)$/i.test(value.trim())) return true
      if (typeof value === 'string' && /^(false|no|0)$/i.test(value.trim())) return false
      break
    case 'select':
    case 'status':
      if (empty) return null
      if (typeof value === 'string' && option(value)) return value
      break
    case 'multi_select':
    case 'relation':
      if (empty) return []
      if (Array.isArray(value) && value.every(id => typeof id === 'string' &&
        (prop.type === 'relation' || option(id)))) return [...new Set(value)]
      break
    case 'date': {
      const date = normalizeDatabaseCellDate(value)
      if (date !== undefined) return date
      break
    }
    case 'files':
      if (empty || (Array.isArray(value) && !value.length)) return []
      if (Array.isArray(value) && value.every(source => typeof source === 'string' &&
        (localAttachmentId(source) || externalAttachmentUrl(source)))) return [...value]
      break
    default:
      throw new Error(`Property is read-only: ${prop.name}`)
  }
  throw new Error(`Invalid ${prop.type} value for ${prop.name}`)
}
