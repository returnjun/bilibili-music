export interface LyricLine {
  atSeconds: number
  text: string
}

export interface BilibiliVideo {
  bvid: string
  page: number
  title: string
  sourceTitle?: string
  artist?: string
  label?: string
  durationSeconds?: number | null
  sourceUrl: string
  embedUrl: string
}

export interface Recording {
  id: string
  artist: string
  label: string
  durationSeconds?: number | null
  audioUrl?: string | null
  lyrics: LyricLine[]
  videos: BilibiliVideo[]
}

export interface Song {
  id: string
  title: string
  aliases: string[]
  recordings: Recording[]
}

export interface Track extends Recording {
  key: string
  title: string
}

export type MusicEntry = Track | BilibiliVideo

export interface Playlist {
  id: string
  name: string
  tracks: string[]
}

export interface Library {
  queue: string[]
  playlists: Playlist[]
  history: string[]
  videos: BilibiliVideo[]
  wrapQueue: boolean
}

const storageKey = 'bilibili-music-library-v2'
const emptyLibrary: Library = { queue: [], playlists: [], history: [], videos: [], wrapQueue: false }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isBilibiliUrl(value: unknown, hostname: string, path: string): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.origin === 'https://' + hostname
      && !url.username
      && !url.password
      && (path.endsWith('/') ? url.pathname.startsWith(path) : url.pathname === path)
  } catch {
    return false
  }
}

function asVideo(value: unknown): BilibiliVideo | null {
  if (!isRecord(value) || typeof value.bvid !== 'string' || !/^BV[0-9A-Za-z]{10}$/.test(value.bvid)
    || typeof value.page !== 'number' || !Number.isSafeInteger(value.page) || value.page < 1
    || !isBilibiliUrl(value.sourceUrl, 'www.bilibili.com', '/video/')
    || !isBilibiliUrl(value.embedUrl, 'player.bilibili.com', '/player.html')) return null

  const sourceTitle = videoTitle(value.sourceTitle)
  return {
    bvid: value.bvid,
    page: value.page,
    title: videoTitle(value.title) ?? sourceTitle ?? value.bvid + ' · P' + value.page,
    sourceTitle,
    artist: videoTitle(value.artist),
    label: videoTitle(value.label),
    durationSeconds: typeof value.durationSeconds === 'number' && Number.isFinite(value.durationSeconds) && value.durationSeconds > 0
      ? value.durationSeconds : undefined,
    sourceUrl: value.sourceUrl,
    embedUrl: value.embedUrl,
  }
}

function videoTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  return value.replace(/\s+/g, ' ').trim().slice(0, 300) || undefined
}

export function nameSelectedVideo(video: BilibiliVideo, saved?: BilibiliVideo, selectedTitle?: string): BilibiliVideo {
  const sourceTitle = videoTitle(selectedTitle) ?? video.sourceTitle ?? saved?.sourceTitle
  const savedTitle = saved?.title
  const customTitle = savedTitle && savedTitle !== saved?.sourceTitle
    && savedTitle !== video.bvid && savedTitle !== `${video.bvid} · P${video.page}` ? savedTitle : undefined
  return { ...video, artist: video.artist ?? saved?.artist, label: video.label ?? saved?.label,
    durationSeconds: video.durationSeconds ?? saved?.durationSeconds, sourceTitle, title: customTitle ?? sourceTitle ?? video.title }
}

export function trackFor(song: Song, recording: Recording): Track {
  return { ...recording, key: 'recording:' + song.id + ':' + recording.id, title: song.title }
}

export function videoKey(video: BilibiliVideo) {
  return 'video:' + video.bvid + ':P' + video.page
}

function persistentKeys(value: unknown) {
  if (!Array.isArray(value)) return []
  return [...new Set(value.filter((key): key is string => typeof key === 'string'
    && (key.startsWith('recording:') || key.startsWith('video:') || key.startsWith('local:'))))]
}

function storedVideos(value: unknown) {
  return Array.isArray(value) ? value.map(asVideo).filter(video => video !== null) : []
}

