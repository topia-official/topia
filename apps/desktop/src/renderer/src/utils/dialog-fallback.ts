/**
 * Fallback light-dismiss for browsers without native `<dialog closedby="any">`.
 */
export function attachDialogLightDismissFallback(dialog: HTMLDialogElement): () => void {
  if ('closedBy' in HTMLDialogElement.prototype) {
    return () => {}
  }

  const handleClick = (event: MouseEvent): void => {
    if (event.target !== dialog) return
    const rect = dialog.getBoundingClientRect()
    const isDialogContent =
      rect.top <= event.clientY &&
      event.clientY <= rect.top + rect.height &&
      rect.left <= event.clientX &&
      event.clientX <= rect.left + rect.width
    if (isDialogContent) return
    dialog.close()
  }

  dialog.addEventListener('click', handleClick)
  return () => dialog.removeEventListener('click', handleClick)
}
