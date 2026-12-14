import { useMemo, useState } from 'react'
import type { MouseEvent } from 'react'
import type { MusicEntry } from './library'
import type { ResultGroup } from './MusicResults'
import { PlayerIcon } from './PlayerIcon'
import './library-feature.css'

export function LibraryFeature({ groups, history, current, playing, dockSize, play, add }: {
  groups: ResultGroup[]
  history: string[]
  current: string | null
  playing: boolean
  dockSize?: 'large' | 'compact'
  play: (entry: MusicEntry) => void
  add: (entry: MusicEntry, event: MouseEvent<HTMLButtonElement>, playlistOnly: boolean) => void
}) {
  const [picked, setPicked] = useState<string>()
  const slides = useMemo(() => groups.flatMap(group => {
    const byTrack = group.key === 'imported' || group.key === 'device'
    const recent = group.rows.find(row => row.key === history[0])
    const selection = byTrack ? group.rows : [recent ?? group.rows[0]]
    return selection.map(row => ({ row, title: byTrack ? row.entry.title : group.title }))
  }), [groups, history])
  if (!slides.length) return null
  const preferred = slides.findIndex(({ row }) => row.key === (picked ?? history[0]))
  const index = preferred >= 0 ? preferred : Math.max(0, slides.findIndex(({ row }) => (row.durationSeconds ?? 0) > 90))
  const { row, title } = slides[index]
  const active = current === row.key
  const resize = active && dockSize
  const recent = history.includes(row.key)
  const step = (delta: number) => setPicked(slides[(index + delta + slides.length) % slides.length].row.key)
  return <section className="library-feature" data-landscape={index % 3} aria-labelledby="feature-title">
    <div className="feature-copy" key={row.key}>
      <p className="feature-eyebrow"><PlayerIcon name="waveform" size={16} />
        {active ? playing ? '正在播放' : '当前曲目' : recent ? '最近聆听' : '曲库精选'}</p>
      <h2 id="feature-title" aria-live="polite" title={row.entry.title}>{title}</h2>
      <p className="feature-source">{[row.artist, row.detail].filter(Boolean).join(' · ')}</p>
    </div>
    <div className="feature-actions">
      <button type="button" className="feature-play" onClick={() => play(row.entry)}>
        {resize ? <><PlayerIcon name={resize === 'large' ? 'down' : 'up'} size={18} />
          {resize === 'large' ? '收起画面' : '放大画面'}</> : <>
          <PlayerIcon name={active && playing ? 'pause' : 'play'} size={18} />
          {active && playing ? '暂停播放' : active ? '继续播放' : '立即播放'}
        </>}
      </button>
      <button type="button" className="feature-add" aria-label={'将「' + row.entry.title + '」加入歌单'}
        title="加入歌单" aria-haspopup="menu" onClick={event => add(row.entry, event, true)}>
        <PlayerIcon name="plus" size={20} />
      </button>
      {slides.length > 1 && <div className="feature-nav">
        <button type="button" aria-label="上一张精选" onClick={() => step(-1)}><PlayerIcon name="chevron" size={17} /></button>
        <button type="button" aria-label="下一张精选" onClick={() => step(1)}><PlayerIcon name="chevron" size={17} /></button>
      </div>}
    </div>
  </section>
}
