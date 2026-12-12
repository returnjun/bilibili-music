export interface Track {
  bvid: string
  page: number
  startSeconds: number
  sourceUrl: string
  embedUrl: string
  title?: string
  uploader?: string
  coverUrl?: string
  durationSeconds?: number
  metadataStatus: string
}

export interface Playlist {
  id: string
  name: string
  tracks: Track[]
}

export interface Library {
  queue: Track[]
  playlists: Playlist[]
  history: Track[]
  wrapQueue: boolean
}

const storageKey = 'bilibili-music-library-v1'
const emptyLibrary: Library = { queue: [], playlists: [], history: [], wrapQueue: false }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isBilibiliUrl(value: unknown, hostname: string, path: string) {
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

function isTrack(value: unknown): value is Track {
  return isRecord(value)
    && typeof value.bvid === 'string'
    && /^BV[0-9A-Za-z]{10}$/.test(value.bvid)
    && typeof value.page === 'number'
    && Number.isSafeInteger(value.page)
    && value.page > 0
    && typeof value.startSeconds === 'number'
    && Number.isSafeInteger(value.startSeconds)
    && value.startSeconds >= 0
    && typeof value.metadataStatus === 'string'
    && isBilibiliUrl(value.sourceUrl, 'www.bilibili.com', '/video/')
    && isBilibiliUrl(value.embedUrl, 'player.bilibili.com', '/player.html')
    && (value.title == null || typeof value.title === 'string')
    && (value.uploader == null || typeof value.uploader === 'string')
    && (value.coverUrl == null || typeof value.coverUrl === 'string')
    && (value.durationSeconds == null || (typeof value.durationSeconds === 'number'
      && Number.isSafeInteger(value.durationSeconds) && value.durationSeconds >= 0))
}

function isPlaylist(value: unknown): value is Playlist {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && Array.isArray(value.tracks)
    && value.tracks.every(isTrack)
}

export function readLibrary(): Library {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (!isRecord(value)) return emptyLibrary
    return {
      queue: Array.isArray(value.queue) ? value.queue.filter(isTrack) : [],
      playlists: Array.isArray(value.playlists) ? value.playlists.filter(isPlaylist) : [],
      history: Array.isArray(value.history) ? value.history.filter(isTrack) : [],
      wrapQueue: value.wrapQueue === true,
    }
  } catch {
    return emptyLibrary
  }
}

export function saveLibrary(library: Library) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(library))
    return true
  } catch {
    return false
  }
}

export function trackKey(track: Track) {
  return track.bvid + ':P' + track.page
}

export function addTrack(tracks: Track[], track: Track) {
  const key = trackKey(track)
  return tracks.some(item => trackKey(item) === key)
    ? tracks.map(item => trackKey(item) === key ? track : item)
    : [...tracks, track]
}

export async function resolveTrack(input: string): Promise<Track> {
  const response = await fetch('/api/tracks/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, application/problem+json' },
    body: JSON.stringify({ input }),
  })
  const data: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status >= 500) throw new Error('解析服务暂时不可用，请稍后重试。')
    if (isRecord(data) && typeof data.detail === 'string') throw new Error(data.detail)
    throw new Error('请检查 BV 号或 B 站视频链接。')
  }
  if (!isTrack(data)) throw new Error('服务返回的播放链接无法使用。')
  return data
}
