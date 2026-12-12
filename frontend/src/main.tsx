import { StrictMode, useEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { parseLrc, readLibrary, resolveVideo, saveLibrary, searchSongs, trackFor, videoKey } from './library'
import type { BilibiliVideo, Playlist, Song, Track } from './library'
import './style.css'

const panels = [
  { id: 'queue', label: '播放队列' },
  { id: 'playlists', label: '本地歌单' },
  { id: 'history', label: '最近播放' },
  { id: 'videos', label: 'B 站视频' },
] as const

type Panel = typeof panels[number]['id']
type PlaybackStatus = '正在加载' | '正在播放' | '正在缓冲' | '已暂停' | '播放结束' | '播放失败'

function appendKey(keys: string[], key: string) {
  return keys.includes(key) ? keys : [...keys, key]
}

function formatTime(time: number) {
  const seconds = Math.floor(time)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function describeTrack(track: Track) {
  return [track.artist, track.label].filter(Boolean).join(' · ')
}

function SongResults({ songs, play, add, preview }: {
  songs: Song[]
  play: (track: Track) => void
  add: (track: Track) => void
  preview: (video: BilibiliVideo) => void
}) {
  return <div className="song-list">
    {songs.map(song => <article className="song-card" key={song.id}>
      <h3>{song.title}</h3>
      <ul>
        {song.recordings.map(recording => {
          const track = trackFor(song, recording)
          return <li className="recording-row" key={recording.id}>
            <div className="recording-info" role="group" aria-label={describeTrack(track)}>
              <div className="recording-copy">
                <strong>{track.artist}</strong>
                <small>{track.label}{track.durationSeconds ? ' · ' + formatTime(track.durationSeconds) : ''}</small>
              </div>
              <div className="recording-actions">
                {track.audioUrl ? <>
                  <button type="button" className="primary" onClick={() => play(track)}>播放音频</button>
                  <button type="button" className="secondary" onClick={() => add(track)}>加入队列</button>
                </> : <span className="recording-status">仅视频</span>}
              </div>
            </div>
            {track.videos.length > 0 && <div className="video-list">
              {track.videos.map(video => <div className="video-link" key={videoKey(video)}>
                <span>{video.title}</span>
                <button type="button" className="text-button" onClick={() => preview(video)}>查看视频</button>
              </div>)}
            </div>}
          </li>
        })}
      </ul>
    </article>)}
  </div>
}

function Lyrics({ track, currentTime }: { track?: Track, currentTime: number }) {
  const lines = track?.lyrics ?? []
  const active = lines.reduce((last, line, index) => line.atSeconds <= currentTime ? index : last, -1)
  const list = useRef<HTMLOListElement>(null)

  useEffect(() => {
    const panel = list.current
    if (!panel) return
    if (active < 0) {
      panel.scrollTop = 0
      return
    }
    const line = panel.children.item(active)
    if (!(line instanceof HTMLElement)) return
    if (line.offsetTop < panel.scrollTop || line.offsetTop + line.offsetHeight > panel.scrollTop + panel.clientHeight) {
      panel.scrollTop = Math.max(0, line.offsetTop - (panel.clientHeight - line.offsetHeight) / 2)
    }
  }, [active, track?.key])

  return <section className="library-card lyric-card" aria-labelledby="lyric-heading">
    <div className="card-heading"><h2 id="lyric-heading">歌词</h2></div>
    {lines.length > 0 ? <ol className="lyrics" aria-label="同步歌词" ref={list}>
      {lines.map((line, index) => <li key={index} aria-current={index === active ? 'true' : undefined}>
        {line.text}
      </li>)}
    </ol> : <p className="empty-list">{track ? '这个录音版本暂无歌词。' : '播放录音后显示该版本的歌词。'}</p>}
  </section>
}

function App() {
  const [library, setLibrary] = useState(readLibrary)
  const [panel, setPanel] = useState<Panel>('queue')
  const [playlistId, setPlaylistId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState({ query: '' })
  const [results, setResults] = useState<Song[]>([])
  const [records, setRecords] = useState(() => new Map<string, Track>())
  const [loading, setLoading] = useState(true)
  const [searchError, setSearchError] = useState('')
  const [status, setStatus] = useState('')
  const [storageAvailable, setStorageAvailable] = useState(true)
  const [video, setVideo] = useState<BilibiliVideo | null>(null)
  const [videoInput, setVideoInput] = useState('')
  const [videoBusy, setVideoBusy] = useState(false)
  const [videoError, setVideoError] = useState('')
  const [fileError, setFileError] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const [currentKey, setCurrentKey] = useState<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('已暂停')
  const audio = useRef<HTMLAudioElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const activeTrack = useRef<Track | null>(null)
  const objectUrls = useRef<string[]>([])

  const playlist = library.playlists.find(item => item.id === playlistId)
  const current = currentKey ? records.get(currentKey) : undefined
  const queue = library.queue.filter(key => records.get(key)?.audioUrl)

  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setSearchError('')
    searchSongs(search.query, request.signal).then(songs => {
      if (request.signal.aborted) return
      setResults(songs)
      setRecords(previous => {
        const updated = new Map(previous)
        for (const song of songs) {
          for (const recording of song.recordings) {
            const track = trackFor(song, recording)
            updated.set(track.key, track)
          }
        }
        return updated
      })
      setLoading(false)
    }).catch(() => {
      if (request.signal.aborted) return
      setSearchError('曲库暂时无法访问，请重试。')
      setLoading(false)
    })
    return () => request.abort()
  }, [search])

  useEffect(() => {
    setStorageAvailable(saveLibrary(library))
  }, [library])

  useEffect(() => {
    const urls = objectUrls.current
    return () => {
      urls.splice(0).forEach(url => URL.revokeObjectURL(url))
    }
  }, [])

  function addToQueue(track: Track) {
    setLibrary(previous => ({ ...previous, queue: appendKey(previous.queue, track.key) }))
    setStatus('已将「' + track.title + '」加入队列')
  }

  function playTrack(track: Track) {
    const player = audio.current
    if (!player || !track.audioUrl) return
    const changed = activeTrack.current?.key !== track.key || activeTrack.current.audioUrl !== track.audioUrl
    if (changed) {
      activeTrack.current = track
      setCurrentKey(track.key)
      setCurrentTime(0)
      setDuration(0)
      player.src = track.audioUrl
    } else if (player.ended) {
      player.currentTime = 0
    }
    setLibrary(previous => ({ ...previous, queue: appendKey(previous.queue, track.key) }))
    if (!player.paused && !changed) return
    setPlaybackStatus('正在加载')
    void player.play().catch((error: unknown) => {
      if (activeTrack.current?.key !== track.key || !player.paused) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      setPlaybackStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? '已暂停' : '播放失败')
    })
  }

  function clearPlayer() {
    activeTrack.current = null
    const player = audio.current
    if (player) {
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
    setCurrentKey(null)
    setCurrentTime(0)
    setDuration(0)
    setPlaybackStatus('已暂停')
  }

  function adjacentTrack(direction: -1 | 1) {
    if (queue.length === 0) return undefined
    const index = currentKey ? queue.indexOf(currentKey) : -1
    if (index < 0) return records.get(queue[direction === 1 ? 0 : queue.length - 1])
    const next = index + direction
    if (next >= 0 && next < queue.length) return records.get(queue[next])
    if (library.wrapQueue) return records.get(queue[(next + queue.length) % queue.length])
  }

  function previewVideo(clip: BilibiliVideo) {
    audio.current?.pause()
    dialog.current?.showModal()
    setVideo(clip)
  }

  function removeFromQueue(key: string) {
    setLibrary(previous => ({ ...previous, queue: previous.queue.filter(item => item !== key) }))
    if (currentKey === key) clearPlayer()
  }

  async function importVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (videoBusy || !videoInput.trim()) return
    setVideoBusy(true)
    setVideoError('')
    try {
      const clip = await resolveVideo(videoInput.trim())
      setLibrary(previous => ({
        ...previous,
        videos: [...previous.videos.filter(item => videoKey(item) !== videoKey(clip)), clip],
      }))
      setVideoInput('')
      previewVideo(clip)
    } catch (error: unknown) {
      setVideoError(error instanceof Error && !(error instanceof TypeError) ? error.message : '暂时无法解析 B 站视频。')
    } finally {
      setVideoBusy(false)
    }
  }

  async function importAudio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (fileBusy) return
    const form = event.currentTarget
    const input = new FormData(form)
    const file = input.get('audio-file')
    const lrc = input.get('lrc-file')
    if (!(file instanceof File) || !file.name || file.size === 0) {
      setFileError('请选择音频文件。')
      return
    }
    setFileError('')
    setFileBusy(true)
    try {
      let lines: Track['lyrics'] = []
      if (lrc instanceof File && lrc.name) {
        if (lrc.size > 512_000) throw new Error('请选择 500 KB 以内的 LRC 文件。')
        lines = parseLrc(await lrc.text())
        if (lines.length === 0) throw new Error('LRC 文件中没有可用的歌词时间戳。')
      }
      const url = URL.createObjectURL(file)
      objectUrls.current.push(url)
      const id = crypto.randomUUID()
      const track: Track = { id, key: 'local:' + id, title: file.name.replace(/\.[^.]+$/, ''),
        artist: '', label: '本地音频', audioUrl: url, lyrics: lines, videos: [] }
      setRecords(previous => new Map(previous).set(track.key, track))
      addToQueue(track)
      setPanel('queue')
      form.reset()
    } catch (error: unknown) {
      setFileError(error instanceof Error ? error.message : '无法打开本地文件。')
    } finally {
      setFileBusy(false)
    }
  }

  function createPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    if (!name) return
    const added = { id: crypto.randomUUID(), name, tracks: [] }
    setLibrary(previous => ({ ...previous, playlists: [...previous.playlists, added] }))
    setPlaylistId(added.id)
    form.reset()
  }

  function updatePlaylist(id: string, update: (playlist: Playlist) => Playlist) {
    setLibrary(previous => ({
      ...previous,
      playlists: previous.playlists.map(item => item.id === id ? update(item) : item),
    }))
  }

  function loadPlaylist(selected: Playlist) {
    const tracks = selected.tracks.filter(key => records.get(key)?.audioUrl)
    setLibrary(previous => ({ ...previous, queue: tracks }))
    if (currentKey && !tracks.includes(currentKey)) clearPlayer()
    setPanel('queue')
    setStatus('已将「' + selected.name + '」载入队列')
  }

  function deletePlaylist(selected: Playlist) {
    setLibrary(previous => ({ ...previous, playlists: previous.playlists.filter(item => item.id !== selected.id) }))
    setPlaylistId(null)
  }

  function libraryRow(key: string, onRemove?: () => void) {
    const track = records.get(key)
    const clip = library.videos.find(item => videoKey(item) === key)
    if (!track && !clip) return null
    const title = track?.title ?? clip?.title
    return <li className={'track-row' + (currentKey === key ? ' selected' : '')} key={key}>
      <button type="button" className="track-select" aria-current={currentKey === key ? 'true' : undefined}
        onClick={() => track ? playTrack(track) : clip && previewVideo(clip)}>
        <span className="track-mark" aria-hidden="true">{track ? '♪' : '▷'}</span>
        <span className="track-copy"><strong>{title}</strong><small>{track ? describeTrack(track) : 'B 站视频预览'}</small></span>
      </button>
      {onRemove && <button type="button" className="remove" aria-label={'移除 ' + title} onClick={onRemove}>×</button>}
    </li>
  }

  const previousTrack = adjacentTrack(-1)
  const nextTrack = adjacentTrack(1)
  const playing = playbackStatus === '正在播放' || playbackStatus === '正在缓冲'
  const mainButtonPauses = playing || playbackStatus === '正在加载'

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">♪</span><strong>Music Player</strong></div>
      <nav aria-label="音乐资料库">
        {panels.map(item => <button type="button" className={'nav-item' + (panel === item.id ? ' current' : '')}
          key={item.id} aria-current={panel === item.id ? 'true' : undefined} onClick={() => setPanel(item.id)}>{item.label}</button>)}
      </nav>
      <div className="sidebar-footer">歌单保存在此浏览器{!storageAvailable && <p role="status">浏览器存储不可用。</p>}</div>
    </aside>

    <main>
      <header className="page-header"><h1>歌曲搜索</h1></header>
      <form className="search-form inline-form" role="search" onSubmit={event => {
        event.preventDefault()
        setSearch({ query: query.trim() })
      }}>
        <label htmlFor="song-query" className="sr-only">歌名或歌手</label>
        <input id="song-query" type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="搜索曲库中的歌名或歌手" autoComplete="off" maxLength={100} />
        <button type="submit" className="primary">搜索</button>
      </form>
      {search.query && <a className="external-link search-external" target="_blank" rel="noreferrer"
        href={'https://search.bilibili.com/all?' + new URLSearchParams({ keyword: search.query })}>在 B 站搜索「{search.query}」 ↗</a>}
      <p role="status" className="sr-only">{status}</p>

      <div className="workspace">
        <section aria-labelledby="catalog-heading">
          <div className="results-heading"><h2 id="catalog-heading">{search.query ? '搜索结果' : '歌曲目录'}</h2>
            {!loading && !searchError && <span className="count">{results.length} 首</span>}
          </div>
          {loading ? <p className="empty-list" role="status">正在加载曲库…</p>
            : searchError ? <p className="empty-list error" role="alert">{searchError}</p>
            : results.length > 0 ? <SongResults songs={results} play={playTrack} add={addToQueue} preview={previewVideo} />
            : <p className="empty-list">曲库没有匹配的歌曲。</p>}
        </section>

        <div className="side-stack">
          <Lyrics track={current} currentTime={currentTime} />
          <section className="library-card" aria-labelledby="library-heading">
            <div className="card-heading">
              <h2 id="library-heading">{panels.find(item => item.id === panel)?.label}</h2>
              {panel === 'queue' && <span className="count">{queue.length} 首</span>}
            </div>

            {panel === 'queue' && <>
              {queue.length ? <ul className="track-list">{queue.map(key => libraryRow(key, () => removeFromQueue(key)))}</ul>
                : <p className="empty-list">从搜索结果添加可播放的音频。</p>}
              <div className="queue-options"><label>
                <input type="checkbox" checked={library.wrapQueue} onChange={event => {
                  const wrapQueue = event.target.checked
                  setLibrary(previous => ({ ...previous, wrapQueue }))
                }} /> 队列循环
              </label></div>
              <details className="local-files">
                <summary>打开本地音频与歌词</summary>
                <p className="empty-list">仅在本次打开时使用，文件保留在设备上。</p>
                <form onSubmit={importAudio}>
                  <label htmlFor="audio-file">音频文件</label>
                  <input id="audio-file" name="audio-file" type="file" accept="audio/*,.mp3,.m4a,.ogg,.opus,.wav,.flac" required />
                  <label htmlFor="lrc-file">LRC 歌词（可选）</label>
                  <input id="lrc-file" name="lrc-file" type="file" accept=".lrc" />
                  <button type="submit" className="secondary" disabled={fileBusy}>将本地音频加入队列</button>
                  {fileError && <p className="error" role="alert">{fileError}</p>}
                </form>
              </details>
            </>}

            {panel === 'playlists' && <div className="panel-content">
              <form className="inline-form" onSubmit={createPlaylist}>
                <label className="sr-only" htmlFor="playlist-name">新歌单名称</label>
                <input id="playlist-name" name="name" placeholder="新歌单名称" maxLength={64} required />
                <button type="submit" className="secondary">新建歌单</button>
              </form>
              <ul className="playlist-list">
                {library.playlists.map(item => <li key={item.id}>
                  <button type="button" className={'playlist-button' + (playlist?.id === item.id ? ' selected' : '')}
                    aria-current={playlist?.id === item.id ? 'true' : undefined} onClick={() => setPlaylistId(item.id)}>
                    <strong>{item.name}</strong><small>{item.tracks.length} 项</small>
                  </button>
                </li>)}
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
                  <button type="button" className="secondary" disabled={!queue.length}
                    onClick={() => updatePlaylist(playlist.id, item => ({ ...item, tracks: queue.reduce(appendKey, item.tracks) }))}>
                    从队列添加
                  </button>
                  <button type="button" className="secondary" disabled={!playlist.tracks.some(key => records.get(key)?.audioUrl)}
                    onClick={() => loadPlaylist(playlist)}>载入队列</button>
                </div>
                <ul className="track-list">{playlist.tracks.map(key => libraryRow(key, () => updatePlaylist(playlist.id,
                  item => ({ ...item, tracks: item.tracks.filter(candidate => candidate !== key) }))))}</ul>
                <button type="button" className="danger-link" onClick={() => deletePlaylist(playlist)}>删除歌单</button>
              </div>}
            </div>}

            {panel === 'history' && (library.history.length > 0 ? <>
              <ul className="track-list">{library.history.map(key => libraryRow(key))}</ul>
              <div className="queue-options">
                <button type="button" className="danger-link"
                  onClick={() => setLibrary(previous => ({ ...previous, history: [] }))}>清除记录</button>
              </div>
            </> : <p className="empty-list">音频开始播放后会出现在这里。</p>)}

            {panel === 'videos' && <div className="panel-content">
              <form onSubmit={importVideo}>
                <div className="inline-form">
                  <label className="sr-only" htmlFor="video-input">BV 号或 B 站视频链接</label>
                  <input id="video-input" value={videoInput} onChange={event => setVideoInput(event.target.value)}
                    placeholder="BV 号或 B 站视频链接" maxLength={1024} required />
                  <button type="submit" className="secondary" disabled={videoBusy || !videoInput.trim()}>打开视频</button>
                </div>
                {videoError && <p role="alert" className="error">{videoError}</p>}
              </form>
              <ul className="track-list">{library.videos.map(item => libraryRow(videoKey(item)))}</ul>
            </div>}
          </section>
        </div>
      </div>
    </main>

    <footer className="audio-dock" aria-label="音频播放器">
      <audio ref={audio} preload="metadata"
        onLoadedMetadata={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onDurationChange={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
        onPlaying={event => {
          const track = activeTrack.current
          if (!track || event.currentTarget.paused) return
          setPlaybackStatus('正在播放')
          setLibrary(previous => ({ ...previous, history: [track.key, ...previous.history.filter(key => key !== track.key)].slice(0, 30) }))
        }}
        onWaiting={event => { if (activeTrack.current && !event.currentTarget.paused) setPlaybackStatus('正在缓冲') }}
        onPause={event => { if (activeTrack.current && event.currentTarget.paused && !event.currentTarget.ended) setPlaybackStatus('已暂停') }}
        onError={() => { if (activeTrack.current) setPlaybackStatus('播放失败') }}
        onEnded={event => {
          if (!activeTrack.current || !event.currentTarget.ended) return
          setPlaybackStatus('播放结束')
          if (nextTrack) playTrack(nextTrack)
        }} />
      <div className="current-track">
        <strong>{current?.title ?? '未选择歌曲'}</strong>
        <small role="status">{current ? playbackStatus + ' · ' + describeTrack(current) : '请选择可播放的录音'}</small>
      </div>
      <div className="transport">
        <button type="button" className="secondary" disabled={!previousTrack} onClick={() => previousTrack && playTrack(previousTrack)}>上一首</button>
        <button type="button" className="primary" disabled={!current && !nextTrack} onClick={() => {
          if (mainButtonPauses) {
            audio.current?.pause()
          } else {
            const track = current ?? nextTrack
            if (track) playTrack(track)
          }
        }}>{mainButtonPauses ? '暂停' : '播放'}</button>
        <button type="button" className="secondary" disabled={!nextTrack} onClick={() => nextTrack && playTrack(nextTrack)}>下一首</button>
      </div>
      <div className="seek">
        <span>{formatTime(currentTime)}</span>
        <label className="sr-only" htmlFor="playback-position">播放进度</label>
        <input type="range" id="playback-position" min={0} max={duration || 1} step={0.01}
          disabled={!current || duration === 0} value={Math.min(currentTime, duration)}
          onChange={event => {
            if (audio.current) {
              audio.current.currentTime = Number(event.target.value)
              setCurrentTime(audio.current.currentTime)
            }
          }} />
        <span>{formatTime(duration)}</span>
      </div>
    </footer>

    <dialog className="video-dialog" ref={dialog} aria-labelledby="video-heading"
      onClose={() => setVideo(null)} onClick={(event: MouseEvent<HTMLDialogElement>) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}>
      <div className="video-details">
        <div className="card-heading">
          <h2 id="video-heading">{video?.title ?? 'B 站视频'}</h2>
          <button type="button" className="secondary" onClick={() => dialog.current?.close()}>关闭视频</button>
        </div>
        {video && <>
          <div className="player-screen"><iframe title={'Bilibili 官方播放器 · ' + video.bvid + ' · P' + video.page}
            src={video.embedUrl} loading="lazy" allow="fullscreen; picture-in-picture" allowFullScreen /></div>
          <p><a className="external-link" href={video.sourceUrl} target="_blank" rel="noreferrer">打开 B 站原视频 ↗</a></p>
        </>}
      </div>
    </dialog>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
