import type { WorkspaceChangeEvent } from '../types/transaction.js'

export type ChangeListener = (event: WorkspaceChangeEvent) => void

export class WorkspaceEventBus {
  private readonly listeners = new Set<ChangeListener>()

  subscribe(listener: ChangeListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  emit(event: WorkspaceChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch (error) {
        console.error('[WorkspaceEventBus] Listener failed:', error)
      }
    }
  }
}
