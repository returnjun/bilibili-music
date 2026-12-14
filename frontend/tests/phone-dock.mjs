// Touch the actual Bilibili controls. The test can observe the cross-origin
// video through Playwright, the application never reads or scripts its DOM.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices, request, webkit } from 'playwright-core'

const [out = 'target/phone-dock', ip, mode = 'android', localTrack = '小星星'] = process.argv.slice(2)
assert(ip && ['android', 'wechat-ua', 'webkit'].includes(mode))
const port = Number(process.env.PLAYER_TEST_PORT || 18765)
const host = 'http://127.0.0.1:' + port
const site = 'http://' + ip + ':' + port
const headers = { 'X-Music-Player': '1' }
const ios = mode === 'webkit'
const model = devices[ios ? 'iPhone 13' : 'Pixel 7']
const agent = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.115 Mobile Safari/537.36 XWEB/1300317 MicroMessenger/8.0.56.2800(0x28003800) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64'
const report = { mode, localTrack, checks: [], pageErrors: [], providerErrors: [], sockets: [] }
const check = (step, data) => { report.checks.push({ step, data }); console.log(step, JSON.stringify(data)) }
await mkdir(out, { recursive: true })
const browser = ios ? await webkit.launch() : await chromium.launch({ channel:'msedge',
  args: ['--force-device-scale-factor=' + model.deviceScaleFactor] })
const desktop = await request.newContext({ baseURL:host, extraHTTPHeaders:headers })
const page = await browser.newPage({ ...model, isMobile: true, hasTouch: true,
  viewport: { width: 390, height: 844 }, locale:'zh-CN', userAgent: mode === 'wechat-ua' ? agent : model.userAgent })
page.setDefaultTimeout(14000)
page.on('crash', () => { report.crash = true })
page.on('websocket', ws => { if (ws.url().startsWith('ws://' + ip + ':')) report.sockets.push(new URL(ws.url()).pathname) })
page.on('pageerror', err => {
  if (err.message.includes('bilibili.com') && err.message.includes('cross-origin frame')) report.providerErrors.push(err.message)
  else report.pageErrors.push(err.message)
})
const shot = name => page.screenshot({ path:join(out, name+'.png'), scale:'css', animations:'disabled' })
const button = name => page.getByRole('button', { name, exact:true })
const tap = name => button(name).tap()
const dock = page.locator('.music-dock')
const frame = dock.locator('.phone-video')
const player = frame.contentFrame()
const video = player.locator('video').first()
const state = () => video.evaluate(v => ({ time:v.currentTime, paused:v.paused, ready:v.readyState, duration:v.duration,
  muted:v.muted, volume:v.volume, decoded:v.webkitAudioDecodedByteCount, tracks:v.audioTracks?.length, error:v.error?.code }))
