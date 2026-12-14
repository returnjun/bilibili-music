import { chromium, devices, webkit } from 'playwright-core'
import assert from 'node:assert/strict'
import jsQR from 'jsqr'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [out = 'target/mobile', address, model = 'Pixel 7', engine = 'msedge', audioTest = 'all'] = process.argv.slice(2)
if (!['msedge','webkit'].includes(engine) || !['all','catalog'].includes(audioTest) || !devices[model]) throw Error('Invalid browser, audio scope or device model.')
if (!address) throw Error('Pass the selected private IPv4 address after the output directory.')
const port = Number(process.env.PLAYER_TEST_PORT || 18765)
const local = 'http://127.0.0.1:' + port + '/'
const lan = 'http://' + address + ':' + port + '/'
const header = { 'X-Music-Player': '1' }
const report = { model, engine, audioTest, checks: [], errors: [], externalErrors: [] }
const check = (step, data) => { report.checks.push({ step, data }); console.log(step, JSON.stringify(data)) }
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const pc = await browser.newPage({ viewport: { width: 1450, height: 820 }, locale: 'zh-CN' })
// Match the browser process and context pixel ratios. On Windows emulating
// just the outer tab otherwise mis-scales out-of-process video frames.
const touchBrowser = engine === 'webkit' ? await webkit.launch({headless:true}) : await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--force-device-scale-factor=' + devices[model].deviceScaleFactor] })
const client = await touchBrowser.newContext({ ...devices[model], isMobile: true, hasTouch: true,
  viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
const mobile = await client.newPage()
for (const page of [pc, mobile]) {
  page.setDefaultTimeout(17500)
  page.on('pageerror', e => {
    if (e.message.includes('https://www.bilibili.com') && e.message.includes('cross-origin frame')) report.externalErrors.push(e.message)
    else report.errors.push(e.message)
  })
}
const btn = (where, name) => where.getByRole('button', { name, exact: true })
const tap = name => btn(mobile, name).tap()
const shot = (page, name) => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled', scale: 'css' })
const deskStatus = async () => (await pc.request.get(local + 'api/phone/status', { headers: header })).json()
const dock = mobile.locator('.music-dock')
const range = mobile.locator('#playback-position')
const library = page => page.evaluate(() => JSON.parse(localStorage.getItem('bilibili-music-library-v2')))
const wait = async (read, predicate, limit = 18000) => {
  const until = Date.now() + limit
  let value
  do {
    value = await read()
    if (predicate(value)) return value
    await mobile.waitForTimeout(170)
  } while (Date.now() < until)
  throw Error('condition not reached: ' + JSON.stringify(value))
}
const seek = async portion => {
  const r = await range.boundingBox()
  await mobile.touchscreen.tap(r.x + r.width * portion, r.y + r.height / 2)
}
let ownsLink = false
try {
  await pc.goto(local)
  assert(!(await deskStatus()).url, 'A phone link is already active. Do not disrupt it.')
  await btn(pc,'连接手机').click()
  await pc.getByLabel('局域网地址').selectOption(address)
  await pc.getByLabel('允许互传歌单和 B 站曲目').check()
  await pc.getByLabel('允许手机控制电脑播放').check()
  const [opened] = await Promise.all([pc.waitForResponse(r=>r.url().endsWith('/api/phone/open')),btn(pc,'开启手机连接').click()])
  assert.equal(opened.status(),200)
  ownsLink = true
  const pixels = await pc.locator('.pair-qr').evaluate(async el=>{
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(el))
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img,0,0,256,256)
    return Array.from(ctx.getImageData(0,0,256,256).data)
  })
  const qr=jsQR(Uint8ClampedArray.from(pixels),256,256)
  assert(qr && qr.data.startsWith(lan+'#pair='))
  const denied=await client.request.get(lan+'api/songs')
  assert.equal(denied.status(),401)
  assert.equal((await client.request.get(lan+'api/playback/window')).status(),403)
  assert.equal((await client.request.post(lan+'api/phone/close',{headers:header})).status(),403)
  assert.equal((await client.request.post(lan+'api/phone/pair',{headers:header,data:{code:'00000000'}})).status(),401)
  check('QR decoded, unpaired requests denied', [401,403,403,401])
  const [paired] = await Promise.all([mobile.waitForResponse(r=>r.url().endsWith('/api/phone/pair')), mobile.goto(qr.data)])
  assert.equal(paired.status(),200)
  await mobile.locator('.music-result-row').nth(10).waitFor()
  assert.equal(mobile.url(),lan)
  assert.equal((await client.request.post(lan+'api/phone/pair',{headers:header,data:{code:qr.data.split('=')[1]}})).status(),410)
  assert.equal((await client.request.get(lan+'api/songs')).status(),200)
  await pc.locator('.paired-device').waitFor()
  await shot(pc,'desktop-connected')
  await shot(mobile,'phone-home')
  check('paired over LAN, code consumed',await mobile.evaluate(()=>({touch:navigator.maxTouchPoints,dpr:devicePixelRatio,secure:isSecureContext,uuid:typeof crypto.randomUUID})))
  const audioUrl = lan + 'media/mary-little-lamb.mp3'
  const { mediaTicket } = await paired.json()
  assert(mediaTicket)
  // Use the unpaired browser for the native player's cookie-less range request.
  const mediaAccess = audioUrl + '?ticket=' + mediaTicket
  const byRange = url=>pc.request.get(url,{headers:{Range:'bytes=0-15'}})
  assert.equal((await byRange(audioUrl)).status(),401)
  const response=await byRange(mediaAccess)
  assert.equal(response.status(),206)
  assert.equal((await response.body()).length,16)
  assert.equal((await pc.request.get(lan+'api/songs?ticket='+mediaTicket)).status(),401)
  check('media-only ticket and range', [401,206,16,401])
  const layouts = []
  for (const [width,height] of [[320,568],[360,800],[412,915],[844,390],[390,844]]) {
    await mobile.setViewportSize({width,height})
    await mobile.waitForTimeout(250)
    const box=await mobile.evaluate(()=>{
      const main = document.querySelector('.main-view')
      const dock = document.querySelector('.music-dock').getBoundingClientRect()
      return [innerWidth,document.documentElement.scrollWidth,main.scrollWidth-main.clientWidth,Math.round(main.getBoundingClientRect().bottom-dock.top),document.documentElement.scrollHeight-innerHeight]
    })
    layouts.push(box)
    if (width===320||width===844) await shot(mobile,'size-'+width)
    assert.deepEqual(box,[width,width,0,0,0])
  }
  check('small screens and landscape',layouts)
  const readAudio=()=>mobile.locator('audio').evaluate(a=>[a.currentTime,a.duration,a.paused])
  await btn(mobile,'播放 玛丽有只小羊羔').tap()
  await wait(readAudio,v=>v[0]>.3)
  await btn(dock,'暂停').tap()
  await seek(.55)
  const sample=await wait(readAudio,v=>v[2] && Math.abs(v[0]/v[1]-.55)<.03)
  const displayed=await wait(async()=>Number(await range.inputValue()),t=>Math.abs(t-sample[0])<.25)
  check('catalog playback, pause and seek', [sample,displayed])
  await tap('打开歌词')
  await mobile.locator('.sheet li[aria-current="true"]').first().waitFor()
  await shot(mobile,'catalog-lyrics')
  await tap('关闭播放面板')
  await dock.locator('.playback-mode').tap()
  await mobile.getByRole('menuitemradio',{name:'单曲循环'}).tap()
  await seek(.94)
  await wait(readAudio,v=>v[2] && v[0]>20)
  await btn(dock,'播放').tap()
  const repeated=await wait(readAudio,v=>!v[2] && v[0]>.25 && v[0]<3)
  check('single repeat after real ended event',repeated)
  await btn(dock,'暂停').tap()
  await dock.locator('.playback-mode').tap()
  await mobile.getByRole('menuitemradio',{name:'顺序播放'}).tap()
  if(audioTest==='all') {
    await tap('导入音频')
    await mobile.locator('#audio-file').setInputFiles(fileURLToPath(new URL('../../music-player-app/src/main/resources/static/media/mary-little-lamb.mp3',import.meta.url)))
    await mobile.locator('#lrc-file').setInputFiles(fileURLToPath(new URL('./mary.lrc',import.meta.url)))
    await tap('将本地音频加入队列')
    await mobile.locator('.queue-panel .track-select').filter({hasText:'mary-little-lamb'}).tap()
    await btn(dock,'暂停').waitFor()
    await mobile.waitForFunction(()=>document.querySelector('audio').currentTime>.25)
    await btn(dock,'暂停').tap()
    await seek(.55)
    const localPlayback=await wait(readAudio,v=>v[0]>9 && v[2])
    assert(localPlayback[0]>9 && localPlayback[2])
    await tap('歌词')
    await mobile.locator('.sheet .lyrics li').first().waitFor()
    await mobile.locator('.sheet .lyrics button:enabled').first().tap()
    const jumped=await wait(async()=>(await readAudio())[0],t=>Math.abs(t-15.2)<.15)
    assert(Math.abs(jumped-15.2)<.15)
    await mobile.locator('.sheet li[aria-current="true"]').first().waitFor()
    await shot(mobile,'local-lyrics')
    check('lyric tap and highlight',jumped)
    check('local file, LRC, play, pause and seek',localPlayback)
    await tap('关闭播放面板')
    await mobile.reload()
    const imported = mobile.locator('.music-result-row').filter({ hasText: 'mary-little-lamb' })
    await imported.locator('.music-result-play').tap()
    await mobile.waitForFunction(()=>document.querySelector('audio').currentTime>.3)
    await btn(dock,'暂停').tap()
    const restored = await mobile.locator('audio').evaluate(a=>[a.paused,a.duration,a.currentTime])
    assert(restored[0] && Math.abs(restored[1] - localPlayback[1]) < .1 && restored[2]>.3)
    check('reloaded audio from browser storage',restored)
  }
  await mobile.getByRole('searchbox').fill('花海 周杰伦 无损音质')
  const [result]=await Promise.all([mobile.waitForResponse(r=>r.url().includes('/api/bilibili/search?')),tap('B 站搜索')])
  assert.equal(result.status(),200)
  const hits=(await result.json()).videos
  const hit=hits.find(item=>item.bvid==='BV1E23n6QEBs')??hits[0]
  const other=hits.find(item=>item.bvid!==hit.bvid)
  const card=video=>mobile.locator('.bili-card').filter({hasText:video.title}).first()
  await card(hit).locator('.bili-more').tap()
  await shot(mobile,'phone-menu')
  await mobile.getByRole('menuitem',{name:/新建歌单/}).tap()
  await mobile.getByLabel('新歌单名称').fill('午后电台')
  await tap('创建并加入')
  await card(other).locator('.bili-more').tap()
  await mobile.getByRole('menuitem',{name:'午后电台',exact:true}).tap()
  await tap('本地歌单')
  await mobile.locator('.playlist-detail .track-row').nth(1).waitFor()
  await shot(mobile,'phone-list')
  check('real search and touch playlist', [hits.length,(await library(mobile)).playlists[0].tracks])
  await tap('播放设备')
  await tap('发送到电脑')
  await mobile.locator('.pair-feedback').waitFor()
  await btn(pc,'接收并合并').click()
  await pc.locator('.pair-feedback').waitFor()
  assert.deepEqual((await library(pc)).playlists[0].tracks,(await library(mobile)).playlists[0].tracks)
  await btn(pc,'发送到手机').click()
  await pc.locator('.pair-feedback').filter({hasText:'已发送'}).waitFor()
  await tap('接收并合并')
  await mobile.locator('.pair-feedback').filter({hasText:'已合并'}).waitFor()
  assert.equal((await library(mobile)).playlists[0].tracks.length,2)
  check('bidirectional transfer and de-duplication',2)
  await tap('关闭设备面板')

  await tap('播放歌单')
  const viewport = dock.locator('.phone-video')
  await viewport.waitFor()
  assert.equal(await range.count(),0)
  assert.equal(await mobile.locator('.playback-inspector').isVisible(),false)
  const video = mobile.frameLocator('iframe.phone-video').locator('video').first()
  const mediaState = () => video.evaluate(v => ({
    paused:v.paused, ready:v.readyState, time:v.currentTime, duration:v.duration,
    audio:v.webkitAudioDecodedByteCount, tracks:v.audioTracks?.length, muted:v.muted, volume:v.volume,
    width:v.getBoundingClientRect().width, height:v.getBoundingClientRect().height,
  }))
  const ready = await wait(mediaState, v => v.width>0 && (engine==='webkit' || v.ready>=2 && v.duration>0), 28000)
  if(engine==='webkit') await mobile.waitForTimeout(1600)
  const area = await viewport.boundingBox()
  if (ready.paused) await mobile.touchscreen.tap(area.x + area.width / 2, area.y + area.height / 2)
  const moving = await wait(mediaState,v=> !v.paused && v.ready>=2 && v.duration>0 && v.time>ready.time+1.5 && (engine==='webkit' || v.audio>ready.audio))
  assert(!moving.muted && moving.volume>0)
  assert(Math.abs(moving.width - area.width)<4)
  assert(Math.abs(moving.height - area.height)<4)
  await shot(mobile,'phone-inline')
  check('official Bilibili inline playback', {area,ready,moving})
  let speaker, closed=false
  mobile.on('websocket',ws=>{
    if (ws.url().endsWith('/api/phone/speaker')) {
      ws.on('framereceived',({payload})=>{
        const event=JSON.parse(payload)
        if(event.state) speaker=event.state
      })
      ws.on('close',()=>{closed=true})
    }
  })
  await tap('打开正在播放')
  await tap('使用电脑播放和自动切歌')
  await tap('电脑播放')
  await viewport.waitFor({state:'detached'})
  await wait(()=>speaker,s=>s && !s.paused && s.position>1.2,30000)
  await btn(dock,'暂停').tap()
  await wait(()=>speaker,s=>s.paused)
  await seek(.42)
  const paused=await wait(()=>speaker,s=>s.paused && Math.abs(s.position/s.duration-.42)<.03)
  const dockValue=await wait(async()=>Number(await range.inputValue()), t=>Math.abs(t-paused.position)<1)
  assert(Math.abs(dockValue-paused.position)<1)
  await shot(mobile,'phone-speaker')
  check('PC output, touch pause and seek', {dockValue,paused})
  await btn(dock,'播放').tap()
  await wait(()=>speaker,s=>!s.paused && s.position>paused.position+.8)
  await btn(dock,'下一首').tap()
  await mobile.locator('#now-playing-title').filter({hasText:other.title}).waitFor()
  await wait(()=>speaker,s=>s.position<10 && !s.paused && s.position>.5,30000)
  check('remote resume and next', [speaker.duration,speaker.position])
  await btn(dock,'暂停').tap()
  await wait(()=>speaker,s=>s.paused)
  const [disconnected]=await Promise.all([pc.waitForResponse(r=>r.url().endsWith('/api/phone/close')),btn(pc,'关闭手机连接').click()])
  assert(disconnected.ok())
  ownsLink=false
  await wait(()=>closed,v=>v)
  assert(!(await deskStatus()).url)
  const remaining=await client.request.get(lan+'api/songs',{timeout:3000}).catch(()=>null)
  assert(!remaining)
  assert.equal((await pc.request.get(local+'api/songs')).status(),200)
  check('phone listener and speaker closed, desktop alive',true)
  // A new invitation must invalidate the old cookie, even on the same IP.
  const reopened=await pc.request.post(local+'api/phone/open',{headers:header,data:{ip:address}})
  assert(reopened.ok())
  ownsLink=true
  assert.equal((await client.request.get(lan+'api/songs')).status(),401)
  await mobile.goto(lan)
  assert.equal((await byRange(mediaAccess)).status(),401)
  const field=mobile.getByLabel('配对码',{exact:true})
  await field.waitFor()
  await shot(mobile,'phone-pair')
  await field.fill((await reopened.json()).code)
  await tap('连接电脑')
  await mobile.locator('.music-result-row').first().waitFor()
  await tap('播放设备')
  assert.equal(await btn(mobile,'电脑播放').count(),0)
  assert.equal(await btn(mobile,'接收并合并').count(),0)
  assert.equal((await client.request.get(lan+'api/phone/library',{headers:header})).status(),403)
  assert.equal((await client.request.get(lan+'api/phone/speaker',{headers:header})).status(),403)
  assert.equal((await library(mobile)).playlists[0].tracks.length,2)
  check('manual pairing, stale cookie denied, default permissions and persisted playlist',[401,403,403,2])
  const release=await pc.request.post(local+'api/phone/close',{headers:header,data:{}})
  assert(release.ok())
  ownsLink=false
  assert.deepEqual(report.errors,[])
} catch (error) {
  report.failure = error.message
  await shot(mobile,'failure').catch(()=>{})
  console.error(error)
  process.exitCode=1
} finally {
  if (ownsLink) await pc.request.post(local+'api/phone/close',{headers:header,data:{}}).catch(console.error)
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await Promise.all([browser.close(),touchBrowser.close()])
}
