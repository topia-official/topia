import type { IconChoice } from './page-icons'

type CustomIcon = { name: string; value: string }
export type IconPreferences = { tone: number; recent: IconChoice[]; custom: CustomIcon[] }

const preferenceKey = 'ui.page-icons.v1'
export const defaultIconPreferences: IconPreferences = { tone: 0, recent: [], custom: [] }
let pending: Promise<unknown> = Promise.resolve()

async function readPreferences(): Promise<IconPreferences> {
  return await window.topia.getKvState<IconPreferences>(preferenceKey) ?? defaultIconPreferences
}

export async function loadIconPreferences(): Promise<IconPreferences> {
  await pending.catch(() => undefined)
  return readPreferences()
}

export function writePreferences(update: (old: IconPreferences) => IconPreferences) {
  pending = pending.catch(() => undefined).then(async () => {
    await window.topia.setKvState(preferenceKey, update(await readPreferences()))
  })
  return pending
}

export function withRecentIcon(prefs: IconPreferences, icon: IconChoice): IconPreferences {
  return { ...prefs, recent: [icon, ...prefs.recent.filter(item => item.value !== icon.value)].slice(0, 24) }
}
