import { StrictMode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent, FormEvent, MouseEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { useOfficialPlayer } from './useOfficialPlayer'
import { newId } from './identifier'
import { PhoneGate, PhoneConnection } from './PhoneConnection'
import type { Phone } from './PhoneConnection'
import { Appearance } from './Appearance'
import { LibraryFeature } from './LibraryFeature'
import { ModePicker } from './ModePicker'
import { usePlaybackOrder } from './playbackOrder'
import type { PlaybackMode } from './playbackOrder'
import { PlaybackPosition, rangeProgress } from './PlaybackPosition'
import { importPlaylists, lyricStorageKey, nameSelectedVideo, parseLrc, playlistArchive, readLibrary, removeImportedTrack,
  resolveVideo, saveLibrary, searchSongs, trackFor, videoKey } from './library'
import type { BilibiliVideo, Playlist, Song, Track } from './library'
import { BilibiliSearch } from './BilibiliSearch'
import { bilibiliLinkInText, hasEntryDrag, readEntryDrag, writeEntryDrag } from './bilibiliDrop'
import type { BilibiliSelection } from './bilibiliDrop'
import { PlaylistPicker } from './PlaylistPicker'
import type { PlaylistDestination } from './PlaylistPicker'
import { MusicResults } from './MusicResults'
import type { ResultGroup, ResultRow } from './MusicResults'
import { QuickTrackMenu } from './QuickTrackMenu'
import { DeleteImportDialog } from './DeleteImportDialog'
import { PlayerIcon } from './PlayerIcon'
import { TrackArtwork } from './TrackArtwork'
import { TimedLyrics } from './TimedLyrics'
import { lyricsHint } from './lyricsProvider'
import { listLocalAudio, removeLocalAudio, saveLocalAudio } from './localAudio'
import type { StoredLocalAudio } from './localAudio'
import { catalogVideo, inspectMedia, localTargets, mediaTypes } from './localMediaMatch'
import { LocalMatchDialog } from './LocalMatchDialog'
import type { BindingChoice } from './LocalMatchDialog'
import './style.css'
import './music-deck.css'
import './mobile.css'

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
// The official embed navigates to www.bilibili.com on mobile. Keep media
// permissions limited to the embed and its actual mobile destination.
const playerPermissions = ['autoplay', 'fullscreen', 'picture-in-picture']
  .map(feature => feature + ' https://player.bilibili.com https://www.bilibili.com').join('; ')

function entryKey(entry: PlaylistEntry) {
  return 'key' in entry ? entry.key : videoKey(entry)
}

function audioTrack(recording: StoredLocalAudio, audioUrl: string): Track {
  return { id: recording.key, key: recording.key, title: recording.title, artist: recording.artist,
    label: recording.key.startsWith('video:') ? '本机音源' : '本地音频',
    durationSeconds: recording.durationSeconds, audioUrl, lyrics: recording.lyrics, videos: [] }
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

function describeTrack(track: Track) {
  return [track.artist, track.label].filter(Boolean).join(' · ')
}

function RecordArt({ compact = false }: { compact?: boolean }) {
  return <span className={compact ? 'record-art compact' : 'record-art'} aria-hidden="true">
    <span />
    {!compact && <svg className="tonearm" viewBox="0 0 100 100" fill="none">
      <circle cx="87" cy="16" r="5" fill="#3a334f" stroke="#f0edfa" strokeWidth="0.8" />
      <circle cx="87" cy="16" r="3" fill="#a7a1be" />
      <path d="M87 11V45Q87 51 83 55L72 67" stroke="#514767" strokeWidth="2" />
      <path d="M86.7 11V45Q86.7 51 82.7 55L71.7 67" stroke="#f6f3ff" strokeWidth="1" />
      <path d="M87 10V15" stroke="#272039" strokeWidth="3.5" />
      <rect x="70" y="62" width="4.4" height="10" rx="1.2" fill="#29243b" transform="rotate(43 72 67)" />
    </svg>}
  </span>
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
      const videos = item.videos.flatMap(video => vid(catalogVideo(video, track, savedVideos.get(videoKey(video)))))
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

function App({ phone }: { phone?: Phone }) {
  const [connecting, setConnecting] = useState(false)
  const [computerSound, setComputerSound] = useState(false)
  const [library, setLibrary] = useState(readLibrary)
  const [panel, setPanel] = useState<Panel>('catalog')
  const [inspector, setInspector] = useState<Inspector>('now')
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [expandedVideo, setExpandedVideo] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)
  const [playlistId, setPlaylistId] = useState<string | null>(() => library.playlists[0]?.id ?? null)
  const [playlistEntry, setPlaylistEntry] = useState<PlaylistEntry | null>(null)
  const [createWithTrack, setCreateWithTrack] = useState(false)
  const [trackMenu, setTrackMenu] = useState<{ entry: PlaylistEntry; x: number; y: number; trigger: HTMLElement | null; playlistOnly: boolean } | null>(null)
  const [deletion, setDeletion] = useState<{ key: string; trigger: HTMLElement | null } | null>(null)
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
  const [videoTitleDraft, setVideoTitleDraft] = useState<string | null>(null)
  const [fileError, setFileError] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const [audioAttachment, setAudioAttachment] = useState<BilibiliVideo | null>(null)
  const [matching, setMatching] = useState(false)
  const [currentKey, setSelectedKey] = useState<string | null>(null)
  const currentKeyRef = useRef<string | null>(null)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [volume, setVolume] = useState(1)
  const linkedVolume = useRef<string | null>(null)
  const [playbackStatus, setPlaybackStatus] = useState<PlaybackStatus>('已暂停')
  const drag = useRef<ReturnType<typeof writeEntryDrag> | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const audio = useRef<HTMLAudioElement>(null)
  const resolveQueue = useRef(Promise.resolve())
  const libraryRef = useRef(library)
  const submittedSearchRef = useRef(search)
  const lookingUpTitles = useRef(new Set<string>())
  const nowPlayingSection = useRef<HTMLElement>(null)
  const mainView = useRef<HTMLDivElement>(null)
  const queryField = useRef<HTMLInputElement>(null)
  const playlistNameField = useRef<HTMLInputElement>(null)
  const archiveField = useRef<HTMLInputElement>(null)
  const localImport = useRef<HTMLDialogElement>(null)
  const activeTrack = useRef<Track | null>(null)
  const replayAfterSeek = useRef(false)
  const objectUrls = useRef(new Map<string, string>())
  const writingAudio = useRef(false)
  const attachmentDialog = useRef<HTMLDialogElement>(null)

  const playlist = library.playlists.find(item => item.id === playlistId)
  const videos = useMemo(() => new Map(library.videos.map(clip => [videoKey(clip), clip])), [library.videos])
  const matchTargets = useMemo(() => localTargets(catalogRecords, videos), [catalogRecords, videos])
  const matchedKeys = useMemo(() => Array.from(videos.keys()).filter(key => device.has(key)), [videos, device])
  const records = useMemo(() => new Map([...catalogRecords, ...device]), [catalogRecords, device])
  const isPlayable = (key: string) => !!records.get(key)?.audioUrl || videos.has(key)
  const current = currentKey ? records.get(currentKey) : undefined
  const currentBilibili = currentKey ? videos.get(currentKey) : undefined
  const usingOfficial = !!currentBilibili && !current?.audioUrl
  const currentEntry = currentBilibili ?? current
  const currentTitle = currentBilibili?.title ?? current?.title
  const queue = useMemo(() => library.queue.filter(key => !!records.get(key)?.audioUrl || videos.has(key)),
    [library.queue, records, videos])
  const order = usePlaybackOrder(queue, currentKey, library.playbackMode)
  const settled = catalogResponse?.request === search
  const results = settled ? catalogResponse.songs : noCatalogResults
  const searchError = settled ? catalogResponse.error : undefined
  const loading = !settled
  const showBilibili = scope === 'bilibili' || scope === 'bilibili-fallback'
  const showingSearchCards = showBilibili && !!search.query
  const videoBusy = videoPending > 0

  useLayoutEffect(() => { libraryRef.current = library }, [library])

  const visiblePlaylist = panel === 'playlists' ? playlist?.id : null
  useLayoutEffect(() => { mainView.current?.scrollTo(0, 0) }, [panel, search.submission, scope, visiblePlaylist])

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
    const timeout = window.setTimeout(() => setPlaylistFeedback(''), 5500)
    return () => window.clearTimeout(timeout)
  }, [playlistFeedback])

  useEffect(() => {
    function clearDropTarget() {
      drag.current = null
      setDropTarget(null)
    }
    window.addEventListener('dragend', clearDropTarget)
    window.addEventListener('drop', clearDropTarget)
    return () => {
      window.removeEventListener('dragend', clearDropTarget)
      window.removeEventListener('drop', clearDropTarget)
    }
  }, [])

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
    setExpandedVideo(null)
    setSelectedKey(key)
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPanel('catalog')
    setInspectorOpen(false)
    const submitted = query.trim()
    const directLink = bilibiliLinkInText(submitted)
    if (directLink) {
      if (showingSearchCards) addDiscoveredVideo({ url: directLink.href })
      else collectVideo(directLink.href)
    }
    else startSearch(submitted, scope === 'bilibili' ? 'bilibili' : 'auto')
  }

  function startSearch(term: string, source: SearchScope) {
    setNativeSelectionError('')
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
    const trigger = (event.target instanceof Element && event.target.closest('button'))
      || event.currentTarget.querySelector<HTMLButtonElement>('button')
    setTrackMenu({ entry, playlistOnly, trigger, x: usePointer ? event.clientX : bounds.left,
      y: usePointer ? event.clientY : bounds.bottom + 4 })
  }

  function chooseTrackAction(action: (entry: PlaylistEntry) => void) {
    if (!trackMenu) return
    setTrackMenu(null)
    action(trackMenu.entry)
  }

  function playTrack(track: Track, restart = false) {
    const player = audio.current
    if (!player || !track.audioUrl) return
    replayAfterSeek.current = false
    const changed = activeTrack.current?.key !== track.key || activeTrack.current.audioUrl !== track.audioUrl
    if (changed) {
      activeTrack.current = track
      setVideoTitleDraft(null)
      setCurrentKey(track.key)
      setCurrentTime(0)
      setDuration(0)
      player.src = phone?.mediaTicket && track.audioUrl.startsWith('/media/')
        ? track.audioUrl + '?ticket=' + encodeURIComponent(phone.mediaTicket) : track.audioUrl
    } else if (player.ended) {
      // WebKit can pause a play() issued while the completed stream is
      // still rewinding. Resume only after the media confirms the seek.
      replayAfterSeek.current = true
      setPlaybackStatus('正在加载')
      player.currentTime = 0
      return
    } else if (restart) {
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
    replayAfterSeek.current = false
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

  function fillVideoMetadata(clip: BilibiliVideo) {
    const key = videoKey(clip)
    const requests = lookingUpTitles.current
    const needsTitle = !clip.sourceTitle && (clip.title === clip.bvid || clip.title === `${clip.bvid} · P${clip.page}`)
    if ((!needsTitle && clip.durationSeconds) || requests.has(key)) return
    requests.add(key)

    void resolveVideo(clip.sourceUrl, true).then(resolved => {
      if (!resolved.sourceTitle && !resolved.durationSeconds) return
      setLibrary(previous => ({ ...previous, videos: previous.videos.map(item =>
        videoKey(item) !== key ? item : {
          ...nameSelectedVideo(item, item, item.sourceTitle ?? resolved.sourceTitle),
          durationSeconds: item.durationSeconds ?? resolved.durationSeconds, coverUrl: item.coverUrl ?? resolved.coverUrl,
        }) }))
    }).catch(() => {}).finally(() => requests.delete(key))
  }

  function playSelectedVideo(clip: BilibiliVideo) {
    const key = videoKey(clip)
    const saved = videos.get(key)
    const video = nameSelectedVideo(clip, saved, clip.sourceTitle)
    const attached = records.get(key)
    if (currentKey === key) {
      if (attached?.audioUrl && !audio.current?.paused) {
        audio.current?.pause()
        return
      }
      if (usingOfficial) {
        if (official.error || media || phoneDock) toggleDockPlayback()
        else revealPlayer()
        return
      }
    }
    setLibrary(previous => ({
      ...previous,
      videos: storeVideo(previous.videos, video),
      queue: appendKey(previous.queue, key),
    }))
    if (attached?.audioUrl) {
      playTrack(attached)
    } else {
      fillVideoMetadata(video)
      setVideoTitleDraft(null)
      resetAudio()
      setCurrentKey(key)
      if (official.inlineOnly ? !usesPhonePlayer : inspector !== 'lyrics') showInspector('now')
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
    order.insertNext(key)
    setLibrary(previous => {
      const queue = previous.queue.filter(item => item !== key)
      queue.splice(currentKey ? queue.indexOf(currentKey) + 1 : 0, 0, key)
      return { ...previous, queue, videos: 'key' in entry || previous.videos.some(video => videoKey(video) === key)
        ? previous.videos : [...previous.videos, entry] }
    })
    setPlaylistFeedback('下一首 · ' + entry.title)
  }

  function changeMode(playbackMode: PlaybackMode) {
    setLibrary(previous => ({ ...previous, playbackMode }))
  }

  function toggleShuffle() {
    changeMode(library.playbackMode === 'shuffle' ? 'order' : 'shuffle')
  }

  function toggleDockSize() {
    setExpandedVideo(largeDock ? null : currentKey)
  }

  function restartTrack() {
    if (jumpOnly) official.seek(0)
    else if (usingOfficial) official.send({ action: 'restart' })
    else if (current?.audioUrl) playTrack(current, true)
  }

  function stepTrack(direction: -1 | 1) {
    const key = order.step(direction)
    if (key === currentKey) restartTrack()
    else if (key) playEntry(key)
  }

  function finishTrack(key: string) {
    if (currentKeyRef.current !== key || currentKey !== key) return
    if (library.playbackMode === 'one') restartTrack()
    else if (order.afterEnd) stepTrack(1)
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

  function toggleDockPlayback() {
    if (usingOfficial) {
      if (official.error) official.reconnect()
      else if (media) official.send({ action: media.ended ? 'restart' : playing ? 'pause' : 'play' })
      else if (phoneDock) toggleDockSize()
      else if (jumpOnly) {
        revealPlayer()
        setExpandedVideo(expanded ? null : currentKey)
      }
      return
    }
    if (dockPauses) {
      replayAfterSeek.current = false
      audio.current?.pause()
      setPlaybackStatus('已暂停')
    } else {
      if (currentKey) playEntry(currentKey)
      else stepTrack(1)
    }
  }

  function seekInDock(position: number) {
    if (usingOfficial) {
      if (jumpOnly && !phoneDock) revealPlayer()
      official.seek(position)
      return
    }
    const player = audio.current
    if (!player) return
    try {
      player.currentTime = position
      setCurrentTime(player.currentTime)
    } catch {
      // The media has not loaded a seekable source yet.
    }
  }

  function changeDockVolume(nextVolume: number) {
    if (usingOfficial) {
      official.send({ action: 'volume', value: nextVolume })
      return
    }
    if (audio.current) {
      audio.current.volume = nextVolume
      audio.current.muted = false
    }
    setMuted(false)
    setVolume(nextVolume)
  }

  function toggleDockMute() {
    if (!usingOfficial) return toggleMute()
    if (dockVolume === 0) official.send({ action: 'volume', value: 1 })
    else official.send({ action: 'mute', value: !dockMuted })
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
      const resolved = await resolveVideo(selection.url, true)
      const saved = libraryRef.current.videos.find(item => videoKey(item) === videoKey(resolved))
      ready(nameSelectedVideo(resolved, saved, selection.title))
    }).catch((error: unknown) => {
      showError(error instanceof Error && !(error instanceof TypeError) ? error.message : '暂时无法解析 B 站视频。')
    }).finally(() => setVideoPending(previous => previous - 1))
  }

  function collectVideo(input: string) {
    if (!input) return
    const link = bilibiliLinkInText(input)
    if (!link) {
      setVideoError('未找到 B 站视频链接、分享短链或 BV 号。')
      return
    }
    const searchAtImport = submittedSearchRef.current
    resolveSelection({ url: link.href }, clip => {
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

  function addDiscoveredVideo(selection: BilibiliSelection) {
    resolveSelection(selection, clip => {
      setNativeSelectionError('')
      openPlaylistPicker(clip, libraryRef.current.playlists.length === 0)
    }, setNativeSelectionError)
  }

  function startEntryDrag(event: DragEvent<HTMLElement>, entry: PlaylistEntry) {
    drag.current = writeEntryDrag(event.dataTransfer, entry)
  }

  function dragOverTarget(event: DragEvent<HTMLElement>, target: string) {
    if (!hasEntryDrag(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDropTarget(target)
  }

  function dragLeaveTarget(event: DragEvent<HTMLElement>, target: string) {
    const next = event.relatedTarget
    if (next instanceof Node && event.currentTarget.contains(next)) return
    setDropTarget(current => current === target ? null : current)
  }

  function dropEntry(event: DragEvent<HTMLElement>, receive: (entry: PlaylistEntry) => void) {
    event.preventDefault()
    event.stopPropagation()
    const selected = readEntryDrag(event.dataTransfer, drag.current)
    drag.current = null
    setDropTarget(null)
    if (!selected) {
      setPlaylistFeedback('没有识别到曲目，请拖动搜索结果或 B 站视频链接。')
    } else if ('url' in selected) {
      resolveSelection(selected, receive, setPlaylistFeedback)
    } else {
      receive(selected)
    }
  }

  function dropOnPlaylist(event: DragEvent<HTMLElement>, id: string) {
    dropEntry(event, entry => addEntryToPlaylist(entry, { id }))
  }

  function dropOnQueue(event: DragEvent<HTMLElement>) {
    dropEntry(event, entry => 'key' in entry ? addToQueue(entry) : addVideoToQueue(entry))
  }

  function openAudioAttachment(clip: BilibiliVideo) {
    if (writingAudio.current) return
    setFileError('')
    setAudioAttachment(clip)
  }

  // The video key remains the one identity in the library, playlists, lyrics
  // and history. Only the playable source changes, never the remote URLs.
  async function storeRecordings(entries: StoredLocalAudio[], clips: BilibiliVideo[], replace = false) {
    const withClips = (before: typeof library) => {
      const saved = new Map(before.videos.map(video => [videoKey(video), video]))
      for (const clip of clips) if (!saved.has(videoKey(clip))) saved.set(videoKey(clip), clip)
      return { ...before, videos: Array.from(saved.values()) }
    }
    if (clips.length && !saveLibrary(withClips(libraryRef.current))) throw new Error('无法保存曲目，请检查浏览器的存储权限。')
    try {
      await saveLocalAudio(entries, replace)
    } catch (error) {
      if (clips.length) setStorageAvailable(saveLibrary(libraryRef.current))
      if (error instanceof DOMException && error.name === 'ConstraintError') throw new Error('曲目已有音源，请刷新后重试。')
      throw new Error('文件未保存。请检查浏览器的可用空间和存储权限。')
    }
    const tracks = new Map<string, Track>()
    for (const entry of entries) {
      const url = URL.createObjectURL(entry.file)
      const previous = objectUrls.current.get(entry.key)
      if (currentKeyRef.current === entry.key) resetAudio()
      objectUrls.current.set(entry.key, url)
      if (previous) URL.revokeObjectURL(previous)
      tracks.set(entry.key, audioTrack(entry, url))
    }
    setDevice(previous => new Map([...previous, ...tracks]))
    if (clips.length) setLibrary(withClips)
    return tracks
  }

  async function bindMatches(choices: BindingChoice[], playKey?: string) {
    if (writingAudio.current) throw new Error('请等待音源保存完成。')
    writingAudio.current = true
    setFileBusy(true)
    const selected = currentKeyRef.current
    try {
      const entries = choices.map(({ clip, file, durationSeconds }) => ({
        key: videoKey(clip), title: clip.title, artist: clip.artist ?? '', file, durationSeconds, lyrics: [],
      }))
      const tracks = await storeRecordings(entries, choices.map(({ clip }) => clip))
      const start = playKey && tracks.get(playKey)
      if (start && currentKeyRef.current === selected) {
        setLibrary(previous => ({ ...previous, queue: Array.from(new Set([...previous.queue, ...tracks.keys()])) }))
        playTrack(start)
      }
      setPlaylistFeedback('已为 ' + tracks.size + ' 首 B 站曲目绑定本机音源')
    } finally {
      writingAudio.current = false
      setFileBusy(false)
    }
  }

  async function importAudio(event: FormEvent<HTMLFormElement>, clip?: BilibiliVideo) {
    event.preventDefault()
    if (writingAudio.current) return
    const form = event.currentTarget
    const input = new FormData(form)
    const file = input.get('audio-file')
    const lrc = input.get('lrc-file')
    if (!(file instanceof File) || !file.name || file.size === 0) {
      setFileError('请选择有效的音频或视频文件。')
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
      const key = clip ? videoKey(clip) : 'local:' + newId()
      const recording = { key, title: clip?.title ?? (file.name.replace(/\.[^.]+$/, '') || file.name),
        artist: clip?.artist ?? '', ...await inspectMedia(file), lyrics: lines }
      const tracks = await storeRecordings([recording], clip ? [clip] : [], !!clip && device.has(key))
      const track = tracks.get(key)!
      if (clip) {
        if (currentKeyRef.current === key) playTrack(track)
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

  function releaseDeviceAudio(key: string) {
    setDevice(previous => {
      const next = new Map(previous)
      next.delete(key)
      return next
    })
    const url = objectUrls.current.get(key)
    if (url) URL.revokeObjectURL(url)
    objectUrls.current.delete(key)
  }

  async function deleteImport(key: string, title: string) {
    if (writingAudio.current) throw new Error('正在保存音频，请稍后再试。')
    const before = libraryRef.current
    const next = removeImportedTrack(before, key)
    if (next === before || (!videos.has(key) && !device.has(key))) throw new Error('曲目已不存在。')

    // Persist references before discarding a file. A failed IndexedDB transaction
    // leaves the file intact, so restore the library and its lyric binding too.
    const lyrics = lyricStorageKey(key)
    let binding: string | null = null
    writingAudio.current = true
    try {
      binding = localStorage.getItem(lyrics)
      if (!saveLibrary(next)) throw new Error()
      if (binding !== null) localStorage.removeItem(lyrics)
      if (device.has(key)) await removeLocalAudio(key)
    } catch {
      setStorageAvailable(saveLibrary(libraryRef.current))
      if (binding !== null) localStorage.setItem(lyrics, binding)
      throw new Error('无法删除曲目，请检查浏览器的存储权限后重试。')
    } finally {
      writingAudio.current = false
    }

    if (currentKeyRef.current === key) clearPlayer()
    if (device.has(key)) releaseDeviceAudio(key)
    setLibrary(previous => previous === before ? next : removeImportedTrack(previous, key))
    if (scope === 'auto' && search.query) setScope('catalog')
    setDeletion(null)
    setPlaylistFeedback('已从曲库删除「' + title + '」')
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
      releaseDeviceAudio(key)
      setPlaylistFeedback('已解除「' + clip.title + '」的本地音源')
      attachmentDialog.current?.close()
    } catch {
      setFileError('暂时无法解除本地音源。')
    } finally {
      writingAudio.current = false
      setFileBusy(false)
    }
  }

  function exportPlaylists() {
    const url = URL.createObjectURL(new Blob([playlistArchive(library)], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'Music-Player-歌单.json'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  function mergeArchive(text: string) {
    const updated = importPlaylists(text, libraryRef.current, records)
    if (!saveLibrary(updated)) throw new Error('浏览器存储空间不足，未导入歌单。')
    setLibrary(updated)
    setPlaylistId(updated.playlists[0]?.id ?? null)
  }

  async function restorePlaylists(file: File) {
    try {
      if (file.size > 5 * 1024 * 1024) return setPlaylistFeedback('歌单文件超过 5 MB。')
      mergeArchive(await file.text())
      setPlaylistFeedback('已合并歌单和 B 站曲目，原有曲目已保留。')
    } catch (error) {
      setPlaylistFeedback(error instanceof Error && error.message.includes('存储空间') ? error.message : '请使用本播放器导出的 JSON 歌单文件。')
    }
  }

  function createPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    if (!name) return
    const added = { id: newId(), name, tracks: [] }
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
    const key = entryKey(entry)
    const destination = 'id' in choice ? libraryRef.current.playlists.find(item => item.id === choice.id)
      : { id: newId(), name: choice.name, tracks: [] as string[] }
    if (!destination) {
      setPlaylistFeedback('目标歌单已删除，请重新选择。')
      return
    }
    if (destination.tracks.includes(key)) {
      setPlaylistFeedback('「' + entry.title + '」已在「' + destination.name + '」中')
      return
    }
    setLibrary(previous => {
      const saved = previous.videos.find(item => videoKey(item) === key)
      const videos = 'key' in entry ? previous.videos
        : storeVideo(previous.videos, nameSelectedVideo(entry, saved))
      const playlists = 'id' in choice ? previous.playlists.map(item => item.id === destination.id
        ? { ...item, tracks: appendKey(item.tracks, key) } : item)
        : [...previous.playlists, { ...destination, tracks: [key] }]
      return { ...previous, videos, playlists }
    })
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
    playListKeys(selected.tracks.filter(isPlayable), startKey)
  }

  function playListKeys(tracks: string[], startKey?: string) {
    const first = order.startPlaylist(tracks, startKey)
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
      draggable onDragStart={event => startEntryDrag(event, entry)} onContextMenu={event => openTrackMenu(entry, event)}>
      <button type="button" className="track-select" aria-current={currentKey === key ? 'true' : undefined}
        onClick={options.onPlay ?? (() => playEntry(key))}>
        <TrackArtwork id={key} cover={clip?.coverUrl} />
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

  function rememberPlayed(key: string) {
    if (key !== currentKeyRef.current) return
    setLibrary(previous => previous.history[0] === key ? previous
      : { ...previous, history: [key, ...previous.history.filter(item => item !== key)].slice(0, 30) })
  }

  const official = useOfficialPlayer(usingOfficial ? currentBilibili : undefined, rememberPlayed, finishTrack,
    () => setPlaylistFeedback('B 站暂时无法响应，请检查官方播放器中的提示。'), computerSound)
  const media = official.media
  // Carry the user's volume between the two real players, including automatic next.
  useEffect(() => {
    if (!usingOfficial) {
      linkedVolume.current = null
      return
    }
    if (!media) return
    if (linkedVolume.current !== currentKey) {
      linkedVolume.current = currentKey
      if (volume !== 1 || muted) {
        official.send({ action: 'volume', value: volume })
        if (muted) official.send({ action: 'mute', value: true })
        return
      }
    }
    if (audio.current) {
      audio.current.volume = media.volume
      audio.current.muted = media.muted
    }
    setVolume(media.volume)
    setMuted(media.muted)
  }, [usingOfficial, currentKey, media?.volume, media?.muted])

  const jumpOnly = usingOfficial && official.inlineOnly
  const usesPhonePlayer = !!phone && official.inlineOnly
  const phoneDock = usesPhonePlayer && usingOfficial
  const largeDock = phoneDock && expandedVideo === currentKey
  const dockSize = phoneDock ? largeDock ? 'large' : 'compact' : undefined
  const expanded = usingOfficial && !phoneDock && inspector === 'now' && expandedVideo === currentKey
  // Mount exactly one player. On a phone it stays in the persistent dock,
  // independent of the current page, queue, lyrics and now-playing sheet.
  const playerFrame = official.src && <iframe title="B 站官方播放器"
    className={phoneDock ? 'official-player phone-video' : 'official-player'}
    key={official.frameKey} src={official.src} ref={official.frame} allow={playerPermissions}
    allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
  const playing = usingOfficial ? !!media && !media.paused && !media.ended
    : playbackStatus === '正在播放' || playbackStatus === '正在缓冲'
  const playingKey = playing ? currentKey : null
  const dockPauses = playing || (!usingOfficial && playbackStatus === '正在加载')
  const dockPosition = usingOfficial ? media?.position ?? official.position : currentTime
  const dockDuration = usingOfficial ? media?.duration ?? currentBilibili?.durationSeconds ?? 0 : duration
  const lyricsSource = currentBilibili && !current?.lyrics.length ? videoKey(currentBilibili) : undefined
  const lyricHint = useMemo(() => currentBilibili ? lyricsHint(currentBilibili, catalogRecords) : undefined,
    [currentBilibili, catalogRecords])
  const canSeek = dockDuration > 0 && (usingOfficial ? jumpOnly || !!media?.seekable : !!current?.audioUrl)
  const dockVolume = media?.volume ?? volume
  const dockMuted = (media?.muted ?? muted) || dockVolume === 0
  const dockStatus = !currentEntry ? '' : !usingOfficial ? playbackStatus
    : !media ? official.error ? '未连接' : jumpOnly ? '视频内控制' : '正在加载'
    : media.ended ? '播放结束' : media.paused ? '已暂停' : media.buffering ? '正在缓冲' : '正在播放'
  const nowPlayingSource = computerSound && usingOfficial ? '电脑播放' : current?.audioUrl ? describeTrack(current)
    : currentBilibili ? [currentBilibili.artist, 'B 站'].filter((item, i, all) => item && all.indexOf(item) === i).join(' · ') : ''
  const nextKey = phoneDock ? order.next : order.afterEnd
  const previousButton = <button type="button" className="icon-button" aria-label="上一首" title="上一首"
    disabled={!order.previous} onClick={() => stepTrack(-1)}><PlayerIcon name="previous" size={20} /></button>
  const nextButton = <button type="button" className="icon-button" aria-label="下一首" title="下一首"
    disabled={!order.next} onClick={() => stepTrack(1)}><PlayerIcon name="next" size={20} /></button>
  const nextTitle = nextKey ? videos.get(nextKey)?.title ?? records.get(nextKey)?.title : undefined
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

  const menuVideo = trackMenu && !('key' in trackMenu.entry) ? trackMenu.entry : null
  const menuKey = trackMenu && !trackMenu.playlistOnly ? entryKey(trackMenu.entry) : null
  const deleting = deletion && (videos.get(deletion.key) ?? device.get(deletion.key))

  useEffect(() => {
    const page = panels.find(item => item.id === panel)?.label
    document.title = currentTitle
      ? (playing ? '▶ ' : '') + currentTitle + ' · 拾音'
      : page + ' · 拾音 Music Player'
  }, [currentTitle, playing, panel])

  function openLocalImport() {
    setFileError('')
    localImport.current?.showModal()
  }

  function navigateTo(page: Panel) {
    setPanel(page)
    setInspectorOpen(false)
  }

  function returnHome() {
    setInspectorOpen(false)
    setQuery('')
    selectScope('', 'auto')
    mainView.current?.scrollTo(0, 0)
  }

  return <div className="app-shell" data-video-expanded={expanded || undefined} data-playing={playing || undefined}
    data-phone-dock={dockSize}>
    <aside className="sidebar">
      <button type="button" className="brand" onClick={returnHome} aria-label="拾音 Music Player · 返回曲库首页">
        <img className="brand-mark" src="/mark.svg" width="40" height="40" alt="" />
        <span><strong>拾音</strong><small>Music Player</small></span>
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
        <div className={'sidebar-playlists-heading' + (dropTarget === 'new' ? ' drop-target' : '')}
          onDragEnter={event => dragOverTarget(event, 'new')} onDragOver={event => dragOverTarget(event, 'new')}
          onDragLeave={event => dragLeaveTarget(event, 'new')}
          onDrop={event => dropEntry(event, entry => openPlaylistPicker(entry, true))}>
          <p className="sidebar-label">{dropTarget === 'new' ? '松开新建歌单' : '我的歌单'}</p>
          <button type="button" className="icon-button" title="新建歌单" aria-label="前往新建歌单"
            onClick={() => {
              navigateTo('playlists')
              requestAnimationFrame(() => playlistNameField.current?.focus())
            }}><PlayerIcon name="plus" size={17} /></button>
        </div>
        {library.playlists.length ? <ul>{library.playlists.map(item => <li key={item.id}>
          <button type="button" className={'sidebar-list-item' + (panel === 'playlists' && playlist?.id === item.id ? ' current' : '')
            + (dropTarget === item.id ? ' drop-target' : '')}
            onDragEnter={event => dragOverTarget(event, item.id)} onDragOver={event => dragOverTarget(event, item.id)}
            onDragLeave={event => dragLeaveTarget(event, item.id)} onDrop={event => dropOnPlaylist(event, item.id)}
            onClick={() => { setPlaylistId(item.id); navigateTo('playlists') }}>
            {item.tracks.length ? <TrackArtwork id={item.tracks[0]} cover={videos.get(item.tracks[0])?.coverUrl} />
              : <PlayerIcon name="playlist" size={16} />}
            <span className="sidebar-playlist-title" title={item.name}>{item.name}</span>
            <small className="drop-label">{dropTarget === item.id ? '松开加入' : item.tracks.length}</small>
          </button>
        </li>)}</ul> : <div className={'sidebar-empty' + (dropTarget === 'new' ? ' drop-target' : '')}
          onDragEnter={event => dragOverTarget(event, 'new')} onDragOver={event => dragOverTarget(event, 'new')}
          onDragLeave={event => dragLeaveTarget(event, 'new')}
          onDrop={event => dropEntry(event, entry => openPlaylistPicker(entry, true))}>拖到这里新建歌单</div>}
      </div>
      {!storageAvailable && <div className="sidebar-footer"><p role="status">浏览器存储不可用。</p></div>}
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
        <button type="button" className="secondary connect-phone" aria-haspopup="dialog"
          title={phone ? '播放设备' : '连接手机'} aria-label={phone ? '播放设备' : '连接手机'} onClick={() => setConnecting(true)}>
          <PlayerIcon name={computerSound ? 'computer' : 'phone'} size={17} />
          <span>{phone ? '播放设备' : '连接手机'}</span>
        </button>
        <Appearance />
        <button type="button" className="secondary topbar-import" aria-label="导入音频" title="导入音频" onClick={openLocalImport}>
          <PlayerIcon name="import" size={17} /><span>导入音频</span>
        </button>
      </div>
      <p role="status" className="sr-only">{status}</p>
      <div className="main-view" ref={mainView}>
        <header className="page-header">
          <h1>{panels.find(item => item.id === panel)?.label}</h1>
          {panel === 'catalog' && <div className="search-scope" role="group" aria-label="搜索范围">
            <button type="button" aria-pressed={!showBilibili} onClick={() => selectScope(query.trim(), 'catalog')}>我的曲库</button>
            <button type="button" aria-pressed={showBilibili} onClick={() => selectScope(query.trim(), 'bilibili')}>B 站搜索</button>
          </div>}
        </header>
        {panel === 'catalog' && <>
          {!loading && !search.query && !showBilibili && <LibraryFeature groups={groups} history={library.history}
            current={currentKey} playing={playing} dockSize={dockSize}
            play={item => currentKey === entryKey(item) ? toggleDockPlayback() : playResult(item)}
            add={openTrackMenu} />}
          {!showBilibili && (videoError || videoBusy) && <p className={videoError ? 'error' : 'empty-list'}
            role={videoError ? 'alert' : 'status'}>{videoError || '正在导入 B 站曲目…'}</p>}
          {showingSearchCards ? <BilibiliSearch key={search.submission} query={search.query}
            automatic={scope === 'bilibili-fallback' && resultCount === 0}
            pending={videoPending} error={nativeSelectionError}
            currentKey={currentKey} playingKey={playingKey} onAdd={addDiscoveredVideo}
            onDrag={startEntryDrag} onPlay={playSelectedVideo} onMenu={openTrackMenu} /> : showBilibili ? <div className="empty-state">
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
                : resultCount > 0 ? <MusicResults groups={groups} selected={currentKey} playing={playingKey}
                    play={playResult} openMenu={openTrackMenu} onDrag={startEntryDrag} />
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
          <div className="playlist-portable">
            <button type="button" className="text-button" onClick={exportPlaylists}
              disabled={!library.playlists.length && !library.videos.length}>导出歌单</button>
            <button type="button" className="text-button" onClick={() => archiveField.current?.click()}>导入歌单</button>
            <input hidden ref={archiveField} type="file" accept=".json,application/json" aria-label="选择歌单备份" onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void restorePlaylists(file)
            }} />
            <small>迁移 B 站曲目和歌单，同名歌单合并。音频文件留在原浏览器。</small>
          </div>
          {library.playlists.length > 0 && <ul className="playlist-list" aria-label="本地歌单列表">
            {library.playlists.map(item => <li key={item.id}>
              <button type="button" className={'playlist-button' + (playlist?.id === item.id ? ' selected' : '')
                + (dropTarget === item.id ? ' drop-target' : '')}
                aria-current={playlist?.id === item.id ? 'true' : undefined}
                onDragEnter={event => dragOverTarget(event, item.id)} onDragOver={event => dragOverTarget(event, item.id)}
                onDragLeave={event => dragLeaveTarget(event, item.id)} onDrop={event => dropOnPlaylist(event, item.id)}
                onClick={() => setPlaylistId(item.id)}>
                {item.tracks.length ? <TrackArtwork id={item.tracks[0]} cover={videos.get(item.tracks[0])?.coverUrl} />
                  : <span className="playlist-badge"><PlayerIcon name="playlist" size={21} /></span>}
                <span><strong title={item.name}>{item.name}</strong>
                  <small>{dropTarget === item.id ? '松开即可加入' : item.tracks.length + ' 首曲目'}</small></span>
                <PlayerIcon name="chevron" size={15} />
              </button>
            </li>)}
          </ul>}
          {playlist ? <section className={'library-card playlist-detail' + (dropTarget === playlist.id ? ' drop-target' : '')}
            aria-label={'歌单 ' + playlist.name}
            onDragEnter={event => dragOverTarget(event, playlist.id)} onDragOver={event => dragOverTarget(event, playlist.id)}
            onDragLeave={event => dragLeaveTarget(event, playlist.id)} onDrop={event => dropOnPlaylist(event, playlist.id)}>
            <div className="card-heading">
              <h2 title={playlist.name}>{playlist.name}</h2>
              <span className="count">{playlist.tracks.length} 首</span>
            </div>
            {dropTarget === playlist.id && <p className="playlist-drop-hint" role="status">松开即可把 B 站曲目加入「{playlist.name}」</p>}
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
          <section className="library-card match-card" aria-labelledby="local-music-heading">
            <div>
              <h2 id="local-music-heading"><PlayerIcon name="headphones" size={19} />本机听歌</h2>
              <p>{matchedKeys.length ? '已匹配 ' + matchedKeys.length + ' 首，可连续播放、调进度和循环。'
                : '选择本机音频或视频，匹配后用底栏听歌。'}</p>
            </div>
            <div className="match-card-actions">
              {!!matchedKeys.length && <button type="button" className="primary"
                onClick={() => playListKeys(matchedKeys)}><PlayerIcon name="play" size={16} />播放已匹配</button>}
              <button type="button" className={matchedKeys.length ? 'secondary' : 'primary'} aria-haspopup="dialog"
                disabled={!deviceReady || fileBusy} onClick={() => setMatching(true)}>
                <PlayerIcon name="import" size={16} />匹配本机音源
              </button>
            </div>
          </section>
          <section className="library-card import-card" aria-labelledby="video-import-heading">
            <h2 id="video-import-heading">通过链接导入</h2>
            <VideoImportForm {...videoImportProps} inputId="video-input" label="B 站分享链接或 BV 号" button="导入曲库" />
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
        {playing && <span className="live-meter" aria-hidden="true"><i /><i /><i /><i /><i /></span>}
        <button type="button" className="icon-button inspector-close" aria-label="关闭播放面板" title="关闭"
          onClick={() => setInspectorOpen(false)}><PlayerIcon name="close" size={19} /></button>
      </div>
      <div className="inspector-tabs" role="group" aria-label="面板内容">
        {inspectorTabs.map(tab => <button type="button" key={tab.id} aria-pressed={inspector === tab.id}
          onClick={() => setInspector(tab.id)}>{tab.label}</button>)}
      </div>
      <div className="inspector-scroll" data-view={inspector}>
        <section className="now-panel" ref={nowPlayingSection} tabIndex={-1} hidden={inspector !== 'now'} aria-labelledby="now-playing-title">
          {!phoneDock && playerFrame ? playerFrame : currentBilibili?.coverUrl
            ? <img className="now-cover" src={currentBilibili.coverUrl} alt="" referrerPolicy="no-referrer" />
            : <RecordArt />}
          <div className="now-copy">
            <h2 id="now-playing-title" title={currentTitle}>{currentTitle ?? '未选择曲目'}</h2>
            <p>{currentTitle ? nowPlayingSource : '从曲库选择一首歌开始播放'}</p>
          </div>
          {usingOfficial && <div className="official-controls">
            <p className="source-help" role="status">{official.error ?? (phoneDock
              ? '暂未匹配本机音源。可以使用下方视频控件，或匹配文件后用音乐底栏听歌。'
              : computerSound && media ? '底栏已同步 · 声音从电脑输出' : media
              ? official.external ? '底栏已同步 · B 站后台播放' : '底栏已同步 · B 站官方播放器'
              : jumpOnly ? '仅视频播放。底栏可定位，自动切歌和循环需要联动。'
                : official.external ? '正在连接 B 站后台播放器…' : '正在等待官方播放器加载…')}</p>
            {phoneDock && <button type="button" className="text-button" onClick={restartTrack}>从头重新加载</button>}
            {phone?.speaker && <button type="button" className="text-button" onClick={() => setConnecting(true)}>
              {computerSound ? '切回本机播放' : '使用电脑播放和自动切歌'}</button>}
            {!official.external && !phone && <button type="button" className="text-button" aria-pressed={expanded}
              onClick={() => setExpandedVideo(expanded ? null : currentKey)}>
              {expanded ? '收起' : '展开'}官方播放器
            </button>}
            {(official.error || jumpOnly) && official.canConnect &&
              <button type="button" className="text-button" onClick={official.reconnect}>重新连接</button>}
            {official.external && !phone && <button type="button" className="text-button"
              onClick={official.useInline}>仅在网页视频内播放</button>}
          </div>}
          {currentEntry && <div className="now-actions">
            <button type="button" className="secondary" aria-haspopup="menu"
              onClick={event => openTrackMenu(currentEntry, event, true)}><PlayerIcon name="plus" size={15} /> 加入歌单</button>
            {currentBilibili && <button type="button" className="secondary"
              disabled={!deviceReady || fileBusy}
              onClick={() => current?.audioUrl ? openAudioAttachment(currentBilibili) : setMatching(true)}>
              {current?.audioUrl ? '更换本地音源' : '匹配本机音源'}</button>}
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
            <span><strong>{nextTitle && currentKey ? nextKey === currentKey ? '再次播放' : '下一首' : '播放队列'}</strong>
              <small>{nextTitle ?? (queue.length ? queue.length + ' 首曲目' : '暂无待播曲目')}</small></span>
            <PlayerIcon name="chevron" size={15} />
          </button>
        </section>
        <section className={'queue-panel' + (dropTarget === 'queue' ? ' drop-target' : '')} aria-labelledby="queue-heading"
          hidden={inspector !== 'queue'} onDragEnter={event => dragOverTarget(event, 'queue')}
          onDragOver={event => dragOverTarget(event, 'queue')} onDragLeave={event => dragLeaveTarget(event, 'queue')}
          onDrop={dropOnQueue}>
          <div className="card-heading"><h2 id="queue-heading">待播曲目</h2><span className="count">{queue.length} 首</span></div>
          {dropTarget === 'queue' && <p className="playlist-drop-hint" role="status">松开即可加入播放队列</p>}
          {queue.length ? <ul className="track-list">{queue.map((key, index) => libraryRow(key, {
            onRemove: () => removeFromQueue(key),
            onMove: direction => setLibrary(previous => ({ ...previous, queue: moveKey(previous.queue, key, direction) })),
            canMoveUp: index > 0, canMoveDown: index < queue.length - 1,
          }))}</ul> : <p className="empty-list">播放曲目，或通过曲目菜单添加到队列。</p>}
          {phoneDock ? <div className="queue-options">
            <span>手动切歌</span>
            <button type="button" className="secondary" aria-pressed={library.playbackMode === 'shuffle'}
              onClick={toggleShuffle}>
              <PlayerIcon name="shuffle" size={16} /> 随机顺序
            </button>
          </div>
            : <div className="queue-options">播放模式 <ModePicker mode={library.playbackMode} change={changeMode} /></div>}
        </section>
        {(lyricsSource || inspector === 'lyrics') && <TimedLyrics key={currentKey + ':' + usingOfficial}
          visible={inspector === 'lyrics'} ready={usingOfficial ? !!media || jumpOnly : duration > 0}
          source={lyricsSource} hint={lyricHint}
          title={currentTitle} localLines={current?.lyrics} position={usingOfficial ? media?.position : currentTime}
          duration={dockDuration} canSeek={canSeek || phoneDock} videoOnly={jumpOnly} seek={seekInDock} />}
      </div>
    </aside>


    <footer className="music-dock" aria-label="播放器">
      <audio ref={audio} preload="metadata"
        onLoadedMetadata={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onDurationChange={event => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
        onSeeked={event => {
          if (!replayAfterSeek.current || !activeTrack.current || event.currentTarget.seeking) return
          replayAfterSeek.current = false
          if (!event.currentTarget.ended) playTrack(activeTrack.current)
        }}
        onPlaying={event => {
          const track = activeTrack.current
          if (!track || event.currentTarget.paused) return
          setPlaybackStatus('正在播放')
          rememberPlayed(track.key)
        }}
        onWaiting={event => { if (activeTrack.current && !event.currentTarget.paused) setPlaybackStatus('正在缓冲') }}
        onPause={event => { if (activeTrack.current && event.currentTarget.paused && !event.currentTarget.ended) setPlaybackStatus('已暂停') }}
        onError={event => {
          if (!activeTrack.current) return
          setPlaybackStatus('播放失败')
          if (event.currentTarget.error?.code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
            && activeTrack.current.audioUrl?.startsWith('blob:')) {
            setPlaylistFeedback('当前浏览器无法播放这个本地文件。文件仍在曲库中，可尝试其他音频格式或浏览器。')
          }
        }}
        onEnded={event => {
          if (activeTrack.current?.key !== currentKey || !event.currentTarget.ended) return
          setPlaybackStatus('播放结束')
          finishTrack(activeTrack.current.key)
        }} />
      <div className="music-dock-track">
        <button type="button" className="dock-art-button" onClick={revealPlayer} aria-label="打开正在播放" title="正在播放">
          {currentBilibili?.coverUrl ? <img className="dock-cover" src={currentBilibili.coverUrl} alt="" referrerPolicy="no-referrer" /> : <RecordArt compact />}
        </button>
        {phoneDock ? <button type="button" className="current-track match-in-dock" aria-haspopup="dialog"
          disabled={!deviceReady || fileBusy} onClick={() => setMatching(true)}>
          <strong title={currentTitle}>{currentTitle}</strong>
          <small>匹配本机音源 ›</small>
        </button> : <div className="current-track">
          <strong title={currentTitle}>{currentTitle ?? '未选择曲目'}</strong>
          <small role="status">{currentTitle ? [dockStatus, nowPlayingSource].filter(Boolean).join(' · ')
            : '播放一首歌开始聆听'}</small>
        </div>}
      </div>
      {phoneDock ? <>
        <div className="music-dock-center">
          <div className="transport">{previousButton}{nextButton}</div>
        </div>
        {playerFrame}
      </> : <div className="music-dock-center">
        <div className="transport">
          <button type="button" className="icon-button shuffle-toggle" aria-label="随机循环" title="随机循环"
            aria-pressed={library.playbackMode === 'shuffle'} onClick={toggleShuffle}>
            <PlayerIcon name="shuffle" size={18} /></button>
          {previousButton}
          {usingOfficial && !media ? <button type="button" className="secondary show-official" onClick={toggleDockPlayback}
            disabled={!official.error && !jumpOnly}>
            <PlayerIcon name="video" size={16} />{official.error ? '重连' : !jumpOnly ? '加载中' : expanded ? '收起视频' : '播放控件'}
          </button> : <button type="button" className="primary music-transport-play" aria-label={dockPauses ? '暂停' : '播放'}
            title={dockPauses ? '暂停' : '播放'} disabled={!currentKey && !order.next}
            onClick={toggleDockPlayback}><PlayerIcon name={dockPauses ? 'pause' : 'play'} size={23} /></button>}
          {nextButton}
          <ModePicker mode={library.playbackMode} change={changeMode} />
        </div>
        {canSeek ? <PlaybackPosition key={currentKey + ':' + jumpOnly} position={dockPosition}
          duration={dockDuration} mode={jumpOnly ? 'jump' : usingOfficial ? 'official' : 'audio'} onSeek={seekInDock} />
          : usingOfficial && <p className="source-help">{official.error ? '未连接播放器' : jumpOnly ? '时长未知，请用视频进度条' : '正在加载进度…'}</p>}
      </div>}
      <div className="dock-tools">
        {phoneDock && <button type="button" className="icon-button phone-size" aria-label={largeDock ? '收起底栏画面' : '放大底栏画面'}
          aria-expanded={largeDock} onClick={toggleDockSize}>
          <PlayerIcon name={largeDock ? 'down' : 'up'} />
        </button>}
        {(!usingOfficial || media) && <div className="music-dock-volume">
          <button type="button" className="icon-button" title={dockMuted ? '取消静音' : '静音'}
            aria-label={dockMuted ? '取消静音' : '静音'} onClick={toggleDockMute} aria-pressed={dockMuted}>
            <PlayerIcon name={dockMuted ? 'mute' : 'volume'} size={19} />
          </button>
          <label htmlFor="playback-volume" className="sr-only">音量</label>
          <input type="range" id="playback-volume" min={0} max={1} step={0.01} value={dockMuted ? 0 : dockVolume}
            style={rangeProgress(dockMuted ? 0 : dockVolume)}
            onChange={event => changeDockVolume(Number(event.target.value))} />
        </div>}
        <button type="button" className="icon-button dock-lyrics" aria-label="打开歌词" title="歌词"
          aria-controls="playback-inspector" onClick={() => showInspector('lyrics')}><PlayerIcon name="lyrics" size={19} /></button>
        <button type="button" className="icon-button" aria-label="打开播放队列" title="播放队列"
          aria-controls="playback-inspector" onClick={() => showInspector('queue')}><PlayerIcon name="queue" size={19} /></button>
      </div>

    </footer>
    {connecting && <PhoneConnection phone={phone} computerSound={computerSound} archive={() => playlistArchive(library)}
      merge={mergeArchive} close={() => setConnecting(false)} changeSound={remote => {
        setComputerSound(remote)
        setConnecting(false)
        if (usingOfficial && remote) showInspector('now')
      }} />}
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
      onDelete={menuKey && (videos.has(menuKey) || device.has(menuKey)) ? () => {
        setPlaylistFeedback('')
        setTrackMenu(null)
        setDeletion({ key: menuKey, trigger: trackMenu.trigger })
      } : undefined}
      close={() => setTrackMenu(null)} />}
    {deletion && deleting && <DeleteImportDialog entry={deleting} entryKey={deletion.key}
      playlistCount={library.playlists.filter(item => item.tracks.includes(deletion.key)).length}
      current={deletion.key === currentKey} hasAudio={device.has(deletion.key)}
      builtIn={Array.from(catalogRecords.values()).some(record => record.videos.some(clip => videoKey(clip) === deletion.key))}
      ready={deviceReady && !fileBusy && !videoBusy}
      onDelete={() => deleteImport(deletion.key, deleting.title)}
      onCancel={() => {
        setDeletion(null)
        deletion.trigger?.focus({ preventScroll: true })
      }} />}
    {playlistEntry && <PlaylistPicker entryKey={entryKey(playlistEntry)} createNew={createWithTrack}
      title={playlistEntry.title} playlists={library.playlists} selectedPlaylistId={playlist?.id ?? null}
      onAdd={choice => addEntryToPlaylist(playlistEntry, choice)} onClose={() => setPlaylistEntry(null)} />}
    {matching && <LocalMatchDialog targets={matchTargets} catalog={catalogRecords} device={device} currentKey={currentKey}
      save={bindMatches} close={() => setMatching(false)} />}
    <dialog ref={localImport} className="playlist-picker" aria-labelledby="local-import-title"
      onCancel={event => { if (fileBusy) event.preventDefault() }}>
      <form onSubmit={importAudio}>
        <h2 id="local-import-title">导入本地音频</h2>
        <button type="button" className="match-choose" aria-haspopup="dialog" disabled={!deviceReady || fileBusy}
          onClick={() => { localImport.current?.close(); setMatching(true) }}>
          <PlayerIcon name="headphones" size={18} />批量匹配 B 站曲目
        </button>
        <p className="playlist-picker-hint">也可以单独导入一首。文件只保存在此浏览器。</p>
        <label htmlFor="audio-file">音频或视频文件</label>
        <input id="audio-file" name="audio-file" type="file" accept={mediaTypes} required />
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
        <p className="playlist-picker-hint">选择你有权使用的文件，视频只播放声音。文件仅保存在此浏览器。</p>
        <label htmlFor="attached-audio">音频或视频文件</label>
        <input id="attached-audio" name="audio-file" type="file" accept={mediaTypes} required />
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

createRoot(document.getElementById('root')!).render(<StrictMode>
  <PhoneGate>{phone => <App phone={phone} />}</PhoneGate>
</StrictMode>)
