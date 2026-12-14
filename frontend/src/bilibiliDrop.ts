import type { MusicEntry } from './library'
import { newId } from './identifier'

export interface BilibiliSelection {
  url: string
  title?: string
}

const dragType = 'application/x-music-player-entry'

const videoLink = /^(?:https?:)?\/\/(?:www\.|m\.)?bilibili\.com\/video\/(BV[A-Za-z0-9]{10})\/?(?=[?#]|$)/i
const bareBvid = /^BV[A-Za-z0-9]{10}$/
const shareLink = /^(?:(?:https?:)?\/\/)?b23\.tv\/([A-Za-z0-9]{1,32})\/?(?:[?#][^\s]*)?$/i

export function bilibiliVideoLink(value: string): URL | undefined {
  const input = value.trim()
  if (input.length > 2048) return
  const bvid = videoLink.exec(input)?.[1]
  if (!bvid || !bareBvid.test(bvid)) return

  try {
    const source = new URL(input.startsWith('//') ? 'https:' + input : input)
    const result = new URL(`https://www.bilibili.com/video/${bvid}/`)
    for (const parameter of ['p', 't']) {
      const values = source.searchParams.getAll(parameter)
      if (!values.length) continue
      if (values.length !== 1 || !/^[0-9]+$/.test(values[0])) return
      const number = Number(values[0])
      if (!Number.isSafeInteger(number) || number > 2147483647 || (parameter === 'p' && number === 0)) return
      result.searchParams.set(parameter, String(number))
    }
    return result
  } catch {
    return
  }
}

function importLink(value: string): URL | undefined {
  const slug = shareLink.exec(value.trim())?.[1]
  return slug ? new URL(`https://b23.tv/${slug}`) : bilibiliVideoLink(value)
}

function explicitVideoLink(text: string, parse = bilibiliVideoLink): URL | undefined {
  const direct = parse(text)
  if (direct) return direct

  const links = text.matchAll(/(?:(?<![\w/])https?:\/\/|(?<![\w:])\/\/)[^\s<>"'《》「」【】（）〔〕“”‘’，。；！？、]+/gi)
  for (const [link] of links) {
    const video = parse(link.replace(/[),.;!?\]]+$/, ''))
    if (video) return video
  }
}

function bvidInText(text: string): URL | undefined {
  const bvid = /(?:^|[\s(["'《「【（〔“‘：:])(BV[A-Za-z0-9]{10})(?=$|[\s)\]"'》」】）〕”’，。；！？、,.!?])/.exec(text)?.[1]
  if (bvid) return new URL(`https://www.bilibili.com/video/${bvid}/`)
}

export function bilibiliLinkInText(text: string): URL | undefined {
  const input = text.slice(0, 32768)
  return explicitVideoLink(input, importLink) ?? bvidInText(input)
}

interface DroppedAnchor {
  link: URL
  title?: string
}

function meaningfulTitle(text: string | null | undefined): string | undefined {
  const title = text?.replace(/\s+/g, ' ').trim()
  if (!title || bareBvid.test(title) || /^(?:https?:\/\/|\/\/)/i.test(title)) return
  if (/^(?:视频|视频封面|封面|封面图|预览|播放|点击播放|点击查看|cover(?: image)?|thumbnail|play)$/i.test(title)) return
  if (/^[\d.\s,:，：万亿次播放赞弹幕观看]+$/.test(title)) return
  return title.slice(0, 300)
}

function droppedMarkup(markup: string): { anchors: DroppedAnchor[]; coverTitle?: string } {
  if (!markup || markup.length > 32768) return { anchors: [] }
  // Detached template content is inert. Only copy validated URLs and text out of it.
  const template = document.createElement('template')
  template.innerHTML = markup
  const links = Array.from(template.content.querySelectorAll('a[href]'))
  const anchors = links.flatMap(anchor => {
    const link = bilibiliVideoLink(anchor.getAttribute('href') ?? '')
    if (!link) return []
    const heading = anchor.querySelector('h3, h4, .bili-video-card__info--tit')
    const title = meaningfulTitle(heading?.getAttribute('title')) ?? meaningfulTitle(heading?.textContent)
      ?? meaningfulTitle(anchor.getAttribute('title'))
      ?? (anchor.querySelector('img, picture, video') ? undefined : meaningfulTitle(anchor.textContent))
    return [{ link, title }]
  })
  // Edge exports a linked cover as a standalone image with the video URL in text/uri-list.
  const cover = template.content.childElementCount === 1 ? template.content.firstElementChild : null
  const coverTitle = !links.length && cover?.localName === 'img'
    && /^(?:https?:)?\/\/i[0-9]+\.hdslb\.com\//i.test(cover.getAttribute('src') ?? '')
    ? meaningfulTitle(cover.getAttribute('alt')) : undefined
  return { anchors, coverTitle }
}

export function readDroppedBilibili(transfer: DataTransfer): BilibiliSelection | undefined {
  const uri = transfer.getData('text/uri-list').split(/\r?\n/).map(importLink).find(Boolean)
  const plain = transfer.getData('text/plain').slice(0, 32768)
  const { anchors, coverTitle } = droppedMarkup(transfer.getData('text/html'))
  const url = uri ?? explicitVideoLink(plain, importLink) ?? anchors[0]?.link ?? bvidInText(plain)
  if (!url) return

  const title = anchors.find(anchor => anchor.link.pathname === url.pathname && anchor.title)?.title
    ?? (uri ? coverTitle : undefined)
  return { url: url.href, title }
}

// A drop in this page transfers an existing entry by reference. Never deserialize
// external drag data into the library as a trusted track.
export function writeEntryDrag(transfer: DataTransfer, entry: MusicEntry) {
  const token = newId()
  transfer.effectAllowed = 'copy'
  transfer.setData(dragType, token)
  if ('sourceUrl' in entry) transfer.setData('text/uri-list', entry.sourceUrl)
  transfer.setData('text/plain', 'sourceUrl' in entry ? entry.sourceUrl : entry.title)
  return { token, entry }
}

export function hasEntryDrag(transfer: DataTransfer) {
  return transfer.types.includes(dragType) || transfer.types.includes('text/uri-list')
    || transfer.types.includes('text/html') || transfer.types.includes('text/plain')
}

export function readEntryDrag(transfer: DataTransfer, drag: ReturnType<typeof writeEntryDrag> | null) {
  if (drag && drag.token === transfer.getData(dragType)) return drag.entry
  return readDroppedBilibili(transfer)
}
