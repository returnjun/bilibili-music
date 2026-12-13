// Run against the real app. Use an isolated Edge profile so the user's library is untouched.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'

const origin = 'http://127.0.0.1:' + Number(process.argv[2] ?? 18765)
const dir = resolve(process.argv[3] ?? 'target/layout')
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1500, height: 955 } })
page.setDefaultTimeout(15000)
const report = { origin, errors: [], checks: [] }
page.on('pageerror', error => report.errors.push(error.message))
const view = page.locator('.main-view')
const rows = page.locator('.music-result-row')
const btn = name => page.getByRole('button', { name, exact: true })
const shot = name => page.screenshot({ path: resolve(dir, name + '.png'), animations: 'disabled' })
const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))

async function check(label, atEnd = false) {
  await frames()
  const state = await page.evaluate(() => {
    const doc = document.scrollingElement
    const main = document.querySelector('.main-view')
    const box = selector => document.querySelector(selector)?.getBoundingClientRect()
    const dock = box('.music-dock')
    const top = box('.topbar')
    const table = box('.music-results thead')
    const last = box('.music-result-group:last-of-type .music-result-row:last-child')
    const dims = el => [el.clientWidth, el.scrollWidth]
    return {
      width: innerWidth, height: innerHeight, pageHeight: doc.scrollHeight, pageTop: doc.scrollTop,
      dockBottom: dock.bottom, dockTop: dock.top, mainBottom: main.getBoundingClientRect().bottom,
      toolbarTop: top.top, toolbarBottom: top.bottom, headerTop: table?.top, lastRowBottom: last?.bottom,
      scroll: main.scrollTop, maxScroll: main.scrollHeight - main.clientHeight,
      widths: [doc, main, ...document.querySelectorAll('.sidebar,.music-dock,.inspector-scroll')].map(dims)
    }
  })
  report.checks.push({ label, ...state })
  assert.equal(state.pageTop, 0, label + ' document scrolled')
  assert.equal(state.pageHeight, state.height, label + ' document overflow')
  assert(state.widths.every(([client, scroll]) => scroll <= client + 1), label + ' horizontal overflow')
  assert(Math.abs(state.dockBottom - state.height) <= 1, label + ' dock displaced')
  assert(Math.abs(state.mainBottom - state.dockTop) <= 1, label + ' dock overlap')
  assert(state.toolbarTop >= 0 && state.toolbarBottom < state.mainBottom, label + ' search bar')
  if (atEnd) {
    assert(state.maxScroll > 0 && Math.abs(state.scroll - state.maxScroll) <= 1, label + ' list not at bottom')
    assert(Math.abs(state.headerTop - state.toolbarBottom) < 2, label + ' table heading lost')
    assert(state.lastRowBottom > state.headerTop + 40 && state.lastRowBottom <= state.dockTop, label + ' last song hidden')
  }
}

async function wheelToEnd(area) {
  const rect = await area.boundingBox()
  await page.mouse.move(rect.x + rect.width * .55, rect.y + rect.height * .55)
  await page.mouse.wheel(0, 4000)
  await area.evaluate(el => new Promise((done, fail) => {
    let polls = 0
    function read() {
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return done(true)
      if (++polls > 120) return fail(new Error('Could not reach the end of the list'))
      requestAnimationFrame(read)
    }
    read()
  }))
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 2200)
    await frames()
  }
}

