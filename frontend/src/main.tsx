import { StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, MouseEvent, ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { nameSelectedVideo, parseLrc, readLibrary, resolveVideo, saveLibrary, searchSongs, trackFor, videoKey } from './library'
import type { BilibiliVideo, Playlist, Song, Track } from './library'
import { BilibiliSearch } from './BilibiliSearch'
import { bilibiliLinkInText } from './bilibiliDrop'
import type { BilibiliSelection } from './bilibiliDrop'
import { PlaylistPicker } from './PlaylistPicker'
import type { PlaylistDestination } from './PlaylistPicker'
import { MusicResults } from './MusicResults'
import type { ResultGroup, ResultRow } from './MusicResults'
import { QuickTrackMenu } from './QuickTrackMenu'
import { PlayerIcon } from './PlayerIcon'
import { listLocalAudio, removeLocalAudio, saveLocalAudio } from './localAudio'
import type { StoredLocalAudio } from './localAudio'
import './style.css'
import './music-deck.css'

const panels = [
  { id: 'catalog', label: '曲库', icon: 'library' },
  { id: 'playlists', label: '本地歌单', icon: 'playlist' },
  { id: 'history', label: '最近播放', icon: 'history' },
  { id: 'videos', label: 'B 站曲目', icon: 'video' },
] as const

const inspectorTabs = [
  { id: 'now', label: '正在播放' },
  { id: 'queue', label: '播放队列' },
  { id: 'lyrics', label: '歌词' },
] as const

type Panel = typeof panels[number]['id']
type Inspector = typeof inspectorTabs[number]['id']
type PlaybackStatus = '正在加载' | '正在播放' | '正在缓冲' | '已暂停' | '播放结束' | '播放失败'
type SearchScope = 'auto' | 'catalog' | 'bilibili' | 'bilibili-fallback'
type SearchRequest = { query: string; submission: number }
type PlaylistEntry = Track | BilibiliVideo
const noCatalogResults: Song[] = []

function entryKey(entry: PlaylistEntry) {
  return 'key' in entry ? entry.key : videoKey(entry)
}

function audioTrack(recording: StoredLocalAudio, audioUrl: string): Track {
  return { id: recording.key, key: recording.key, title: recording.title, artist: recording.artist,
    label: '本地音频', audioUrl, lyrics: recording.lyrics, videos: [] }
}

function appendKey(keys: string[], key: string) {
  return keys.includes(key) ? keys : [...keys, key]
}

function moveKey(keys: string[], key: string, direction: -1 | 1) {
  const index = keys.indexOf(key)
  const target = index + direction
  if (index < 0 || target < 0 || target >= keys.length) return keys
  const moved = [...keys]
  moved[index] = keys[target]
  moved[target] = key
  return moved
}

function storeVideo(videos: BilibiliVideo[], clip: BilibiliVideo) {
  const key = videoKey(clip)
  return videos.some(item => videoKey(item) === key)
    ? videos.map(item => videoKey(item) === key ? clip : item)
    : [...videos, clip]
}

function formatTime(time: number) {
  const seconds = Math.floor(time)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function describeTrack(track: Track) {
  return [track.artist, track.label].filter(Boolean).join(' · ')
}

function RecordArt({ compact = false }: { compact?: boolean }) {
  return <span className={compact ? 'record-art compact' : 'record-art'} aria-hidden="true"><span /></span>
}

function officialPlaybackUrl(clip: BilibiliVideo) {
  const url = new URL(clip.embedUrl)
  url.searchParams.set('autoplay', '1')
  url.searchParams.set('muted', '0')
  return url.href
}

function resultGroups(songs: Song[], savedVideos: Map<string, BilibiliVideo>, device: Map<string, Track>, query: string): ResultGroup[] {
  const keys = new Set<string>()
  function vid(clip: BilibiliVideo): ResultRow[] {
    const key = videoKey(clip)
    if (keys.has(key)) return []
    keys.add(key)
    const audio = device.get(key)
    return [{ key, entry: clip, artist: clip.artist ?? 'B 站', detail: audio ? '已绑定本地音源' : clip.label,
      durationSeconds: audio ? audio.durationSeconds : clip.durationSeconds, audio: !!audio }]
  }
  function recording(track: Track): ResultRow {
    return { key: track.key, entry: track, artist: track.artist, detail: track.label,
      durationSeconds: track.durationSeconds, audio: true }
  }

  const groups = songs.flatMap(song => {
    const rows = song.recordings.flatMap(item => {
      const track = trackFor(song, item)
      const videos = item.videos.flatMap(video => {
        const saved = savedVideos.get(videoKey(video))
        const clip = { ...video, ...saved, artist: saved?.artist ?? item.artist, label: saved?.label ?? item.label,
          durationSeconds: saved?.durationSeconds ?? (item.audioUrl ? undefined : item.durationSeconds),
          sourceTitle: saved?.sourceTitle ?? video.title }
        return vid(nameSelectedVideo(clip, saved))
      })
      return track.audioUrl ? [recording(track), ...videos] : videos
    })
    return rows.length ? [{ key: song.id, title: song.title, rows }] : []
  })

  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  function match(parts: Array<string | undefined>) {
    const text = parts.filter(Boolean).join(' ').toLocaleLowerCase()
    return terms.every(term => text.includes(term))
  }

  const imports = Array.from(savedVideos.values()).filter(clip => match([clip.title, clip.sourceTitle, clip.artist, clip.bvid])).flatMap(vid)
  const local = Array.from(device.values()).filter(track => track.key.startsWith('local:') && match([track.title, track.artist])).map(recording)
  if (imports.length) groups.push({ key: 'imported', title: '已导入的 B 站曲目', rows: imports })
  if (local.length) groups.push({ key: 'device', title: '本地文件', rows: local })
  return groups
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

function VideoImportForm({ inputId, label, button, input, busy, error, onInput, onSubmit }: {
  inputId: string
  label: string
  button: string
  input: string
  busy: boolean
  error: string
  onInput: (input: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const errorId = inputId + '-error'

  return <form onSubmit={onSubmit}>
    <div className="inline-form">
      <label className="sr-only" htmlFor={inputId}>{label}</label>
      <input id={inputId} value={input} onChange={event => onInput(event.target.value)}
        placeholder={label} maxLength={1024} required disabled={busy}
        aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} />
      <button type="submit" className="secondary" disabled={busy || !input.trim()}>{button}</button>
    </div>
    {error && <p id={errorId} role="alert" className="error">{error}</p>}
  </form>
}

function App() {
  const [library, setLibrary] = useState(readLibrary)
  const [panel, setPanel] = useState<Panel>('catalog')
  const [inspector, setInspector] = useState<Inspector>('now')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [repeatOne, setRepeatOne] = useState(false)
  const [muted, setMuted] = useState(false)
  const [playlistId, setPlaylistId] = useState<string | null>(null)
  const [playlistEntry, setPlaylistEntry] = useState<PlaylistEntry | null>(null)
  const [createWithTrack, setCreateWithTrack] = useState(false)
  const [trackMenu, setTrackMenu] = useState<{ entry: PlaylistEntry; x: number; y: number; trigger: HTMLElement | null; playlistOnly: boolean } | null>(null)
  const [playlistFeedback, setPlaylistFeedback] = useState('')
  const [scope, setScope] = useState<SearchScope>('auto')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<SearchRequest>({ query: '', submission: 0 })
  const [catalogResponse, setCatalogResponse] = useState<{ request: SearchRequest; songs: Song[]; error?: string }>()
  const [catalogRecords, setCatalogRecords] = useState(() => new Map<string, Track>())
  const [device, setDevice] = useState(() => new Map<string, Track>())
  const [deviceReady, setDeviceReady] = useState(false)
  const [status, setStatus] = useState('')
  const [storageAvailable, setStorageAvailable] = useState(true)
  const [videoInput, setVideoInput] = useState('')
  const [videoPending, setVideoPending] = useState(0)
  const [videoError, setVideoError] = useState('')
  const [nativeSelectionError, setNativeSelectionError] = useState('')
  const [importTargetId, setImportTargetId] = useState('')
  const [recentImports, setRecentImports] = useState<string[]>([])
  const [importNotice, setImportNotice] = useState('')
  const [videoTitleDraft, setVideoTitleDraft] = useState<string | null>(null)
  const [fileError, setFileError] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const [audioAttachment, setAudioAttachment] = useState<BilibiliVideo | null>(null)
  const [currentKey, setSelectedKey] = useState<string | null>(null)
  const currentKeyRef = useRef<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('已暂停')
  const audio = useRef<HTMLAudioElement>(null)
  const resolveQueue = useRef(Promise.resolve())
  const libraryRef = useRef(library)
  const submittedSearchRef = useRef(search)
  const lookingUpTitles = useRef(new Set<string>())
  const nowPlayingSection = useRef<HTMLElement>(null)
  const mainView = useRef<HTMLDivElement>(null)
  const queryField = useRef<HTMLInputElement>(null)
  const playlistNameField = useRef<HTMLInputElement>(null)
  const localImport = useRef<HTMLDialogElement>(null)
  const activeTrack = useRef<Track | null>(null)
  const objectUrls = useRef(new Map<string, string>())
  const writingAudio = useRef(false)
  const attachmentDialog = useRef<HTMLDialogElement>(null)

  const playlist = library.playlists.find(item => item.id === playlistId)
  const videos = useMemo(() => new Map(library.videos.map(clip => [videoKey(clip), clip])), [library.videos])
  const records = useMemo(() => new Map([...catalogRecords, ...device]), [catalogRecords, device])
  const isPlayable = (key: string) => !!records.get(key)?.audioUrl || videos.has(key)
  const current = currentKey ? records.get(currentKey) : undefined
  const currentBilibili = currentKey ? videos.get(currentKey) : undefined
  const currentVideo = current?.audioUrl ? undefined : currentBilibili
  const currentEntry = currentBilibili ?? current
  const currentTitle = currentBilibili?.title ?? current?.title
  const queue = library.queue.filter(isPlayable)
  const settled = catalogResponse?.request === search
  const results = settled ? catalogResponse.songs : noCatalogResults
  const searchError = settled ? catalogResponse.error : undefined
  const loading = !settled
  const showBilibili = scope === 'bilibili' || scope === 'bilibili-fallback'
  const nativeSearchUrl = showBilibili && search.query
    ? 'https://search.bilibili.com/all?' + new URLSearchParams({ keyword: search.query })
    : null
  const videoBusy = videoPending > 0

  useLayoutEffect(() => { libraryRef.current = library }, [library])

  useLayoutEffect(() => { mainView.current?.scrollTo(0, 0) }, [panel, search.submission])

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog[open]')) return
      event.preventDefault()
      queryField.current?.focus()
    }
    window.addEventListener('keydown', focusSearch)
    return () => window.removeEventListener('keydown', focusSearch)
  }, [])

  useEffect(() => {
    if (!playlistFeedback) return
    const timeout = window.setTimeout(() => setPlaylistFeedback(''), 3200)
    return () => window.clearTimeout(timeout)
  }, [playlistFeedback])

  useEffect(() => {
    const request = new AbortController()
    searchSongs(search.query.slice(0, 100), request.signal).then(songs => {
      if (request.signal.aborted) return
      setCatalogResponse({ request: search, songs })
      setCatalogRecords(previous => {
        const updated = new Map(previous)
        for (const song of songs) {
          for (const recording of song.recordings) {
            const track = trackFor(song, recording)
            updated.set(track.key, track)
          }
        }
        return updated
      })
    }).catch(() => {
      if (request.signal.aborted) return
      setCatalogResponse({ request: search, songs: noCatalogResults, error: '曲库暂时无法访问，请重试。' })
    })
    return () => request.abort()
  }, [search])

  useEffect(() => {
    setStorageAvailable(saveLibrary(library))
  }, [library])

  useEffect(() => {
    if (!playlistFeedback) return
    const timeout = window.setTimeout(() => setPlaylistFeedback(''), 5500)
    return () => window.clearTimeout(timeout)
  }, [playlistFeedback])

  useEffect(() => {
    let mounted = true
    const urls = objectUrls.current
    listLocalAudio().then(entries => {
      if (!mounted) return
      const tracks = entries.filter(item => !urls.has(item.key)).map(item => {
        const url = URL.createObjectURL(item.file)
        urls.set(item.key, url)
        return audioTrack(item, url)
      })
      setDevice(previous => new Map([...tracks.map(track => [track.key, track] as const), ...previous]))
    }).catch(() => {
      if (mounted) setFileError('暂时无法读取此浏览器保存的音源。')
    }).finally(() => {
      if (mounted) setDeviceReady(true)
    })
    return () => {
      mounted = false
      urls.forEach(url => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  useEffect(() => {
    const target = attachmentDialog.current
    if (audioAttachment && target && !target.open) target.showModal()
  }, [audioAttachment])

  function addToQueue(track: Track) {
    setLibrary(previous => ({ ...previous, queue: appendKey(previous.queue, track.key) }))
    setStatus('已将「' + track.title + '」加入队列')
  }

  function setCurrentKey(key: string | null) {
    currentKeyRef.current = key
    setSelectedKey(key)
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPanel('catalog')
    setInspectorOpen(false)
    const submitted = query.trim()
    const directLink = bilibiliLinkInText(submitted)
    if (directLink) {
      if (nativeSearchUrl) addDiscoveredVideo({ url: directLink.href }, destinationId)
      else collectVideo(directLink.href)
    }
    else startSearch(submitted, scope === 'bilibili' ? 'bilibili' : 'auto')
  }

  function startSearch(term: string, source: SearchScope) {
    const request = { query: term, submission: submittedSearchRef.current.submission + 1 }
    submittedSearchRef.current = request
    setSearch(request)
    setScope(source)
  }

  function selectScope(term: string, source: SearchScope) {
    setPanel('catalog')
    if (term === submittedSearchRef.current.query) setScope(source)
    else startSearch(term, source)
  }

  function playResult(entry: PlaylistEntry) {
    if ('key' in entry) playTrack(entry)
    else playSelectedVideo(entry)
  }

  function openTrackMenu(entry: PlaylistEntry, event: MouseEvent<HTMLElement>, playlistOnly = false) {
    event.preventDefault()
    event.stopPropagation()
    const bounds = event.currentTarget.getBoundingClientRect()
    const usePointer = event.type === 'contextmenu' && !!(event.clientX || event.clientY)
    const trigger = event.currentTarget instanceof HTMLButtonElement ? event.currentTarget
      : event.currentTarget.querySelector<HTMLElement>('button')
    setTrackMenu({ entry, playlistOnly, trigger, x: usePointer ? event.clientX : bounds.left,
      y: usePointer ? event.clientY : bounds.bottom + 4 })
  }

  function chooseTrackAction(action: (entry: PlaylistEntry) => void) {
    if (!trackMenu) return
    setTrackMenu(null)
    action(trackMenu.entry)
  }

  function playTrack(track: Track) {
    const player = audio.current
    if (!player || !track.audioUrl) return
    const changed = activeTrack.current?.key !== track.key || activeTrack.current.audioUrl !== track.audioUrl
    if (changed) {
      activeTrack.current = track
      setVideoTitleDraft(null)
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
      if (activeTrack.current?.key !== track.key || activeTrack.current.audioUrl !== track.audioUrl || !player.paused) return
      if (error instanceof DOMException && error.name === 'AbortError') return
      setPlaybackStatus(error instanceof DOMException && error.name === 'NotAllowedError' ? '已暂停' : '播放失败')
    })
  }

  function resetAudio() {
    activeTrack.current = null
    const player = audio.current
    if (player?.hasAttribute('src')) {
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
    setCurrentTime(0)
    setDuration(0)
    setPlaybackStatus('已暂停')
  }

  function clearPlayer() {
    resetAudio()
    setVideoTitleDraft(null)
    setCurrentKey(null)
  }

  function adjacentEntry(direction: -1 | 1) {
    if (queue.length === 0) return undefined
    const index = currentKey ? queue.indexOf(currentKey) : -1
    if (index < 0) return queue[direction === 1 ? 0 : queue.length - 1]
    const next = index + direction
    if (next >= 0 && next < queue.length) return queue[next]
    if (library.wrapQueue && (queue.length > 1 || !currentVideo)) return queue[(next + queue.length) % queue.length]
  }

  function fillVideoTitle(clip: BilibiliVideo) {
    const key = videoKey(clip)
    const requests = lookingUpTitles.current
    if (clip.sourceTitle || (clip.title !== clip.bvid && clip.title !== `${clip.bvid} · P${clip.page}`) || requests.has(key)) return
    requests.add(key)

    function addTitle(item: BilibiliVideo, title: string): BilibiliVideo {
      return videoKey(item) === key && !item.sourceTitle ? nameSelectedVideo(item, item, title) : item
    }

    void resolveVideo(clip.sourceUrl, true).then(resolved => {
      const title = resolved.sourceTitle
      if (!title) return
      setLibrary(previous => ({ ...previous, videos: previous.videos.map(item => addTitle(item, title)) }))
      setPlaylistEntry(current => current && !('key' in current) ? addTitle(current, title) : current)
    }).catch(() => {}).finally(() => requests.delete(key))
  }

  function playSelectedVideo(clip: BilibiliVideo) {
    const key = videoKey(clip)
    const saved = videos.get(key)
    const video = nameSelectedVideo(clip, saved, clip.sourceTitle)
    setLibrary(previous => ({
      ...previous,
      videos: storeVideo(previous.videos, video),
      queue: appendKey(previous.queue, key),
    }))
    fillVideoTitle(video)
    const attached = records.get(key)
    if (attached?.audioUrl) {
      playTrack(attached)
    } else if (currentKey !== key) {
      resetAudio()
      setVideoTitleDraft(null)
      setCurrentKey(key)
      showInspector('now')
    }
  }

  function showInspector(tab: Inspector) {
    setInspector(tab)
    setInspectorOpen(true)
  }

  function revealPlayer() {
    showInspector('now')
    requestAnimationFrame(() => nowPlayingSection.current?.focus({ preventScroll: true }))
  }

  function playNext(entry: PlaylistEntry) {
    const key = entryKey(entry)
    if (key === currentKey) return
    setLibrary(previous => {
      const queue = previous.queue.filter(item => item !== key)
      queue.splice(currentKey ? queue.indexOf(currentKey) + 1 : 0, 0, key)
      return { ...previous, queue, videos: 'key' in entry || previous.videos.some(video => videoKey(video) === key)
        ? previous.videos : [...previous.videos, entry] }
    })
    setPlaylistFeedback('下一首 · ' + entry.title)
  }

  function shuffleQueue() {
    setLibrary(previous => {
      const rest = previous.queue.filter(key => key !== currentKey)
      for (let index = rest.length - 1; index > 0; index--) {
        const destination = Math.floor(Math.random() * (index + 1))
        const item = rest[destination]
        rest[destination] = rest[index]
        rest[index] = item
      }
      return { ...previous, queue: currentKey && previous.queue.includes(currentKey) ? [currentKey, ...rest] : rest }
    })
    setPlaylistFeedback('已打乱播放队列')
  }

  function toggleRepeat() {
    if (repeatOne && current?.audioUrl) {
      setRepeatOne(false)
      return
    }
    const wasWrapping = library.wrapQueue
    setRepeatOne(wasWrapping && !!current?.audioUrl)
    setLibrary(previous => ({ ...previous, wrapQueue: !wasWrapping }))
  }

  function toggleMute() {
    const player = audio.current
    if (!player) return
    if (volume === 0) {
      player.volume = 1
      setVolume(1)
    }
    player.muted = volume !== 0 && !muted
    setMuted(player.muted)
  }

  function playEntry(key: string) {
    const track = records.get(key)
    if (track?.audioUrl) {
      playTrack(track)
      return
    }
    const clip = videos.get(key)
    if (clip) playSelectedVideo(clip)
  }

  function addVideoToQueue(clip: BilibiliVideo) {
    setLibrary(previous => ({
      ...previous,
      videos: previous.videos.some(video => videoKey(video) === videoKey(clip))
        ? previous.videos : [...previous.videos, clip],
      queue: appendKey(previous.queue, videoKey(clip)),
    }))
    setPlaylistFeedback('已将「' + clip.title + '」加入播放队列')
  }

  function saveVideoTitle(event: FormEvent<HTMLFormElement>, clip: BilibiliVideo) {
    event.preventDefault()
    const title = String(new FormData(event.currentTarget).get('title') ?? '').trim()
    if (!title) return
    const renamed = { ...clip, title }
    setLibrary(previous => ({ ...previous, videos: storeVideo(previous.videos, renamed) }))
    setVideoTitleDraft(null)
    setPlaylistFeedback('已保存曲目名称')
  }

  function removeFromQueue(key: string) {
    setLibrary(previous => ({ ...previous, queue: previous.queue.filter(item => item !== key) }))
    if (currentKey === key) clearPlayer()
  }

  function resolveSelection(selection: BilibiliSelection, ready: (clip: BilibiliVideo) => void,
    showError: (message: string) => void) {
    setVideoPending(previous => previous + 1)
    showError('')
    resolveQueue.current = resolveQueue.current.then(async () => {
      const resolved = await resolveVideo(selection.url, !selection.title?.trim())
      const saved = libraryRef.current.videos.find(item => videoKey(item) === videoKey(resolved))
      ready(nameSelectedVideo(resolved, saved, selection.title))
    }).catch((error: unknown) => {
      showError(error instanceof Error && !(error instanceof TypeError) ? error.message : '暂时无法解析 B 站视频。')
    }).finally(() => setVideoPending(previous => previous - 1))
  }

  function collectVideo(input: string) {
    if (!input) return
    const searchAtImport = submittedSearchRef.current
    resolveSelection({ url: input }, clip => {
      setLibrary(previous => ({ ...previous, videos: storeVideo(previous.videos, clip) }))
      setVideoInput('')
      if (searchAtImport === submittedSearchRef.current) {
        setQuery(clip.title)
        startSearch(clip.title, 'catalog')
      }
      setPlaylistFeedback('已将「' + clip.title + '」导入曲库')
    }, setVideoError)
  }

  function importVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    collectVideo(videoInput.trim())
  }

  function addDiscoveredVideo(selection: BilibiliSelection, destinationId: string, choosePlaylist = false) {
    resolveSelection(selection, clip => {
      const key = videoKey(clip)
      const currentLibrary = libraryRef.current
      const destination = currentLibrary.playlists.find(item => item.id === destinationId)
      const alreadySaved = currentLibrary.videos.some(item => videoKey(item) === key)
      setLibrary(previous => {
        const saved = previous.videos.find(item => videoKey(item) === key)
        const item = saved ? nameSelectedVideo(saved, saved, clip.sourceTitle) : clip
        return { ...previous, videos: storeVideo(previous.videos, item),
          playlists: destinationId ? previous.playlists.map(list => list.id === destinationId
            ? { ...list, tracks: appendKey(list.tracks, key) } : list) : previous.playlists }
      })
      setRecentImports(previous => [key, ...previous.filter(item => item !== key)].slice(0, 4))
      setVideoInput(previous => previous.trim() === selection.url ? '' : previous)
      setNativeSelectionError('')
      if (destination) {
        setImportNotice(destination.tracks.includes(key) ? '已在「' + destination.name + '」中'
          : '已加入「' + destination.name + '」')
      } else {
        setImportNotice(destinationId ? '该歌单已不可用，曲目已存到曲库。'
          : alreadySaved ? '已在曲库中' : '已加入曲库')
        if (choosePlaylist && !destinationId) openPlaylistPicker(clip)
      }
    }, setNativeSelectionError)
  }

  function openAudioAttachment(clip: BilibiliVideo) {
    if (writingAudio.current) return
    setFileError('')
    setAudioAttachment(clip)
  }

  async function importAudio(event: FormEvent<HTMLFormElement>, clip?: BilibiliVideo) {
    event.preventDefault()
    if (writingAudio.current) return
    const form = event.currentTarget
    const input = new FormData(form)
    const file = input.get('audio-file')
    const lrc = input.get('lrc-file')
    if (!(file instanceof File) || !file.name || file.size === 0) {
      setFileError('请选择音频文件。')
      return
    }
    setFileError('')
    writingAudio.current = true
    setFileBusy(true)
    try {
      let lines: Track['lyrics'] = []
      if (lrc instanceof File && lrc.name) {
        if (lrc.size > 512_000) throw new Error('请选择 500 KB 以内的 LRC 文件。')
        lines = parseLrc(await lrc.text())
        if (lines.length === 0) throw new Error('LRC 文件中没有可用的歌词时间戳。')
      }
      const key = clip ? videoKey(clip) : 'local:' + crypto.randomUUID()
      const recording = { key, title: clip?.title ?? (file.name.replace(/\.[^.]+$/, '') || file.name),
        artist: clip?.artist ?? '', file, lyrics: lines }
      await saveLocalAudio(recording)
      const url = URL.createObjectURL(file)
      const previousUrl = objectUrls.current.get(key)
      const track = audioTrack(recording, url)
      if (currentKeyRef.current === key) {
        clearPlayer()
        setCurrentKey(key)
      }
      objectUrls.current.set(key, url)
      if (previousUrl) URL.revokeObjectURL(previousUrl)
      setDevice(previous => new Map(previous).set(key, track))
      if (clip) {
        setLibrary(previous => previous.videos.some(item => videoKey(item) === key) ? previous
          : { ...previous, videos: [...previous.videos, clip] })
        setPlaylistFeedback('已为「' + clip.title + '」绑定本地音源')
        attachmentDialog.current?.close()
      } else {
        addToQueue(track)
        localImport.current?.close()
        showInspector('queue')
        setPlaylistFeedback('已保存本地音频并加入播放队列')
      }
      form.reset()
    } catch (error: unknown) {
      setFileError(error instanceof Error ? error.message : '无法打开本地文件。')
    } finally {
      writingAudio.current = false
      setFileBusy(false)
    }
  }

  async function detachAudio(clip: BilibiliVideo) {
    if (writingAudio.current) return
    const key = videoKey(clip)
    writingAudio.current = true
    setFileBusy(true)
    setFileError('')
    try {
      await removeLocalAudio(key)
      if (currentKeyRef.current === key) clearPlayer()
      setDevice(previous => {
        const next = new Map(previous)
        next.delete(key)
        return next
      })
      const url = objectUrls.current.get(key)
      if (url) URL.revokeObjectURL(url)
      objectUrls.current.delete(key)
      setPlaylistFeedback('已解除「' + clip.title + '」的本地音源')
      attachmentDialog.current?.close()
    } catch {
      setFileError('暂时无法解除本地音源。')
    } finally {
      writingAudio.current = false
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

  function openPlaylistPicker(entry: PlaylistEntry, createNew = false) {
    setPlaylistFeedback('')
    setCreateWithTrack(createNew)
    setPlaylistEntry(entry)
  }

  function addEntryToPlaylist(entry: PlaylistEntry, choice: PlaylistDestination) {
    const track = 'key' in entry
    const key = track ? entry.key : videoKey(entry)
    const destination = 'id' in choice ? library.playlists.find(item => item.id === choice.id)
      : { id: crypto.randomUUID(), name: choice.name, tracks: [] }
    if (!destination) return
    setLibrary(previous => ({
      ...previous,
      videos: track || previous.videos.some(video => videoKey(video) === key)
        ? previous.videos : [...previous.videos, entry],
      playlists: 'id' in choice ? previous.playlists.map(item => item.id === destination.id
        ? { ...item, tracks: appendKey(item.tracks, key) } : item)
        : [...previous.playlists, { ...destination, tracks: [key] }],
    }))
    setPlaylistId(destination.id)
    setPlaylistFeedback('已将「' + entry.title + '」加入「' + destination.name + '」')
  }

  function updatePlaylist(id: string, update: (playlist: Playlist) => Playlist) {
    setLibrary(previous => ({
      ...previous,
      playlists: previous.playlists.map(item => item.id === id ? update(item) : item),
    }))
  }

  function loadPlaylist(selected: Playlist) {
    const tracks = selected.tracks.filter(isPlayable)
    setLibrary(previous => ({ ...previous, queue: tracks }))
    if (currentKey && !tracks.includes(currentKey)) clearPlayer()
    showInspector('queue')
    setStatus('已将「' + selected.name + '」载入队列')
  }

  function playPlaylist(selected: Playlist, startKey?: string) {
    const tracks = selected.tracks.filter(isPlayable)
    const first = startKey ?? tracks[0]
    if (!first || !tracks.includes(first)) return
    setLibrary(previous => ({ ...previous, queue: tracks }))
    playEntry(first)
  }

  function deletePlaylist(selected: Playlist) {
    setLibrary(previous => ({ ...previous, playlists: previous.playlists.filter(item => item.id !== selected.id) }))
    setPlaylistId(null)
  }

  function libraryRow(key: string, options: {
    onPlay?: () => void
    onRemove?: () => void
    onMove?: (direction: -1 | 1) => void
    canMoveUp?: boolean
    canMoveDown?: boolean
  } = {}) {
    const track = records.get(key)
    const clip = videos.get(key)
    const entry = clip ?? track
    if (!entry) return null
    return <li className={'track-row' + (currentKey === key ? ' selected' : '')} key={key}
      onContextMenu={event => openTrackMenu(entry, event)}>
      <button type="button" className="track-select" aria-current={currentKey === key ? 'true' : undefined}
        onClick={options.onPlay ?? (() => playEntry(key))}>
        <span className="track-mark"><PlayerIcon name={track?.audioUrl ? 'music' : 'video'} size={16} /></span>
        <span className="track-copy"><strong title={entry.title}>{entry.title}</strong>
          <small>{track?.audioUrl ? describeTrack(track) : clip?.artist || 'B 站官方播放'}</small></span>
      </button>
      <div className="track-row-actions">
        {options.onMove && <div className="track-order">
          <button type="button" className="icon-button" aria-label={'上移 ' + entry.title} title="上移"
            disabled={!options.canMoveUp} onClick={() => options.onMove?.(-1)}><PlayerIcon name="up" size={16} /></button>
          <button type="button" className="icon-button" aria-label={'下移 ' + entry.title} title="下移"
            disabled={!options.canMoveDown} onClick={() => options.onMove?.(1)}><PlayerIcon name="down" size={16} /></button>
        </div>}
        <button type="button" className="icon-button" aria-label={'更多操作 · ' + entry.title} title="更多操作"
          aria-haspopup="menu" onClick={event => openTrackMenu(entry, event)}><PlayerIcon name="more" size={18} /></button>
        {options.onRemove && <button type="button" className="icon-button" aria-label={'移除 ' + entry.title} title="移除"
          onClick={options.onRemove}><PlayerIcon name="close" size={15} /></button>}
      </div>
    </li>
  }

  const previousEntry = adjacentEntry(-1)
  const nextEntry = adjacentEntry(1)
  const playing = playbackStatus === '正在播放' || playbackStatus === '正在缓冲'
  const mainButtonPauses = playing || playbackStatus === '正在加载'
  const nowPlayingSource = current?.audioUrl ? describeTrack(current)
    : [currentBilibili?.artist, 'B 站官方播放'].filter(Boolean).join(' · ')
  const nextTitle = nextEntry ? videos.get(nextEntry)?.title ?? records.get(nextEntry)?.title : undefined
  const videoImportProps = {
    input: videoInput, busy: videoBusy, error: videoError, onInput: setVideoInput, onSubmit: importVideo,
  }
  const groups = useMemo(() => resultGroups(results, videos, device, search.query),
    [results, videos, device, search.query])
  const resultCount = groups.reduce((count, group) => count + group.rows.length, 0)
  const noLocalMatch = scope === 'auto' && !!search.query && deviceReady && !loading && !searchError && resultCount === 0
  useEffect(() => {
    if (noLocalMatch) setScope(previous => previous === 'auto' ? 'bilibili-fallback' : previous)
  }, [noLocalMatch])

  const destinationId = library.playlists.some(item => item.id === importTargetId) ? importTargetId : ''
  const recentVideos = recentImports.flatMap(key => {
    const clip = videos.get(key)
    return clip ? [clip] : []
  })
  const menuVideo = trackMenu && !('key' in trackMenu.entry) ? trackMenu.entry : null

  const featured = groups.flatMap(group => group.rows).find(row => row.audio)
    ?? groups[0]?.rows[0]
  const activeRepeat = current?.audioUrl && repeatOne ? '单曲循环' : library.wrapQueue ? '队列循环' : undefined

  function openLocalImport() {
    setFileError('')
    localImport.current?.showModal()
  }

  function navigateTo(page: Panel) {
    setPanel(page)
    setInspectorOpen(false)
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => navigateTo('catalog')} aria-label="Music Player · 曲库">
        <span className="brand-mark"><PlayerIcon name="headphones" size={21} /></span>
        <strong>Music Player</strong>
      </button>
      <nav className="sidebar-nav" aria-label="音乐资料库">
        <p className="sidebar-label">资料库</p>
        {panels.map(item => <button type="button" className={'nav-item' + (panel === item.id ? ' current' : '')}
          key={item.id} aria-current={panel === item.id ? 'page' : undefined} onClick={() => navigateTo(item.id)}>
          <PlayerIcon name={item.icon} />
          <span>{item.label}</span>
        </button>)}
      </nav>
      <div className="sidebar-playlists">
        <div className="sidebar-playlists-heading">
          <p className="sidebar-label">我的歌单</p>
          <button type="button" className="icon-button" title="新建歌单" aria-label="前往新建歌单"
            onClick={() => {
              navigateTo('playlists')
              requestAnimationFrame(() => playlistNameField.current?.focus())
            }}><PlayerIcon name="plus" size={17} /></button>
        </div>
        {library.playlists.length ? <ul>{library.playlists.map(item => <li key={item.id}>
          <button type="button" className={'sidebar-list-item' + (panel === 'playlists' && playlist?.id === item.id ? ' current' : '')}
            onClick={() => { setPlaylistId(item.id); navigateTo('playlists') }}>
            <PlayerIcon name="playlist" size={16} /><span title={item.name}>{item.name}</span>
          </button>
        </li>)}</ul> : <p className="sidebar-empty">还没有歌单</p>}
      </div>
      <div className="sidebar-footer">
        <button type="button" className="nav-item" onClick={openLocalImport}><PlayerIcon name="import" /><span>导入本地音频</span></button>
        {!storageAvailable && <p role="status">浏览器存储不可用。</p>}
      </div>
    </aside>

    <main className="app-main">
      <div className="topbar">
        <form className="search-form" role="search" onSubmit={submitSearch}>
          <label htmlFor="song-query" className="sr-only">歌名、歌手或 B 站链接</label>
          <button className="search-icon" type="submit" aria-label="搜索" title="搜索"
            disabled={showBilibili && !query.trim()}><PlayerIcon name="search" size={18} /></button>
          <input ref={queryField} id="song-query" type="search" value={query} onChange={event => setQuery(event.target.value)}
            placeholder="搜索歌曲、歌手或 B 站链接" autoComplete="off" maxLength={1024} />
          <kbd>Ctrl K</kbd>
        </form>
        <button type="button" className="secondary topbar-import" aria-label="导入音频" title="导入音频" onClick={openLocalImport}>
          <PlayerIcon name="import" size={17} /><span>导入音频</span>
        </button>
      </div>
      <p role="status" className="sr-only">{status}</p>
      <div className="main-view" ref={mainView}>
        <header className="page-header">
          <h1>{panels.find(item => item.id === panel)?.label}</h1>
          {panel === 'catalog' && <div className="search-scope" role="group" aria-label="搜索范围">
            <button type="button" aria-pressed={!showBilibili} onClick={() => selectScope(query.trim(), 'catalog')}>已收录与导入</button>
            <button type="button" aria-pressed={showBilibili} onClick={() => selectScope(query.trim(), 'bilibili')}>B 站原始结果</button>
          </div>}
        </header>
        {panel === 'catalog' && <>
          {!search.query && !showBilibili && featured && <section className="library-feature" aria-labelledby="feature-title">
            <p>曲库精选</p>
            <h2 id="feature-title">{featured.entry.title}</h2>
            <p className="feature-source">{[featured.artist, featured.detail].filter(Boolean).join(' · ')}</p>
            <div className="feature-actions">
              <button type="button" className="feature-play" onClick={() => playResult(featured.entry)}>
                <PlayerIcon name="play" size={19} /> 立即播放
              </button>
              <button type="button" className="feature-add" aria-label={'将「' + featured.entry.title + '」加入歌单'}
                title="加入歌单" aria-haspopup="menu" onClick={event => openTrackMenu(featured.entry, event, true)}>
                <PlayerIcon name="plus" size={19} />
              </button>
            </div>
          </section>}
          {!showBilibili && (videoError || videoBusy) && <p className={videoError ? 'error' : 'empty-list'}
            role={videoError ? 'alert' : 'status'}>{videoError || '正在导入 B 站曲目…'}</p>}
          {nativeSearchUrl ? <BilibiliSearch key={search.submission} url={nativeSearchUrl}
            automatic={scope === 'bilibili-fallback' && resultCount === 0}
            pending={videoPending} error={nativeSelectionError} notice={importNotice}
            playlists={library.playlists} destinationId={destinationId} onDestination={setImportTargetId} recent={recentVideos}
            onAdd={(selection, choosePlaylist) => addDiscoveredVideo(selection, destinationId, choosePlaylist)}
            onPlay={playSelectedVideo} onPlaylist={(clip, event) => openTrackMenu(clip, event, true)}
            manualImport={<VideoImportForm {...videoImportProps} error="" inputId="native-video-input" label="粘贴视频链接或 BV 号"
              button="添加曲目" onSubmit={event => {
                event.preventDefault()
                if (videoInput.trim()) addDiscoveredVideo({ url: videoInput.trim() }, destinationId)
              }} />} /> : showBilibili ? <div className="empty-state">
            <span className="empty-mark"><PlayerIcon name="search" size={25} /></span>
            <h2>在 B 站找歌</h2>
            <p>输入歌名、歌手或视频链接。</p>
            <button type="button" className="secondary" onClick={() => queryField.current?.focus()}>搜索 B 站</button>
          </div> : <section aria-labelledby="catalog-heading">
            <div className="results-heading">
              <h2 id="catalog-heading">{search.query ? '曲库搜索结果' : '全部曲目'}</h2>
              {!loading && <span className="count">{resultCount} 首</span>}
            </div>
            {loading ? <p className="owned-library-empty" role="status">正在加载曲库…</p>
              : searchError ? <p className="owned-library-empty error" role="alert">{searchError}</p>
                : resultCount > 0 ? <MusicResults groups={groups} selected={currentKey} play={playResult} openMenu={openTrackMenu} />
                  : <p className="owned-library-empty">曲库暂无匹配的曲目。</p>}
            {search.query && <div className="owned-library-quick">
              <button type="button" className="text-button" onClick={() => selectScope(search.query, 'bilibili')}>
                到 B 站继续查找「{search.query}」 <PlayerIcon name="chevron" size={15} />
              </button>
            </div>}
          </section>}
        </>}

        {panel === 'playlists' && <>
          <form className="inline-form playlist-create-form" onSubmit={createPlaylist}>
            <label className="sr-only" htmlFor="playlist-name">新歌单名称</label>
            <input ref={playlistNameField} id="playlist-name" name="name" placeholder="新歌单名称" maxLength={64} required />
            <button type="submit" className="primary"><PlayerIcon name="plus" size={17} /> 新建歌单</button>
          </form>
          {library.playlists.length > 0 && <ul className="playlist-list" aria-label="本地歌单列表">
            {library.playlists.map(item => <li key={item.id}>
              <button type="button" className={'playlist-button' + (playlist?.id === item.id ? ' selected' : '')}
                aria-current={playlist?.id === item.id ? 'true' : undefined} onClick={() => setPlaylistId(item.id)}>
                <span className="playlist-badge"><PlayerIcon name="playlist" size={21} /></span>
                <span><strong title={item.name}>{item.name}</strong><small>{item.tracks.length} 首曲目</small></span>
                <PlayerIcon name="chevron" size={15} />
              </button>
            </li>)}
          </ul>}
          {playlist ? <section className="library-card playlist-detail" aria-label={'歌单 ' + playlist.name}>
            <div className="card-heading">
              <h2 title={playlist.name}>{playlist.name}</h2>
              <span className="count">{playlist.tracks.length} 首</span>
            </div>
            <div className="playlist-actions">
              <button type="button" className="primary" disabled={!playlist.tracks.some(isPlayable)}
                onClick={() => playPlaylist(playlist)}><PlayerIcon name="play" size={17} /> 播放歌单</button>
              <button type="button" className="secondary" disabled={!playlist.tracks.some(isPlayable)}
                onClick={() => loadPlaylist(playlist)}>载入队列</button>
              <button type="button" className="secondary" disabled={!queue.length}
                onClick={() => updatePlaylist(playlist.id, item => ({ ...item, tracks: queue.reduce(appendKey, item.tracks) }))}>
                从队列添加
              </button>
            </div>
            {playlist.tracks.length > 0 ? <ul className="track-list">{playlist.tracks.map((key, index) => libraryRow(key, {
              onPlay: () => playPlaylist(playlist, key),
              onRemove: () => updatePlaylist(playlist.id, item => ({ ...item, tracks: item.tracks.filter(candidate => candidate !== key) })),
              onMove: direction => updatePlaylist(playlist.id, item => ({ ...item, tracks: moveKey(item.tracks, key, direction) })),
              canMoveUp: index > 0, canMoveDown: index < playlist.tracks.length - 1,
            }))}</ul> : <p className="empty-list">从曲库或播放队列添加曲目。</p>}
            <details className="playlist-settings">
              <summary>管理歌单</summary>
              <form className="inline-form" onSubmit={event => {
                event.preventDefault()
                const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
                if (name) updatePlaylist(playlist.id, item => ({ ...item, name }))
              }}>
                <label className="sr-only" htmlFor="rename-playlist">编辑歌单名称</label>
                <input id="rename-playlist" key={playlist.id} name="name" defaultValue={playlist.name} maxLength={64} required />
                <button type="submit" className="secondary">重命名</button>
              </form>
              <button type="button" className="danger-link" onClick={() => deletePlaylist(playlist)}>删除歌单</button>
            </details>
          </section> : <div className="empty-state">
            <span className="empty-mark"><PlayerIcon name="playlist" size={25} /></span>
            <h2>{library.playlists.length ? '选择一个歌单' : '还没有歌单'}</h2>
            <p>{library.playlists.length ? '可以查看曲目、调整顺序或播放。' : '创建歌单后，就能把喜欢的曲目收在一起。'}</p>
          </div>}
        </>}

        {panel === 'history' && (library.history.some(isPlayable) ? <section className="library-card" aria-label="播放记录">
          <div className="card-heading"><h2>播放记录</h2>
            <button type="button" className="danger-link"
              onClick={() => setLibrary(previous => ({ ...previous, history: [] }))}>清除记录</button>
          </div>
          <ul className="track-list">{library.history.map(key => libraryRow(key))}</ul>
        </section> : <div className="empty-state">
          <span className="empty-mark"><PlayerIcon name="history" size={25} /></span>
          <h2>还没有播放记录</h2>
          <p>播放过的音频会出现在这里。</p>
          <button type="button" className="secondary" onClick={() => navigateTo('catalog')}>浏览曲库</button>
        </div>)}

        {panel === 'videos' && <>
          <section className="library-card import-card" aria-labelledby="video-import-heading">
            <h2 id="video-import-heading">通过链接导入</h2>
            <VideoImportForm {...videoImportProps} inputId="video-input" label="BV 号或 B 站视频链接" button="导入曲库" />
            <button type="button" className="text-button" onClick={() => {
              selectScope(query.trim(), 'bilibili')
              queryField.current?.focus()
            }}>去 B 站找歌 <PlayerIcon name="chevron" size={15} /></button>
          </section>
          <section className="library-card" aria-label="已导入的 B 站曲目">
            <div className="card-heading"><h2>已导入的曲目</h2><span className="count">{library.videos.length} 首</span></div>
            {library.videos.length ? <ul className="track-list">{library.videos.map(item => libraryRow(videoKey(item)))}</ul>
              : <p className="empty-list">从 B 站搜索结果添加，或粘贴链接导入。</p>}
          </section>
        </>}
      </div>
    </main>

    <aside aria-label="播放面板" id="playback-inspector" className={'playback-inspector' + (inspectorOpen ? ' is-open' : '')}>
      <div className="inspector-heading">
        <div><PlayerIcon name="headphones" size={19} /><h2>播放面板</h2></div>
        <button type="button" className="icon-button inspector-close" aria-label="关闭播放面板" title="关闭"
          onClick={() => setInspectorOpen(false)}><PlayerIcon name="close" size={19} /></button>
      </div>
      <div className="inspector-tabs" role="group" aria-label="面板内容">
        {inspectorTabs.map(tab => <button type="button" key={tab.id} aria-pressed={inspector === tab.id}
          onClick={() => setInspector(tab.id)}>{tab.label}</button>)}
      </div>
      <div className="inspector-scroll">
        <section className="now-panel" ref={nowPlayingSection} tabIndex={-1} hidden={inspector !== 'now'} aria-labelledby="now-playing-title">
          {currentVideo ? <div className="music-official-player">
            <iframe key={currentVideo.embedUrl} title="B 站官方播放器" src={officialPlaybackUrl(currentVideo)}
              allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />
          </div> : <RecordArt />}
          <div className="now-copy">
            <h2 id="now-playing-title" title={currentTitle}>{currentTitle ?? '未选择曲目'}</h2>
            <p>{currentTitle ? nowPlayingSource : '从曲库选择一首歌开始播放'}</p>
          </div>
          {currentVideo && <p className="source-help">播放、进度和音量由 B 站官方控件负责。</p>}
          {currentEntry && <div className="now-actions">
            <button type="button" className="secondary" aria-haspopup="menu"
              onClick={event => openTrackMenu(currentEntry, event, true)}><PlayerIcon name="plus" size={15} /> 加入歌单</button>
            {currentBilibili && <button type="button" className="secondary"
              onClick={() => openAudioAttachment(currentBilibili)}>{current?.audioUrl ? '更换本地音源' : '绑定本地音源'}</button>}
          </div>}
          {currentBilibili && <details className="music-source-details" key={videoKey(currentBilibili)}>
            <summary>曲目信息</summary>
            <form className="inline-form" onSubmit={event => saveVideoTitle(event, currentBilibili)}>
              <label htmlFor="video-display-title" className="sr-only">曲目名称</label>
              <input id="video-display-title" name="title" value={videoTitleDraft ?? currentTitle}
                onChange={event => setVideoTitleDraft(event.target.value)} maxLength={300} required />
              <button type="submit" className="secondary">保存名称</button>
            </form>
            <a className="external-link" href={currentBilibili.sourceUrl} target="_blank" rel="noreferrer">打开 B 站来源 <PlayerIcon name="external" size={14} /></a>
          </details>}
          <button type="button" className="up-next-card" onClick={() => setInspector('queue')}>
            <span className="up-next-icon"><PlayerIcon name="queue" size={19} /></span>
            <span><strong>{nextTitle && currentKey ? '下一首' : '播放队列'}</strong>
              <small>{nextTitle ?? (queue.length ? queue.length + ' 首曲目' : '暂无待播曲目')}</small></span>
            <PlayerIcon name="chevron" size={15} />
          </button>
        </section>
        <section className="queue-panel" aria-labelledby="queue-heading" hidden={inspector !== 'queue'}>
          <div className="card-heading"><h2 id="queue-heading">待播曲目</h2><span className="count">{queue.length} 首</span></div>
          {queue.length ? <ul className="track-list">{queue.map((key, index) => libraryRow(key, {
            onRemove: () => removeFromQueue(key),
            onMove: direction => setLibrary(previous => ({ ...previous, queue: moveKey(previous.queue, key, direction) })),
            canMoveUp: index > 0, canMoveDown: index < queue.length - 1,
          }))}</ul> : <p className="empty-list">播放曲目，或通过曲目菜单添加到队列。</p>}
          <div className="queue-options"><label>
            <input type="checkbox" checked={library.wrapQueue} onChange={event => {
              const wrapQueue = event.target.checked
              setRepeatOne(false)
              setLibrary(previous => ({ ...previous, wrapQueue }))
            }} /> 队列循环
          </label></div>
        </section>
        {inspector === 'lyrics' && <Lyrics track={current?.audioUrl ? current : undefined} currentTime={currentTime} />}
      </div>
    </aside>


    <footer className="music-dock" aria-label="播放器">
      <audio ref={audio} preload="metadata" loop={activeRepeat === '单曲循环'}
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
          if (activeTrack.current?.key !== currentKey || !event.currentTarget.ended) return
          setPlaybackStatus('播放结束')
          if (nextEntry) playEntry(nextEntry)
        }} />
      <div className="music-dock-track">
        <button type="button" className="dock-art-button" onClick={revealPlayer} aria-label="打开正在播放" title="正在播放">
          <RecordArt compact />
        </button>
        <div className="current-track">
          <strong title={currentTitle}>{currentTitle ?? '未选择曲目'}</strong>
          <small role="status">{current?.audioUrl ? playbackStatus + ' · ' + nowPlayingSource
            : currentVideo ? nowPlayingSource : '播放一首歌开始聆听'}</small>
        </div>
      </div>
      <div className="music-dock-center">
        <div className="transport">
          <button type="button" className="icon-button transport-extra" aria-label="打乱队列" title="打乱队列"
            disabled={queue.length - (currentKey && queue.includes(currentKey) ? 1 : 0) < 2}
            onClick={shuffleQueue}><PlayerIcon name="shuffle" size={18} /></button>
          <button type="button" className="icon-button" aria-label="上一首" title="上一首"
            disabled={!previousEntry} onClick={() => previousEntry && playEntry(previousEntry)}><PlayerIcon name="previous" size={20} /></button>
          {currentVideo ? <button type="button" className="secondary music-transport-reveal" onClick={revealPlayer}>
            <PlayerIcon name="video" size={16} /> 播放控件
          </button> : <button type="button" className="primary music-transport-play" aria-label={mainButtonPauses ? '暂停' : '播放'}
            title={mainButtonPauses ? '暂停' : '播放'} disabled={!currentKey && !nextEntry} onClick={() => {
              if (mainButtonPauses) audio.current?.pause()
              else {
                const key = currentKey ?? nextEntry
                if (key) playEntry(key)
              }
            }}><PlayerIcon name={mainButtonPauses ? 'pause' : 'play'} size={23} /></button>}
          <button type="button" className="icon-button" aria-label="下一首" title="下一首"
            disabled={!nextEntry} onClick={() => nextEntry && playEntry(nextEntry)}><PlayerIcon name="next" size={20} /></button>
          <button type="button" className="icon-button repeat-button transport-extra" aria-label={activeRepeat ?? '开启队列循环'}
            title={activeRepeat ?? '开启队列循环'} aria-pressed={!!activeRepeat} onClick={toggleRepeat}>
            <PlayerIcon name="repeat" size={18} />
            {activeRepeat === '单曲循环' && <span aria-hidden="true">1</span>}
          </button>
        </div>
        {currentVideo ? <p className="dock-video-label">B 站官方播放</p> : <div className="music-dock-seek">
          <span>{formatTime(currentTime)}</span>
          <label className="sr-only" htmlFor="playback-position">播放进度</label>
          <input type="range" id="playback-position" min={0} max={duration || 1} step={0.01}
            disabled={!current?.audioUrl || duration === 0} value={Math.min(currentTime, duration)}
            onChange={event => {
              if (audio.current) {
                audio.current.currentTime = Number(event.target.value)
                setCurrentTime(audio.current.currentTime)
              }
            }} />
          <span>{formatTime(duration)}</span>
        </div>}
      </div>
      <div className="dock-tools">
        {!currentVideo && <div className="music-dock-volume">
          <button type="button" className="icon-button" title={muted || volume === 0 ? '取消静音' : '静音'}
            aria-label={muted || volume === 0 ? '取消静音' : '静音'} onClick={toggleMute} aria-pressed={muted || volume === 0}>
            <PlayerIcon name={muted || volume === 0 ? 'mute' : 'volume'} size={19} />
          </button>
          <label htmlFor="playback-volume" className="sr-only">音量</label>
          <input type="range" id="playback-volume" min={0} max={1} step={0.01} value={muted ? 0 : volume}
            onChange={event => {
              const nextVolume = Number(event.target.value)
              if (audio.current) {
                audio.current.volume = nextVolume
                audio.current.muted = false
              }
              setMuted(false)
              setVolume(nextVolume)
            }} />
        </div>}
        <button type="button" className="icon-button dock-lyrics" aria-label="打开歌词" title="歌词"
          aria-controls="playback-inspector" onClick={() => showInspector('lyrics')}><PlayerIcon name="lyrics" size={19} /></button>
        <button type="button" className="icon-button" aria-label="打开播放队列" title="播放队列"
          aria-controls="playback-inspector" onClick={() => showInspector('queue')}><PlayerIcon name="queue" size={19} /></button>
      </div>

    </footer>
    {trackMenu && <QuickTrackMenu x={trackMenu.x} y={trackMenu.y} title={trackMenu.entry.title}
      entryKey={entryKey(trackMenu.entry)} playlists={library.playlists} trigger={trackMenu.trigger}
      onChoose={id => chooseTrackAction(entry => addEntryToPlaylist(entry, { id }))}
      onCreate={() => chooseTrackAction(entry => openPlaylistPicker(entry, true))}
      onPlay={trackMenu.playlistOnly ? undefined : () => chooseTrackAction(playResult)}
      onQueue={trackMenu.playlistOnly ? undefined : () => chooseTrackAction(entry => {
        if ('key' in entry) addToQueue(entry)
        else addVideoToQueue(entry)
      })}
      onNext={trackMenu.playlistOnly || entryKey(trackMenu.entry) === currentKey ? undefined : () => chooseTrackAction(playNext)}
      onAudio={trackMenu.playlistOnly || !menuVideo ? undefined : () => chooseTrackAction(() => openAudioAttachment(menuVideo))}
      close={() => setTrackMenu(null)} />}
    {playlistEntry && <PlaylistPicker entryKey={entryKey(playlistEntry)} createNew={createWithTrack}
      title={playlistEntry.title} playlists={library.playlists} selectedPlaylistId={playlist?.id ?? null}
      onAdd={choice => addEntryToPlaylist(playlistEntry, choice)} onClose={() => setPlaylistEntry(null)} />}
    <dialog ref={localImport} className="playlist-picker" aria-labelledby="local-import-title"
      onCancel={event => { if (fileBusy) event.preventDefault() }}>
      <form onSubmit={importAudio}>
        <h2 id="local-import-title">导入本地音频</h2>
        <p className="playlist-picker-hint">音频和歌词保存在此浏览器。</p>
        <label htmlFor="audio-file">音频文件</label>
        <input id="audio-file" name="audio-file" type="file" accept="audio/*,.mp3,.m4a,.ogg,.opus,.wav,.flac" required />
        <label htmlFor="lrc-file">LRC 歌词（可选）</label>
        <input id="lrc-file" name="lrc-file" type="file" accept=".lrc" />
        {fileError && <p className="error" role="alert">{fileError}</p>}
        <div className="playlist-picker-actions">
          <button type="button" className="secondary" disabled={fileBusy} onClick={() => localImport.current?.close()}>取消</button>
          <button type="submit" className="primary" disabled={fileBusy}>将本地音频加入队列</button>
        </div>
      </form>
    </dialog>
    {audioAttachment && <dialog ref={attachmentDialog} className="playlist-picker" aria-labelledby="attachment-title"
      onClose={() => setAudioAttachment(null)} onCancel={event => { if (fileBusy) event.preventDefault() }}>
      <form onSubmit={event => { void importAudio(event, audioAttachment) }}>
        <h2 id="attachment-title">本地音源</h2>
        <p className="playlist-picker-track">{audioAttachment.title}</p>
        <p className="playlist-picker-hint">选择你有权使用的音频和可选歌词，文件仅保存到当前浏览器。</p>
        <label htmlFor="attached-audio">音频文件</label>
        <input id="attached-audio" name="audio-file" type="file" accept="audio/*,.mp3,.m4a,.ogg,.opus,.wav,.flac" required />
        <label htmlFor="attached-lrc">歌词文件（可选）</label>
        <input id="attached-lrc" name="lrc-file" type="file" accept=".lrc" />
        {fileError && <p role="alert" className="error">{fileError}</p>}
        <div className="playlist-picker-actions">
          {device.has(videoKey(audioAttachment)) && <button type="button" className="danger-link" disabled={fileBusy}
            onClick={() => { void detachAudio(audioAttachment) }}>解除绑定</button>}
          <button type="button" className="secondary" disabled={fileBusy} onClick={() => attachmentDialog.current?.close()}>取消</button>
          <button type="submit" className="primary" disabled={fileBusy}>保存音源</button>
        </div>
      </form>
    </dialog>}
    <p className="playlist-feedback" role="status">{playlistFeedback}</p>
  </div>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
