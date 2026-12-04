import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FontLibraryProvider } from '@topia/editor'
import { importedFontFamily, MAX_FONT_BYTES, type WorkspaceFont } from '@topia/core/shared'

export function WorkspaceFonts({ children }: { children: ReactNode }) {
  const [fonts, setFonts] = useState<WorkspaceFont[]>([])
  const registered = useRef(new Map<string, FontFace>())

  function register(font: WorkspaceFont) {
    if (registered.current.has(font.assetId)) return
    const face = new FontFace(importedFontFamily(font.assetId), `url("topia-asset://${font.assetId}?font=1")`)
    registered.current.set(font.assetId, face)
    document.fonts.add(face)
  }

  useEffect(() => {
    let current = true
    void window.topia.listWorkspaceFonts().then(list => {
      if (!current) return
      for (const font of list) register(font)
      setFonts(previous => [...list, ...previous.filter(font => !list.some(saved => saved.assetId === font.assetId))])
    }).catch(error => console.error('Could not load workspace fonts', error))
    return () => {
      current = false
      for (const face of registered.current.values()) document.fonts.delete(face)
      registered.current.clear()
    }
  }, [])

  async function importFont(file: File) {
    if (file.size > MAX_FONT_BYTES) throw new Error('字体文件大小不能超过 64 MB')
    const bytes = await file.arrayBuffer()
    try {
      await new FontFace('Topia Font Validation', bytes).load()
    } catch {
      throw new Error('无法读取该字体文件')
    }
    const font = await window.topia.importWorkspaceFont(file.name, new Uint8Array(bytes))
    register(font)
    setFonts(list => list.some(item => item.assetId === font.assetId) ? list : [...list, font])
    return font
  }

  return <FontLibraryProvider value={{ fonts, importFont }}>{children}</FontLibraryProvider>
}
