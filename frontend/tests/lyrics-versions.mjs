import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openPlayer } from '../desktop/player-window.mjs'

const out = process.argv[2] ?? 'target/lyrics-versions'
await mkdir(out, { recursive: true })
const { page, context } = await openPlayer(18765, { profile: '', headless: true })
const report = { requests: [], responses: [], errors: [] }
const btn = name => page.getByRole('button', { name, exact: true })
const auto = page.getByRole('checkbox', { name: '自动匹配' })
const lyrics = page.locator('.sheet .lyrics li')
const isLookup = r => r.url().startsWith('https://lrclib.net/api/') && r.method() === 'GET'
const play = video => btn('播放 ' + video.title).click()
const snapshot = name => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled',
  style: '.sheet .lyrics li button span {color:transparent!important;background:#ded6f3;border-radius:4px}' })
const key = v => 'music-lyrics-v1:video:' + v.bvid + ':P' + v.page
const binding = video => page.evaluate(k => {
  const b = JSON.parse(localStorage.getItem(k))
  return b && { id: b.lrclibId, automatic: b.automatic, lines: b.lines?.length }
}, key(video))

page.on('pageerror', error => report.errors.push(error.name))
page.on('request', r => { if (isLookup(r)) report.requests.push(r.url()) })
page.on('response', r => { if (isLookup(r.request())) report.responses.push({ url: r.url(), status: r.status() }) })
try {
  page.setDefaultTimeout(22000)
  await page.setViewportSize({ width: 1480, height: 870 })
  const response = await page.request.get('http://127.0.0.1:18765/api/songs')
  assert.equal(response.status(), 200)
  const songs = await response.json()
  const [main, clip] = songs.find(s => s.id === 'qing-hua-ci').recordings.map(r => r.videos[0])
  const other = songs.find(s => s.id === 'jiu-shi-ai-ni').recordings[0].videos[0]
  const local = songs.find(s => s.id === 'mary-little-lamb')
  report.songs = { main: main.bvid, clip: clip.bvid, other: other.bvid }
  const [match] = await Promise.all([
    page.waitForResponse(r => isLookup(r.request()) && r.url().includes('/api/get?')), play(main)
  ])
  assert.equal(match.status(), 200)
  await page.waitForFunction(k => JSON.parse(localStorage.getItem(k))?.automatic, key(main))
  await btn('暂停').click()
  await btn('歌词').click()
  await page.getByText('已自动匹配', { exact: true }).waitFor()
  report.main = await binding(main)
  assert.equal(report.main.id, (await match.json()).id)
  assert.equal(await lyrics.count(), report.main.lines)
  await snapshot('01-mv')
  const [options] = await Promise.all([
    page.waitForResponse(r => isLookup(r.request()) && r.url().includes('/api/search?')), play(clip)
  ])
  assert.equal(options.status(), 200)
  await page.locator('.lyric-match').first().waitFor()
  await btn('暂停').click()
  report.clip = { message: await page.locator('.sheet [role="status"]').innerText(),
    choices: await page.locator('.lyric-match').count(), before: await binding(clip) }
  assert.equal(report.clip.before, null)
  assert.equal(await lyrics.count(), 0)
  assert.equal(report.requests.length, 2)
  await snapshot('02-clip')
  await page.locator('.lyric-match').first().click()
  await page.getByText('已绑定歌词', { exact: true }).waitFor()
  report.clip.chosen = await binding(clip)
  assert.equal(report.clip.chosen.automatic, false)
  assert.deepEqual(await binding(main), report.main)

  await auto.uncheck()
  await page.reload()
  await play(other)
  await btn('暂停').click()
  await btn('歌词').click()
  assert(!await auto.isChecked())
  await btn('查找歌词').waitFor()
  await page.waitForTimeout(950)
  assert.equal(report.requests.length, 2)
  report.disabledAfterReload = true
  // Switch sources as soon as the real HTTP request leaves the browser.
  await Promise.all([page.waitForRequest(isLookup), auto.check()])
  await play(local)
  await btn('歌词').click()
  await lyrics.nth(3).waitFor()
  await page.waitForTimeout(1000)
  assert.equal(await lyrics.count(), 4)
  assert.equal(await auto.count(), 0)
  assert.deepEqual(await binding(main), report.main)
  assert.deepEqual(await binding(clip), report.clip.chosen)
  report.rapidSwitch = { localLines: await lyrics.count(), previousBinding: await binding(other) }
  // Use real search cards: full-width separator, and the singer before a title with an MV suffix.
  report.searchCards = []
  for (const [q, bvid, track, artist] of [
    ['想你的夜 关喆', 'BV1ZAeJzQEHA', '想你的夜', '关喆'],
    ['花海 周杰伦 无损音质', 'BV1iJ411e7ZH', '花海', '周杰伦'],
  ]) {
    const input = page.getByRole('searchbox')
    await input.fill(q)
    const [result] = await Promise.all([page.waitForResponse(r => r.url().includes('/api/bilibili/search?')), input.press('Enter')])
    assert.equal(result.status(), 200)
    const hit = (await result.json()).videos.find(v => v.bvid === bvid)
    assert(hit, 'Video missing from live search: ' + bvid)
    const [lookup] = await Promise.all([
      page.waitForResponse(r => isLookup(r.request()) && r.url().includes('/api/get?')),
      page.locator('.bili-card-title').filter({ hasText: hit.title }).first().click()
    ])
    const query = new URL(lookup.url()).searchParams
    const item = { bvid, seconds: hit.durationSeconds, search: result.status(), lyrics: lookup.status(),
      track: query.get('track_name'), artist: query.get('artist_name') }
    report.searchCards.push(item)
    assert.equal(item.track, track)
    assert.equal(item.artist, artist)
    assert.equal(item.lyrics, 200)
    await btn('暂停').click()
    await btn('歌词').click()
    await page.getByText('已自动匹配', { exact: true }).waitFor()
    item.bound = await binding({ bvid, page: 1 })
    assert.equal(item.bound.id, (await lookup.json()).id)
    assert.equal(item.bound.lines, await lyrics.count())
    await snapshot('03-' + bvid)
  }
  assert.deepEqual(report.errors, [])
  report.passed = true
  console.log(JSON.stringify({ main: report.main, clip: report.clip, rapidSwitch: report.rapidSwitch }))
} catch (error) {
  report.passed = false
  report.failure = error.message.slice(0, 380)
  console.error(report.failure)
  await snapshot('failed').catch(() => {})
  process.exitCode = 1
} finally {
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2))
  await context.close()
}
