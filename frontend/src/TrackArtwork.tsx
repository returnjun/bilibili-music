// Keep a track's fallback sleeve consistent in the library, playlists and queue.
export function TrackArtwork({ id, cover }: { id: string, cover?: string }) {
  let tone = 0
  for (const char of id) tone = (tone * 31 + char.charCodeAt(0)) % 6
  return <span className="track-artwork" data-tone={tone} aria-hidden="true">
    {cover && <img key={cover} src={cover} loading="lazy" alt="" draggable={false} referrerPolicy="no-referrer"
      onError={event => { event.currentTarget.hidden = true }} />}
  </span>
}
