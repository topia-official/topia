import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { InlineEmojiProvider, type InlineEmojiChoice } from '@topia/editor'
import { describePageIcon } from '@topia/core/page-icon'
import './styles/app.css'
import { App } from './App'
import { WorkspaceFonts } from './components/WorkspaceFonts'
import { loadIconPreferences, withRecentIcon, writePreferences } from './components/icon-preferences'

const emojiLibrary = {
  async load() {
    const [{ emojiGroups, emojiChoicesFor }, preferences] = await Promise.all([
      import('./components/page-icons'), loadIconPreferences()
    ])
    return {
      groups: emojiGroups,
      recent: preferences.recent.filter(icon => describePageIcon(icon.value)?.kind === 'text'),
      choices: (group: string, query: string) => emojiChoicesFor(group, query, preferences.tone)
    }
  },
  remember(choice: InlineEmojiChoice) {
    void writePreferences(current => withRecentIcon(current, {
      ...choice, search: `${choice.name.toLowerCase()} ${choice.value}`
    })).catch(() => undefined)
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <InlineEmojiProvider library={emojiLibrary}>
      <WorkspaceFonts><App /></WorkspaceFonts>
    </InlineEmojiProvider>
  </StrictMode>
)