function readLegacyLibrary(): Library {
  const old: unknown = JSON.parse(localStorage.getItem('bilibili-music-library-v1') ?? 'null')
  if (!isRecord(old)) return emptyLibrary
  const videos = new Map<string, BilibiliVideo>()
  function saveVideos(tracks: unknown) {
    return storedVideos(tracks).map(video => {
      const key = videoKey(video)
      videos.set(key, video)
      return key
    })
  }

  const queue = saveVideos(old.queue)
  const history = saveVideos(old.history)
  const playlists = Array.isArray(old.playlists) ? old.playlists.flatMap(list => {
    if (!isRecord(list) || typeof list.id !== 'string' || typeof list.name !== 'string') return []
    return [{ id: list.id, name: list.name, tracks: saveVideos(list.tracks) }]
  }) : []
  return { queue: [...new Set(queue)], playlists, history: [...new Set(history)],
    videos: [...videos.values()], wrapQueue: old.wrapQueue === true }
}

export function readLibrary(): Library {
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw === null) return readLegacyLibrary()
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value)) return emptyLibrary
    const playlists = Array.isArray(value.playlists) ? value.playlists.flatMap(list => {
      if (!isRecord(list) || typeof list.id !== 'string' || typeof list.name !== 'string') return []
      return [{ id: list.id, name: list.name, tracks: persistentKeys(list.tracks) }]
    }) : []
    return { queue: persistentKeys(value.queue), playlists, history: persistentKeys(value.history),
      videos: storedVideos(value.videos), wrapQueue: value.wrapQueue === true }
  } catch {
    return emptyLibrary
  }
}

export function saveLibrary(library: Library) {
  try {
    const saved = {
      ...library,
      queue: persistentKeys(library.queue),
      history: persistentKeys(library.history),
      playlists: library.playlists.map(playlist => ({ ...playlist, tracks: persistentKeys(playlist.tracks) })),
    }
    localStorage.setItem(storageKey, JSON.stringify(saved))
    return true
  } catch {
    return false
  }
}

export async function searchSongs(query: string, signal?: AbortSignal): Promise<Song[]> {
  const path = '/api/songs' + (query ? '?' + new URLSearchParams({ q: query }) : '')
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error('曲库暂时无法访问，请重试。')
  const data: unknown = await response.json()
  if (!Array.isArray(data)) throw new Error('曲库返回了无法识别的结果。')
  return data
}

export async function resolveVideo(input: string, lookupTitle = false): Promise<BilibiliVideo> {
  const response = await fetch('/api/tracks/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, application/problem+json' },
    body: JSON.stringify(lookupTitle ? { input, lookupTitle } : { input }),
  })
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status < 500 && isRecord(data) && typeof data.detail === 'string') throw new Error(data.detail)
    throw new Error('暂时无法解析 B 站视频。')
  }
  const video = asVideo(data)
  if (!video) throw new Error('无法使用返回的视频地址。')
  return nameSelectedVideo(video, undefined,
    isRecord(data) && data.metadataStatus === 'AVAILABLE' ? videoTitle(data.title) : undefined)
}

export function parseLrc(text: string): LyricLine[] {
  const offsetLine = text.match(/^\s*\[offset:([+-]?\d+)\]/im)
  const offsetSeconds = offsetLine === null ? 0 : Number(offsetLine[1]) / 1_000
  const lines = text.split(/\r?\n/).flatMap(line => {
    const timestamps = /^\s*((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\])+)(.*)$/.exec(line)
    if (!timestamps || !timestamps[2].trim()) return []
    return Array.from(timestamps[1].matchAll(/\[(\d+):(\d{2})(?:[.:](\d+))?\]/g), match => ({
      atSeconds: Math.max(0, Number(match[1]) * 60 + Number(match[2])
        + (match[3] ? Number('0.' + match[3]) : 0) - offsetSeconds),
      text: timestamps[2].trim(),
    }))
  })
  return lines.sort((a, b) => a.atSeconds - b.atSeconds)
}
