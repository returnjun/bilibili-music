import { chromium } from 'playwright-core'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'

// Runs only inside the official player directly embedded by this local window.
// No Node bindings, website cookies, media URLs or byte streams cross this boundary.
export function connectPlayer(localOrigin) {
  if (window === top && location.origin === localOrigin) {
    Object.defineProperty(window, 'musicPlayerWindow', { value: true })
    return
  }
  if (location.origin !== 'https://player.bilibili.com' || location.pathname !== '/player.html'
      || parent === window || parent !== top || location.ancestorOrigins[0] !== localOrigin
      || !/^BV[a-zA-Z0-9]{10}$/.test(new URLSearchParams(location.search).get('bvid'))) return

  let token = null
  const current = () => document.querySelector('video')
  function send(type, state) {
    if (token) parent.postMessage({ type: 'music-player:transport-' + type, token, state }, localOrigin)
  }
  function report() {
    if (!token) return
    const video = current()
    if (!video || video.readyState < 1 || !Number.isFinite(video.duration) || video.duration <= 0) {
      send('state', null)
      return
    }
    send('state', {
      position: video.currentTime, duration: video.duration, paused: video.paused,
      ended: video.ended, volume: video.volume, muted: video.muted,
      seekable: video.seekable.length > 0, buffering: !video.paused && video.readyState < 3,
    })
  }

  for (const name of ['loadedmetadata', 'durationchange', 'timeupdate', 'seeked', 'seeking', 'playing',
    'play', 'pause', 'waiting', 'canplay', 'progress', 'ended', 'volumechange', 'emptied', 'error']) {
    document.addEventListener(name, event => {
      if (event.target !== current()) return
      if (name === 'error') send('error')
      report()
    }, true)
  }

  window.addEventListener('message', async event => {
    if (!event.isTrusted || event.origin !== localOrigin || event.source !== parent) return
    const message = event.data
    if (!message || typeof message.token !== 'string' || message.token.length !== 36) return
    if (message.type === 'music-player:transport-connect') {
      token = message.token
      report()
      return
    }
    if (!token || message.token !== token || message.type !== 'music-player:transport-command') return
    const video = current()
    if (!video) return
    const { action, value } = message
    try {
      if (action === 'play') await video.play()
      else if (action === 'pause') video.pause()
      else if (action === 'restart') {
        video.currentTime = 0
        await video.play()
      }
      else if (action === 'seek' && Number.isFinite(value) && video.seekable.length) {
        video.currentTime = Math.max(0, Math.min(value, video.duration))
      } else if (action === 'volume' && Number.isFinite(value) && value >= 0 && value <= 1) {
        video.volume = value
        video.muted = false
      } else if (action === 'mute' && typeof value === 'boolean') video.muted = value
      else return send('error')
    } catch {
      send('error')
    }
    report()
  })
  parent.postMessage({ type: 'music-player:transport-ready' }, localOrigin)
}

export async function openPlayer(port, { profile = join(process.env.LOCALAPPDATA || homedir(), 'MusicPlayer', 'EdgeProfile'),
  headless = false } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid local port')
  const origin = 'http://127.0.0.1:' + port
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'msedge', headless, viewport: null, chromiumSandbox: true,
    args: ['--app=about:blank', '--window-size=1420,910'],
  })
  try {
    const page = context.pages()[0] ?? await context.newPage()
    await page.addInitScript(connectPlayer, origin)
    const response = await page.goto(origin, { waitUntil: 'domcontentloaded' })
    if (!response?.ok() || new URL(page.url()).origin !== origin
        || !await page.locator('meta[name="music-player"][content="official-embed"]').count()) {
      throw new Error('The local service is not this version of Music Player.')
    }
    return { context, page }
  } catch (error) {
    await context.close()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { context, page } = await openPlayer(Number(process.argv[2] ?? 18765))
  await new Promise(resolve => page.once('close', resolve))
  await context.close()
}
