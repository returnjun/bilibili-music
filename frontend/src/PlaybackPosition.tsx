import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

type PositionMode = 'audio' | 'official' | 'jump'

function formatTime(time: number, mode: PositionMode) {
  // The official player rounds both clocks up. Keep fractional seconds for seeking.
  const seconds = mode === 'official' ? Math.ceil(time) : Math.floor(time)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  const prefix = hours ? twoDigits(hours) + ':' : ''
  return prefix + (hours || mode === 'official' ? twoDigits(minutes) : minutes) + ':' + twoDigits(seconds % 60)
}

export function rangeProgress(fraction: number) {
  return { '--range-value': Math.min(1, Math.max(0, fraction)) * 100 + '%' } as CSSProperties
}

export function PlaybackPosition({ duration, position, onSeek, mode }: {
  duration: number
  position: number
  onSeek: (position: number) => void
  mode: PositionMode
}) {
  const [draft, setDraft] = useState<number>()
  const range = useRef<HTMLInputElement>(null)
  const shown = Math.min(draft ?? position, duration)
  const jumpOnly = mode === 'jump'
  const elapsed = formatTime(shown, mode)
  const total = formatTime(duration, mode)
  const label = jumpOnly ? '选择 B 站起播位置' : '播放进度'
  // The native range sends many input events and one change on release.
  // Only change may seek. React's synthetic onChange also receives input events,
  // and committing on pointerup races the final change with the previous time.
  const commit = useEffectEvent((value: number) => {
    setDraft(undefined)
    onSeek(value)
  })
  useLayoutEffect(() => {
    const slider = range.current!
    const change = () => commit(slider.valueAsNumber)
    slider.addEventListener('change', change)
    return () => slider.removeEventListener('change', change)
  }, [])
  useLayoutEffect(() => {
    if (draft === undefined && range.current) range.current.valueAsNumber = shown
  }, [draft, shown])
  return <div className="music-dock-seek">
    {jumpOnly && <strong>定位</strong>}
    <span>{elapsed}</span>
    <label className="sr-only" htmlFor="playback-position">{label}</label>
    <input type="range" id="playback-position" min={0} max={duration} step={jumpOnly ? 1 : 0.01}
      aria-valuetext={elapsed + ' / ' + total}
      title={jumpOnly ? '松开后从目标时间重新加载 B 站播放器' : '拖动调整播放进度'}
      ref={range} style={rangeProgress(shown / duration)} defaultValue={shown}
      onInput={event => setDraft(event.currentTarget.valueAsNumber)}
      onPointerCancel={() => setDraft(undefined)}
      onBlur={() => setDraft(undefined)}
      onKeyDown={event => {
        const step = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 5
          : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -5 : 0
        if (!step) return
        event.preventDefault()
        onSeek(Math.max(0, Math.min(duration, shown + step)))
      }} />
    <span>{total}</span>
  </div>
}
