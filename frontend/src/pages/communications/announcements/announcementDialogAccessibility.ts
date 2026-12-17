export type KeyboardLike = {key: string; shiftKey: boolean; preventDefault(): void}
export type FocusTarget = {focus(): void}
export type FocusScope = FocusTarget & {contains(target: unknown): boolean}

export const handleAnnouncementDialogKey = (
  event: KeyboardLike,
  dialog: FocusScope,
  items: FocusTarget[],
  activeElement: unknown,
  close: () => void,
): void => {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (event.key !== 'Tab') return
  if (!items.length) {
    event.preventDefault()
    dialog.focus()
    return
  }
  const first = items[0]
  const last = items[items.length - 1]
  if (event.shiftKey && (activeElement === first || !dialog.contains(activeElement))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (activeElement === last || !dialog.contains(activeElement))) {
    event.preventDefault()
    first.focus()
  }
}
