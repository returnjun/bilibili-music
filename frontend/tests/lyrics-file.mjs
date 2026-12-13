import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { openPlayer } from '../desktop/player-window.mjs'

const [mode = 'web', root = 'target/lyrics-file'] = process.argv.slice(2)
const lrc = fileURLToPath(new URL('./mary.lrc', import.meta.url))
const web = mode === 'web'
const site = 'http://127.0.0.1:18765'
const out = join(root, mode)
await mkdir(out, { recursive: true })
const run = web ? { context: await chromium.launchPersistentContext('', { channel: 'msedge', headless: true }) }
  : await openPlayer(18765, { profile: '', headless: true })
const page = run.page ?? run.context.pages()[0]
page.setDefaultTimeout(21000)
const report = { site, mode, sample: lrc, started: new Date().toISOString(), errors: [], requests: [], checks: [] }
page.on('pageerror', e => report.errors.push(e.message))
page.on('response', r => {
  const url = new URL(r.url())
  if (url.origin === 'https://player.bilibili.com' && url.pathname === '/player.html')
    report.requests.push({ bvid: url.searchParams.get('bvid'), p: url.searchParams.get('p'), status: r.status() })
})
const sleep = ms => new Promise(r => setTimeout(r, ms))
let state, loaded
const commands = []
page.on('websocket', socket => {
  if (!socket.url().endsWith('/api/playback/window')) return
  socket.on('framesent', ({ payload }) => {
    const { action, bvid, page, value } = JSON.parse(payload)
    if (action === 'load') { loaded = bvid; state = null }
    commands.push({ action, bvid, page, value })
  })
  socket.on('framereceived', ({ payload }) => {
    const data = JSON.parse(payload)
    if (data.state) state = data.state
  })
})
const btn = (t, scope = page) => scope.getByRole('button', { name: t, exact: true })
const dock = page.locator('.music-dock')
const panel = page.locator('.sheet')
const lines = panel.locator('li button')
const shot = name => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
const record = (name, data = {}) => { report.checks.push({ name, ...data }); console.log(name) }
async function media() {
  if (web) return { ...state, bvid: loaded }
  const f = page.frames().find(f => f.url().startsWith('https://player.bilibili.com/player.html?'))
  if (!f) return {}
  return f.locator('video').first().evaluate(v => ({
    position: v.currentTime, duration: v.duration, paused: v.paused,
    decoded: v.webkitAudioDecodedByteCount, bvid: new URL(location.href).searchParams.get('bvid')
  }), undefined, { timeout: 1000 }).catch(() => ({}))
}
async function snapshot() {
  const ui = await page.evaluate(() => {
    const root = document.querySelector('.lyrics')
    const row = root?.querySelector('[aria-current="true"]')
    const box = row?.getBoundingClientRect(), list = root?.getBoundingClientRect()
    return {
      position: document.querySelector('#playback-position')?.valueAsNumber,
      delay: document.querySelector('.sheet output')?.innerText, line: row ? Array.from(root.children).indexOf(row) + 1 : null,
      top: root?.scrollTop, visible: row ? box.top >= list.top - 1 && box.bottom <= list.bottom + 1 : false,
      height: root?.clientHeight, total: root?.scrollHeight
    }
  })
  return { ui, actual: await media() }
}
async function expect(label, check, limit = 17000) {
  const end = Date.now() + limit
  let v
  while (Date.now() < end) {
    v = await snapshot()
    if (check(v.ui, v.actual)) { record(label, v); return v }
    await sleep(90)
  }
  throw Error(label + ' failed ' + JSON.stringify(v))
}
const sync = (ui, actual) => Math.abs(ui.position - actual.position) < .45
const stable = (n, t) => (ui, actual) => actual.paused && ui.line === n && Math.abs(actual.position - t) < .025 && Math.abs(ui.position - t) < .025
async function upload(file) {
  const pending = page.waitForEvent('filechooser')
  await btn('导入 LRC').click()
  await (await pending).setFiles(file)
  await lines.nth(7).waitFor()
}
try {
  if (web) await page.goto(site)
  await page.setViewportSize({ width: 1440, height: 682 })
  assert((await page.title()).includes('拾音'))
  const r = await page.request.get(site + '/api/songs')
  assert.equal(r.status(), 200)
  const songs = await r.json()
  const [mary, twinkle] = songs.map(s => s.recordings[0].videos[0])
  const play = async v => {
    await btn('播放 ' + v.title).click()
    await btn('暂停', dock).waitFor()
    if (await btn('静音', dock).isVisible()) await btn('静音', dock).click()
    await btn('歌词').click()
    await expect('official ' + v.bvid, (u, a) => a.bvid === v.bvid && a.duration > 50 && !a.paused && a.position > .1 && sync(u, a))
  }
  await play(mary)
  assert.equal(await lines.count(), 0)
  await upload(lrc)
  assert.equal(await lines.count(), 8)
  await shot('01-attached')
  await btn('暂停', dock).click()
  await expect('intro before first lyric', (u, a) => a.paused && a.position < 15.2 && u.line === null)
  await lines.nth(3).click()
  await expect('paused click #4 at 25.40', stable(4, 25.4))
  await btn('延后 0.5 秒').click()
  await expect('delay shifts lyric but not media', (u, a) => stable(3, 25.4)(u, a) && u.delay === '+0.5 秒')
  await lines.nth(3).click()
  await expect('paused click #4 at 25.90', stable(4, 25.9))
  assert.equal(await lines.nth(3).locator('time').innerText(), '0:25.9')
  await sleep(850)
  await expect('pause freezes highlight', stable(4, 25.9))
  await shot('02-delay')
  await btn('重置').click()
  await btn('提前 0.5 秒').click()
  await lines.nth(3).click()
  await expect('early click #4 at 24.90', stable(4, 24.9))
  await btn('重置').click()
  await lines.first().click()
  const begin = await expect('reset click #1', stable(1, 15.2))
  assert.equal(begin.ui.top, 0)
  await btn('播放', dock).click()
  const second = await expect('automatic line #2', (u, a) => !a.paused && u.line === 2 && a.position >= 18.45 && a.position < 19.6 && sync(u, a))
  assert(second.ui.visible)
  await lines.nth(4).click()
  await expect('running click #5', (u, a) => !a.paused && u.line === 5 && a.position >= 28.75 && a.position < 30.5 && sync(u, a))
  const sixth = await expect('natural scroll #6', (u, a) => !a.paused && u.line === 6 && a.position >= 31.95 && a.position < 33.25 && sync(u, a))
  assert(sixth.ui.visible && sixth.ui.top > 0 && sixth.ui.height < sixth.ui.total)
  await shot('03-scroll')
  await btn('暂停', dock).click()
  await btn('延后 0.5 秒').click()
  await lines.nth(5).click()
  await expect('seek with positive delay', stable(6, 32.5))
  await btn('播放队列').click()
  await btn('歌词').click()
  await expect('reopen same lyrics', stable(6, 32.5))
  await play(twinkle)
  assert.equal(await lines.count(), 0)
  assert.equal(await btn('导入 LRC').count(), 1)
  record('different Bilibili song has no leaked lyrics')
  await shot('04-isolation')
  const audio = songs[0]
  await btn('播放 ' + audio.title).click()
  await btn('歌词').click()
  await lines.nth(3).waitFor()
  assert.equal(await lines.count(), 4)
  assert.equal(await btn('导入 LRC').count(), 0)
  await lines.nth(2).click()
  await page.waitForFunction(() => document.querySelector('audio').currentTime >= 11.2)
  const audioPosition = await page.locator('audio').evaluate(el => el.currentTime)
  assert(audioPosition < 13)
  record('local version keeps own 4 lines', { audioPosition })
  await page.reload()
  await play(mary)
  assert.equal(await lines.count(), 8)
  assert.equal(await panel.locator('output').textContent(), '+0.5 秒')
  await btn('暂停', dock).click()
  await lines.nth(3).click()
  await expect('reload retains lines and offset', stable(4, 25.9))
  await page.setViewportSize({ width: 1440, height: 840 })
  await shot('05-reload')
  await page.setViewportSize({ width: 390, height: 844 })
  await btn('打开歌词', dock).click()
  await lines.nth(6).click()
  await expect('narrow click #7', stable(7, 36.1))
  assert(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth && document.documentElement.scrollHeight === innerHeight))
  await shot('06-mobile')
  if (web) {
    await page.setViewportSize({ width: 1440, height: 800 })
    await btn('正在播放').click()
    await btn('仅在网页视频内播放').click()
    const video = page.locator('iframe.official-player')
    await video.waitFor()
    await btn('歌词').click()
    assert.equal(await panel.locator('li[aria-current="true"]').count(), 0)
    assert((await panel.locator('.sheet-note').innerText()).includes('仅支持按行定位'))
    await lines.nth(3).click()
    await page.waitForFunction(() => document.querySelector('iframe.official-player')?.src.includes('&t=26&'))
    const vf = await (await video.elementHandle()).contentFrame()
    await vf.waitForURL(u => u.searchParams.get('t') === '26')
    await vf.waitForFunction(() => { const el = document.querySelector('video'); return el?.readyState >= 2 && el.currentTime >= 25.5 })
    const vtime = await vf.locator('video').first().evaluate(v => v.currentTime)
    assert(vtime < 30)
    record('inline: jump only, no artificial highlight', { target: 26, vtime })
    await btn('歌词').click()
    assert.equal(await panel.locator('li[aria-current="true"]').count(), 0)
    await shot('07-inline')
  }
  await btn('解除绑定').click()
  await btn('确认移除歌词').click()
  assert.equal(await lines.count(), 0)
  await page.reload()
  await page.setViewportSize({ width: 1440, height: 720 })
  await play(mary)
  assert.equal(await lines.count(), 0)
  record('removal persisted')
  if (web) {
    assert(commands.some(c => c.action === 'seek' && c.value === 25.9))
  } else {
    assert(report.requests.some(c => c.bvid === mary.bvid && c.status === 200))
    assert(sixth.actual.decoded > 0)
  }
  assert.deepEqual(report.errors, [])
  report.passed = true
} catch (e) {
  report.passed = false; report.error = e.stack
  console.error(e.message.slice(0, 360))
  await shot('failed').catch(() => { })
  process.exitCode = 1
} finally {
  report.commands = commands
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2))
  await run.context.close()
}
