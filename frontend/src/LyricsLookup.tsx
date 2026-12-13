import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { parseLrc } from './library'
import type { LyricLine } from './library'

type Match = { id: number; track: string; artist: string; album: string; seconds: number; lines: LyricLine[] }
let retryTime = 0

function suggest(title: string) {
  const clean = title.replace(/【[^】]*】|\[[^\]]*\]/g, ' ').trim()
  const work = /《([^》]+)》/.exec(clean)
  const tidy = (s: string) => s.replace(/^[\s|丨:：－—-]+|[\s|丨:：－—-]+$/g, '')
  if (work) return [work[1], tidy(clean.slice(0, work.index)) || tidy(clean.slice(work.index + work[0].length))]
  const [name, artist = ''] = clean.split(/\s*[-—－]\s*/, 2)
  return [name, artist]
}

export function LyricsLookup({ title, duration, select, disabled }: {
  title: string; duration: number; select: (match: Match) => void; disabled: boolean
}) {
  const [[track, artist], setQuery] = useState(() => suggest(title))
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [match, setMatch] = useState<Match>()
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const durationSec = Math.round(duration)
  function change(track: string, artist: string) {
    setMatch(undefined)
    setMessage('')
    setQuery([track, artist])
  }
  async function lookup(event: FormEvent) {
    event.preventDefault()
    if (!track.trim() || !artist.trim() || busy || disabled) return
    if (Date.now() < retryTime) {
      setMessage('请稍后重试，约需等待 ' + Math.ceil((retryTime - Date.now()) / 1000) + ' 秒。')
      return
    }
    const abort = new AbortController()
    request.current = abort
    const deadline = setTimeout(() => abort.abort('timeout'), 15000)
    setBusy(true)
    setMessage('')
    setMatch(undefined)
    try {
      const params = new URLSearchParams({ track_name: track.trim(), artist_name: artist.trim() })
      if (durationSec > 0 && durationSec <= 3600) params.set('duration', String(durationSec))
      retryTime = Date.now() + 500
      const response = await fetch('https://lrclib.net/api/get?' + params, {
        signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        headers: { 'Lrclib-Client': 'LocalMusicPlayer/1.0 (' + location.origin + '/)' }
      })
      if (response.status === 429 || response.status === 503) {
        const wait = Number(response.headers.get('Retry-After'))
        retryTime = Date.now() + (wait > 0 ? wait : 90) * 1000 + 500
        setMessage('歌词服务繁忙，请稍后再试。')
        return
      }
      if (response.status === 404) {
        setMessage('未找到接近此时长的版本。请核对歌名和歌手，或导入 LRC。')
        return
      }
      if (!response.ok) throw Error()
      const data = await response.json()
      if (!data || typeof data.trackName !== 'string' || typeof data.artistName !== 'string' ||
        !Number.isFinite(data.duration) || !Number.isSafeInteger(data.id)) throw Error()
      const lines = typeof data.syncedLyrics === 'string' && data.syncedLyrics.length <= 512 * 1024
        ? parseLrc(data.syncedLyrics) : []
      if (!lines.length || lines.length > 3000 || lines.some(l => !Number.isFinite(l.atSeconds))) {
        setMessage('此版本没有可用的同步歌词，可改用 LRC 文件。')
        return
      }
      setMatch({
        id: data.id, track: data.trackName, artist: data.artistName, seconds: data.duration,
        album: typeof data.albumName === 'string' ? data.albumName : '', lines
      })
    } catch {
      setMessage('暂时无法连接歌词服务。请重试或导入 LRC。')
    } finally {
      clearTimeout(deadline)
      setBusy(false)
    }
  }
  return <form className="online-lyrics" onSubmit={lookup} aria-label="在线匹配歌词">
    <strong>在线匹配歌词</strong>
    <fieldset disabled={busy || disabled}>
      <input aria-label="歌名" required value={track} placeholder="歌名" maxLength={120}
        onChange={e => change(e.target.value, artist)} />
      <button type="button" className="text-button" aria-label="对调歌名和歌手" onClick={() => change(artist, track)}>⇄</button>
      <input aria-label="歌手" required value={artist} placeholder="歌手" maxLength={120}
        onChange={e => change(track, e.target.value)} />
    </fieldset>
    {match ? <div className="lyric-match">
      <strong>{match.track} · {match.artist}</strong>
      <p className="sheet-note">{match.album && '《' + match.album + '》 · '}{match.lines.length} 行同步歌词</p>
      <p className="sheet-note">歌曲 {match.seconds} 秒{durationSec > 0 && ' · 视频 ' + durationSec + ' 秒'}</p>
      <button type="button" className="primary" disabled={disabled} onClick={() => select(match)}>使用此版歌词</button>
    </div> : <>
      <button type="submit" className="primary" disabled={busy || disabled || !track.trim() || !artist.trim()}>
        {busy ? '正在查找…' : '查找歌词'}
      </button>
      <p className="sheet-note">点击查找后，仅向 LRCLIB 提交歌名、歌手和时长。</p>
    </>}
    {message && <p className="sheet-note" role="status">{message}</p>}
  </form>
}
