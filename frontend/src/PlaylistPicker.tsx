import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Playlist } from './library'
import './playlist-picker.css'

export type PlaylistDestination = { id: string } | { name: string }

interface Props {
  entryKey: string
  title: string
  playlists: Playlist[]
  selectedPlaylistId: string | null
  createNew?: boolean
  onAdd: (destination: PlaylistDestination) => void
  onClose: () => void
}

export function PlaylistPicker({ entryKey, title, playlists, selectedPlaylistId, createNew, onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const labelId = useId()
  const descriptionId = useId()
  const selectId = useId()
  const nameId = useId()
  const [destinationId, setDestinationId] = useState(() => createNew ? '' : selectedPlaylistId ?? playlists[0]?.id ?? '')
  const [newName, setNewName] = useState('')
  const selected = playlists.find(item => item.id === destinationId)
  const alreadyAdded = selected?.tracks.includes(entryKey) ?? false

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) {
      element.showModal()
      element.querySelector<HTMLInputElement>('input')?.focus()
    }
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = newName.trim()
    if (alreadyAdded || (!selected && !name)) return
    onAdd(selected ? { id: selected.id } : { name })
    dialog.current?.close()
  }

  return <dialog ref={dialog} className="playlist-picker" aria-labelledby={labelId} aria-describedby={descriptionId}
    onClose={onClose}>
    <form onSubmit={submit}>
      <h2 id={labelId}>加入歌单</h2>
      <p className="playlist-picker-track" id={descriptionId}>{title}</p>
      {playlists.length > 0 && <>
        <label htmlFor={selectId}>目标歌单</label>
        <select id={selectId} value={selected?.id ?? ''} onChange={event => setDestinationId(event.target.value)}>
          {playlists.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          <option value="">新建歌单</option>
        </select>
      </>}
      {!selected && <>
        <label htmlFor={nameId}>新歌单名称</label>
        <input id={nameId} value={newName} onChange={event => setNewName(event.target.value)} required maxLength={64} />
      </>}
      {alreadyAdded && <p role="status" className="playlist-picker-hint">这首曲目已在该歌单中。</p>}
      <div className="playlist-picker-actions">
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>取消</button>
        <button type="submit" className="primary" disabled={alreadyAdded || (!selected && !newName.trim())}>
          {selected ? '加入歌单' : '创建并加入'}
        </button>
      </div>
    </form>
  </dialog>
}
