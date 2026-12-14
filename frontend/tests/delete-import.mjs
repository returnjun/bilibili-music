import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { openPlayer } from '../desktop/player-window.mjs'

const [mode = 'web', root = 'target/delete-import'] = process.argv.slice(2)
const port = Number(process.env.PLAYER_TEST_PORT || 18765)
const site = 'http://127.0.0.1:' + port
const out = join(root, mode)
const audio = fileURLToPath(new URL('../../music-player-app/src/main/resources/static/media/mary-little-lamb.mp3', import.meta.url))
const lrc = fileURLToPath(new URL('./mary.lrc', import.meta.url))
const originals = await Promise.all([readFile(audio), readFile(lrc)])
await mkdir(out, { recursive: true })
const run = mode === 'desktop' ? await openPlayer(port, { profile: '', headless: true })
  : { context: await chromium.launchPersistentContext('', { channel: 'msedge', headless: true }) }
const page = run.page ?? run.context.pages()[0]
page.setDefaultTimeout(22000)
const report = { site, mode, responses: [], checks: [], errors: [] }
const btn = (name, scope = page) => scope.getByRole('button', { name, exact: true })
const action = name => page.getByRole('menuitem', { name, exact: true })
const videos = page.locator('section[aria-label="已导入的 B 站曲目"] .track-row')
const dock = page.locator('.music-dock')
const dialog = page.getByRole('dialog', { name: '从曲库删除这首歌？' })
const shot = file => page.screenshot({ path: join(out, file + '.png'), animations: 'disabled' })
const library = () => page.evaluate(() => JSON.parse(localStorage.getItem('bilibili-music-library-v2')))
const audioKeys = () => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('music-player-local-audio')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const db = open.result
    const keys = db.transaction('recordings').objectStore('recordings').getAllKeys()
    keys.onsuccess = () => resolve(keys.result)
    keys.onerror = () => reject(keys.error)
    db.close()
  }
}))
const check = (name, data) => {
  console.log(name)
  report.checks.push({ name, ...data })
}
const snapshot = async () => {
  const { videos, queue, playlists, history } = await library()
  return { videos: videos.map(v => v.bvid + ':P' + v.page), queue, history, playlists, audio: await audioKeys(),
    lyrics: await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('music-lyrics-v1:'))),
    current: await dock.locator('.current-track strong').innerText() }
}
page.on('pageerror', e => report.errors.push(e.message))
let connected = false
page.on('websocket', ws => {
  if (!ws.url().endsWith('/api/playback/window')) return
  connected = true
  ws.on('close', () => { connected = false })
})

async function importVideo(bvid, part = 1) {
  await page.locator('#video-input').fill(part === 1 ? bvid : 'https://www.bilibili.com/video/' + bvid + '/?p=' + part)
  const [response] = await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/tracks/resolve')),
    btn('导入曲库').click()])
  const data = await response.json()
  assert.equal(response.status(), 200)
  assert.equal(data.bvid, bvid)
  assert.equal(data.page, part)
  report.responses.push({ status: response.status(), bvid, part, title: data.title })
  await page.locator('#video-input:enabled').waitFor()
}

async function requestDelete() {
  await action('从曲库删除').click()
  await dialog.waitFor()
  assert(await btn('取消', dialog).evaluate(el => el === document.activeElement))
}
async function confirm() {
  await btn('确认删除', dialog).click()
  await dialog.waitFor({ state: 'detached' })
  await page.locator('.playlist-feedback').filter({ hasText: '已从曲库删除' }).waitFor()
}

