import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { BilibiliVideo } from './library'
import { videoKey } from './library'
import { newId } from './identifier'

const playerOrigin = 'https://player.bilibili.com'

type Media = {
  paused: boolean
  ended: boolean
  position: number
  duration: number
  volume: number
  muted: boolean
  seekable: boolean
  buffering?: boolean
}

type Command = { action: 'pause' | 'play' | 'restart' }
  | { action: 'seek' | 'volume', value: number }
  | { action: 'mute', value: boolean }

function validMedia(state: Media | null): state is Media {
  return !!state && Number.isFinite(state.position) && state.position >= 0
    && Number.isFinite(state.duration) && state.duration > 0
    && typeof state.paused === 'boolean' && typeof state.ended === 'boolean'
    && Number.isFinite(state.volume) && state.volume >= 0 && state.volume <= 1
    && typeof state.muted === 'boolean' && typeof state.seekable === 'boolean'
}

export function useOfficialPlayer(clip: BilibiliVideo | undefined,
  onPlaying: (key: string) => void, onEnded: (key: string) => void, onError: () => void, computerSound = false) {
  const key = clip ? videoKey(clip) : null
  const desktop = 'musicPlayerWindow' in window
  const canConnect = computerSound || desktop || (window === window.top && location.protocol === 'http:'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))
  const [preferInline, setInlineOnly] = useState(false)
  const inlineOnly = !canConnect || (preferInline && !computerSound)
  const [attempt, setAttempt] = useState(0)
  const [jump, setJump] = useState<{ key: string; position: number; revision: number }>()
  const [snapshot, setSnapshot] = useState<{ id: string; media: Media | null; error?: string }>()
  const socket = useRef<WebSocket | null>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const transport = useRef<{ id: string; send: (command: Command) => void } | null>(null)
  const started = useEffectEvent(onPlaying)
  const finished = useEffectEvent(onEnded)
  const failed = useEffectEvent(onError)
  const bvid = clip?.bvid
  const page = clip?.page
  const initial = clip ? Number(new URL(clip.embedUrl).searchParams.get('t')) : 0
  const start = Number.isSafeInteger(initial) && initial > 0 ? initial : 0
  const position = jump && jump.key === key ? jump.position : start
  const external = !!key && !desktop && !inlineOnly
  const src = clip && !external ? playerOrigin + '/player.html?' + new URLSearchParams({
    // Loading a track is already an explicit request to play. A mobile browser
    // may still require a tap on the player, even after granting autoplay.
    bvid: clip.bvid, p: String(clip.page), t: String(position), autoplay: '1', muted: '0', danmaku: '0',
  }) : undefined
  const id = [key, start, attempt, inlineOnly].join(':')
  const frameKey = id + ':' + (jump && jump.key === key ? jump.revision : 0)
  useEffect(() => { setJump(undefined) }, [key, inlineOnly])

  // Keep the same background player across Bilibili tracks. A track change
  // only replaces its iframe. A local track, tab close or opt-out releases it.
  useEffect(() => {
    if (!external) return
    const close = () => {
      socket.current?.close()
      socket.current = null
    }
    window.addEventListener('pagehide', close)
    return () => {
      window.removeEventListener('pagehide', close)
      close()
    }
  }, [external, attempt])

  useEffect(() => {
    setSnapshot(undefined)
    if (!key || !bvid || !page || inlineOnly) return
    if (external && (!socket.current || socket.current.readyState >= WebSocket.CLOSING)) {
      socket.current = new WebSocket('ws://' + location.host + (computerSound ? '/api/phone/speaker' : '/api/playback/window'))
    }
    const token = newId()
    const track = key
    let playing = false
    let ended = false
    const target = frame.current?.contentWindow
    const connection = socket.current
    const timeout = window.setTimeout(() => {
      setSnapshot({ id, media: null, error: '播放器加载较慢，请检查视频或重新连接。' })
    }, 20000)

    function receive(data: { token?: string; type?: string; state?: Media | null }) {
      if (data?.token !== token) return
      if (data.type === 'music-player:transport-error') return failed()
      if (data.type !== 'music-player:transport-state') return
      const state = data.state
      if (!state || !validMedia(state)) return
      window.clearTimeout(timeout)
      setSnapshot({ id, media: state })
      const hasStarted = !state.paused && !state.ended && !state.buffering
      if (hasStarted && !playing) started(track)
      playing = hasStarted
      if (state.ended && !ended) finished(track)
      ended = state.ended
    }

    function send(command: Command) {
      if (connection?.readyState === WebSocket.OPEN) connection.send(JSON.stringify({ token, ...command }))
      else target?.postMessage({ type: 'music-player:transport-command', token, ...command }, playerOrigin)
    }
    transport.current = { id, send }
    function open() {
      connection?.send(JSON.stringify({ action: 'load', token, bvid, page, start }))
    }
    function closed(event: CloseEvent) {
      window.clearTimeout(timeout)
      setSnapshot({ id, media: null, error: event.reason === 'player busy'
        ? '另一个标签页正在使用后台播放器。请先关闭那个标签页，再点重连。'
        : '后台播放器未连接。请检查本机服务和 Edge，或改用视频内的控件。' })
    }
    function relay(event: MessageEvent) {
      receive(JSON.parse(event.data))
    }
    function connect() {
      target?.postMessage({ type: 'music-player:transport-connect', token }, playerOrigin)
    }
    function direct(event: MessageEvent) {
      if (!event.isTrusted || event.origin !== playerOrigin || event.source !== target) return
      if (event.data?.type === 'music-player:transport-ready') connect()
      else receive(event.data)
    }
    const element = frame.current
    if (connection) {
      connection.addEventListener('message', relay)
      connection.addEventListener('close', closed)
      if (connection.readyState === WebSocket.OPEN) open()
      else connection.addEventListener('open', open)
    } else if (target) {
      // Attach on mount, including cases where the iframe is still loading.
      window.addEventListener('message', direct)
      element?.addEventListener('load', connect)
      if (element?.contentDocument === null) connect()
    }
    return () => {
      transport.current = null
      window.clearTimeout(timeout)
      connection?.removeEventListener('open', open)
      connection?.removeEventListener('close', closed)
      connection?.removeEventListener('message', relay)
      window.removeEventListener('message', direct)
      element?.removeEventListener('load', connect)
    }
  }, [id, key, bvid, page, start, inlineOnly, external, computerSound])

  const current = snapshot?.id === id ? snapshot : null
  const media = current?.media ?? null
  function send(command: Command) {
    if (transport.current?.id === id) transport.current.send(command)
  }
  function seek(seconds: number) {
    if (!key || !Number.isFinite(seconds) || seconds < 0) return
    if (media?.seekable) send({ action: 'seek', value: seconds })
    else if (inlineOnly) setJump(previous => ({
      key, position: Math.round(seconds), revision: (previous?.revision ?? 0) + 1,
    }))
  }
  function reconnect() {
    setInlineOnly(false)
    setAttempt(value => value + 1)
  }
  return { frame, src, frameKey, media, external, inlineOnly, canConnect, error: current?.error,
    reconnect, useInline: () => setInlineOnly(true), send, seek, position }
}
