import { useRef, useState, type DragEvent } from 'react'
import { readDatabaseAttachments, type BlockRecord, type PropertySchema } from '@topia/core/shared'
import type { DatabaseAttachmentActions } from '../types.js'

export function useCardAttachmentDrop(property: PropertySchema | undefined, actions: DatabaseAttachmentActions | undefined) {
  const [active, setActive] = useState<string>()
  const [error, setError] = useState('')
  const pending = useRef(new Set<string>())

  function over(event: DragEvent<HTMLDivElement>, row: BlockRecord) {
    if (!property || !actions || !event.dataTransfer.types.includes('Files')) return false
    event.preventDefault()
    event.stopPropagation()
    const available = !row.format.page_locked && !pending.current.has(row.id)
    event.dataTransfer.dropEffect = available ? 'copy' : 'none'
    setActive(available ? row.id : undefined)
    return true
  }

  function leave(event: DragEvent<HTMLDivElement>, rowId: string) {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
      setActive(previous => previous === rowId ? undefined : previous)
    }
  }

  function drop(event: DragEvent<HTMLDivElement>, row: BlockRecord) {
    const files = Array.from(event.dataTransfer.files)
    if (!property || !actions || !files.length) return false
    event.preventDefault()
    event.stopPropagation()
    setActive(undefined)
    if (row.format.page_locked || pending.current.has(row.id)) return true
    pending.current.add(row.id)
    setError('')
    const current = readDatabaseAttachments(row.properties[property.id])
    void actions.save(row.id, property.id, current, [...current.map(source => ({ source })), ...files.map(file => ({ file }))])
      .catch(cause => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => { pending.current.delete(row.id) })
    return true
  }

  return { active, error, over, leave, drop }
}
