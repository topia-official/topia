import { createContext, useContext } from 'react'

export type UiLanguage = 'default' | 'zh-CN' | 'en-US'
export type UiText = (chinese: string, english: string, legacyEnglish?: boolean) => string

const context = createContext<UiLanguage>('default')
export const UiLanguageProvider = context.Provider
export const useUiLanguage = () => useContext(context)

const chinese: UiText = zh => zh
const english: UiText = (_, en) => en
const legacy: UiText = (zh, en, legacyEnglish) => legacyEnglish ? en : zh

export function useUiText(): UiText {
  const language = useUiLanguage()
  return language === 'en-US' ? english : language === 'zh-CN' ? chinese : legacy
}
