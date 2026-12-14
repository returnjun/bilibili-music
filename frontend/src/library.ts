import { readPlaybackMode } from './playbackOrder'
import { newId } from './identifier'
import type { PlaybackMode } from './playbackOrder'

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
  coverUrl?: string
  sourceUrl: string
  embedUrl: string
}

export interface BilibiliSearchVideo {
  bvid: string
  page: number
  title: string
  author: string
  durationSeconds?: number | null
  coverUrl?: string | null
  playCount: number
  publishedAt: number
}

export interface BilibiliSearchPage {
  query: string
  page: number
  total: number
  hasMore: boolean
  videos: BilibiliSearchVideo[]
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
  playbackMode: PlaybackMode
}

const storageKey = 'bilibili-music-library-v2'
const emptyLibrary: Library = { queue: [], playlists: [], history: [], videos: [], playbackMode: 'order' }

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

function isBilibiliImage(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && /(?:^|\.)(?:hdslb|biliimg)\.com$/.test(url.hostname)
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
    coverUrl: isBilibiliImage(value.coverUrl) ? value.coverUrl : undefined,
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
    durationSeconds: video.durationSeconds ?? saved?.durationSeconds, coverUrl: video.coverUrl ?? saved?.coverUrl,
    sourceTitle, title: customTitle ?? sourceTitle ?? video.title }
}

export function trackFor(song: Song, recording: Recording): Track {
  return { ...recording, key: 'recording:' + song.id + ':' + recording.id, title: song.title }
}

export function videoKey(video: BilibiliVideo) {
  return 'video:' + video.bvid + ':P' + video.page
}

export function lyricStorageKey(key: string) {
  return 'music-lyrics-v1:' + key
}

export function removeImportedTrack(library: Library, key: string): Library {
  const videos = library.videos.filter(video => videoKey(video) !== key)
  if (videos.length === library.videos.length && !key.startsWith('local:')) return library

  const withoutTrack = (keys: string[]) => keys.filter(item => item !== key)
  return {
    ...library,
    videos,
    queue: withoutTrack(library.queue),
    history: withoutTrack(library.history),
    playlists: library.playlists.map(list => list.tracks.includes(key)
      ? { ...list, tracks: withoutTrack(list.tracks) } : list),
  }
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
    videos: [...videos.values()], playbackMode: readPlaybackMode(old.playbackMode, old.wrapQueue) }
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
      videos: storedVideos(value.videos), playbackMode: readPlaybackMode(value.playbackMode, value.wrapQueue) }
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

const archiveFormat = 'music-player-playlists-v1'

export function playlistArchive(library: Library) {
  // Standalone local files are scoped to their original IndexedDB. A bound
  // video travels as its official reference, without its local attachment.
  return JSON.stringify({
    format: archiveFormat,
    playlists: library.playlists.map(({ name, tracks }) => ({
      name, tracks: tracks.filter(key => !key.startsWith('local:')),
    })),
    videos: library.videos,
  })
}

export function importPlaylists(text: string, library: Library, recordings: Map<string, Track>): Library {
  const data: unknown = JSON.parse(text)
  if (!isRecord(data) || data.format !== archiveFormat || !Array.isArray(data.playlists)
    || !Array.isArray(data.videos)) throw new Error('无法识别歌单备份。')
  const videos = new Map(library.videos.map(video => [videoKey(video), video]))
  for (const clip of storedVideos(data.videos)) {
    const url = new URL(clip.sourceUrl)
    if (url.pathname.replace(/\/$/, '') !== '/video/' + clip.bvid || Number(url.searchParams.get('p') ?? 1) !== clip.page) continue
    if (!videos.has(videoKey(clip))) videos.set(videoKey(clip), clip)
  }
  const lists = new Map(library.playlists.map(list => [list.id, list]))
  const byName = new Map(library.playlists.map(list => [list.name, list.id]))
  for (const item of data.playlists) {
    if (!isRecord(item) || typeof item.name !== 'string' || !Array.isArray(item.tracks)) continue
    const name = item.name.trim().slice(0, 64)
    if (!name) continue
    const id = byName.get(name) ?? newId()
    const tracks = new Set(lists.get(id)?.tracks)
    for (const key of persistentKeys(item.tracks)) {
      if (videos.has(key) || (key.startsWith('recording:') && recordings.get(key)?.audioUrl)) tracks.add(key)
    }
    byName.set(name, id)
    lists.set(id, { id, name, tracks: [...tracks] })
  }
  return { ...library, playlists: [...lists.values()], videos: [...videos.values()] }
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

function searchVideo(value: unknown): BilibiliSearchVideo | undefined {
  if (!isRecord(value) || typeof value.bvid !== 'string' || !/^BV[0-9A-Za-z]{10}$/.test(value.bvid)) return
  const page = typeof value.page === 'number' && Number.isSafeInteger(value.page) && value.page >= 1 ? value.page : 1
  const title = videoTitle(value.title)
  if (!title) return
  const duration = typeof value.durationSeconds === 'number' && Number.isFinite(value.durationSeconds)
    && value.durationSeconds > 0 ? value.durationSeconds : undefined
  return {
    bvid: value.bvid,
    page,
    title,
    author: videoTitle(value.author) ?? 'B 站',
    durationSeconds: duration,
    coverUrl: isBilibiliImage(value.coverUrl) ? value.coverUrl : undefined,
    playCount: typeof value.playCount === 'number' && Number.isFinite(value.playCount) ? value.playCount : 0,
    publishedAt: typeof value.publishedAt === 'number' && Number.isFinite(value.publishedAt) ? value.publishedAt : 0,
  }
}

export async function searchBilibili(query: string, page: number, signal?: AbortSignal): Promise<BilibiliSearchPage> {
  const response = await fetch('/api/bilibili/search?' + new URLSearchParams({ q: query, page: String(page) }),
    { signal, headers: { Accept: 'application/json' } })
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = isRecord(data) && typeof data.detail === 'string' ? data.detail : 'B 站搜索暂时不可用。'
    throw new Error(detail)
  }
  if (!isRecord(data) || !Array.isArray(data.videos)) throw new Error('B 站返回了无法识别的结果。')
  return {
    query: typeof data.query === 'string' ? data.query : query,
    page: typeof data.page === 'number' && Number.isSafeInteger(data.page) && data.page >= 1 ? data.page : page,
    total: typeof data.total === 'number' && Number.isFinite(data.total) ? data.total : 0,
    hasMore: data.hasMore === true,
    videos: data.videos.flatMap(value => searchVideo(value) ?? []),
  }
}

function canonicalVideoUrl(bvid: string, page: number) {
  return 'https://www.bilibili.com/video/' + bvid + '/' + (page > 1 ? '?p=' + page : '')
}

export function searchClip(video: BilibiliSearchVideo): BilibiliVideo {
  return {
    bvid: video.bvid,
    page: video.page,
    title: video.title,
    sourceTitle: video.title,
    artist: video.author,
    label: 'B 站',
    durationSeconds: video.durationSeconds,
    coverUrl: video.coverUrl ?? undefined,
    sourceUrl: canonicalVideoUrl(video.bvid, video.page),
    embedUrl: 'https://player.bilibili.com/player.html?bvid=' + video.bvid + '&p=' + video.page
      + '&t=0&autoplay=0&danmaku=0',
  }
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
