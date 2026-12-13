import { useLayoutEffect, useState } from 'react'
import { autoLookup, searchVersions } from './lyricsProvider'
import type { LyricHint, LyricMatch, LyricQuery } from './lyricsProvider'

type Props = {
  hint: LyricHint
  duration: number
  auto: boolean
  ready: boolean
  disabled: boolean
  select: (match: LyricMatch, automatic: boolean) => void
}

export function LyricsLookup({ hint, duration, auto, ready, disabled, select }: Props) {
  const [draft, setDraft] = useState<LyricQuery>()
  const [submitted, setSubmitted] = useState<LyricQuery>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [matches, setMatches] = useState<LyricMatch[]>([])
  const { track, artist } = draft ?? hint
  const { track: title, artist: singer, reversible, variant } = hint
  const seconds = Math.round(duration)
  const canGuess = !!hint.track && hint.track.length <= 60 && hint.artist.length <= 40
  const automatic = auto && !draft && canGuess

  function change(track: string, artist: string) {
    setSubmitted(undefined)
    setDraft({ track, artist })
    setMatches([])
    setMessage('')
  }

  // A new song, manual edit or file import cancels both the debounce and any pending HTTP request.
  useLayoutEffect(() => {
    if (disabled || (!submitted && !(automatic && ready))) {
      setBusy(false)
      return
    }
    const controller = new AbortController()
    const signal = controller.signal
    setBusy(true)
    setMessage('')
    setMatches([])
    const start = window.setTimeout(async () => {
      const deadline = window.setTimeout(() => controller.abort('timeout'), 15000)
      try {
        const result = submitted
          ? { selected: undefined, candidates: await searchVersions(submitted, seconds, signal) }
          : await autoLookup({ track: title, artist: singer, reversible, variant }, seconds, signal)
        if (signal.aborted) return
        if (result.selected) {
          select(result.selected, true)
          return
        }
        setMatches(result.candidates)
        setMessage(!result.candidates.length ? '没有找到可用的同步歌词。可以修改歌名、歌手或导入 LRC。'
          : submitted ? '请选择与当前播放相符的版本。'
            : !singer ? '歌手无法确认，请选择歌词。'
              : variant ? '这可能是特殊版本，请选择歌词。' : '时长或版本无法确认，请手动选择。')
      } catch (error) {
        if (!signal.aborted) setMessage(error instanceof Error && error.message.startsWith('歌词服务')
          ? error.message : '暂时无法连接歌词服务，请重试或导入 LRC。')
      } finally {
        window.clearTimeout(deadline)
        if (signal.reason === 'timeout') setMessage('查找超时，请重试或导入 LRC。')
        if (!signal.aborted || signal.reason === 'timeout') setBusy(false)
      }
    }, submitted ? 0 : 350)
    return () => {
      window.clearTimeout(start)
      controller.abort()
    }
  }, [title, singer, reversible, variant, seconds, automatic, submitted, disabled, ready, select])

  if (automatic && (busy || !ready)) return <div className="online-lyrics lyric-progress">
    <strong role="status">{ready ? '正在自动匹配歌词…' : '等待播放器连接…'}</strong>
    <button type="button" className="text-button" onClick={() => change(track, artist)}>手动选择</button>
  </div>

  return <form className="online-lyrics" aria-label="在线匹配歌词" onSubmit={event => {
    event.preventDefault()
    if (busy || disabled || !track.trim()) return
    const query = { track: track.trim(), artist: artist.trim() }
    setDraft(query)
    setSubmitted(query)
  }}>
    <strong>选择同步歌词</strong>
    <fieldset disabled={disabled}>
      <input aria-label="歌名" required value={track} placeholder="歌名" maxLength={120}
        onChange={e => change(e.target.value, artist)} />
      <button type="button" className="text-button" aria-label="对调歌名和歌手" onClick={() => change(artist, track)}>⇄</button>
      <input aria-label="歌手" value={artist} placeholder="歌手（可选）" maxLength={120}
        onChange={e => change(track, e.target.value)} />
    </fieldset>
    <button type="submit" className="primary" disabled={busy || disabled || !track.trim()}>
      {busy ? '正在查找…' : '查找歌词'}
    </button>
    {message && <p className="sheet-note" role="status">{message}</p>}
    {seconds > 0 && matches.length > 0 && matches.every(m => Math.abs(m.seconds - seconds) > 10) &&
      <p className="sheet-note">所有候选与视频时长相差超过 10 秒，歌词可能对不上。</p>}
    {matches.map(item => <button type="button" className="lyric-match" key={item.id}
      disabled={disabled} onClick={() => select(item, false)}>
      <strong>{item.track} · {item.artist}</strong>
      <span>{item.album && '《' + item.album + '》 · '}{item.lines.length} 行</span>
      <span>{Math.round(item.seconds)} 秒{seconds > 0 && ' · 视频 ' + seconds + ' 秒'}</span>
      <b>使用此版歌词</b>
    </button>)}
    <p className="sheet-note">LRCLIB 按歌名、歌手和时长查询。手动查找时可只填歌名。</p>
  </form>
}
