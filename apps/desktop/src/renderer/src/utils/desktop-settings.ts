import { defaultDatePreferences, type DatePreferences } from '@topia/database'
import { localAttachmentId } from '@topia/core/shared'
import type { UiLanguage } from '@topia/core/ui-language'

export interface LocalProfile {
  name: string
  avatar?: string
}

export interface DesktopSettings {
  profile: LocalProfile
  language: UiLanguage
  dates: DatePreferences
  contrast: 'system' | 'standard' | 'more'
  appearance: 'soft' | 'classic'
}

export const DESKTOP_SETTINGS_KEY = 'ui.desktop-settings.v1'
export const defaultDesktopSettings: DesktopSettings = {
  profile: { name: '' },
  language: 'default',
  dates: defaultDatePreferences,
  contrast: 'system',
  appearance: 'soft'
}

export function readDesktopSettings(saved?: Partial<DesktopSettings>): DesktopSettings {
  const avatar = saved?.profile?.avatar
  return {
    language: saved?.language === 'zh-CN' || saved?.language === 'en-US' ? saved.language : 'default',
    profile: {
      name: typeof saved?.profile?.name === 'string' ? saved.profile.name : '',
      avatar: typeof avatar === 'string' && localAttachmentId(avatar) ? avatar : undefined
    },
    dates: {
      dateFormat: saved?.dates?.dateFormat === 'numeric' || saved?.dates?.dateFormat === 'iso' ? saved.dates.dateFormat : 'friendly',
      hourCycle: saved?.dates?.hourCycle === '12' ? '12' : '24',
      weekStart: saved?.dates?.weekStart === 1 ? 1 : 0
    },
    contrast: saved?.contrast === 'more' || saved?.contrast === 'standard' ? saved.contrast : 'system',
    appearance: saved?.appearance === 'classic' ? 'classic' : defaultDesktopSettings.appearance
  }
}
