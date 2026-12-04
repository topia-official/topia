import {
  Type, AlignLeft, Hash, CircleChevronDown, ListChecks, CircleDot, Calendar, SquareCheck,
  Link, Mail, Phone, Paperclip, Link2, ListFilter, Sigma, MousePointer, Fingerprint, Clock, History,
  Bed, BookOpen, Headset, Footprints, FlaskConical, SquarePen, Sun
} from 'lucide-react'
import type { PropertySchema, PropertyType } from '@topia/core/shared'

export const propertyIcons = {
  title: Type, text: AlignLeft, number: Hash, select: CircleChevronDown, multi_select: ListChecks,
  status: CircleDot, date: Calendar, checkbox: SquareCheck, url: Link, email: Mail, phone_number: Phone,
  files: Paperclip, relation: Link2, rollup: ListFilter, formula: Sigma, button: MousePointer,
  unique_id: Fingerprint, created_time: Clock, last_edited_time: History
} satisfies Record<PropertyType, typeof Type>

const customIcons: Record<string, typeof Type> = {
  bed: Bed, book: BookOpen, headset: Headset, run: Footprints, chemistry: FlaskConical, compose: SquarePen, sun: Sun
}

export function propertyIcon(property: PropertySchema) {
  return property.icon && Object.hasOwn(customIcons, property.icon) ? customIcons[property.icon] : propertyIcons[property.type]
}
