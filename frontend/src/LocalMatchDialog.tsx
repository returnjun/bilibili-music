import { useLayoutEffect, useRef, useState } from 'react'
import type { BilibiliVideo, Track } from './library'
import { inspectMedia, mediaTypes, planMatches } from './localMediaMatch'
import type { LocalMedia, Match } from './localMediaMatch'
import { PlayerIcon } from './PlayerIcon'
import './local-match.css'

export type BindingChoice = LocalMedia & { clip: BilibiliVideo }
type Row = Match & { name: string; media?: LocalMedia; selected: string }

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}

export function LocalMatchDialog({ targets, catalog, device, currentKey, save, close }: {
  targets: ReadonlyMap<string, BilibiliVideo>
  catalog: ReadonlyMap<string, Track>
  device: ReadonlyMap<string, Track>
  currentKey: string | null
  save: (entries: BindingChoice[], playKey?: string) => Promise<void>
  close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [progress, setProgress] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const available = Array.from(targets).filter(([key]) => !device.has(key))
  const chosen = new Set(rows.map(row => row.selected).filter(Boolean))
  const pending = currentKey && !device.has(currentKey) && !chosen.has(currentKey) ? targets.get(currentKey) : undefined
  const playKey = currentKey ? (chosen.has(currentKey) ? currentKey : undefined) : rows.find(row => row.selected)?.selected

  useLayoutEffect(() => { modal.current?.showModal() }, [])

  function select(index: number, key: string) {
    setRows(previous => previous.map((row, i) => i === index ? { ...row, selected: key } : row))
  }

  async function choose(files: File[]) {
    if (!files.length) return
    setRows([])
    setError('')
    const inspected: Row[] = []
    const valid: LocalMedia[] = []
    for (const file of files) {
      if (!modal.current) return
      setProgress('正在检查音轨 ' + (inspected.length + 1) + ' / ' + files.length)
      try {
        const media = await inspectMedia(file)
        valid.push(media)
        inspected.push({ media, name: file.name, selected: '', reason: '' })
      } catch (reason) {
        inspected.push({ name: file.name, selected: '', reason: reason instanceof Error ? reason.message : '无法读取' })
      }
    }
    const matches = planMatches(valid, targets, catalog, device)
    let index = 0
    setRows(inspected.map(row => {
      if (!row.media) return row
      const match = matches[index++]
      return { ...row, ...match, selected: match.key ?? '' }
    }))
    setProgress('')
  }

  async function submit() {
    const entries = rows.flatMap(({ selected, media }) => {
      const clip = targets.get(selected)
      return media && clip ? [{ ...media, clip }] : []
    })
    if (!entries.length || entries.length !== chosen.size || saving) return
    setSaving(true)
    setError('')
    try {
      await save(entries, playKey)
      close()
    } catch (reason) {
      setSaving(false)
      setError(reason instanceof Error ? reason.message : '存储失败，请重试。')
    }
  }

  return <dialog className="playlist-picker local-match" ref={modal} aria-labelledby="match-heading"
    onCancel={event => { event.preventDefault(); if (!saving) close() }}>
    <form onSubmit={event => { event.preventDefault(); void submit() }}>
      <div className="match-heading">
        <h2 id="match-heading">匹配本机音源</h2>
        <button type="button" className="icon-button" disabled={saving} onClick={close} aria-label="关闭匹配">
          <PlayerIcon name="close" size={19} />
        </button>
      </div>
      <p className="playlist-picker-hint">选择你有权使用的音频或视频。按 BV 号或名称匹配曲目，文件仅保存在此浏览器。</p>
      {available.length ? <>
        <input type="file" hidden ref={picker} accept={mediaTypes} multiple aria-label="选择本机音视频文件"
          onChange={event => {
            const files = Array.from(event.currentTarget.files ?? [])
            event.currentTarget.value = ''
            void choose(files)
          }} />
        <button type="button" className="match-choose" disabled={saving || !!progress} onClick={() => picker.current?.click()}>
          <PlayerIcon name="import" size={18} />{rows.length ? '重新选择文件' : '选择文件，可多选'}
        </button>
        <p role="status" className="match-summary">{progress || (rows.length
          ? '已选 ' + chosen.size + ' / ' + rows.length + ' 个文件，未选的将跳过'
          : '多分 P 文件名可写成 BV1Ga41127eH_P1.mp4')}</p>
      </> : <p className="match-summary">暂无待匹配的曲目。可先添加 B 站曲目，或在曲目的「本地音源」里更换文件。</p>}
      {!!rows.length && <ul className="match-list">
        {rows.map(({ media, name, selected, key, reason }, i) => <li key={i}>
          <div><PlayerIcon name={selected ? 'check' : media ? 'headphones' : 'close'} size={17} />
            <strong title={name}>{name}</strong>
            {media && <span>{clock(media.durationSeconds)}</span>}
          </div>
          <div className="match-manual">
            <small className={selected ? 'matched' : media ? '' : 'error'}>
              {selected ? selected === key ? reason : '手动选择' : key ? '已跳过' : reason}
            </small>
            {media && !selected && currentKey && pending && <button type="button" className="secondary" disabled={saving}
              onClick={() => select(i, currentKey)}>选当前曲目</button>}
          </div>
          {media && !selected && pending && <small className="match-choice">当前 · {pending.title} · P{pending.page}</small>}
          {media && <select aria-label={'为 ' + name + ' 选择曲目'} value={selected} disabled={saving}
            onChange={event => select(i, event.target.value)}>
            <option value="">不绑定 · 可手动选择</option>
            {available.map(([id, clip]) => <option key={id} value={id} disabled={chosen.has(id) && selected !== id}>
              {clip.title} · P{clip.page}{clip.durationSeconds ? ' · ' + clock(clip.durationSeconds) : ''} · {clip.bvid}
            </option>)}
          </select>}
        </li>)}
      </ul>}
      {error && <p className="error" role="alert">{error}</p>}
      {!!rows.length && <div className="playlist-picker-actions">
        <button type="button" className="secondary" disabled={saving} onClick={close}>取消</button>
        <button type="submit" className="primary" disabled={saving || !chosen.size}>
          {saving ? '正在保存…' : playKey ? '绑定并播放' : '确认绑定'}
        </button>
      </div>}
    </form>
  </dialog>
}
