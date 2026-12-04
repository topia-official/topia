export type ThemePreference = 'topia' | 'system' | 'light' | 'dark'

const STORAGE_KEY = 'color-scheme'

export function readStoredTheme(): ThemePreference {
  try {
    const val = localStorage.getItem(STORAGE_KEY)
    if (val === 'system' || val === 'light' || val === 'dark' || val === 'topia') return val
  } catch {
    // Ignore storage access errors
  }
  return 'topia'
}

export function applyThemePreference(pref: ThemePreference): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
  const content = pref === 'system' ? 'light dark' : pref === 'topia' ? 'light' : pref
  if (meta) {
    meta.content = content
  }
  if (pref === 'topia') {
    document.documentElement.dataset.theme = 'topia'
  } else {
    delete document.documentElement.dataset.theme
  }
  try {
    localStorage.setItem(STORAGE_KEY, pref)
  } catch {
    // Theme still applies even if persistence fails
  }
}
