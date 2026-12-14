// Real phone pairing, real media and IndexedDB. The local test recordings
// come from this repo; neither track is audio copied from Bilibili.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, devices, request } from 'playwright-core'

const [output, ip, mode = 'android'] = process.argv.slice(2)
assert(output && ip && ['android', 'wechat-ua'].includes(mode))
const out = resolve(output)
await mkdir(out, { recursive:true })
const port = Number(process.env.PLAYER_TEST_PORT || 18765)
const host = 'http://127.0.0.1:' + port
const site = 'http://' + ip + ':' + port
const root = fileURLToPath(new URL('../../music-player-app/src/main/resources/static/media/',import.meta.url))
const mary = join(root,'mary-little-lamb.mp3')
const star = join(root,'twinkle-little-star.mp3')
const lrc = fileURLToPath(new URL('./mary.lrc',import.meta.url))
const movie = join(out,'BV1oTHGeGERe_P1.mp4')
const silent = join(out,'video-only.mp4')
function ffmpeg(...args) {
  execFileSync('ffmpeg', ['-hide_banner','-loglevel','error','-nostdin','-y',...args])
}
ffmpeg('-i',mary,'-filter_complex','[0:a]showwaves=s=320x180:mode=line:colors=purple:r=15[v]',
  '-map','[v]','-map','0:a','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest','-movflags','+faststart',movie)
ffmpeg('-i',movie,'-c:v','copy','-an',silent)
const probe = JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type,duration','-of','json',movie]))
assert.deepEqual(probe.streams.map(s=>s.codec_type).sort(),['audio','video'])
const report = { mode, probe, checks:[], errors:[], providerErrors:[], sockets:[], writes:[] }
function check(step, data) { report.checks.push({step,data}); console.log(step,JSON.stringify(data)) }
const profile = devices['Pixel 7']
const browser = await chromium.launch({channel:'msedge',args:['--force-device-scale-factor='+profile.deviceScaleFactor]})
const desktop = await request.newContext({baseURL:host,extraHTTPHeaders:{'X-Music-Player':'1'}})
const page = await browser.newPage({...profile,isMobile:true,hasTouch:true,locale:'zh-CN',viewport:{width:390,height:844},
  userAgent:mode==='wechat-ua' ? profile.userAgent+' MicroMessenger/8.0.56.2800 WeChat/arm64 Weixin NetType/WIFI Language/zh_CN' : profile.userAgent})
page.setDefaultTimeout(14000)
page.on('pageerror',e=>{
  // Only the unbound, cross-origin Bilibili page can report this specific
  // error. Keep it in the evidence and require zero errors in music mode.
  if (e.message.includes("Failed to set a named property 'player'") &&
    e.message.includes('origin "https://www.bilibili.com" from accessing a cross-origin frame')) {
    report.providerErrors.push(e.message)
  } else report.errors.push(e.message)
})
page.on('websocket',ws=>report.sockets.push(new URL(ws.url()).pathname))
page.on('request',r=>{
  if(r.url().startsWith(site+'/') && ['POST','PUT','PATCH'].includes(r.method())) report.writes.push(new URL(r.url()).pathname)
})
const btn = label => page.getByRole('button',{name:label,exact:true})
const tap = label => btn(label).tap()
const shot = name => page.screenshot({path:join(out,name+'.png'),scale:'css',animations:'disabled'})
const dock = page.locator('.music-dock')
const range = dock.locator('#playback-position')
const dialog = page.locator('.local-match')
const state = () => page.locator('audio').evaluate(a=>({time:a.currentTime,duration:a.duration,paused:a.paused,
  decoded:a.webkitAudioDecodedByteCount,volume:a.volume,muted:a.muted,error:a.error?.code,
  blob:a.currentSrc.startsWith('blob:'),frames:document.querySelectorAll('iframe, video').length,
  title:document.querySelector('.current-track strong').textContent,bar:document.querySelector('#playback-position')?.valueAsNumber}))
async function until(test) {
  for (let i=0;i<110;i++){
    const v = await state()
    if(test(v)) return v
    await page.waitForTimeout(110)
  }
  throw Error(JSON.stringify(await state()))
}
const playing = title => until(v=>v.title===title && v.blob && !v.paused && !v.muted && v.volume>0 && v.frames===0 &&
  v.time>.3 && v.decoded>0 && !v.error && Math.abs(v.bar-v.time)<.4)