async function wait(read, condition, timeout = 17000) {
  const until = Date.now() + timeout
  let result
  do {
    result = await read()
    if (condition(result)) return result
    await page.waitForTimeout(100)
  } while (Date.now() < until)
  throw Error('Condition not reached: ' + JSON.stringify(result))
}
async function start(bvid, from = 0) {
  await wait(() => frame.getAttribute('src'), src => new URL(src).searchParams.get('bvid') === bvid)
  assert.equal(await page.locator('iframe').count(),1)
  assert.equal(await dock.locator('#playback-position').count(),0)
  await video.waitFor({state:'visible'})
  const initial = await wait(state, s => ios || s.ready >= 2)
  if (ios) await page.waitForTimeout(1600)
  if ((await state()).paused) await frame.tap()
  const moving = await wait(state, s => !s.paused && s.ready>=2 && s.time>from+.5 && s.duration>60 &&
    (ios || s.decoded > initial.decoded))
  assert(!moving.muted && moving.volume > 0 && !moving.error)
  check(bvid + ' direct playback', moving)
  return moving
}
async function verifyLayout() {
  const placement = await frame.evaluate(el => {
    const r = el.getBoundingClientRect()
    const top = el.closest('footer').getBoundingClientRect().top
    const main = document.querySelector('.main-view').getBoundingClientRect()
    return { width:innerWidth, height:innerHeight, frame:[r.width,r.height].map(Math.round),
      overflow:document.documentElement.scrollWidth-innerWidth, overlap: Math.round(main.bottom-top),
      visible:r.y>=0 && r.x>=0 && r.bottom<=innerHeight && r.right<=innerWidth &&
        document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === el }
  })
  assert(placement.visible && placement.overflow===0 && placement.overlap===0,JSON.stringify(placement))
  assert(placement.frame[0] >= 288 && placement.frame[1] >= 80)
  return placement
}
let owns = false
try {
  const status = await desktop.get('/api/phone/status')
  assert.equal((await status.json()).url,null,'Existing phone connection, aborting without changes')
  const opened = await desktop.post('/api/phone/open',{data:{ip}})
  assert.equal(opened.status(),200)
  owns = true
  const paired = await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/phone/pair')),
    page.goto(site+'/#pair='+(await opened.json()).code,{waitUntil:'domcontentloaded'})])
  assert.equal(paired[0].status(),200)
  const { speaker, sharing } = await paired[0].json()
  assert(!speaker && !sharing)
  const songs = await page.request.get(site+'/api/songs?q='+encodeURIComponent('就是爱你'))
  const [song] = await songs.json()
  const bvid = 'BV1K54y1W7b9'
  const version = song.recordings.find(item=>item.videos.some(v=>v.bvid===bvid))
  const clip = version.videos.find(v=>v.bvid===bvid)
  assert.equal(songs.status(),200)
  assert.equal(new URL(clip.embedUrl).hostname,'player.bilibili.com')
  check('paired phone and song API', {status:songs.status(), speaker, sharing, name:song.title, versions:song.recordings.length,
    title:clip.title, duration:version.durationSeconds, embedUrl:clip.embedUrl})
  await tap('播放 '+localTrack)
  await wait(()=>page.locator('audio').evaluate(a=>a.currentTime),sec=>sec>.3)
  await tap('播放 '+clip.title)
  assert.equal(await page.locator('.playback-inspector').isVisible(),false)
  assert(await page.locator('audio').evaluate(a=>a.paused && !a.hasAttribute('src')))
  const first = await start(bvid)
  await shot('playing')
  const pause = player.locator('.gsl-play-state:visible').first()
  await pause.tap()
  const paused = await wait(state,s=>s.paused,3000)
  await page.waitForTimeout(530)
  assert(Math.abs((await state()).time-paused.time)<.12)
  const bar = await player.locator('.gsl-progress-bar:visible').first().boundingBox()
  await page.touchscreen.tap(bar.x+bar.width*.58,bar.y+bar.height/2)
  const jumped = await wait(state,s=>Math.abs(s.time/s.duration-.58)<.055 && s.ready>=2)
  await shot('seek')
  if (jumped.paused) await pause.tap()
  const resumed = await wait(state,s=>!s.paused && s.time>jumped.time+.5)
  assert(resumed.time>first.time)
  check('native controls pause, seek and resume',{paused,jumped,resumed})
  const original = await video.elementHandle()
  await tap('打开播放队列')
  await page.locator('.queue-panel').waitFor()
  await tap('打开歌词')
  await page.locator('.sheet').waitFor()
  await tap('关闭播放面板')
  await tap('本地歌单')
  await tap('放大底栏画面')
  await shot('expanded')
  await tap('收起底栏画面')
  const sizes=[]
  for(const [width,height] of [[320,568],[360,800],[412,915],[844,390],[390,844]]) {
    await page.setViewportSize({width,height})
    await page.waitForTimeout(260)
    sizes.push(await verifyLayout())
    if (width===844 || width===320) await shot('width-'+width)
  }
  const continuing = await wait(state,s=>!s.paused && s.time>resumed.time+1)
  assert(await original.evaluate(el=>el.isConnected && el===document.querySelector('video')))
  await original.dispose()
  check('same player across queue, lyrics, library, resize and rotation',{sizes,continuing})
  // Native chrome fades after a few seconds. Verify a normal tap can bring
  // back working controls when the listener returns from another screen.
  await page.waitForTimeout(4600)
  await frame.tap()
  await page.waitForTimeout(400)
  if (!(await state()).paused) await pause.tap()
  const returned = await wait(state,s=>s.paused && s.time>continuing.time+2,3500)
  check('pause after returning to a playing track',returned)
  await shot('return-pause')
  await tap('上一首')
  await frame.waitFor({state:'detached'})
  await wait(()=>page.locator('audio').evaluate(a=>a.currentTime),sec=>sec>.3)
  await dock.locator('#playback-position').waitFor()
  await tap('下一首')
  await start(bvid)
  await tap('曲库')
  await tap('播放 同曲异版 · Awesome Kids Songs 演唱')
  await start('BV1oTHGeGERe')
  await tap('打开歌词')
  await page.getByLabel('选择 LRC 文件').setInputFiles(fileURLToPath(new URL('./mary.lrc',import.meta.url)))
  await page.locator('.sheet .lyrics button:enabled').first().tap()
  await wait(()=>frame.getAttribute('src'),src=>new URL(src).searchParams.get('t')==='15')
  const lyricJump=await start('BV1oTHGeGERe',15)
  assert(lyricJump.time<21)
  await shot('lyrics')
  assert.deepEqual(report.sockets,[])
  assert.deepEqual(report.pageErrors,[])
  check('no PC transport, local ↔ official, second song and lyric jump',{sockets:report.sockets,target:15,actual:lyricJump.time})
} catch (error) {
  report.failure=error.message
  await shot('failure').catch(()=>{})
  console.error(error)
  process.exitCode=1
} finally {
  if(owns) assert((await desktop.post('/api/phone/close',{data:{}})).ok())
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await Promise.all([desktop.dispose(),browser.close()])
}
