import { useEffect, useLayoutEffect, useRef } from 'react'
import type { KeyboardEvent } from 'react'
import type { Playlist } from './library'

export function QuickTrackMenu({ x, y, title, entryKey, playlists, trigger, onChoose, onCreate, onPlay, onNext, onQueue, onAudio, close }: {
  x: number
  y: number
  title: string
  entryKey: string
  playlists: Playlist[]
  trigger?: HTMLElement | null
  onChoose: (id: string) => void
  onCreate: () => void
  onPlay?: () => void
  onNext?: () => void
  onQueue?: () => void
  onAudio?: () => void
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(close)

  useLayoutEffect(() => {
    closeRef.current = close
  }, [close])

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const width = element.offsetWidth
    const height = element.offsetHeight
    element.style.left = Math.max(8, Math.min(x, window.innerWidth - width - 8)) + 'px'
    element.style.top = Math.max(8, Math.min(y, window.innerHeight - height - 8)) + 'px'
    element.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [x, y, title, entryKey, trigger])

  useEffect(() => {
    // A scroll event can arrive after contextmenu even when the list was
    // already at its new position on right-click. Only dismiss on movement.
    const offsets = new Map<Element, [number, number]>()
    for (let node = trigger?.parentElement; node; node = node.parentElement) {
      offsets.set(node, [node.scrollLeft, node.scrollTop])
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) closeRef.current()
    }
    function dismiss() { closeRef.current() }
    function scroll(event: Event) {
      const target = event.target
      if (target === document || target === window || !trigger?.isConnected) return dismiss()
      if (!(target instanceof Element)) return
      const start = offsets.get(target)
      if (start && (target.scrollLeft !== start[0] || target.scrollTop !== start[1])) dismiss()
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', scroll, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [trigger])

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (trigger?.isConnected) trigger.focus({ preventScroll: true })
      }
      close()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])
    if (!buttons.length) return
    event.preventDefault()
    const index = buttons.findIndex(button => button === document.activeElement)
    const increment = event.key === 'ArrowDown' ? 1 : -1
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + increment + buttons.length) % buttons.length
    buttons[next].focus()
  }

  return <div ref={ref} className="music-quick-menu" role="menu" aria-label={'曲目操作 · ' + title} onKeyDown={navigate}>
    <div className="music-quick-items" role="group" aria-label="加入歌单">
      <p aria-hidden="true">加入歌单</p>
      {playlists.map(item => <button role="menuitem" type="button" key={item.id}
        onClick={() => onChoose(item.id)} disabled={item.tracks.includes(entryKey)}>
        <span>{item.name}</span>{item.tracks.includes(entryKey) && <small>已加入</small>}
      </button>)}
      <button role="menuitem" type="button" onClick={onCreate}>＋ 新建歌单并加入</button>
    </div>
    {(onPlay || onNext || onQueue || onAudio) && <div className="music-quick-items" role="group" aria-label="播放操作">
      {onPlay && <button role="menuitem" type="button" onClick={onPlay}>播放</button>}
      {onNext && <button role="menuitem" type="button" onClick={onNext}>插播下一首</button>}
      {onQueue && <button role="menuitem" type="button" onClick={onQueue}>加入队列</button>}
      {onAudio && <button role="menuitem" type="button" onClick={onAudio}>本地音源</button>}
    </div>}
  </div>
}