async function seek(fraction) {
  const box = await range.boundingBox()
  await page.touchscreen.tap(box.x+6+(box.width-12)*fraction,box.y+box.height/2)
  return until(v=>Math.abs(v.time/v.duration-fraction)<.03 && Math.abs(v.bar-v.time)<.2)
}
async function select(paths) {
  const picker = page.waitForEvent('filechooser')
  await tap(await dialog.locator('.match-choose').innerText())
  await (await picker).setFiles(paths)
  await dialog.locator('li').last().waitFor()
  await page.waitForFunction(count=>document.querySelectorAll('.match-list li').length===count,paths.length)
}
let owns = false
try {
  assert.equal((await (await desktop.get('/api/phone/status')).json()).url,null,'Existing pairing, leaving it untouched')
  const open = await desktop.post('/api/phone/open',{data:{ip}})
  assert.equal(open.status(),200)
  owns=true
  const [pair] = await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/phone/pair')),
    page.goto(site+'/#pair='+(await open.json()).code,{waitUntil:'domcontentloaded'})])
  assert.equal(pair.status(),200)
  const {speaker,sharing} = await pair.json()
  assert(!speaker && !sharing)
  const response = await page.request.get(site+'/api/songs')
  assert.equal(response.status(),200)
  const songs = await response.json()
  const byId = id=>songs.flatMap(song=>song.recordings).flatMap(r=>r.videos).find(v=>v.bvid===id)
  const first = byId('BV1oTHGeGERe')
  const next = byId('BV18F411i7AK')
  const sample = byId('BV1Ga41127eH')
  assert.equal(new URL(sample.embedUrl).hostname,'player.bilibili.com')
  check('paired phone API',{speaker,sharing,status:response.status(),songs:songs.length,sample,first:first.title,next:next.title})
  const named = join(out,next.title+'.mp3')
  const duplicate = join(out,first.bvid+'.mp3')
  const ambiguous = join(out,'就是爱你.mp3')
  const wrongPart = join(out,first.bvid+'_P2.mp4')
  const mismatch = join(out,'BV1hS4y1e7TD.mp3')
  for (const [source,path] of [[star,named],[mary,duplicate],[mary,ambiguous],[movie,wrongPart],[mary,mismatch]]) await copyFile(source,path)
  await tap('B 站曲目')
  await tap('匹配本机音源')
  await select([movie,duplicate,ambiguous,silent,wrongPart,mismatch])
  const reasons = await dialog.locator('li small').allTextContents()
  assert.equal(reasons.filter(v=>v.includes('多个文件')).length,2,JSON.stringify(reasons))
  assert(reasons[2].includes('多个版本') && reasons[3].includes('音轨') && reasons[4].includes('分 P') && reasons[5].includes('时长不符'))
  assert(await dialog.locator('button[type=submit]').isDisabled())
  await shot('review')
  check('manual review and no silent import',reasons)
  await select([movie,named])
  assert.deepEqual(await dialog.locator('select').evaluateAll(els=>els.map(e=>e.value)),['video:'+first.bvid+':P1','video:'+next.bvid+':P1'])
  await shot('matches')
  await tap('绑定并播放')
  const started=await playing(first.title)
  assert(Math.abs(started.duration-Number(probe.streams.find(s=>s.codec_type==='audio').duration))<.3)
  const advanced=await until(v=>v.time>started.time+.6 && v.decoded>started.decoded)
  check('MP4 real decoded audio in music dock',{started,advanced})
  await tap('曲库')
  await page.locator('.music-result-row[data-current]').scrollIntoViewIfNeeded()
  await shot('playing')
  await tap('暂停')
  const paused=await until(v=>v.paused)
  await page.waitForTimeout(470)
  assert(Math.abs((await state()).time-paused.time)<.08)
  const jumped=await seek(.53)
  assert(jumped.paused)
  await tap('播放')
  const resumed=await until(v=>!v.paused && v.time>jumped.time+.5)
  check('pause, touch seek, resume',{paused:paused.time,jumped:jumped.time,resumed:resumed.time})
  await tap('静音')
  await until(v=>v.muted)
  await tap('取消静音')
  await until(v=>!v.muted)
  await tap('暂停')
  await tap('打开歌词')
  await page.getByLabel('选择 LRC 文件').setInputFiles(lrc)
  await page.locator('.sheet .lyrics button:enabled').first().tap()
  const lyric=await until(v=>Math.abs(v.time-15.2)<.15)
  await page.locator('.sheet li[aria-current=true]').waitFor()
  await shot('lyrics')
  check('same BV lyrics and time',lyric)
  await tap('关闭播放面板')
  await dock.locator('.playback-mode').tap()
  await page.getByRole('menuitemradio',{name:'单曲循环'}).tap()
  await seek(.94)
  await tap('播放')
  const repeated=await until(v=>!v.paused && v.time>.2 && v.time<3 && v.title===first.title)
  await dock.locator('.playback-mode').tap()
  await page.getByRole('menuitemradio',{name:'歌单循环'}).tap()
  await seek(.94)
  const second=await playing(next.title)
  await seek(.95)
  const looped=await playing(first.title)
  check('repeat, auto next, wrap',{repeat:repeated.time,second:second.duration,loop:looped.time})
  await tap('下一首')
  await playing(next.title)
  await tap('上一首')
  await playing(first.title)
  await tap('暂停')
  await page.reload({waitUntil:'domcontentloaded'})
  await tap('B 站曲目')
  await tap('播放已匹配')
  await playing(first.title)
  await tap('匹配本机音源')
  await select([movie])
  assert.match(await dialog.locator('li small').innerText(),/已有音源/)
  await tap('取消')
  await tap('打开歌词')
  await page.locator('.sheet .lyrics li').first().waitFor()
  await tap('关闭播放面板')
  const keys=await page.evaluate(()=>JSON.parse(localStorage.getItem('bilibili-music-library-v2')).queue)
  assert.deepEqual(keys,['video:'+first.bvid+':P1','video:'+next.bvid+':P1'])
  assert.deepEqual(report.writes,['/api/phone/pair'])
  assert.deepEqual(report.errors,[])
  assert.deepEqual(report.providerErrors,[])
  assert.deepEqual(report.sockets,[])
  check('persistent keys, no upload or PC transport',{keys,writes:[...report.writes],sockets:[...report.sockets]})
  await shot('reloaded')
  // Exercise the reverse transition and the visible "match" button on the
  // previously video-only phone dock, using a file with an unrelated name.
  await tap('打开正在播放')
  await tap('更换本地音源')
  await page.locator('#attached-audio').setInputFiles(silent)
  await tap('保存音源')
  assert.match(await page.getByRole('dialog').getByRole('alert').innerText(),/音轨/)
  await playing(first.title)
  await tap('解除绑定')
  await tap('关闭播放面板')
  await tap('曲库')
  await tap('播放 '+first.title)
  const frame=dock.locator('iframe')
  await frame.waitFor()
  assert.equal(new URL(await frame.getAttribute('src')).searchParams.get('bvid'),first.bvid)
  assert(await page.locator('audio').evaluate(a=>a.paused && !a.hasAttribute('src')))
  await shot('unbound')
  await dock.locator('.match-in-dock').tap()
  await select([mary])
  const picker=dialog.locator('select')
  assert.equal(await picker.inputValue(),'')
  await tap('选当前曲目')
  assert.equal(await picker.inputValue(),'video:'+first.bvid+':P1')
  await tap('绑定并播放')
  const bound=await playing(first.title)
  await frame.waitFor({state:'detached'})
  await tap('打开歌词')
  await page.locator('.sheet .lyrics li').first().waitFor()
  await tap('关闭播放面板')
  await tap('随机循环')
  await seek(.93)
  const shuffled=await playing(next.title)
  assert(report.writes.every(path=>['/api/phone/pair','/api/tracks/resolve'].includes(path)))
  assert.deepEqual(report.sockets,[])
  assert.deepEqual(report.errors,[])
  check('bad replacement rejected, detach, rebind, lyrics retained and shuffle',
    {frames:bound.frames,shuffled:shuffled.time,unboundPlayerWarnings:report.providerErrors.length})
} catch(error) {
  report.failure=error.message
  await shot('failure').catch(()=>{})
  console.error(error)
  process.exitCode=1
} finally {
  if(owns) assert((await desktop.post('/api/phone/close',{data:{}})).ok())
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2))
  await Promise.all([desktop.dispose(),browser.close()])
}
