import { nameSelectedVideo, videoKey } from './library'
import type { BilibiliVideo, Track } from './library'
import { lyricsHint } from './lyricsProvider'

export const mediaTypes = 'audio/*,video/*,.mp3,.m4a,.ogg,.opus,.wav,.flac,.aac,.mp4,.m4v,.mov,.webm'

export type LocalMedia = { file: File; durationSeconds: number }
export type Match = { key?: string; reason: string }

export function catalogVideo(video: BilibiliVideo, record: Track, saved?: BilibiliVideo) {
  const clip = { ...video, ...saved, artist: saved?.artist ?? record.artist, label: saved?.label ?? record.label,
    durationSeconds: saved?.durationSeconds ?? (record.audioUrl ? undefined : record.durationSeconds),
    sourceTitle: saved?.sourceTitle ?? video.title }
  return nameSelectedVideo(clip, saved)
}

export function localTargets(catalog: ReadonlyMap<string, Track>, saved: ReadonlyMap<string, BilibiliVideo>) {
  const clips = new Map(saved)
  for (const record of catalog.values()) {
    for (const video of record.videos) {
      const key = videoKey(video)
      clips.set(key, catalogVideo(video, record, saved.get(key)))
    }
  }
  return clips
}

function normal(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}·|]+/gu, '')
}

function aliases(clip: BilibiliVideo, catalog: ReadonlyMap<string, Track>) {
  const hint = lyricsHint(clip, catalog)
  const titles = [clip.title, clip.sourceTitle ?? '']
  if (hint.track && !/^同曲异版/.test(clip.title)) {
    titles.push(hint.track)
    if (hint.artist) titles.push(hint.artist + hint.track, hint.track + hint.artist)
  }
  return new Set(titles.map(normal).filter(Boolean))
}

// Match identities, not partial strings. Keep already bound versions in the
// ambiguity check, otherwise a second import could silently select a cover.
export function planMatches(files: LocalMedia[], targets: ReadonlyMap<string, BilibiliVideo>,
  catalog: ReadonlyMap<string, Track>, device: ReadonlyMap<string, Track>): Match[] {
  const all = Array.from(targets, ([key, clip]) => ({ key, clip, names: aliases(clip, catalog) }))
  const matches = files.map(({ file, durationSeconds }): Match => {
    const name = file.name.replace(/\.[^.]+$/, '').normalize('NFKC')
    const ids = name.match(/BV[0-9A-Za-z]{10}(?![0-9A-Za-z])/g) ?? []
    const pages = Array.from(name.matchAll(/(?:^|[^a-z0-9])p[ ._-]*(\d+)(?![a-z0-9])/gi), m => Number(m[1]))
    if (ids.length > 1 || pages.length > 1) return { reason: '多个编号，请确认版本' }
    const title = normal(name.replace(/(?:^|[^a-z0-9])p[ ._-]*\d+(?![a-z0-9])/gi, ''))
    const candidates = all.filter(({ clip, names }) =>
      (ids.length ? clip.bvid === ids[0] : names.has(title))
      && (!pages.length || pages[0] === clip.page))
    if (candidates.length === 0) return { reason: ids.length ? '曲库中没有这个 BV 或分 P' : '未匹配，请选择曲目' }
    if (candidates.length !== 1) return { reason: '有多个版本，请选择' }
    const { clip, key } = candidates[0]
    if (!pages.length && clip.page !== 1) return { reason: '请确认分 P' }
    if (device.has(key)) return { reason: '已有音源，已跳过' }
    if (clip.durationSeconds && Math.abs(clip.durationSeconds - durationSeconds) > 4) {
      return { reason: '时长不符，请确认版本' }
    }
    return { key, reason: ids.length ? 'BV 号匹配' : '名称匹配' }
  })
  const seen = new Set<string>()
  const conflicts = new Set<string>()
  for (const { key } of matches) {
    if (!key) continue
    if (seen.has(key)) conflicts.add(key)
    seen.add(key)
  }
  return matches.map(m => m.key && conflicts.has(m.key) ? { reason: '多个文件对应同一首，请选择' } : m)
}

// Probe the actual playback path, without starting a second player or reading
// the file into JS memory. A video with no audio can emit "canplay" too.
export async function inspectMedia(file: File): Promise<LocalMedia> {
  if (!file.size) throw new Error('文件为空')
  const video = file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm|avi|mkv)$/i.test(file.name)
  const player = new Audio() as HTMLAudioElement & {
    audioTracks?: { length: number }; mozHasAudio?: boolean; webkitAudioDecodedByteCount?: number
  }
  const url = URL.createObjectURL(file)
  let timer: number | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      timer = window.setTimeout(() => reject(new Error('读取超时，请检查文件')), 12000)
      player.onerror = () => reject(new Error('此浏览器无法解码该文件'))
      player.onloadedmetadata = () => {
        if (player.audioTracks?.length || player.mozHasAudio) resolve()
      }
      player.oncanplay = () => {
        if (player.audioTracks?.length || player.mozHasAudio || player.webkitAudioDecodedByteCount) resolve()
        else if (video || player.audioTracks || player.mozHasAudio === false || player.webkitAudioDecodedByteCount === 0) {
          reject(new Error('未检测到可播放的音轨'))
        } else resolve()
      }
      player.preload = 'auto'
      player.src = url
    })
    if (!Number.isFinite(player.duration) || player.duration <= 0) throw new Error('无法读取时长')
    return { file, durationSeconds: player.duration }
  } finally {
    window.clearTimeout(timer)
    player.onerror = player.onloadedmetadata = player.oncanplay = null
    player.removeAttribute('src')
    player.load()
    URL.revokeObjectURL(url)
  }
}
