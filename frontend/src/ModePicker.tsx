import { useId, useLayoutEffect, useRef, useState } from 'react'
import { navigateMenu } from './menuNavigation'
import { createPortal } from 'react-dom'
import { PlayerIcon } from './PlayerIcon'
import { playbackModes } from './playbackOrder'
import type { PlaybackMode } from './playbackOrder'

const modes = Object.keys(playbackModes) as PlaybackMode[]
const symbols = { order: 'queue', list: 'repeat', one: 'single', shuffle: 'shuffle' } as const

export function ModePicker({ mode, change }: { mode: PlaybackMode; change: (mode: PlaybackMode) => void }) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()

  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    const anchor = trigger.current
    const panel = menu.current
    if (!open || !anchor || !panel) return
    const place = () => {
      const rect = anchor.getBoundingClientRect()
      const above = rect.top - panel.offsetHeight - 8
      const y = above > 8 ? above : rect.bottom + 8
      panel.style.top = Math.max(8, Math.min(y, innerHeight - panel.offsetHeight - 8)) + 'px'
      panel.style.left = Math.max(8, Math.min(rect.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8)) + 'px'
    }
    const outside = (event: Event) => {
      const target = event.target
      if (target instanceof Node && !panel.contains(target) && !anchor.contains(target)) setOpen(false)
    }
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && event.target.contains(anchor)) place()
    }
    place()
    panel.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  return <>
    <button type="button" className="playback-mode" data-mode={mode} ref={trigger}
      aria-label={'播放模式 · ' + playbackModes[mode]} title={'播放模式 · ' + playbackModes[mode]}
      aria-haspopup="menu" aria-controls={open ? id : undefined} aria-expanded={open}
      onClick={() => setOpen(!open)} onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault()
          setOpen(true)
        }
      }}>
      <PlayerIcon name={symbols[mode]} size={17} />
      <span>{playbackModes[mode]}</span>
      <PlayerIcon name="down" size={13} />
    </button>
    {open && createPortal(
      <div ref={menu} id={id} role="menu" aria-label="播放模式" className="mode-menu" onKeyDown={event => navigateMenu(event, trigger.current, () => setOpen(false))}>
        {modes.map(value => <button type="button" key={value} role="menuitemradio" tabIndex={-1}
          aria-checked={value === mode} onClick={() => { change(value); close() }}>
          <PlayerIcon name={symbols[value]} size={18} />
          {playbackModes[value]}
          {value === mode && <PlayerIcon name="check" size={16} />}
        </button>)}
      </div>, document.body)}
  </>
}