try {
  await page.setViewportSize({ width: 1472, height: 800 })
  if (mode === 'web') await page.goto(site)
  const response = await page.request.get(site + '/api/songs')
  assert.equal(response.status(), 200)
  const catalog = await response.json()
  const sample = catalog[0].recordings[0].videos[0]
  const key = 'video:' + sample.bvid + ':P1'
  const keep = 'BV1E23n6QEBs'
  const keepKey = 'video:' + keep + ':P1'
  const play = btn('播放 ' + sample.title)
  await play.click({ button: 'right' })
  assert.equal(await action('从曲库删除').count(), 0)
  await page.keyboard.press('Escape')
  for (const name of ['通勤', '晚风']) {
    await play.click({ button: 'right' })
    await page.getByRole('menuitem', { name: /新建歌单/ }).click()
    await page.getByLabel('新歌单名称').fill(name)
    await btn('创建并加入').click()
  }
  await btn('B 站曲目').click()
  await importVideo(keep)
  await videos.nth(1).locator('.track-select').click({ button: 'right' })
  await action('通勤').click()
  await videos.nth(1).locator('.track-select').click({ button: 'right' })
  await action('加入队列').click()
  const row = videos.filter({ hasText: sample.title })
  await row.locator('.track-select').click()
  await btn('暂停', dock).waitFor()
  await btn('歌词').click()
  await page.getByLabel('选择 LRC 文件').setInputFiles(lrc)
  await btn('延后 0.5 秒').click()
  await btn('正在播放').click()
  await page.waitForFunction(() => document.querySelector('#playback-position')?.valueAsNumber > .2)
  const before = await snapshot()
  assert.deepEqual(before.playlists.map(p => p.tracks), [[key, keepKey], [key]])
  assert.deepEqual(before.history, [key])
  assert.deepEqual(before.queue, [keepKey, key])
  assert.deepEqual(before.lyrics, ['music-lyrics-v1:' + key])
  check('real playback, two playlists and bound lyrics', before)
  await row.locator('.track-select').click({ button: 'right' })
  await shot('01-menu')
  await requestDelete()
  const impact = await dialog.innerText()
  assert(impact.includes('2 个歌单') && impact.includes('当前播放将停止') && impact.includes(sample.bvid))
  await shot('02-confirm')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  const more = row.locator('.track-row-actions button')
  await more.click()
  await requestDelete()
  await btn('取消', dialog).click()
  assert(await more.evaluate(el => el === document.activeElement))
  assert.deepEqual(await snapshot(), before)
  check('Escape and Cancel preserve playback, data and focus')
  await more.click()
  await requestDelete()
  await confirm()
  const after = await snapshot()
  assert.deepEqual(after.playlists.map(p => p.tracks), [[keepKey], []])
  assert.deepEqual(after.queue, [keepKey])
  assert.deepEqual(after.history, [])
  assert.deepEqual(after.lyrics, [])
  assert.deepEqual(after.videos, [keep + ':P1'])
  assert.equal(after.current, '未选择曲目')
  assert.equal(await videos.count(), 1)
  await page.waitForFunction(() => !document.querySelector('iframe[src*="player.bilibili.com"]'))
  for (let i = 0; connected && i < 40; i++) await page.waitForTimeout(100)
  assert(!connected)
  await shot('03-deleted')
  check('active video stopped, only its references removed', after)

  await page.reload()
  await play.waitFor()
  assert.deepEqual(await snapshot(), after)
  await play.click({ button: 'right' })
  assert.equal(await action('从曲库删除').count(), 0)
  await page.keyboard.press('Escape')
  await btn('本地歌单').click()
  const [download] = await Promise.all([page.waitForEvent('download'), btn('导出歌单').click()])
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'))
  assert.deepEqual(exported.playlists.map(p => p.tracks), [[keepKey], []])
  assert.deepEqual(exported.videos.map(v => v.bvid), [keep])
  check('reload and exported archive preserve the other song and both playlists')

  await btn('B 站曲目').click()
  await videos.first().locator('.track-select').click({ button: 'right' })
  await action('本地音源').click()
  await page.locator('#attached-audio').setInputFiles(audio)
  await page.locator('#attached-lrc').setInputFiles(lrc)
  await btn('保存音源').click()
  await btn('保存音源').waitFor({ state: 'hidden' })
  await btn('导入音频').click()
  await page.locator('#audio-file').setInputFiles(audio)
  await page.locator('#lrc-file').setInputFiles(lrc)
  await btn('将本地音频加入队列').click()
  const local = page.locator('.queue-panel .track-row').filter({ hasText: 'mary-little-lamb' })
  await local.locator('.track-select').click()
  await btn('暂停', dock).waitFor()
  const localKey = (await library()).queue.find(k => k.startsWith('local:'))
  assert(localKey)
  assert.deepEqual(await audioKeys(), [localKey, keepKey])
  const position = await page.locator('audio').evaluate(el => el.currentTime)
  await videos.first().locator('.track-select').click({ button: 'right' })
  await requestDelete()
  assert((await dialog.innerText()).includes('音频副本'))
  await confirm()
  assert.equal(await videos.count(), 0)
  assert.deepEqual(await audioKeys(), [localKey])
  assert(await page.locator('audio').evaluate((el, t) => !el.paused && el.currentTime > t, position))
  check('deleting an attached video keeps the other copy playing', await snapshot())
  await local.locator('.track-select').click({ button: 'right' })
  await action('通勤').click()
  await page.locator('.sidebar-list-item').filter({ hasText: '通勤' }).click()
  await btn('移除 mary-little-lamb', page.locator('.playlist-detail')).click()
  assert.deepEqual((await library()).playlists[0].tracks, [])
  assert.deepEqual(await audioKeys(), [localKey])
  assert.deepEqual((await library()).queue, [localKey])
  check('playlist removal leaves the library and queue intact')
  await local.locator('.track-select').click({ button: 'right' })
  await action('通勤').click()
  const input = page.getByRole('searchbox')
  await input.fill('mary-little-lamb')
  await input.press('Enter')
  const result = page.locator('.music-result-row').filter({ hasText: 'mary-little-lamb' })
  await result.locator('.music-result-save').click()
  const matches = await page.locator('.music-result-row').count()
  assert.equal(await action('从曲库删除').count(), 0)
  await page.keyboard.press('Escape')
  await result.locator('.music-result-more').click()
  await requestDelete()
  await confirm()
  // The filename also matches the bundled song. Only the imported copy should disappear.
  await result.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.music-result-row').count(), matches - 1)
  assert(await play.isVisible())
  assert.equal(await btn('我的曲库').getAttribute('aria-pressed'), 'true')
  assert(await page.locator('audio').evaluate(el => el.paused && !el.hasAttribute('src')))
  assert.deepEqual(await audioKeys(), [])
  assert.deepEqual(await Promise.all([readFile(audio), readFile(lrc)]), originals)
  const empty = await snapshot()
  assert.deepEqual([empty.queue, empty.history, ...empty.playlists.map(p => p.tracks)], [[], [], [], []])
  await page.reload()
  await play.waitFor()
  assert.deepEqual(await snapshot(), empty)
  check('local audio and LRC removed from browser only, no stale entries after reload', empty)

  await btn('B 站曲目').click()
  const multi = 'BV17F411T7Ao'
  await importVideo(multi)
  await importVideo(multi, 2)
  await page.setViewportSize({ width: 390, height: 640 })
  await videos.nth(1).locator('.track-row-actions button').click()
  await requestDelete()
  assert((await dialog.innerText()).includes(multi + ' · P2'))
  await shot('04-part')
  await confirm()
  assert.deepEqual((await snapshot()).videos, [multi + ':P1'])
  await page.reload()
  await page.setViewportSize({ width: 1472, height: 800 })
  await btn('B 站曲目').click()
  await videos.first().waitFor()
  assert.equal(await videos.count(), 1)
  assert.deepEqual((await snapshot()).videos, [multi + ':P1'])
  check('narrow viewport, deleting only P2 leaves P1 intact')
  await importVideo(multi, 2)
  assert.deepEqual((await snapshot()).videos, [multi + ':P1', multi + ':P2'])
  check('re-importing the removed version restores only that entry')
  await input.fill(multi.slice(2))
  await input.press('Enter')
  const copies = page.locator('.music-result-row')
  await copies.nth(1).waitFor()
  assert.equal(await copies.count(), 2)
  for (const part of [2, 1]) {
    await copies.last().locator('.music-result-more').click()
    await requestDelete()
    assert((await dialog.innerText()).includes(multi + ' · P' + part))
    await confirm()
  }
  await page.locator('.owned-library-empty').waitFor()
  assert.equal(await btn('我的曲库').getAttribute('aria-pressed'), 'true')
  check('deleting the last local match stays in the library')
  const final = await page.request.get(site + '/api/songs')
  assert.equal(final.status(), 200)
  assert.deepEqual(await final.json(), catalog)
  assert.deepEqual(report.errors, [])
  check('server catalog unchanged', { status: final.status(), songs: catalog.length })
} catch (err) {
  report.failure = String(err)
  await shot('failure').catch(() => {})
  throw err
} finally {
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2))
  await run.context.close()
}
