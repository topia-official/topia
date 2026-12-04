import { isCalendarDay, isValidRichText, type DateMention } from '@topia/core/shared'

export function readDateMention(raw: string | undefined): DateMention | undefined {
  if (!raw || raw.length > 512) return
  try {
    const date = JSON.parse(raw) as DateMention
    if (isValidRichText([['', [['d', date]]]]) && isCalendarDay(date.start_date) &&
        (!date.end_date || isCalendarDay(date.end_date))) return date
  } catch {}
}

export function dateMentionLabel(date: DateMention): string {
  const start = [date.start_date, date.start_time].filter(Boolean).join(' ')
  const end = date.end_date && [date.end_date, date.end_time].filter(Boolean).join(' ')
  return end ? start + ' → ' + end : start
}
