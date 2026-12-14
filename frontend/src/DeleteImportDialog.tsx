import { useLayoutEffect, useRef, useState } from 'react'
import type { MusicEntry } from './library'
import { TrackArtwork } from './TrackArtwork'
import './playlist-picker.css'

type Props = {
  entry: MusicEntry
  entryKey: string
  playlistCount: number
  hasAudio: boolean
  current: boolean
  builtIn: boolean
  ready: boolean
  onDelete: () => Promise<void>
  onCancel: () => void
}

export function DeleteImportDialog({ entry, entryKey, playlistCount, hasAudio, current, builtIn, ready, onDelete, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clip = 'bvid' in entry ? entry : undefined
  const linked = playlistCount ? playlistCount + ' 个歌单、播放队列和最近播放' : '播放队列和最近播放'

  useLayoutEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  function cancel() {
    if (busy) return
    dialog.current?.close()
    onCancel()
  }

  async function confirm() {
    if (busy || !ready) return
    setBusy(true)
    setError('')
    try {
      await onDelete()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除失败，请重试。')
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="playlist-picker delete-import-dialog" aria-labelledby="delete-import-title"
    aria-describedby="delete-import-track delete-import-impact"
    onCancel={event => { event.preventDefault(); cancel() }}>
    <h2 id="delete-import-title">从曲库删除这首歌？</h2>
    <div id="delete-import-track">
      <TrackArtwork id={entryKey} cover={clip?.coverUrl} />
      <div><strong>{entry.title}</strong>
        <small>{clip ? clip.bvid + ' · P' + clip.page : '本地音频'}</small></div>
    </div>
    <div id="delete-import-impact">
      <p>{current && '当前播放将停止。'}这首歌将从{linked}中移除，同时清除已保存的歌词{hasAudio && '和浏览器中的音频副本'}。</p>
      <p>{clip ? 'B 站原视频' : '电脑上的原文件'}{clip && hasAudio && '和电脑上的原文件'}不受影响。{builtIn && '曲库仍会显示内置版本。'}</p>
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    <div className="playlist-picker-actions">
      <button className="secondary" type="button" disabled={busy} onClick={cancel}>取消</button>
      <button className="primary" type="button" disabled={busy || !ready} onClick={confirm}>
        {busy ? '正在删除…' : ready ? '确认删除' : '正在读取曲库…'}
      </button>
    </div>
  </dialog>
}
