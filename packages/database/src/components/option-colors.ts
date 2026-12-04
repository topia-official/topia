const TAG_COLOR_CLASS: Record<string, string> = {
  gray: 'ln-color-gray_background text-[var(--text-primary)]',
  brown: 'ln-color-brown_background text-[var(--text-primary)]',
  orange: 'ln-color-orange_background text-[var(--text-primary)]',
  yellow: 'ln-color-yellow_background text-[var(--text-primary)]',
  green: 'ln-color-green_background text-[var(--text-primary)]',
  blue: 'ln-color-blue_background text-[var(--text-primary)]',
  purple: 'ln-color-purple_background text-[var(--text-primary)]',
  pink: 'ln-color-pink_background text-[var(--text-primary)]',
  red: 'ln-color-red_background text-[var(--text-primary)]'
}

const DOT_COLOR_CLASS: Record<string, string> = {
  gray: 'bg-neutral-400',
  blue: 'bg-sky-500',
  green: 'bg-emerald-500',
  yellow: 'bg-amber-500',
  red: 'bg-rose-500',
  purple: 'bg-purple-500',
  pink: 'bg-pink-500',
  orange: 'bg-orange-500',
  brown: 'bg-amber-800'
}

export function getOptionColorClass(color?: string): string {
  return TAG_COLOR_CLASS[color ?? 'gray'] ?? TAG_COLOR_CLASS.gray
}

export function getOptionDotClass(color?: string): string {
  return DOT_COLOR_CLASS[color ?? 'gray'] ?? DOT_COLOR_CLASS.gray
}

export const optionColors = Object.keys(TAG_COLOR_CLASS)
