import { useId } from 'react'
import type { DragEvent, MouseEvent } from 'react'
import type { MusicEntry } from './library'
import { PlayerIcon } from './PlayerIcon'
import { TrackArtwork } from './TrackArtwork'
import './music-results.css'

export interface ResultRow {
  key: string
  entry: MusicEntry
  artist: string
  detail?: string
  durationSeconds?: number | null
  audio: boolean
}

export interface ResultGroup {
  key: string
  title: string
  rows: ResultRow[]
}

function duration(seconds?: number | null) {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '—'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function MusicResults({ groups, selected, playing, play, openMenu, onDrag }: {
  groups: ResultGroup[]
  selected: string | null
  playing: string | null
  onDrag: (event: DragEvent<HTMLElement>, entry: MusicEntry) => void
  play: (entry: MusicEntry) => void
  openMenu: (entry: MusicEntry, event: MouseEvent<HTMLElement>, playlistOnly?: boolean) => void
}) {
  const descriptionPrefix = useId()
  let offset = 0
  return <div className="music-results">
    <table aria-label="曲目列表">
      <thead><tr>
        <th scope="col" className="music-result-index"><abbr title="序号">#</abbr></th>
        <th scope="col">曲目</th>
        <th scope="col" className="music-result-meta">艺人 / 来源</th>
        <th scope="col" className="music-result-duration">时长</th>
        <th scope="col" className="music-result-action-cell" aria-label="操作" />
      </tr></thead>
      {groups.map(group => {
        const start = offset
        offset += group.rows.length
        const showGroup = group.rows.length > 1 && !group.rows.some(row => row.entry.title === group.title)
        return <tbody className="music-result-group" key={group.key}>
          {showGroup && <tr className="music-result-group-label"><th scope="rowgroup" colSpan={5}>{group.title}</th></tr>}
          {group.rows.map((row, index) => {
            const current = row.key === selected
            const source = row.audio ? '音频' : 'B 站视频'
            const descriptionId = descriptionPrefix + '-' + (start + index)
            return <tr key={row.key} className="music-result-row" draggable onDragStart={event => onDrag(event, row.entry)} data-current={current || undefined}
              onContextMenu={event => openMenu(row.entry, event)}>
              <td className="music-result-index">{playing === row.key
                ? <PlayerIcon name="waveform" size={16} /> : start + index + 1}</td>
              <th scope="row" className="music-result-track">
                <button type="button" className="music-result-play" aria-label={'播放 ' + row.entry.title}
                  aria-describedby={descriptionId} aria-current={current ? 'true' : undefined} onClick={() => play(row.entry)}>
                  <span className="music-result-art" aria-hidden="true">
                    <TrackArtwork id={row.key} cover={'bvid' in row.entry ? row.entry.coverUrl : undefined} />
                    <span className="music-result-art-play"><PlayerIcon name="play" size={17} /></span>
                  </span>
                  <span className="music-result-name">
                    <strong title={row.entry.title}>{row.entry.title}</strong>
                    {row.detail && <small className="music-result-detail" title={row.detail}>{row.detail}</small>}
                    <small className="music-result-compact-meta">{[row.artist, row.detail ?? source].filter(Boolean).join(' · ')}</small>
                  </span>
                </button>
                <span hidden id={descriptionId}>{[row.artist, row.detail, source].filter(Boolean).join(' · ')}</span>
              </th>
              <td className="music-result-meta">
                <div>
                  {row.artist && <span className="music-result-artist" title={row.artist}>{row.artist}</span>}
                  <span className={'music-result-source' + (row.audio ? ' audio' : '')}>{source}</span>
                </div>
              </td>
              <td className="music-result-duration">{duration(row.durationSeconds)}</td>
              <td className="music-result-action-cell">
                <div className="music-result-actions">
                  <button type="button" className="music-result-save" aria-haspopup="menu" aria-label="加入歌单"
                    title="加入歌单" onClick={event => openMenu(row.entry, event, true)}><PlayerIcon name="plus" size={17} /></button>
                  <button type="button" className="music-result-more" aria-haspopup="menu" aria-label={'更多操作 ' + row.entry.title}
                    title="更多操作" onClick={event => openMenu(row.entry, event)}><PlayerIcon name="more" size={18} /></button>
                </div>
              </td>
            </tr>
          })}
        </tbody>
      })}
    </table>
  </div>
}
