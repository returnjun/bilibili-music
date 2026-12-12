import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import type { ClipboardEvent, DragEvent, MouseEvent, ReactNode } from 'react'
import { bilibiliLinkInText, bilibiliVideoLink, readDroppedBilibili } from './bilibiliDrop'
import type { BilibiliSelection } from './bilibiliDrop'
import { videoKey } from './library'
import type { BilibiliVideo, Playlist } from './library'
import './bilibili-discovery.css'

const searchOrigin = 'https://search.bilibili.com'

function openSearchWindow(event: MouseEvent<HTMLAnchorElement>, frame: HTMLIFrameElement | null) {
  if (!frame || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const bounds = frame.getBoundingClientRect()
  const top = Math.max(0, Math.ceil(bounds.top))
  const width = Math.floor(bounds.width) - 24
  const height = Math.min(Math.floor(bounds.height), window.innerHeight - top - 64)
  if (width < 500 || height < 320) return

  const left = Math.round(window.screenX + bounds.left)
  const screenTop = window.screenY + Math.max(0, window.outerHeight - window.innerHeight) + top
  const popup = window.open('', '_blank', `popup,width=${width},height=${height},left=${left},top=${screenTop}`)
  if (!popup) return

  event.preventDefault()
  popup.opener = null
  popup.location.replace(event.currentTarget.href)
}

export function BilibiliSearch({ url, automatic, pending, playlists, destinationId, recent, notice, error,
  manualImport, onDestination, onAdd, onPlay, onPlaylist }: {
  url: string
  automatic: boolean
  pending: number
  playlists: Playlist[]
  destinationId: string
  recent: BilibiliVideo[]
  notice: string
  error: string
  manualImport: ReactNode
  onDestination: (id: string) => void
  onAdd: (selection: BilibiliSelection, choosePlaylist?: boolean) => void
  onPlay: (clip: BilibiliVideo) => void
  onPlaylist: (clip: BilibiliVideo, event: MouseEvent<HTMLButtonElement>) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const manual = useRef<HTMLDetailsElement>(null)
  const token = useRef('')
  const destinationLabel = useId()
  const [frameLoad, setFrameLoad] = useState(0)
  const [frameSelection, setFrameSelection] = useState<'drop' | 'button'>()
  const [inputError, setInputError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [readingClipboard, setReadingClipboard] = useState(false)
  const sendFromFrame = useEffectEvent((selection: BilibiliSelection, choosePlaylist: boolean) => accept(selection, choosePlaylist))

  function accept(selection: BilibiliSelection, choosePlaylist = false) {
    setInputError('')
    onAdd(selection, choosePlaylist)
  }

  useEffect(() => {
    if (!frameLoad) return
    const session = crypto.randomUUID()
    token.current = session

    function connect() {
      frame.current?.contentWindow?.postMessage({ type: 'music-player:connect', token: session }, searchOrigin)
    }

    let attempts = 0
    const retry = window.setInterval(() => {
      if (++attempts >= 15) window.clearInterval(retry)
      else connect()
    }, 300)

    function receive(event: MessageEvent) {
      if (!event.isTrusted || event.origin !== searchOrigin || event.source !== frame.current?.contentWindow) return
      const data = event.data
      if (typeof data !== 'object' || data === null || data.token !== session || token.current !== session) return
      if (data.type === 'music-player:ready') {
        window.clearInterval(retry)
        setFrameSelection(data.inFrameDrop === true ? 'drop' : data.directAdd === true ? 'button' : undefined)
      } else if (data.type === 'music-player:select' && typeof data.url === 'string' && typeof data.title === 'string') {
        const url = bilibiliVideoLink(data.url)
        if (url) sendFromFrame({ url: url.href, title: data.title }, data.choosePlaylist !== false)
      }
    }

    window.addEventListener('message', receive)
    connect()
    return () => {
      window.clearInterval(retry)
      window.removeEventListener('message', receive)
      token.current = ''
    }
  }, [frameLoad])

  function acceptDrag(event: DragEvent<HTMLElement>) {
    // The browser may withhold link formats until drop. Only validate the released content.
    event.preventDefault()
    const transfer = event.dataTransfer
    if (transfer.effectAllowed === 'link' || transfer.effectAllowed === 'linkMove') transfer.dropEffect = 'link'
    else if (transfer.effectAllowed === 'move') transfer.dropEffect = 'move'
    else if (transfer.effectAllowed !== 'none') transfer.dropEffect = 'copy'
    setDragging(true)
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDragging(false)
    const selection = readDroppedBilibili(event.dataTransfer)
    if (selection) accept(selection)
    else setInputError('这次拖放没有带上 B 站视频链接。可从独立窗口拖视频标题，或用视频的分享链接添加。')
  }

  function addText(text: string) {
    const url = bilibiliLinkInText(text)
    if (url) accept({ url: url.href })
    else setInputError('没有读到完整的 B 站视频链接或 BV 号。')
  }

  function paste(event: ClipboardEvent<HTMLElement>) {
    event.preventDefault()
    addText(event.clipboardData.getData('text/plain'))
  }

  async function addFromClipboard() {
    setInputError('')
    setReadingClipboard(true)
    try {
      addText(await navigator.clipboard.readText())
    } catch {
      setInputError('浏览器未允许读取剪贴板，可以用下方的链接导入。')
      if (manual.current) manual.current.open = true
    } finally {
      setReadingClipboard(false)
    }
  }

  return <section className="native-search" aria-labelledby="native-search-heading">
    <div className="results-heading native-search-heading">
      <div>
        <h2 id="native-search-heading">B 站原始搜索结果</h2>
        {automatic && <p className="native-import-notice">曲库暂无匹配项，已显示 B 站结果。</p>}
      </div>
    </div>
    <div className="native-discovery-layout">
      <aside className="native-import" aria-label="添加 B 站曲目" onDragEnter={acceptDrag} onDragOver={acceptDrag}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false)
        }} onDrop={drop}>
        <h3 className="native-tray-heading">添加曲目</h3>
        <div className="native-destination">
          <label htmlFor={destinationLabel}>添加到</label>
          <select id={destinationLabel} value={destinationId} onChange={event => onDestination(event.target.value)}>
            <option value="">曲库</option>
            {playlists.map(playlist => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
          </select>
        </div>
        {frameSelection === 'drop' && <p className="native-import-notice">把封面或标题拖到 B 站结果区里的「拖到这里添加」，也可点结果下方的「加入曲目」。</p>}
        {frameSelection === 'button' && <p className="native-import-notice">点 B 站结果下方的「加入曲目」，直接加到上面选定的位置。</p>}
        <a className="native-search-window" href={url} target="_blank" rel="noopener noreferrer"
          onClick={event => openSearchWindow(event, frame.current)}>打开 B 站选歌窗口 ↗</a>
        <div className={'native-drop' + (dragging ? ' over' : '')} role="region" aria-label="拖入封面或标题"
          tabIndex={0} onPaste={paste}>
          <p>{dragging ? '松开即可添加' : '从独立的 B 站窗口拖封面或标题到这里'}</p>
        </div>
        <div className="native-import-buttons">
          <button type="button" className="secondary" disabled={readingClipboard}
            onClick={() => { void addFromClipboard() }}>从剪贴板添加</button>
        </div>
        {(inputError || error) && <p role="alert" className="native-import-notice error">{inputError || error}</p>}
        {pending > 0 ? <p role="status" className="native-import-notice">正在添加 {pending} 首…</p>
          : notice && <p role="status" className="native-import-notice">{notice}</p>}
        <details ref={manual} className="native-manual">
          <summary>手动输入链接</summary>
          {manualImport}
        </details>
        {!!recent.length && <section className="native-import-recent" aria-label="最近添加">
          <h4>最近添加</h4>
          <ul>{recent.map(clip => <li className="native-import-item" key={videoKey(clip)}>
            <strong title={clip.title}>{clip.title}</strong>
            <div>
              <button className="secondary" type="button" aria-label={'播放 ' + clip.title} onClick={() => onPlay(clip)}>播放</button>
              <button className="secondary" type="button" aria-label={'将「' + clip.title + '」加入歌单'}
                aria-haspopup="menu" onClick={event => onPlaylist(clip, event)}>加入歌单</button>
            </div>
          </li>)}</ul>
        </section>}
      </aside>
      <iframe ref={frame} className="native-search-frame" title="B 站原始搜索结果" src={url}
        onLoad={() => {
          token.current = ''
          setFrameSelection(undefined)
          setFrameLoad(count => count + 1)
        }}
        referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox" />
    </div>
  </section>
}
