import type { TopiaDesktopApi } from '../../shared/ipc'

declare global {
  interface Window {
    topia: TopiaDesktopApi
  }
}

export {}
