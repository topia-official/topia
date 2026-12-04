import { createContext, useContext } from 'react'
import type { CalendarWeekStart } from '@topia/core/shared'

export interface DatePreferences {
  dateFormat: 'friendly' | 'numeric' | 'iso'
  hourCycle: '24' | '12'
  weekStart: CalendarWeekStart
}

export const defaultDatePreferences: DatePreferences = { dateFormat: 'friendly', hourCycle: '24', weekStart: 0 }
const context = createContext(defaultDatePreferences)
export const DatePreferencesProvider = context.Provider
export const useDatePreferences = () => useContext(context)

const friendly = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const numeric = new Intl.DateTimeFormat(undefined, { dateStyle: 'short' })
const wallDate = {
  friendly: new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }),
  numeric: new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeZone: 'UTC' })
}
const clocks = {
  '12': new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true }),
  '24': new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
}

export function formatDate(date: Date, style: DatePreferences['dateFormat'], useUtc = false): string {
  if (style !== 'iso') return (useUtc ? wallDate[style] : style === 'friendly' ? friendly : numeric).format(date)
  if (useUtc) return date.toISOString().slice(0, 10)
  return [date.getFullYear().toString().padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}

export function formatClock(date: Date, cycle: DatePreferences['hourCycle']): string {
  return clocks[cycle].format(date)
}

export function weekOffset(day: number, start: CalendarWeekStart) {
  return (day - start + 7) % 7
}
