import type { KeyboardEvent } from 'react'

// The playlist and playback menus both contain real buttons. Skip items already in a playlist.
export function navigateMenu(event: KeyboardEvent<HTMLDivElement>, trigger: HTMLElement | null | undefined, close: () => void) {
  if (event.key === 'Escape' || event.key === 'Tab') {
    if (event.key === 'Escape') event.preventDefault()
    if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    close()
    return
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  if (!buttons.length) return
  event.preventDefault()
  const index = buttons.findIndex(button => button === document.activeElement)
  const increment = event.key === 'ArrowDown' ? 1 : -1
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + increment + buttons.length) % buttons.length
  buttons[next].focus()
}
