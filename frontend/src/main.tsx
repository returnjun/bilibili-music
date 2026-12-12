import { StrictMode, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { addTrack, readLibrary, resolveTrack, saveLibrary, trackKey } from './library'
import type { Playlist, Track } from './library'
import './style.css'

type Panel = 'queue' | 'playlists' | 'history'

const panels = [
  { id: 'queue', label: '播放队列', icon: '≡' },
  { id: 'playlists', label: '本地歌单', icon: '▤' },
  { id: 'history', label: '最近打开', icon: '◷' },
] as const

function trackTitle(track: Track) {
  return track.title?.trim() || track.bvid
}

function trackLabel(track: Track) {
  const detail = ['P' + track.page]
  if (track.uploader) detail.push(track.uploader)
  if (track.durationSeconds != null) {
    const minutes = Math.floor(track.durationSeconds / 60)
    const seconds = String(track.durationSeconds % 60).padStart(2, '0')
    detail.push(minutes + ':' + seconds)
  }
  if (track.startSeconds > 0) detail.push(track.startSeconds + ' 秒起播')
  return detail.join(' · ')
}

function TrackRow({ track, selected, onSelect, action }: {
  track: Track
  selected?: boolean
  onSelect: () => void
  action?: ReactNode
}) {
  return (
    <li className={'track-row' + (selected ? ' selected' : '')}>
      <button className="track-select" type="button" onClick={onSelect} aria-current={selected ? 'true' : undefined}>
        <span className="track-mark" aria-hidden="true">♫</span>
        <span className="track-copy">
          <strong>{trackTitle(track)}</strong>
          <small>{trackLabel(track)}</small>
        </span>
      </button>
      {action}
    </li>
  )
}

function App() {
  const [library, setLibrary] = useState(readLibrary)
  const [panel, setPanel] = useState<Panel>('queue')
  const [currentKey, setCurrentKey] = useState<string | null>(null)
  const [playlistId, setPlaylistId] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [storageAvailable, setStorageAvailable] = useState(true)
  const current = library.queue.find(track => trackKey(track) === currentKey)
  const playlist = library.playlists.find(item => item.id === playlistId)
  const currentIndex = library.queue.findIndex(track => trackKey(track) === currentKey)

  useEffect(() => {
    setStorageAvailable(saveLibrary(library))
  }, [library])

  function openTrack(track: Track) {
    const key = trackKey(track)
    setLibrary(previous => ({
      ...previous,
      queue: addTrack(previous.queue, track),
      history: [track, ...previous.history.filter(item => trackKey(item) !== key)].slice(0, 30),
    }))
    setCurrentKey(key)
  }

  function removeTrack(track: Track) {
    const key = trackKey(track)
    setLibrary(previous => ({ ...previous, queue: previous.queue.filter(item => trackKey(item) !== key) }))
    if (key === currentKey) setCurrentKey(null)
  }

  function adjacentIndex(direction: -1 | 1) {
    const count = library.queue.length
    if (count === 0) return -1
    if (currentIndex === -1) return direction === 1 ? 0 : count - 1
    const index = currentIndex + direction
    if (index >= 0 && index < count) return index
    return library.wrapQueue && count > 1 ? (index + count) % count : -1
  }

  function selectAdjacent(index: number) {
    const track = library.queue[index]
    if (track) openTrack(track)
  }

  async function importTrack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !input.trim()) return
    setBusy(true)
    setStatus('')
    setError('')
    try {
      const track = await resolveTrack(input.trim())
      setLibrary(previous => ({ ...previous, queue: addTrack(previous.queue, track) }))
      setInput('')
      setPanel('queue')
      setStatus(trackTitle(track) + ' · P' + track.page + ' 已保存到队列')
    } catch (error: unknown) {
      setError(error instanceof Error && !(error instanceof TypeError) ? error.message : '无法连接解析服务。')
    } finally {
      setBusy(false)
    }
  }

  function createPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    if (!name) return
    const newPlaylist = { id: crypto.randomUUID(), name, tracks: [] }
    setLibrary(previous => ({ ...previous, playlists: [...previous.playlists, newPlaylist] }))
    setPlaylistId(newPlaylist.id)
    form.reset()
  }

  function updatePlaylist(id: string, update: (playlist: Playlist) => Playlist) {
    setLibrary(previous => ({
      ...previous,
      playlists: previous.playlists.map(item => item.id === id ? update(item) : item),
    }))
  }

  function loadPlaylist(playlist: Playlist) {
    setLibrary(previous => ({ ...previous, queue: [...playlist.tracks] }))
    setCurrentKey(null)
    setPanel('queue')
    setStatus('已将「' + playlist.name + '」载入队列')
  }

  function deletePlaylist(playlist: Playlist) {
    setLibrary(previous => ({ ...previous, playlists: previous.playlists.filter(item => item.id !== playlist.id) }))
    setPlaylistId(null)
  }

  const backIndex = adjacentIndex(-1)
  const nextIndex = adjacentIndex(1)

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">b.</span>
          <strong>Bilibili Music</strong>
        </div>
        <nav aria-label="音乐资料库">
          {panels.map(item => (
            <button
              type="button"
              className={'nav-item' + (panel === item.id ? ' current' : '')}
              key={item.id}
              onClick={() => setPanel(item.id)}
              aria-current={panel === item.id ? 'true' : undefined}
            >
              <span aria-hidden="true">{item.icon}</span>{item.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="local-dot" aria-hidden="true" />歌单保存在此浏览器
          {!storageAvailable && <p role="status">浏览器存储不可用。</p>}
        </div>
      </aside>

      <main>
        <header className="page-header">
          <h1>播放台</h1>
          <a className="external-link" href="https://search.bilibili.com/" target="_blank" rel="noreferrer">去 B 站搜索 <span aria-hidden="true">↗</span></a>
        </header>

        <section className="import-card" aria-labelledby="import-heading">
          <div>
            <h2 id="import-heading">添加 B 站视频</h2>
            <p>粘贴 BV 号或完整视频链接。</p>
          </div>
          <form onSubmit={importTrack}>
            <div className="inline-form">
              <label className="sr-only" htmlFor="track-input">BV 号或 B 站视频链接</label>
              <input
                id="track-input"
                placeholder="BV 号或 https://www.bilibili.com/video/…"
                value={input}
                onChange={event => { setInput(event.target.value); setError('') }}
                maxLength={1024}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'import-error' : undefined}
                disabled={busy}
                required
              />
              <button type="submit" className="primary" disabled={busy || !input.trim()}>{busy ? '正在解析…' : '＋ 加入队列'}</button>
            </div>
            {error && <p className="feedback error" role="alert" id="import-error">{error}</p>}
          </form>
        </section>
        <p className="sr-only" role="status">{status}</p>

        <div className="workspace">
          <section className="player-card" aria-labelledby="player-heading">
            <div className="card-heading">
              <h2 id="player-heading">官方播放器</h2>
              {current && <a className="external-link" href={current.sourceUrl} target="_blank" rel="noreferrer">B 站原视频 <span aria-hidden="true">↗</span></a>}
            </div>
            <div className="player-screen">
              {current ? (
                <iframe
                  key={current.embedUrl}
                  title={'Bilibili 官方播放器 · ' + trackTitle(current) + ' · P' + current.page}
                  src={current.embedUrl}
                  allow="fullscreen; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <div className="empty-player">
                  <div className="waveform" aria-hidden="true">
                    {[14, 23, 38, 53, 64, 42, 33, 21, 12].map(height => <i key={height} style={{ height }} />)}
                  </div>
                  <h3>选择一首曲目</h3>
                  <p>从队列打开视频，再在官方播放器内点击播放。</p>
                </div>
              )}
            </div>
            <div className="player-footer">
              <div className="current-track">
                <strong>{current ? trackTitle(current) : '当前未选择曲目'}</strong>
                <small>{current ? trackLabel(current) : '使用官方播放器内的播放和暂停按钮'}</small>
              </div>
              <div className="transport" aria-label="队列切换">
                <button className="secondary" type="button" disabled={backIndex < 0} onClick={() => selectAdjacent(backIndex)}>← 上一首</button>
                <button className="secondary" type="button" disabled={nextIndex < 0} onClick={() => selectAdjacent(nextIndex)}>下一首 →</button>
              </div>
            </div>
            <div className="player-note">
              {current?.metadataStatus === 'UNAVAILABLE'
                ? '本次验证只获取播放链接，尚未接入标题、时长和歌词。'
                : '播放、暂停和进度由 B 站播放器处理。'}
            </div>
          </section>

          <section className="library-card" aria-labelledby="library-heading">
            <div className="card-heading">
              <h2 id="library-heading">{panels.find(item => item.id === panel)?.label}</h2>
              {panel === 'queue' && <span className="count">{library.queue.length} 首</span>}
            </div>

            {panel === 'queue' && <>
              {library.queue.length > 0 ? (
                <ul className="track-list">
                  {library.queue.map(track => (
                    <TrackRow
                      key={trackKey(track)}
                      track={track}
                      selected={trackKey(track) === currentKey}
                      onSelect={() => openTrack(track)}
                      action={<button className="remove" type="button" aria-label={'移出队列 ' + trackTitle(track) + ' P' + track.page} onClick={() => removeTrack(track)}>×</button>}
                    />
                  ))}
                </ul>
              ) : (
                <p className="empty-list">队列还是空的，先添加一个 B 站视频。</p>
              )}
              <div className="queue-options">
                <label><input type="checkbox" checked={library.wrapQueue} onChange={event => {
                  const wrapQueue = event.target.checked
                  setLibrary(previous => ({ ...previous, wrapQueue }))
                }} /> 手动切歌时首尾循环</label>
                <p>播完后需手动切到下一首。</p>
              </div>
            </>}

            {panel === 'playlists' && <div className="panel-content">
              <form className="inline-form" onSubmit={createPlaylist}>
                <label className="sr-only" htmlFor="playlist-name">新歌单名称</label>
                <input id="playlist-name" name="name" placeholder="新歌单名称" maxLength={64} required />
                <button type="submit" className="secondary">新建歌单</button>
              </form>
              <ul className="playlist-list">
                {library.playlists.map(item => (
                  <li key={item.id}>
                    <button
                      className={'playlist-button' + (playlist?.id === item.id ? ' selected' : '')}
                      type="button"
                      onClick={() => setPlaylistId(item.id)}
                      aria-current={playlist?.id === item.id ? 'true' : undefined}
                    >
                      <strong>{item.name}</strong>
                      <small>{item.tracks.length} 首</small>
                    </button>
                  </li>
                ))}
              </ul>
              {playlist && <div className="playlist-detail">
                <form className="inline-form" onSubmit={event => {
                  event.preventDefault()
                  const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
                  if (name) updatePlaylist(playlist.id, item => ({ ...item, name }))
                }}>
                  <label className="sr-only" htmlFor="rename-playlist">编辑歌单名称</label>
                  <input id="rename-playlist" key={playlist.id} name="name" defaultValue={playlist.name} maxLength={64} required />
                  <button type="submit" className="secondary">重命名</button>
                </form>
                <div className="playlist-actions">
                  <button
                    className="secondary"
                    type="button"
                    disabled={library.queue.length === 0}
                    onClick={() => updatePlaylist(playlist.id, item => ({
                      ...item, tracks: library.queue.reduce(addTrack, item.tracks),
                    }))}
                  >从队列添加</button>
                  <button className="secondary" type="button" disabled={playlist.tracks.length === 0} onClick={() => loadPlaylist(playlist)}>载入队列</button>
                </div>
                <ul className="track-list">
                  {playlist.tracks.map(track => (
                    <TrackRow
                      key={trackKey(track)}
                      track={track}
                      onSelect={() => openTrack(track)}
                      selected={trackKey(track) === currentKey}
                      action={<button className="remove" type="button" aria-label={'移出歌单 ' + trackTitle(track) + ' P' + track.page} onClick={() => updatePlaylist(playlist.id, item => ({
                        ...item, tracks: item.tracks.filter(candidate => trackKey(candidate) !== trackKey(track)),
                      }))}>×</button>}
                    />
                  ))}
                </ul>
                <button className="danger-link" type="button" onClick={() => deletePlaylist(playlist)}>删除歌单</button>
              </div>}
            </div>}

            {panel === 'history' && <>
              {library.history.length > 0 ? <>
                <ul className="track-list">
                  {library.history.map(track => (
                    <TrackRow key={trackKey(track)} track={track} selected={trackKey(track) === currentKey} onSelect={() => openTrack(track)} />
                  ))}
                </ul>
                <div className="queue-options">
                  <p>记录已打开的曲目。</p>
                  <button className="danger-link" type="button" onClick={() => setLibrary(previous => ({ ...previous, history: [] }))}>清除记录</button>
                </div>
              </> : (
                <p className="empty-list">打开视频后，曲目会出现在这里。</p>
              )}
            </>}
          </section>
        </div>
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
