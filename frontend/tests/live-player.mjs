// Real HTTP + Edge + the public official player. Run against a locally started build.
import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright-core'
import { openPlayer } from '../desktop/player-window.mjs'

const port = Number(process.argv[2] || '18765')
const origin = 'http://127.0.0.1:' + port
const out = resolve(process.argv[3] || '../target/live-player-' + port)
const mode = process.argv[4] || 'all'
const report = { origin, mode, startedAt: new Date().toISOString(), pageErrors: [], api: {}, cases: {} }
const exact = 'BV1Exv8ecEuq'
const official = 'https://player.bilibili.com'
const iframe = 'iframe[title="B 站官方播放器"]'
const position = '#playback-position'
const library = page => page.evaluate(() => JSON.parse(localStorage.getItem('bilibili-music-library-v2')))
const click = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' }).click()
const shot = (page, name) => page.screenshot({ path: resolve(out, name + '.png'), animations: 'disabled' })
const dock = page => page.locator('.music-dock')
async function pickMode(page, mode) {
  const labels = { order: '顺序播放', list: '歌单循环', one: '单曲循环', shuffle: '随机循环' }
  await dock(page).locator('.playback-mode').click()
  await page.getByRole('menuitemradio', { name: labels[mode], exact: true }).click()
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(read, test, label, timeout = 18000) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    last = await read()
    if (test(last)) return last
    await wait(120)
  }
  throw new Error(label + ' — ' + JSON.stringify(last))
}
async function readRange(page, selector = position) {
  return page.locator(selector).evaluate(el => ({ position: el.valueAsNumber, max: Number(el.max), disabled: el.disabled }))
}
async function dragRange(page, seconds, selector = position) {
  const range = await readRange(page, selector)
  assert(!range.disabled && seconds < range.max && seconds >= 0)
  const box = await page.locator(selector).boundingBox()
  const x = value => box.x + 6 + (box.width - 12) * value / range.max
  const y = box.y + box.height / 2
  await page.mouse.move(x(range.position), y)
  await page.mouse.down()
  await page.mouse.move(x(seconds), y, { steps: 15 })
  await page.mouse.up()
}
async function readMedia(frame, selector = 'video') {
  return frame.locator(selector).first().evaluate(v => ({ position: v.currentTime, duration: v.duration, paused: v.paused,
    ready: v.readyState, decoded: v.webkitAudioDecodedByteCount, volume: v.volume, muted: v.muted }))
}
async function checkSync(page, frame, time, paused, delta = 2) {
  const actual = await until(() => readMedia(frame), s => s.paused === paused && s.ready >= 2 &&
    Math.abs(s.position - time) < delta && s.decoded > 0, 'official video')
  const slider = await until(() => readRange(page), r => Math.abs(r.position - actual.position) < 0.85, 'dock')
  assert(Math.abs(slider.max - actual.duration) < 0.01)
  await dock(page).getByRole('button', { name: paused ? '播放' : '暂停', exact: true }).waitFor()
  return { actual, slider }
}
async function search(page, query) {
  const input = page.getByRole('searchbox')
  await input.fill(query)
  const [response] = await Promise.all([
    page.waitForResponse(r => {
      const url = new URL(r.url())
      return url.pathname === '/api/songs' && url.searchParams.get('q') === query
    }),
    input.press('Enter'),
  ])
  assert.equal(response.status(), 200)
  return response.json()
}
async function openExact(page) {
  const songs = await search(page, '青花瓷')
  const clip = songs.flatMap(s => s.recordings).flatMap(r => r.videos).find(v => v.bvid === exact)
  assert(clip)
  report.api.catalog = { status: 200, clip }
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(official + '/player.html?bvid=' + exact)),
    click(page, '播放 ' + clip.title),
  ])
  assert.equal(response.status(), 200)
  report.api.official = { url: response.url(), status: response.status() }
  const frame = await (await page.locator(iframe).elementHandle()).contentFrame()
  await frame.waitForURL(url => url.origin === official && url.searchParams.get('bvid') === exact)
  return frame
}
async function additions(page) {
  const log = report.cases.playlist = {}
  let resolveRequests = 0
  page.on('request', req => { if (req.url() === origin + '/api/tracks/resolve') resolveRequests++ })
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(origin + '/api/bilibili/search?')),
    search(page, '明天你好'),
  ])
  const body = await response.json()
  report.api.search = { status: response.status(), query: body.query, total: body.total, first: body.videos?.slice(0, 5), detail: body.detail }
  assert.equal(response.status(), 200, body.detail)
  assert(body.videos.length > 4)
  const cards = page.locator('.bili-card:not(.skeleton)')
  const first = cards.first()
  await first.locator('.bili-cover').click({ button: 'right', position: { x: 20, y: 14 } })
  await page.getByRole('menuitem', { name: /新建歌单/ }).click()
  await page.getByLabel('新歌单名称').fill('通勤')
  await click(page, '创建并加入')
  const target = page.locator('.sidebar-list-item').filter({ hasText: '通勤' })
  await target.waitFor()
  const keys = body.videos.map(v => 'video:' + v.bvid + ':P' + v.page)
  const saved = async count => until(() => library(page), l => l.playlists[0]?.tracks.length === count, 'playlist length ' + count, 5000)
  await saved(1)
  await cards.nth(1).locator('.bili-card-title').click({ button: 'right' })
  await page.locator('.bili-card img').first().evaluate(img => img.decode().catch(() => {}))
  await shot(page, '01-context-menu')
  await page.getByRole('menuitem', { name: '通勤', exact: true }).click()
  await saved(2)
  async function drag(from, image) {
    const src = await from.boundingBox()
    const dst = await target.boundingBox()
    await page.mouse.move(src.x + src.width * .22, src.y + src.height / 2)
    await page.mouse.down()
    try {
      await page.mouse.move(dst.x + 32, dst.y + dst.height / 2, { steps: 24 })
      await page.mouse.move(dst.x + 34, dst.y + dst.height / 2)
      await target.locator('.drop-label').filter({ hasText: '松开加入' }).waitFor({ timeout: 4500 })
      if (image) await shot(page, image)
    } finally { await page.mouse.up() }
  }
  await drag(cards.nth(2).locator('.bili-cover'), '02-drag-cover')
  await saved(3)
  await drag(cards.nth(3).locator('.bili-card-title'))
  await saved(4)
  await cards.nth(4).locator('.bili-more').click()
  await page.getByRole('menuitem', { name: '通勤', exact: true }).click()
  await saved(5)
  await drag(first.locator('.bili-card-title'))
  await page.locator('.playlist-feedback').filter({ hasText: '已在' }).waitFor()
  assert.equal(resolveRequests, 0, 'native card actions must not depend on metadata resolution')
  log.extraNetworkLookups = resolveRequests
  log.beforeReload = (await library(page)).playlists[0]
  assert.deepEqual(log.beforeReload.tracks, keys.slice(0, 5))
  await page.reload()
  await target.click()
  const items = page.locator('.playlist-detail .track-select strong')
  await items.nth(4).waitFor()
  const stored = await library(page)
  log.afterReload = stored.playlists[0]
  log.visible = await items.allTextContents()
  assert.deepEqual(log.beforeReload, log.afterReload)
  assert.deepEqual(log.visible, body.videos.slice(0, 5).map(v => v.title))
  for (const [index, clip] of stored.videos.entries()) {
    const video = body.videos[index]
    assert.equal(clip.artist, video.author)
    assert.equal(clip.coverUrl, video.coverUrl)
    assert.equal(clip.durationSeconds, video.durationSeconds)
  }
  await shot(page, '03-saved-playlist')
  const [download] = await Promise.all([page.waitForEvent('download'), click(page, '导出歌单')])
  await download.saveAs(resolve(out, 'playlist.json'))
}
async function desktop(page) {
  const log = report.cases.desktop = {}
  if (report.cases.playlist) {
    await click(page, '本地歌单')
    const file = page.locator('input[aria-label="选择歌单备份"]')
    await file.setInputFiles(resolve(out, 'playlist.json'))
    await page.locator('.playlist-detail .track-row').nth(4).waitFor()
    await file.setInputFiles(resolve(out, 'playlist.json'))
    await page.locator('.playlist-feedback').filter({ hasText: '已合并' }).waitFor()
    log.transferred = (await library(page)).playlists
    assert.equal(log.transferred.length, 1)
    assert.deepEqual(log.transferred[0].tracks, report.cases.playlist.afterReload.tracks)
    await page.locator('.playlist-detail .track-select').first().click()
    const imported = await (await page.locator(iframe).elementHandle()).contentFrame()
    await imported.waitForURL(url => url.searchParams.get('bvid') === report.api.search.first[0].bvid)
    log.importedPlayback = await until(() => readMedia(imported), s => s.position > 0.3 && s.decoded > 0 && !s.paused,
      'playing imported search result')
    await page.reload()
  }
  const frame = await openExact(page)
  await page.getByText('底栏已同步', { exact: false }).waitFor()
  await frame.evaluate(() => {
    window.seekCommands = []
    window.addEventListener('message', e => {
      if (e.source === parent && e.data?.type === 'music-player:transport-command' && e.data.action === 'seek') {
        window.seekCommands.push(e.data.value)
      }
    })
  })
  log.start = await until(() => readMedia(frame), s => s.position > .3 && !s.paused && s.decoded > 0, 'playback started')
  const first = await readRange(page)
  await wait(1800)
  const beforeDrag = await readMedia(frame)
  const second = await readRange(page)
  log.untouched = { first, second, beforeDrag }
  assert(second.position > first.position + 1 && Math.abs(second.position - beforeDrag.position) < .65)
  await dragRange(page, 45)
  log.playingSeek = await checkSync(page, frame, 45, false)
  await click(dock(page), '暂停')
  await until(() => readMedia(frame), s => s.paused, 'dock pause')
  await dragRange(page, 95)
  log.pausedSeek = await checkSync(page, frame, 95, true)
  await wait(700)
  assert.equal((await readMedia(frame)).position, log.pausedSeek.actual.position)
  log.seekCommands = await frame.evaluate(() => window.seekCommands)
  assert.equal(log.seekCommands.length, 2, 'one seek per drag')
  assert(Math.abs(log.seekCommands[0] - 45) < 1 && Math.abs(log.seekCommands[1] - 95) < 1)
  await shot(page, '04-paused-at-95')
  await dragRange(page, 0.4, '#playback-volume')
  log.volume = await until(() => readMedia(frame), s => Math.abs(s.volume - .4) < .04 && !s.muted, 'volume')
  await click(dock(page), '静音')
  await until(() => readMedia(frame), s => s.muted, 'mute')
  await click(dock(page), '取消静音')
  await until(() => readMedia(frame), s => !s.muted, 'unmute')
  await click(page, '展开官方播放器')
  const enlarged = await page.locator(iframe).boundingBox()
  const nativeToggle = async () => {
    await page.mouse.move(enlarged.x + 60, enlarged.y + enlarged.height - 12)
    await frame.locator('.bpx-player-ctrl-play').first().click()
  }
  await nativeToggle()
  await wait(850)
  log.officialResume = await checkSync(page, frame, 96, false, 3)
  await nativeToggle()
  log.officialPause = await checkSync(page, frame, 96, true, 3)
  await page.mouse.move(enlarged.x + 60, enlarged.y + enlarged.height - 12)
  const line = await frame.locator('.bpx-player-progress').first().boundingBox()
  assert(line && line.width > 40)
  await page.mouse.click(line.x + line.width * 0.64, line.y + line.height * 0.5)
  // The official UI may resume playback after it handles a timeline click.
  const afterNativeClick = await until(() => readMedia(frame), s => s.ready >= 3 &&
    Math.abs(s.position - s.duration * .64) < 4, 'official timeline jump')
  log.officialSeek = await checkSync(page, frame, log.start.duration * .64, afterNativeClick.paused, 4)
  if (!log.officialSeek.actual.paused) {
    await click(dock(page), '暂停')
    await until(() => readMedia(frame), s => s.paused, 'pause after official seek')
  }
  // Confirm both the native clock and the dock have settled at the new time.
  await dock(page).getByRole('button', { name: '播放', exact: true }).waitFor()
  const stopped = await readMedia(frame)
  await wait(700)
  log.afterOfficialPause = await checkSync(page, frame, stopped.position, true, .1)
  assert(Math.abs(log.afterOfficialPause.slider.position - stopped.position) < .02)
  log.clocks = {
    official: await frame.locator('.bpx-player-ctrl-time-current, .bpx-player-ctrl-time-duration').allTextContents(),
    dock: await dock(page).locator('.music-dock-seek > span').allTextContents(),
  }
  assert.equal(log.clocks.official.length, 2)
  assert.deepEqual(log.clocks.dock, log.clocks.official)
  await shot(page, '05-official-seek-sync')
  await click(page, '收起官方播放器')
  await search(page, '小星星')
  const local = page.getByRole('button', {name: '播放 小星星', exact: true})
  await local.click({button:'right'})
  await page.getByRole('menuitem',{name:'加入队列',exact:true}).click()
  await dragRange(page, log.start.duration - 2.5)
  await click(dock(page),'播放')
  await until(() => readMedia(page, 'audio'), s => !s.paused && s.decoded > 0 && s.position > 0, 'automatic next')
  assert.equal(await page.locator(iframe).count(), 0)
  await click(dock(page),'暂停')
  await dragRange(page, 12)
  log.local = await until(() => readMedia(page, 'audio'), s => Math.abs(s.position-12) < .5 && s.paused, 'local seek')
  assert.equal(log.local.volume, log.volume.volume)
  log.history = (await library(page)).history
  assert.equal(log.history[1], 'video:' + exact + ':P1')
  await shot(page, '06-local-audio')
}
async function biliPair(page) {
  const log = report.cases.biliPair = { loads: [], commands: [], ended: [], connections: 0 }
  let sample
  let currentToken
  page.on('websocket', ws => {
    if (!ws.url().endsWith('/api/playback/window')) return
    log.connections++
    ws.on('framesent', ({payload}) => {
      const command=JSON.parse(String(payload))
      if (command.action==='load') {
        log.loads.push(command.bvid)
        currentToken=command.token
        sample=null
      } else log.commands.push(command.action)
    })
    ws.on('framereceived', ({payload}) => {
      const {state,token}=JSON.parse(String(payload))
      if (!state || token!==currentToken) return
      if (state.ended && !sample?.ended) log.ended.push(state.position)
      sample=state
    })
  })
  const songs=await search(page,'就是爱你')
  const first=songs.flatMap(song=>song.recordings).flatMap(r=>r.videos).find(v=>v.bvid==='BV19T411Z7DU')
  assert(first)
  await page.getByRole('button',{name:'播放 '+first.title,exact:true}).click({button:'right'})
  await page.getByRole('menuitem',{name:/新建歌单/}).click()
  await page.getByLabel('新歌单名称').fill('test')
  await click(page,'创建并加入')
  const [response]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/bilibili/search?')),search(page,'想你的夜')])
  const result=await response.json()
  const second=result.videos.find(v=>v.bvid==='BV1ZAeJzQEHA')
  assert(second)
  log.search={status:response.status(),count:result.videos.length,second}
  await page.locator('.bili-card').filter({hasText:second.title}).click({button:'right'})
  await page.getByRole('menuitem',{name:'test',exact:true}).click()
  await page.locator('.sidebar-list-item').filter({hasText:'test'}).click()
  await pickMode(page, 'list')
  await page.locator('.playlist-detail .track-select').last().click()
  const listen = async (num, bvid) => {
    await until(()=>log.loads.length,count=>count===num,'load count')
    assert.equal(log.loads.at(-1),bvid)
    await until(()=>sample,m=>m && m.position>.25 && !m.paused && m.seekable,'native timeline')
    await dock(page).getByRole('button',{name:'暂停',exact:true}).waitFor()
    const a=await readRange(page)
    await wait(2100)
    const b=await readRange(page)
    assert(b.position>a.position+1 && Math.abs(b.position-sample.position)<.7)
    return {bvid,first:a.position,after:b.position,actual:sample.position,max:b.max}
  }
  log.open=await listen(1,second.bvid)
  assert.equal(log.commands.length,0)
  await shot(page,'13-bili-first-open')
  await click(dock(page),'暂停')
  await until(()=>sample,m=>m.paused,'web pause')
  await dragRange(page,95)
  await until(()=>sample,m=>m.paused && Math.abs(m.position-95)<1,'web pause seek')
  log.paused={native:sample,range:await readRange(page)}
  await click(dock(page),'播放')
  await until(()=>sample,m=>!m.paused && m.position>95.3,'web resume')
  await dragRange(page,log.open.max-2.5)
  log.wrapped=await listen(2,first.bvid)
  await shot(page,'14-bili-wrapped')
  await dragRange(page,log.wrapped.max-2.5)
  log.forward=await listen(3,second.bvid)
  assert.equal(log.ended.length,2)
  assert.equal(log.connections,1)
  await page.setViewportSize({width:390,height:844})
  await until(()=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),Boolean,'narrow viewport')
  await shot(page,'15-small-window')
}
async function cycles(page) {
  const log = report.cases.cycles = { sent: [], ended: [], shuffle: [], sockets: 0 }
  let sample
  let playingToken
  page.on('websocket', ws => {
    if (!ws.url().endsWith('/api/playback/window')) return
    log.sockets++
    ws.on('framesent', ({payload}) => {
      const command = JSON.parse(String(payload))
      if (command.action === 'load') { playingToken = command.token; sample = null }
      log.sent.push([command.action, command.bvid ?? command.value])
    })
    ws.on('framereceived', ({payload}) => {
      const {state,token} = JSON.parse(String(payload))
      if (token !== playingToken || !state) return
      if (state.ended && !sample?.ended) log.ended.push(state.position)
      sample = state
    })
  })
  const picker = dock(page).locator('.playback-mode')
  async function choose(value) {
    await pickMode(page, value)
    await until(()=>library(page),l=>l.playbackMode===value,'persist mode')
  }
  const songs = await search(page, '青花瓷')
  const clip = songs.flatMap(s => s.recordings).flatMap(r => r.videos).find(v => v.bvid === exact)
  const titles = [clip.title, '小星星', '玛丽有只小羊羔']
  for (const [index, title] of titles.entries()) {
    if (index) await search(page, title)
    await page.getByRole('button', {name:'播放 ' + title,exact:true}).click({button:'right'})
    if (!index) {
      await page.getByRole('menuitem',{ name:/新建歌单/ }).click()
      await page.getByLabel('新歌单名称').fill('通勤')
      await click(page,'创建并加入')
    } else await page.getByRole('menuitem',{name:'通勤',exact:true}).click()
    await until(()=>library(page),l=>l.playlists[0]?.tracks.length===index+1,'add via menu')
  }
  await page.locator('.sidebar-list-item').filter({hasText:'通勤'}).click()
  const rows=page.locator('.playlist-detail .track-select')
  const selected=()=>dock(page).locator('.current-track strong').textContent()
  const waitPlaying = async () => {
    await dock(page).getByRole('button',{name:'暂停',exact:true}).waitFor()
    await page.getByLabel('播放进度',{exact:true}).waitFor()
    return until(()=>readRange(page),r=>r.position>.2 && r.position<12,'new track moving')
  }
  const goToEnd = async () => {
    const range=await readRange(page)
    await dragRange(page,range.max-2.3)
    await until(()=>readRange(page),r=>r.position>r.max-4,'actual jump before end')
  }
  await rows.first().click()
  log.before=await waitPlaying()
  log.initialState=sample
  await wait(2300)
  log.after=await readRange(page)
  log.actual=sample
  assert(log.after.position>log.before.position+1 && Math.abs(log.after.position-sample.position)<.65)
  assert.deepEqual(log.sent.map(item=>item[0]),['load'])
  assert(!sample.paused && sample.seekable)
  assert.equal(await page.locator(iframe).count(),0)
  await shot(page,'08-first-open')
  await choose('one')
  await goToEnd()
  log.repeat=await waitPlaying()
  assert.equal(await selected(),titles[0])
  assert.equal(log.sent.filter(v=>v[0]==='restart').length,1)
  assert.equal(log.ended.length,1)
  await shot(page, '09-repeat')
  await choose('list')
  await goToEnd()
  await until(selected,t=>t===titles[1],'Bilibili to local')
  await waitPlaying()
  await rows.last().click()
  await waitPlaying()
  await goToEnd()
  await until(selected,t=>t===titles[0],'playlist wrap')
  log.wrap=await waitPlaying()
  await shot(page,'10-wrap')
  await choose('shuffle')
  log.queue=(await library(page)).queue
  log.shuffle.push(await selected())
  for(let i=0;i<5;i++) {
    const previous=log.shuffle.at(-1)
    const predicted=await page.locator('.up-next-card small').innerText()
    if(i===0 || i===2) await goToEnd()
    else await click(dock(page),'下一首')
    const now=await until(selected,t=>t!==previous,'different shuffle neighbour')
    assert.equal(now,predicted)
    log.shuffle.push(now)
    await waitPlaying()
  }
  for(const start of [0,3]) assert.deepEqual([...log.shuffle.slice(start,start+3)].sort(), [...titles].sort())
  assert.notDeepEqual(log.shuffle.slice(0,3),log.shuffle.slice(3))
  await click(dock(page),'上一首')
  await until(selected,t=>t===log.shuffle.at(-2),'shuffle back')
  await waitPlaying()
  await click(dock(page),'下一首')
  await until(selected,t=>t===log.shuffle.at(-1),'shuffle forward')
  await waitPlaying()
  assert.deepEqual((await library(page)).queue,log.queue)
  await shot(page,'11-shuffle')
  await page.reload()
  assert.equal(await picker.getAttribute('data-mode'),'shuffle')
  log.restored=await picker.getAttribute('data-mode')
  await choose('one')
  await page.locator('.sidebar-list-item').filter({hasText:'通勤'}).click()
  await rows.last().click()
  await waitPlaying()
  await goToEnd()
  log.localRepeat=await waitPlaying()
  assert.equal(await selected(),titles[2])
  await choose('order')
  await goToEnd()
  await until(()=>readMedia(page,'audio'),m=>m.paused && m.position>=m.duration-.02,'stop at final track')
  assert.equal(await selected(),titles[2])
  log.stop=await readMedia(page,'audio')
  log.history=(await library(page)).history
  await shot(page,'12-stop')
}
async function browserOnly(page) {
  const log = report.cases.web = {}
  let embeds = 0
  page.on('request', r => { if (r.url().startsWith(official + '/player.html?')) embeds++ })
  const songs = await search(page, '青花瓷')
  const clip = songs.flatMap(s => s.recordings).flatMap(r => r.videos).find(v => v.bvid === exact)
  await click(page, '播放 ' + clip.title)
  await page.getByText('底栏已同步 · B 站后台播放').waitFor()
  await click(page, '仅在网页视频内播放')
  const oldFrame = await (await page.locator(iframe).elementHandle()).contentFrame()
  await oldFrame.waitForURL(url => url.origin === official && url.searchParams.get('bvid') === exact)
  log.initial = await until(() => readMedia(oldFrame), s => s.ready > 1 && s.decoded > 0, 'official source')
  await page.getByLabel('选择 B 站起播位置').waitFor()
  await dragRange(page, 73)
  const frame = await until(() => page.frames().find(f => f.url().startsWith(official) && f !== oldFrame), Boolean, 'new iframe')
  log.jumpUrl = frame.url()
  const target = Number(new URL(frame.url()).searchParams.get('t'))
  assert(Math.abs(target - 73) <= 1)
  log.after = await until(() => readMedia(frame), s => s.ready > 1 && s.position >= target - 0.3 && s.decoded > 0, 'web seek')
  assert(Math.abs(log.after.position - target) < 3)
  assert.equal(embeds, 2, 'one initial document and one committed jump')
  log.embeds = embeds
  await shot(page, '07-web-seek')
}
async function background(page) {
  const log = report.cases.background = { popups: 0 }
  page.on('popup', () => { log.popups++ })
  await click(page, '本地歌单')
  for (const name of ['test', 'ktv']) {
    await page.getByLabel('新歌单名称').fill(name)
    await click(page, '新建歌单')
  }
  await page.locator('.playlist-button.selected').filter({ hasText: 'ktv' }).waitFor()
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().startsWith(origin + '/api/bilibili/search?')),
    search(page, '天天 陶喆'),
  ])
  const data = await response.json()
  assert.equal(response.status(), 200, data.detail)
  const video = data.videos.find(v => v.bvid === 'BV1qLKN6FEDb')
    ?? data.videos.find(v => v.title.includes('天天') && v.durationSeconds > 90)
  assert(video, 'expected a playable 天天 result')
  report.api.background = { status: response.status(), query: data.query, total: data.total, video }
  const cards = page.locator('.bili-card:not(.skeleton)')
  const card = cards.filter({ hasText: video.title }).first()
  await card.waitFor()
  log.cardCount = await cards.count()
  log.quickAddButtons = await cards.getByRole('button', { name: /^(已)?加入/ }).count()
  assert.equal(log.quickAddButtons, 0)
  assert.equal(await cards.locator('.bili-add').count(), 0)
  const playlists = async () => (await library(page)).playlists.map(({ name, tracks }) => ({ name, tracks }))
  const input = page.getByRole('searchbox')
  await input.fill(video.sourceUrl)
  await input.press('Enter')
  const picker = page.getByRole('dialog', { name: '加入歌单' })
  await picker.getByLabel('目标歌单').waitFor()
  await click(picker, '取消')
  await picker.waitFor({ state: 'hidden' })
  log.cancelledImport = await playlists()
  assert.deepEqual(log.cancelledImport, [{ name: 'test', tracks: [] }, { name: 'ktv', tracks: [] }])
  await input.fill(data.query)
  await cards.locator('img').evaluateAll(images => Promise.allSettled(images
    .filter(img => img.getBoundingClientRect().top < window.innerHeight).map(img => img.decode())))
  await card.locator('.bili-cover').click({ button: 'right' })
  const menu = page.getByRole('menu')
  await menu.getByRole('menuitem', { name: 'ktv', exact: true }).waitFor()
  await shot(page, '16-choose-playlist')
  await menu.getByRole('menuitem', { name: 'test', exact: true }).click()
  const expected = [{ name: 'test', tracks: ['video:' + video.bvid + ':P' + video.page] }, { name: 'ktv', tracks: [] }]
  log.stored = await until(playlists, items => items[0].tracks.length === 1, 'right-click add')
  assert.deepEqual(log.stored, expected)
  await card.locator('.bili-cover-play').click()
  await page.getByText('底栏已同步 · B 站后台播放', { exact: true }).waitFor()
  await dock(page).getByRole('button', { name: '暂停', exact: true }).waitFor()
  log.start = await readRange(page)
  log.moving = await until(() => readRange(page), value => value.position > log.start.position + 1, 'first play')
  if (process.platform === 'win32') {
    const script = fileURLToPath(new URL('./inspect-background.ps1', import.meta.url))
    const { stdout } = await promisify(execFile)('powershell.exe',
      ['-NoProfile', '-File', script, '-Port', String(port)], { windowsHide: true, timeout: 20000 })
    log.browser = JSON.parse(stdout)
    assert(log.browser.headless && !log.browser.hasWindow && !log.browser.forcedMute, stdout)
  }
  assert.equal(await page.locator(iframe).count(), 0)
  assert.equal(await page.getByText('显示播放小窗').count(), 0)
  assert.equal(page.context().pages().length, 1)
  assert.equal(page.url(), origin + '/')
  await shot(page, '17-background-playing')
  await click(dock(page), '暂停')
  await dock(page).getByRole('button', { name: '播放', exact: true }).waitFor()
  assert.equal(log.popups, 0)
  await page.reload()
  await page.locator('.sidebar-list-item').filter({ hasText: 'test' }).click()
  await page.locator('.playlist-detail .track-select strong').filter({ hasText: video.title }).waitFor()
  log.reloaded = await playlists()
  assert.deepEqual(log.reloaded, expected)
  await shot(page, '18-playlist-reloaded')
}
await mkdir(out, { recursive: true })
try {
  const resolved = await fetch(origin + '/api/tracks/resolve', {method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({input:exact,lookupTitle:true})})
  report.api.resolve = { status: resolved.status, body: await resolved.json() }
  assert.equal(resolved.status, 200)
  assert.equal(report.api.resolve.body.bvid, exact)
  const cases = { playlist: additions, desktop, web: browserOnly, cycles, biliPair, background }
  for (const name of (mode === 'all' ? Object.keys(cases) : [mode])) {
    const session = name === 'desktop' ? await openPlayer(port, { profile: '', headless: !process.env.MUSIC_PLAYER_TEST_WINDOW })
      : { context: await chromium.launchPersistentContext('', { channel:'msedge', headless:true }) }
    const page = session.page ?? session.context.pages()[0]
    try {
      page.setDefaultTimeout(20000)
      page.on('pageerror', error => report.pageErrors.push(error.message))
      if (!session.page || !process.env.MUSIC_PLAYER_TEST_WINDOW) await page.setViewportSize({ width: 1500, height: 955 })
      if (!session.page) await page.goto(origin)
      await cases[name](page)
      console.log('passed',name)
    } catch(error) {
      await shot(page, 'failed-' + name).catch(() => {})
      throw error
    } finally { await session.context.close() }
  }
  assert.deepEqual(report.pageErrors, [])
  report.passed = true
} catch(error) {
  console.error(error)
  report.error = error.stack
  process.exitCode = 1
} finally {
  await writeFile(resolve(out,'report.json'), JSON.stringify(report, null, 2) + '\n')
}
