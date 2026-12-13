import { parseLrc } from './library'
import type { BilibiliVideo, LyricLine, Track } from './library'

export type LyricQuery = { track: string; artist: string }
export type LyricMatch = LyricQuery & { id: number; album: string; seconds: number; lines: LyricLine[] }
export type LyricHint = LyricQuery & { reversible: boolean; variant: boolean }

const variant = /翻唱|合唱|现场|演唱会|翻弹|纯音乐|伴奏|串烧|片段|剪辑|混剪|变速|加速|减速|慢速|串曲|钢琴版|改编|合集|清唱|春晚|\b(live|cover|remix|instrumental|sped up|slowed)\b/i
const tidy = (s: string) => s.replace(/^[\s|丨:：－—-]+|[\s|丨:：－—-]+$/g, '').trim()
const normalize = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()

// A search result's artist field is the uploader. Only the curated catalog identifies the singer.
export function lyricsHint(video: BilibiliVideo, catalog: ReadonlyMap<string, Track>): LyricHint {
  const records = Array.from(catalog.values())
  const recording = records.find(r => !r.audioUrl && r.videos.some(v => v.bvid === video.bvid && v.page === video.page))
  // Bilibili titles often mix full-width punctuation (e.g. ｜) with ASCII delimiters.
  const title = (video.sourceTitle || video.title).normalize('NFKC')
  const differentVersion = variant.test(title + ' ' + (recording?.label ?? '')) || (title.match(/《/g)?.length ?? 0) > 1
  if (recording) return { track: recording.title, artist: recording.artist, variant: differentVersion, reversible: false }
  if (/^同曲异版/.test(title)) {
    return { track: /《([^》]+)》/.exec(title)?.[1] ?? '', artist: '', variant: true, reversible: false }
  }

  const clean = tidy(title.replace(/【[^】]*】|\[[^\]]*\]/g, ' ')
    .replace(/[（(](?:[^）)]*(?:音质|歌词|字幕|无损|原版|4k|mv|live|cover))[^）)]*[)）]/gi, ' ')
    .replace(/([\u3400-\u9fff》])MV\b.*$/i, '$1')
    .replace(/\s+(?:官方|高清|无损|超清|原版|歌词版|完整版|MV\b|4K\b|Hi-Res\b|KTV伴奏).*$/i, ''))
  const quoted = /《([^》]+)》/.exec(clean)
  if (quoted) {
    const left = tidy(clean.slice(0, quoted.index)).replace(/^.*(?:大声听|听一首|带你听)/, '')
    const right = tidy(clean.slice(quoted.index + quoted[0].length)).split(/[|丨：:，,“‘"！!]|(?:\s+[-—－]\s*)/)[0]
    return { track: tidy(quoted[1]), artist: tidy(left || right), variant: differentVersion, reversible: false }
  }
  const [first, second = ''] = clean.split(/\s*(?:[-—－|丨]+|·\s)\s*/, 2)
  const track = /^BV[0-9a-z]{10}\b/i.test(first) ? '' : tidy(first)
  const artist = tidy(second)
  // Some lyric records have swapped fields too. Prefer the singer known to the music catalog.
  const known = new Set(records.flatMap(r => r.artist.split(' / ').map(normalize)))
  if (artist && known.has(normalize(track)) && !known.has(normalize(artist))) {
    return { track: artist, artist: track, reversible: false, variant: differentVersion }
  }
  return { track, artist, reversible: !!artist && !known.has(normalize(artist)), variant: differentVersion }
}

function parseMatch(value: unknown): LyricMatch | undefined {
  if (!value || typeof value !== 'object') return
  const row = value as Record<string, unknown>
  if (typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || typeof row.trackName !== 'string'
    || typeof row.artistName !== 'string' || typeof row.duration !== 'number' || !Number.isFinite(row.duration)
    || row.duration <= 0 || row.instrumental === true || typeof row.syncedLyrics !== 'string'
    || row.syncedLyrics.length > 512 * 1024) return
  const lines = parseLrc(row.syncedLyrics)
  if (!lines.length || lines.length > 3000 || lines.some(l => !Number.isFinite(l.atSeconds))) return
  return { id: row.id, track: row.trackName, artist: row.artistName, seconds: row.duration,
    album: typeof row.albumName === 'string' ? row.albumName : '', lines }
}

let retryAfter = 0
async function request(endpoint: 'get' | 'search', params: URLSearchParams, signal: AbortSignal) {
  if (Date.now() < retryAfter) throw new Error('歌词服务繁忙，请稍后再试。')
  const response = await fetch('https://lrclib.net/api/' + endpoint + '?' + params, {
    signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
    headers: { 'Lrclib-Client': 'LocalMusicPlayer/1.0 (' + location.origin + '/)' }
  })
  if (response.status === 429 || response.status === 503) {
    const wait = Number(response.headers.get('Retry-After'))
    retryAfter = Date.now() + (wait > 0 ? wait : 90) * 1000
    throw new Error('歌词服务繁忙，请稍后再试。')
  }
  if (response.status === 404) return []
  if (!response.ok) throw new Error('暂时无法连接歌词服务。')
  const data: unknown = await response.json()
  const rows = Array.isArray(data) ? data : [data]
  return rows.map(parseMatch).filter((row): row is LyricMatch => !!row)
}

export function sameRecording(match: LyricMatch, query: LyricQuery, duration: number) {
  return normalize(match.track) === normalize(query.track) && normalize(match.artist) === normalize(query.artist)
    && Math.abs(match.seconds - duration) <= 2 && match.lines.length >= 3
    && match.lines[0].atSeconds < duration && match.lines[match.lines.length - 1].atSeconds <= duration + 2
}

function signature(query: LyricQuery) {
  const params = new URLSearchParams({ track_name: query.track.trim() })
  if (query.artist.trim()) params.set('artist_name', query.artist.trim())
  return params
}

export async function searchVersions(query: LyricQuery, duration: number, signal: AbortSignal) {
  const matches = await request('search', signature(query), signal)
  return matches.filter(m => duration <= 0 || m.lines[0].atSeconds < duration)
    .sort((a, b) => Math.abs(a.seconds - duration) - Math.abs(b.seconds - duration))
    .slice(0, 6)
}

export async function autoLookup(hint: LyricHint, duration: number, signal: AbortSignal) {
  const queries = [hint]
  if (hint.reversible && hint.track !== hint.artist) {
    queries.push({ ...hint, track: hint.artist, artist: hint.track })
  }
  const candidates: LyricMatch[] = []
  if (hint.artist && !hint.variant && duration > 0 && duration <= 3600) {
    for (const query of queries) {
      const params = signature(query)
      params.set('duration', String(duration))
      const [match] = await request('get', params, signal)
      if (!match) continue
      if (sameRecording(match, query, duration)) return { selected: match, candidates: [] }
      if (match.lines[0].atSeconds < duration) candidates.push(match)
    }
  }
  // Only a verified signature can bind itself. Search results always need a human choice.
  if (!candidates.length) candidates.push(...await searchVersions(hint, duration, signal))
  return { selected: undefined, candidates }
}
