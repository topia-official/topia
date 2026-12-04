import { richTextToPlainText } from '../types/block.js'
import type { DatabaseFormQuestion, DatabaseFormSettings, PropertySchema } from '../types/collection.js'

export function canUseFormProperty(property: PropertySchema): boolean {
  return !property.relation?.sub_item_role && !property.relation?.dependency_role &&
    ['title', 'text', 'number', 'checkbox', 'select', 'status', 'multi_select', 'date', 'url', 'email', 'phone_number', 'relation', 'files']
      .includes(property.type)
}

export function defaultDatabaseForm(schema: Record<string, PropertySchema>): DatabaseFormSettings {
  return {
    questions: Object.values(schema).filter(canUseFormProperty).map(property => ({
      propertyId: property.id, ...(property.type === 'title' ? { required: true } : {})
    }))
  }
}

export function readDatabaseForm(schema: Record<string, PropertySchema>, stored?: DatabaseFormSettings): DatabaseFormSettings {
  if (!stored || !Array.isArray(stored.questions)) return defaultDatabaseForm(schema)
  const seen = new Set<string>()
  const questions = stored.questions.filter(question => {
    if (!question || !Object.hasOwn(schema, question.propertyId) || seen.has(question.propertyId) ||
        !canUseFormProperty(schema[question.propertyId])) return false
    seen.add(question.propertyId)
    return true
  })
  return { ...stored, questions }
}

export function missingFormAnswer(property: PropertySchema, value: unknown): boolean {
  if (property.type === 'checkbox') return value !== true
  if (property.type === 'title' && Array.isArray(value)) return !richTextToPlainText(value).trim()
  if (typeof value === 'string') return !value.trim()
  if (Array.isArray(value)) return !value.length
  return value == null
}

export function validateDatabaseForm(settings: DatabaseFormSettings, schema: Record<string, PropertySchema>): DatabaseFormSettings {
  if (!Array.isArray(settings?.questions) || !settings.questions.length) throw new Error('Add at least one question')
  const text = (value: unknown): string | undefined => {
    if (value === undefined) return undefined
    if (typeof value !== 'string') throw new Error('Expected text for the form settings')
    return value.trim() || undefined
  }
  const seen = new Set<string>()
  const questions = settings.questions.map((question): DatabaseFormQuestion => {
    const id = question?.propertyId
    if (typeof id !== 'string' || !Object.hasOwn(schema, id) || !canUseFormProperty(schema[id])) {
      throw new Error('Choose a writable database property for every question')
    }
    if (seen.has(id)) throw new Error('Each property can appear only once')
    if (question.required !== undefined && typeof question.required !== 'boolean') throw new Error('Invalid required setting')
    seen.add(id)
    return { propertyId: id, label: text(question.label), description: text(question.description), required: question.required || undefined }
  })
  return {
    title: text(settings.title), description: text(settings.description), submitLabel: text(settings.submitLabel),
    confirmation: text(settings.confirmation), questions
  }
}
