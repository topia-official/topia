import { createContext, useContext, type ReactNode } from 'react'
import type { WorkspaceFont } from '@topia/core/shared'

interface FontLibrary {
  fonts: WorkspaceFont[]
  importFont: (file: File) => Promise<WorkspaceFont>
}

const context = createContext<FontLibrary | null>(null)
export function FontLibraryProvider({ value, children }: { value: FontLibrary; children: ReactNode }) {
  return <context.Provider value={value}>{children}</context.Provider>
}
export function useFontLibrary() {
  return useContext(context)
}
