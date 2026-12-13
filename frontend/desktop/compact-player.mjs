import { chromium } from 'playwright-core'
import { createInterface } from 'node:readline'
import { connectPlayer } from './player-window.mjs'

// A normal library tab controls a single background official iframe over stdio.
const port = Number(process.argv[2])
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid local port')
const origin = 'http://127.0.0.1:' + port
const screen = origin + '/official-screen.html'
const context = await chromium.launchPersistentContext('', {
  channel: 'msedge', chromiumSandbox: true, headless: true,
  viewport: { width: 800, height: 450 },
  // Playwright mutes headless Chromium by default. Keep the user's audio controls.
  ignoreDefaultArgs: ['--mute-audio'],
})
const page = context.pages()[0] ?? await context.newPage()

try {
  await page.addInitScript(connectPlayer, origin)
  const response = await page.goto(screen)
  if (!response?.ok() || page.url() !== screen) throw new Error('Missing official player screen')
  await page.exposeBinding('reportToLibrary', ({ frame }, event) => {
    if (frame !== page.mainFrame() || frame.url() !== screen) return
    const line = JSON.stringify(event)
    if (line.length < 2048) process.stdout.write(line + '\n')
  })
  await page.evaluate(() => {
    const player = 'https://player.bilibili.com'
    let frame
    let token
    function connect() {
      frame?.contentWindow?.postMessage({ type: 'music-player:transport-connect', token }, player)
    }
    window.addEventListener('message', event => {
      if (!frame || !event.isTrusted || event.origin !== player || event.source !== frame.contentWindow) return
      const data = event.data
      if (data?.type === 'music-player:transport-ready') return connect()
      if (data?.token !== token) return
      if (data.type === 'music-player:transport-state' || data.type === 'music-player:transport-error') {
        void window.reportToLibrary({ type: data.type, token, state: data.state })
      }
    })
    window.playbackControl = command => {
      if (command.action === 'load') {
        token = command.token
        frame = document.createElement('iframe')
        frame.title = 'B 站官方播放器'
        frame.allow = 'autoplay; fullscreen; picture-in-picture'
        frame.allowFullscreen = true
        frame.addEventListener('load', connect)
        frame.src = player + '/player.html?' + new URLSearchParams({
          bvid: command.bvid, p: String(command.page), t: String(command.start), autoplay: '1', muted: '0', danmaku: '0',
        })
        document.body.replaceChildren(frame)
      } else if (frame && command.token === token) {
        frame.contentWindow.postMessage({ type: 'music-player:transport-command', token,
          action: command.action, value: command.value }, player)
      }
    }
  })
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
  page.on('close', () => { input.close(); process.stdin.destroy() })
  let active
  for await (const line of input) {
    if (page.isClosed() || page.url() !== screen) break
    const request = JSON.parse(line)
    const { action, token, bvid, page: part, start, value } = request
    if (typeof token !== 'string' || !/^[0-9a-f-]{36}$/.test(token)) continue
    if (action === 'load') {
      if (typeof bvid !== 'string' || !/^BV[a-zA-Z0-9]{10}$/.test(bvid) ||
          !Number.isSafeInteger(part) || part < 1 || !Number.isSafeInteger(start) || start < 0) continue
      active = token
      await page.evaluate(command => window.playbackControl(command), { action, token, bvid, page: part, start })
    } else if (token === active && ['pause', 'play', 'restart', 'volume', 'seek', 'mute'].includes(action)) {
      await page.evaluate(command => window.playbackControl(command), { action, token, value })
    }
  }
} finally {
  await context.close()
}
