import { useEffect, useRef, useState } from 'react'
import type { DragEvent, MouseEvent } from 'react'
import { bilibiliLinkInText } from './bilibiliDrop'
import type { BilibiliSelection } from './bilibiliDrop'
import { searchBilibili, searchClip, videoKey } from './library'
import type { BilibiliSearchPage, BilibiliSearchVideo, BilibiliVideo } from './library'
import { PlayerIcon } from './PlayerIcon'
import './bilibili-discovery.css'

const cacheTtl = 5 * 60 * 1000
const pageCache = new Map<string, BilibiliSearchPage & { at: number }>()

function rememberPage(query: string, result: BilibiliSearchPage) {
  const now = Date.now()
  for (const [key, page] of pageCache) {
    if (now - page.at >= cacheTtl || key === query) pageCache.delete(key)
  }
  if (pageCache.size >= 12) pageCache.delete(pageCache.keys().next().value!)
  pageCache.set(query, { ...result, at: now })
}

function formatDuration(seconds?: number | null) {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '—:—'
  const whole = Math.floor(seconds)
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0')
}

function formatCount(count: number) {
  if (!Number.isFinite(count) || count <= 0) return '0'
  if (count >= 100_000_000) return (count / 100_000_000).toFixed(1).replace(/\.0$/, '') + ' 亿'
  if (count >= 10_000) return (count / 10_000).toFixed(1).replace(/\.0$/, '') + ' 万'
  return String(Math.floor(count))
}

function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : 'B 站搜索暂时不可用，请稍后重试。'
}

