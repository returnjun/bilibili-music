import { useLayoutEffect, useRef, useState } from 'react'
import { parseLrc } from './library'
import type { LyricLine } from './library'
import { LyricsLookup } from './LyricsLookup'
import './timed-lyrics.css'

type Sheet = { lines: LyricLine[]; delay: number; lrclibId?: number }
type Props = {
  source?: string
  title?: string
  localLines?: LyricLine[]
  position?: number
  duration: number
  canSeek: boolean
  videoOnly: boolean
  seek: (seconds: number) => void
}

function readSheet(key?: string): Sheet | undefined {
  if (!key) return
  const raw = localStorage.getItem(key)
  if (!raw) return
  const data = JSON.parse(raw)
  if (data && Number.isInteger(data.delay) && Math.abs(data.delay) <= 60000 &&
    Array.isArray(data.lines) && data.lines.every((l: LyricLine) =>
      Number.isFinite(l?.atSeconds) && l.atSeconds >= 0 && typeof l.text === 'string')) return data
  throw Error('无法读取已绑定的歌词，请重新导入。')
}

function stamp(ms: number) {
  const tenths = Math.max(0, Math.round(ms / 100))
  return Math.floor(tenths / 600) + ':' + ((tenths % 600) / 10).toFixed(1).padStart(4, '0')
}

export function TimedLyrics({ source, title, localLines, position, duration, canSeek, videoOnly, seek }: Props) {
  const storage = source && 'music-lyrics-v1:' + source
  const [saved, setSaved] = useState<{ sheet?: Sheet; message?: string }>(() => {
    try { return { sheet: readSheet(storage) } }
    catch { return { message: '歌词读取失败，请检查浏览器存储。' } }
  })
  const [reading, setReading] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const sheet = saved.sheet
  const delay = sheet?.delay ?? 0
  const lines = sheet?.lines ?? localLines ?? []
  const now = position === undefined ? undefined : Math.round(position * 1000)
  const at = (line: LyricLine) => Math.round(line.atSeconds * 1000) + delay
  const active = now === undefined ? -1 : lines.reduce((n, l, i) => at(l) <= now ? i : n, -1)

  useLayoutEffect(() => {
    const panel = list.current
    if (!panel) return
    const row = panel.children.item(active)
    if (row instanceof HTMLElement) {
      panel.scrollTop = Math.max(0, row.offsetTop + (row.offsetHeight - panel.clientHeight) / 2)
    } else panel.scrollTop = 0
  }, [active, lines])

  function save(next?: Sheet) {
    if (!storage) return
    try {
      if (next) localStorage.setItem(storage, JSON.stringify(next))
      else localStorage.removeItem(storage)
      setSaved({ sheet: next })
      setConfirm(false)
    } catch {
      setSaved(prev => ({ ...prev, message: '无法写入浏览器存储，原歌词已保留。' }))
    }
  }

  async function importFile(file: File) {
    setReading(true)
    try {
      if (file.size > 512 * 1024) throw Error('请选择小于 512 KB 的 LRC 文件。')
      const text = await file.text()
      if (!picker.current) return
      if (text.includes('\uFFFD') || text.includes('\0')) throw Error('请使用 UTF-8 格式的 LRC 文件。')
      const lines = parseLrc(text)
      if (!lines.length || lines.length > 3000 || lines.some(l => !Number.isFinite(l.atSeconds))) {
        throw Error('请检查 LRC 时间戳，最多支持 3000 行。')
      }
      if (duration > 0 && lines[0].atSeconds >= duration) throw Error('歌词起点超出了当前歌曲时长。')
      save({ lines, delay: 0 })
    } catch (err) {
      setSaved(prev => ({ ...prev, message: err instanceof Error ? err.message : '无法读取歌词文件。' }))
    } finally { setReading(false) }
  }

  return <section className="sheet" aria-label="当前曲目歌词">
    {title && <h3 title={title}>{title}</h3>}
    {title && storage && !sheet && <LyricsLookup title={title} duration={duration} disabled={reading}
      select={item => save({ lines: item.lines, delay: 0, lrclibId: item.id })} />}
    {storage && <div className="sheet-actions">
      <input hidden ref={picker} type="file" accept=".lrc" aria-label="选择 LRC 文件"
        onChange={e => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) void importFile(file)
        }} />
      {!confirm ? <>
        <button type="button" className="secondary" disabled={reading} onClick={() => picker.current?.click()}>
          {reading ? '正在读取' : sheet ? '更换歌词' : '导入 LRC'}
        </button>
        {sheet && <button type="button" className="text-button" disabled={reading} onClick={() => setConfirm(true)}>解除绑定</button>}
      </> : <>
        <button type="button" className="danger-link" onClick={() => save()}>确认移除歌词</button>
        <button type="button" className="secondary" onClick={() => setConfirm(false)}>取消</button>
      </>}
    </div>}
    {saved.message && <p role="alert" className="error">{saved.message}</p>}
    {sheet && <div className="sheet-adjust" aria-label="歌词校准">
      <div><strong>歌词校准</strong><button className="text-button" type="button" disabled={!delay || reading}
        onClick={() => save({ ...sheet, delay: 0 })}>重置</button></div>
      <div>
        <button type="button" className="secondary" disabled={reading || delay <= -60000}
          onClick={() => save({ ...sheet, delay: delay - 500 })}>提前 0.5 秒</button>
        <output aria-label="歌词偏移">{delay > 0 ? '+' : ''}{(delay / 1000).toFixed(1)} 秒</output>
        <button type="button" className="secondary" disabled={reading || delay >= 60000}
          onClick={() => save({ ...sheet, delay: delay + 500 })}>延后 0.5 秒</button>
      </div>
    </div>}
    {!lines.length ? <p className="sheet-note">{!title ? '选一首歌查看歌词' : storage
      ? '导入带时间戳的歌词，仅绑定当前视频和分 P。歌词保存在此浏览器中。'
      : '这个录音版本暂无歌词。'}</p> : <>
      <p className="sheet-note">{sheet?.lrclibId ? 'LRCLIB · ' : ''}{videoOnly ? '视频内播放仅支持按行定位，重新联动后可实时滚动。'
        : position === undefined ? '等待播放器连接…' : canSeek ? '点击歌词跳转到这一句' : '当前无法跳转'}</p>
      <ol className="lyrics" aria-label="同步歌词" ref={list}>
        {lines.map((line, index) => {
          const target = Math.max(0, at(line)) / 1000
          return <li key={index} aria-current={index === active ? 'true' : undefined}>
            <button type="button" onClick={() => seek(target)} disabled={!canSeek || target >= duration}>
              <time>{stamp(at(line))}</time><span>{line.text}</span>
            </button>
          </li>
        })}
      </ol>
    </>}
  </section>
}
