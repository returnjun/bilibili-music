import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { openPlayer } from '../desktop/player-window.mjs'

const [out = 'target/lyrics', mode = 'web'] = process.argv.slice(2)
const site = 'http://127.0.0.1:18765'
const dir = join(out, mode)
const desktop = mode === 'desktop'
const bvid = 'BV1E23n6QEBs'
const binding = 'music-lyrics-v1:video:' + bvid + ':P1'
const lookups = []
const isLookup = r => r.url().startsWith('https://lrclib.net/api/') && r.method() === 'GET'
const info = { mode, site, bvid, checks: [], errors: [], commands: [] }
await mkdir(dir, { recursive: true })
const run = desktop ? await openPlayer(18765, { profile: '', headless: true }) : { context: await chromium.launchPersistentContext('', { channel: 'msedge', headless: true }) }
const page = run.page ?? run.context.pages()[0]
let media
page.on('websocket', ws => {
  if (!ws.url().endsWith('/api/playback/window')) return
  ws.on('framesent', f => {
    const { action, bvid, value, page } = JSON.parse(f.payload)
    info.commands.push({ action, bvid, page, value })
  })
  ws.on('framereceived', f => { const { state } = JSON.parse(f.payload); if (state) media = state })
})
page.on('pageerror', err => info.errors.push(err.name))
page.on('request', request => { if (isLookup(request)) lookups.push(request.url()) })
page.on('response', r => {
  const u = new URL(r.url())
  if (u.origin === 'https://player.bilibili.com' && u.pathname === '/player.html') info.player = { bvid: u.searchParams.get('bvid'), status: r.status() }
})
const dock = page.locator('.music-dock')
const lines = page.locator('.sheet .lyrics li')
const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const shot = name => page.screenshot({ path: join(dir, name + '.png'), animations: 'disabled', style: '.sheet .lyrics li button span {color:transparent!important;background:#ded6f3;border-radius:4px}' })
async function check(name, fn, maxTime = 13500) {
  const end = Date.now() + maxTime
  let last
  while (Date.now() < end) {
    const ui = await page.evaluate(() => {
      const list = document.querySelector('.sheet .lyrics')
      const el = list?.querySelector('[aria-current="true"]')
      return {
        line: el ? Array.from(list.children).indexOf(el) + 1 : null,
        scrolled: list?.scrollTop, position: document.querySelector('#playback-position')?.valueAsNumber, delay: document.querySelector('.sheet output')?.textContent
      }
    })
    const f = desktop && page.frames().find(t => t.url().includes('player.bilibili.com/player.html?'))
    const actual = f ? await f.locator('video').first().evaluate(v => ({ position: v.currentTime, paused: v.paused, duration: v.duration, decoded: v.webkitAudioDecodedByteCount })) : media
    last = { ui, actual }
    if (actual && fn(ui, actual)) {
      info.checks.push({ name, ...last })
      console.log(name, ui.line, ui.position, actual.position)
      return
    }
    await page.waitForTimeout(100)
  }
  throw Error('check ' + name + ' ' + JSON.stringify(last))
}
try {
  page.setDefaultTimeout(22000)
  await page.setViewportSize({ width: 1480, height: 806 })
  if (!desktop) await page.goto(site)
  const input = page.getByRole('searchbox')
  await input.fill('花海 周杰伦 无损音质')
  const [r] = await Promise.all([page.waitForResponse(r => r.url().includes('/api/bilibili/search?')), input.press('Enter')])
  const hit = (await r.json()).videos.find(v => v.bvid === bvid)
  info.search = { status: r.status(), title: hit?.title, author: hit?.author, seconds: hit?.durationSeconds }
  assert(hit && hit.author === '大西洋电台' && hit.durationSeconds === 266)
  const [response] = await Promise.all([
    page.waitForResponse(r => isLookup(r.request()) && r.url().includes('/api/get?')),
    page.locator('.bili-card-title').filter({ hasText: hit.title }).first().click()
  ])
  await btn('暂停', dock).click()
  await check('video connected', (ui, a) => a.paused && a.duration > 263 && Math.abs(ui.position - a.position) < .4)
  assert((await page.title()).includes(hit.title))
  const query = new URL(response.url()).searchParams
  const guess = [query.get('track_name'), query.get('artist_name')]
  info.guess = guess
  assert.deepEqual(guess, ['花海', '周杰伦'])
  info.match = { status: response.status(), url: response.url() }
  assert.equal(response.status(), 200)
  const d = await response.json()
  const stamps = d.syncedLyrics.split(/\r?\n/).map(l => l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*\S/)).filter(Boolean).map(l => 60 * Number(l[1]) + Number(l[2]))
  Object.assign(info.match, { id: d.id, artist: d.artistName, track: d.trackName, album: d.albumName, duration: d.duration, lines: stamps.length, first: stamps[0], last: stamps.at(-1) })
  assert.equal(d.trackName, guess[0]); assert.equal(d.artistName, guess[1]); assert(stamps.length > 10)
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.automatic, binding)
  assert(await page.locator('.sheet').isHidden())
  assert.equal(lookups.length, 1)
  info.autoMatchedWithPanelClosed = true
  await shot('01-match')
  await btn('歌词').click()
  await page.getByText('已自动匹配', { exact: true }).waitFor()
  await lines.nth(stamps.length - 1).waitFor()
  assert.equal(await lines.count(), stamps.length)
  await check('intro has no artificial highlight', (u, a) => a.position < stamps[0] && u.line === null)
  for (const i of [0, Math.floor(stamps.length / 2), stamps.length - 1]) {
    await lines.nth(i).locator('button').click()
    await check('paused line ' + (i + 1), (u, a) => a.paused && u.line === i + 1 && Math.abs(a.position - stamps[i]) < .025 && Math.abs(u.position - stamps[i]) < .025)
    if (i === 0) {
      await btn('播放', dock).click()
      await check('natural next line', (u, a) => !a.paused && u.line === 2 && Math.abs(a.position - stamps[1]) < 1 && Math.abs(u.position - a.position) < .5)
      await btn('暂停', dock).click()
      await check('pause after advance', (u, a) => a.paused && u.line === 2)
    } else if (i < stamps.length - 1) await shot('02-seek-redacted')
  }
  await btn('延后 0.5 秒').click()
  await lines.first().locator('button').click()
  await check('with delay', (u, a) => u.line === 1 && a.paused && Math.abs(a.position - stamps[0] - .5) < .025)
  if (desktop) assert.equal(info.player.bvid, bvid)
  else assert.equal(info.commands[0].bvid, bvid)
  await page.reload()
  const replay = btn('播放 ' + hit.title)
  await replay.click()
  await btn('暂停', dock).click()
  await btn('歌词').click()
  await lines.nth(stamps.length - 1).waitFor()
  info.boundLines = await lines.count()
  assert.equal(info.boundLines, stamps.length)
  await check('saved automatic match and offset', (u, a) => u.delay === '+0.5 秒' && a.paused)
  await btn('重置').click()
  assert.equal(lookups.length, 1)
  await btn('解除绑定').click()
  await btn('确认移除歌词').click()
  await page.getByText('已解除绑定', { exact: true }).waitFor()
  await page.waitForTimeout(800)
  assert.equal(await lines.count(), 0)
  assert.equal(lookups.length, 1)
  const [list] = await Promise.all([
    page.waitForResponse(r => isLookup(r.request()) && r.url().includes('/api/search?')),
    btn('查找歌词').click()
  ])
  assert.equal(list.status(), 200)
  await page.locator('.lyric-match').first().waitFor()
  info.manual = { status: list.status(), candidates: await page.locator('.lyric-match').count() }
  await shot('03-select')
  await page.locator('.lyric-match').first().click()
  await page.getByText('已绑定歌词', { exact: true }).waitFor()
  const chosen = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).lrclibId, binding)
  await page.reload()
  await replay.click()
  await btn('暂停', dock).click()
  await btn('歌词').click()
  await page.getByText('已绑定歌词', { exact: true }).waitFor()
  await page.waitForTimeout(800)
  assert.equal(lookups.length, 2)
  assert.equal(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).lrclibId, binding), chosen)
  info.manual.idAfterReload = chosen
  assert.deepEqual(info.errors, [])
  info.passed = true
} catch (error) {
  info.passed = false; info.failure = error.message.slice(0, 400)
  console.error(info.failure)
  await shot('failed').catch(() => { })
  process.exitCode = 1
} finally {
  info.lookups = lookups
  await writeFile(join(dir, 'report.json'), JSON.stringify(info, null, 2))
  await run.context.close()
}