async function extendLibrary() {
  const results = page.waitForResponse(r => new URL(r.url()).pathname === '/api/bilibili/search')
  const input = page.getByRole('searchbox')
  await input.fill('明天你好')
  await input.press('Enter')
  const response = await results
  const data = await response.json()
  assert.equal(response.status(), 200, data.detail)
  const cards = page.locator('.bili-card:not(.skeleton)')
  await cards.nth(6).waitFor()
  report.search = { status: response.status(), query: data.query, count: data.videos.length, first: data.videos[0].bvid }
  for (let i = 0; i < 7; i++) {
    await cards.nth(i).locator('.bili-card-title').click({ button: 'right' })
    if (i === 0) {
      await page.getByRole('menuitem', { name: /新建歌单/ }).click()
      await page.getByLabel('新歌单名称').fill('通勤')
      await btn('创建并加入').click()
    } else {
      await page.getByRole('menuitem', { name: '通勤', exact: true }).click()
    }
  }
  // Right-click immediately as off-screen items come into view. Earlier scroll
  // events must not close the new menu, but moving the list again must do so.
  const menu = page.getByRole('menu')
  for (const index of [0, 6, 0, 6]) {
    const title = cards.nth(index).locator('.bili-card-title')
    await title.click({ button: 'right' })
    await frames()
    assert(await menu.isVisible(), 'menu dismissed without a new scroll')
    await page.keyboard.press('Escape')
    assert(await title.evaluate(el => el === document.activeElement), 'keyboard focus lost')
  }
  await cards.nth(6).locator('.bili-card-title').click({ button: 'right' })
  await menu.waitFor()
  await wheelToEnd(view)
  await menu.waitFor({state: 'hidden'})
  report.menu = { immediateRightClicks: 4, dismissedOnScroll: true }
  await check('search list')
  await page.reload()
  await rows.nth(report.catalog.initialCount + 6).waitFor()
  report.catalog.savedCount = await rows.count()
}

try {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/songs'), page.goto(origin)
  ])
  assert.equal(response.status(), 200)
  await rows.first().waitFor()
  report.catalog = { status: response.status(), songs: (await response.json()).length, initialCount: await rows.count() }
  await check('first load')
  await wheelToEnd(view)
  await check('original library', true)
  await extendLibrary()
  await shot('library')
  for (const [width, height] of [[2040,996],[2550,1245],[1500,955],[1280,720],[1024,670],
    [1000,668],[740,360],[660,376],[390,844],[320,568]]) {
    await page.setViewportSize({width, height})
    await wheelToEnd(view)
    await check('end ' + width, true)
    if ([2040, 1500, 390, 740].includes(width)) await shot('bottom-' + width)
    const art = page.locator('.music-dock-track')
    const rect = await art.boundingBox()
    await page.mouse.move(rect.x + 10, rect.y + 10)
    await page.mouse.wheel(0, 3000)
    await check('wheel over dock ' + width, true)
  }
  await page.setViewportSize({width:1366, height:768})
  await rows.first().locator('.music-result-play').focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => {
    const el = document.querySelector('.main-view')
    return el.scrollTop + el.clientHeight >= el.scrollHeight - 1
  })
  await check('keyboard End', true)
  const last = rows.last().locator('.music-result-play')
  assert(await last.evaluate(el => Boolean(document.getElementById(el.getAttribute('aria-describedby'))?.textContent)))
  await rows.last().locator('.music-result-play').click({button:'right'})
  const menu = page.getByRole('menu')
  await menu.waitFor()
  const rect = await menu.boundingBox()
  assert(rect.y >= 0 && rect.y + rect.height <= 768)
  await check('last row menu', true)
  await page.keyboard.press('Escape')
  await page.locator('.sidebar-list-item').filter({hasText:'通勤'}).click()
  await page.locator('.playlist-detail .track-row').nth(6).waitFor()
  await btn('载入队列').click()
  await page.setViewportSize({width:1090, height:485})
  await wheelToEnd(view)
  await check('playlist')
  await btn('打开播放队列').click()
  await page.locator('.queue-panel .track-row').nth(6).waitFor()
  await wheelToEnd(page.locator('.inspector-scroll'))
  await check('queue')
  await shot('playlist-queue')
  assert.deepEqual(report.errors, [])
  report.passed = true
  console.log(report.checks.length, 'layout checks passed', report.catalog)
} catch (error) {
  report.failure = error.stack
  console.error(error, report.checks.at(-1))
  await shot('failure').catch(() => {})
  process.exitCode = 1
} finally {
  await writeFile(resolve(dir,'layout.json'), JSON.stringify(report, null, 2) + '\n')
  await browser.close()
}