function uniqueVideos(videos: BilibiliSearchVideo[]) {
  const seen = new Set<string>()
  return videos.filter(video => {
    const key = video.bvid + ':' + video.page
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function BilibiliSearch({ query, automatic, pending, error, currentKey, playingKey, onDrag, onAdd, onPlay, onMenu }: {
  query: string
  automatic: boolean
  pending: number
  error: string
  currentKey: string | null
  playingKey: string | null
  onDrag: (event: DragEvent<HTMLElement>, clip: BilibiliVideo) => void
  onAdd: (selection: BilibiliSelection) => void
  onPlay: (clip: BilibiliVideo) => void
  onMenu: (clip: BilibiliVideo, event: MouseEvent<HTMLElement>) => void
}) {
  const [videos, setVideos] = useState<BilibiliSearchVideo[]>([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [failure, setFailure] = useState('')
  const [inputError, setInputError] = useState('')
  const [readingClipboard, setReadingClipboard] = useState(false)
  const [retry, setRetry] = useState(0)
  const alive = useRef(true)
  const viewUrl = 'https://search.bilibili.com/all?' + new URLSearchParams({ keyword: query })

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const cached = pageCache.get(query)
    if (cached && Date.now() - cached.at < cacheTtl) {
      setVideos(cached.videos)
      setPage(cached.page)
      setTotal(cached.total)
      setHasMore(cached.hasMore)
      setLoading(false)
      setFailure('')
      return () => controller.abort()
    }

    setLoading(true)
    setFailure('')
    setVideos([])
    setPage(1)
    setTotal(0)
    setHasMore(false)
    searchBilibili(query, 1, controller.signal).then(result => {
      if (controller.signal.aborted || !alive.current) return
      setVideos(result.videos)
      setPage(result.page)
      setTotal(result.total)
      setHasMore(result.hasMore)
      rememberPage(query, result)
    }).catch(reason => {
      if (controller.signal.aborted || !alive.current) return
      setFailure(errorMessage(reason))
    }).finally(() => {
      if (!controller.signal.aborted && alive.current) setLoading(false)
    })
    return () => controller.abort()
  }, [query, retry])

  async function loadMore() {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    setFailure('')
    try {
      const result = await searchBilibili(query, page + 1)
      if (!alive.current) return
      const merged = uniqueVideos([...videos, ...result.videos])
      rememberPage(query, { ...result, videos: merged })
      setVideos(merged)
      setPage(result.page)
      setTotal(result.total)
      setHasMore(result.hasMore)
    } catch (reason) {
      if (alive.current) setFailure(errorMessage(reason))
    } finally {
      if (alive.current) setLoadingMore(false)
    }
  }

  function addFromClipboard() {
    setInputError('')
    setReadingClipboard(true)
    if (!navigator.clipboard?.readText) {
      setInputError('浏览器不支持读取剪贴板，可以在搜索栏粘贴链接。')
      setReadingClipboard(false)
      return
    }
    navigator.clipboard.readText().then(text => {
      const url = bilibiliLinkInText(text)
      if (url) onAdd({ url: url.href })
      else setInputError('剪贴板里没有找到 B 站视频链接。')
    }).catch(() => {
      setInputError('浏览器未允许读取剪贴板，请复制链接后到「B 站曲目」页粘贴。')
    }).finally(() => setReadingClipboard(false))
  }

  const status = inputError || error || (videos.length ? failure : '')

  return <section className="bili-search" aria-labelledby="bili-search-heading">
    <header className="bili-search-head">
      <div>
        <h2 id="bili-search-heading">B 站搜索结果</h2>
        <p>{automatic ? '曲库暂无匹配项，已显示 B 站结果。'
          : total > 0 ? '约 ' + formatCount(total) + ' 个相关视频' : '在 B 站查找「' + query + '」'}</p>
      </div>
      <div className="bili-search-tools">
        <button type="button" className="secondary" disabled={readingClipboard}
          onClick={addFromClipboard}><PlayerIcon name="import" size={16} /> {readingClipboard ? '读取中…' : '从剪贴板添加'}</button>
        <a className="bili-open-search" href={viewUrl} target="_blank" rel="noopener noreferrer">
          打开 B 站搜索 <PlayerIcon name="external" size={14} />
        </a>
      </div>
    </header>

    <div className="bili-search-status">
      <p className="bili-drag-hint"><PlayerIcon name="plus" size={14} /> 右键选歌单，也可把封面或标题拖到左侧歌单。</p>
      {pending > 0 && <p role="status" className="bili-notice">正在添加 {pending} 首…</p>}
      {status && <p role="alert" className="bili-notice error">{status}</p>}
    </div>

    {loading ? <>
      <div className="bili-grid bili-grid-loading" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => <article className="bili-card skeleton" key={index}>
          <div className="bili-cover" />
          <div className="bili-card-body"><span /><span /><span /></div>
        </article>)}
      </div>
      <p className="sr-only" role="status">正在加载 B 站搜索结果…</p>
    </> : failure && videos.length === 0 ? <div className="bili-failure" role="alert">
      <p>{failure}</p>
      <div>
        <button type="button" className="primary" onClick={() => setRetry(value => value + 1)}>重试</button>
        <a className="secondary" href={viewUrl} target="_blank" rel="noopener noreferrer">在 B 站网页打开</a>
      </div>
      <p>也可以从独立的 B 站窗口把视频链接拖到左侧歌单。</p>
    </div> : videos.length === 0 ? <div className="bili-empty">
      <span className="empty-mark"><PlayerIcon name="search" size={25} /></span>
      <h2>没有找到相关视频</h2>
      <p>换一个歌名、歌手或关键词再试。</p>
    </div> : <div className="bili-grid" role="list">
      {videos.map(video => {
        const clip = searchClip(video)
        const key = videoKey(clip)
        const current = currentKey === key
        const playing = current && playingKey === key
        return <article className="bili-card" role="listitem" key={video.bvid + ':' + video.page}
          data-current={current || undefined} draggable
          title="右键选择歌单，或拖到左侧歌单"
          onContextMenu={event => onMenu(clip, event)} onDragStart={event => onDrag(event, clip)}>
          <div className="bili-cover">
            <span className="bili-cover-fallback"><PlayerIcon name="video" size={28} /></span>
            {clip.coverUrl && <img src={clip.coverUrl} alt="" loading="lazy" draggable={false}
              referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true }} />}
            <span className="bili-duration">{formatDuration(video.durationSeconds)}</span>
            <button type="button" className="bili-cover-play" aria-label={(playing ? '暂停 ' : '播放 ') + video.title}
              onClick={() => onPlay(clip)}>
              <PlayerIcon name={playing ? 'pause' : 'play'} size={26} />
            </button>
            {current && <span className="bili-playing">{playing ? '播放中' : '当前曲目'}</span>}
          </div>
          <div className="bili-card-body">
            <button type="button" className="bili-card-title" title={video.title} onClick={() => onPlay(clip)}>
              {video.title}
            </button>
            <div className="bili-card-meta">
              <span title={video.author}>{video.author}</span>
              <span>{formatCount(video.playCount)} 播放</span>
              <button type="button" className="icon-button bili-more" aria-haspopup="menu"
                aria-label={'更多操作 · ' + video.title} title="更多操作"
                onClick={event => onMenu(clip, event)}><PlayerIcon name="more" size={18} /></button>
            </div>
          </div>
        </article>
      })}
    </div>}

    {videos.length > 0 && <footer className="bili-search-foot">
      <span>{videos.length < total ? '已显示 ' + videos.length + ' / ' + formatCount(total) : '已显示全部结果'}</span>
      {hasMore && <button type="button" className="secondary" disabled={loadingMore} onClick={() => { void loadMore() }}>
        {loadingMore ? '正在加载…' : '加载更多'}
      </button>}
    </footer>}
  </section>
}
