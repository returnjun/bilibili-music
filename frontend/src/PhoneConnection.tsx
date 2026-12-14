import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { PlayerIcon } from './PlayerIcon'
import './phone-connection.css'

export const onComputer = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
export type Phone = { paired: boolean; speaker: boolean; sharing: boolean; mediaTicket?: string }
type LinkStatus = Phone & {
  networks: { ip: string; name: string }[]
  url: string | null
  code: string | null
  expiresAt: number
}

async function request<T>(route: string, body?: string): Promise<T> {
  const response = await fetch('/api/phone/' + route, {
    method: body === undefined ? 'GET' : 'POST', body, cache: 'no-store',
    headers: { 'X-Music-Player': '1', 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10000),
  })
  const text = await response.text()
  const data = text && response.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : undefined
  if (!response.ok) throw new Error(data?.detail || '连接已失效，请在电脑上重新开启手机连接。')
  return data
}

function errorText(error: unknown) {
  return error instanceof Error && /[\u4e00-\u9fa5]/.test(error.message)
    ? error.message : '无法连接电脑，请确认连接同一 Wi-Fi，且电脑端已开启手机连接。'
}

const invitation = new URLSearchParams(location.hash.slice(1)).get('pair')
if (invitation) history.replaceState(null, '', location.pathname + location.search)

export function PhoneGate({ children }: { children: (phone?: Phone) => ReactNode }) {
  const [phone, setPhone] = useState<Phone>()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const started = useRef(false)

  async function connect(value?: string) {
    setBusy(true)
    setError('')
    try {
      const state = value ? await request<Phone>('pair', JSON.stringify({ code: value })) : await request<Phone>('status')
      setPhone(state)
    } catch (reason) {
      setError(errorText(reason))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (onComputer || started.current) return
    started.current = true
    void connect(invitation ?? undefined)
  }, [])

  useEffect(() => {
    if (!phone?.paired) return
    const check = async () => {
      if (document.hidden) return
      try {
        const status = await request<Phone>('status')
        if (!status.paired) setPhone(status)
      } catch { /* Local files remain usable during Wi-Fi interruptions. */ }
    }
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [phone])

  if (onComputer) return children()
  if (phone?.paired) return children(phone)
  return <main className="phone-gate">
    <form onSubmit={event => { event.preventDefault(); void connect(code) }}>
      <img alt="" src="/mark.svg" width="54" height="54" />
      <h1>连接拾音</h1>
      <p>在电脑右上角打开「连接手机」，扫描二维码或输入配对码。</p>
      <input type="text" required inputMode="numeric" maxLength={8} autoComplete="one-time-code"
        value={code} placeholder="8 位配对码" aria-label="配对码" onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={busy || code.length !== 8}>{busy ? '正在连接…' : '连接电脑'}</button>
    </form>
  </main>
}

interface Props {
  phone?: Phone
  computerSound: boolean
  changeSound: (remote: boolean) => void
  archive: () => string
  merge: (data: string) => void
  close: () => void
}

export function PhoneConnection({ phone, computerSound, changeSound, archive, merge, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [state, setState] = useState<LinkStatus>()
  const [ip, setIp] = useState('')
  const [speaker, setSpeaker] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const peer = phone ? '电脑' : '手机'
  const canTransfer = phone?.sharing || state?.sharing
  const pairing = !!state?.code

  useEffect(() => {
    const node = dialog.current
    if (node && !node.open) node.showModal()
  }, [])

  useEffect(() => {
    if (phone || busy) return
    let active = true
    async function refresh() {
      try {
        const current = await request<LinkStatus>('status')
        if (active) {
          setState(current)
          setIp(value => current.networks.find(item => item.ip === value)?.ip ?? current.networks[0]?.ip ?? '')
        }
      } catch (reason) {
        if (active) setError(errorText(reason))
      }
    }
    void refresh()
    const timer = pairing ? window.setInterval(refresh, 2000)
      : state?.paired ? window.setInterval(refresh, 30000) : undefined
    return () => { active = false; window.clearInterval(timer) }
  }, [phone, busy, pairing, state?.paired])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setFeedback('')
    setError('')
    setBusy(true)
    try { await action() }
    catch (reason) { setError(errorText(reason)) }
    finally { setBusy(false) }
  }

  return <dialog className="playlist-picker phone-connection" ref={dialog} aria-labelledby="phone-title"
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <header><h2 id="phone-title">{phone ? '播放设备' : '连接手机'}</h2>
      <button className="icon-button" type="button" disabled={busy} onClick={close} aria-label="关闭设备面板"><PlayerIcon name="close" /></button>
    </header>
    {phone ? <>
      <p>已连接电脑 · B 站曲目播放位置</p>
      <div className="sound-options">
        <button type="button" aria-pressed={!computerSound} onClick={() => changeSound(false)}>
          <PlayerIcon name="phone" />本机播放</button>
        {phone.speaker && <button type="button" aria-pressed={computerSound} onClick={() => changeSound(true)}>
          <PlayerIcon name="computer" />电脑播放</button>}
      </div>
      <p>{computerSound ? 'B 站声音从电脑输出。用手机暂停、调进度、切歌或循环。'
        : '手机直连 B 站。轻点底栏画面可播放、暂停或调进度。用上方的切歌键手动换歌。'}</p>
      {!phone.speaker && <p>如需控制电脑，请在电脑开启连接时勾选「允许手机控制电脑播放」。</p>}
        <p>在「B 站曲目」中匹配本机音频或视频后，可用音乐底栏控制进度和循环。已匹配的文件始终在本机播放。</p>
    </> : state?.url ? <>
      {state.code ? <>
        <p>手机连接同一 Wi-Fi，用相机扫码后在浏览器中打开。配对码 5 分钟内可用一次。</p>
        <QRCodeSVG value={state.url + '#pair=' + state.code} size={192} marginSize={3}
          className="pair-qr" level="M" title="手机连接二维码" />
        <div className="pair-address"><span>{state.url}</span><strong aria-label="配对码">{state.code}</strong></div>
      </> : <div className="paired-device">
        <PlayerIcon name="phone" size={28} />
        <div><strong>手机已连接</strong><p>{state.url}</p></div>
      </div>}
      <p>{state.speaker ? '允许手机控制电脑播放' : '仅在手机上播放'} · {state.sharing ? '可互传歌单' : '歌单各自保存'}</p>
      <p>关闭此面板后连接保留，配对后最长 12 小时。请保持电脑服务运行。</p>
      <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
        await request('close', '{}')
        setState(undefined)
        setFeedback('已关闭手机连接')
      })}>关闭手机连接</button>
    </> : state ? <>
      <p>选择电脑和手机共用的网络。配对仅限同一局域网，请在可信 Wi-Fi 下使用。连接使用 HTTP，不经过公网中转。</p>
      {state.networks.length ? <select value={ip} aria-label="局域网地址" onChange={event => setIp(event.target.value)}>
        {state.networks.map(item => <option value={item.ip} key={item.ip}>{item.ip} · {item.name}</option>)}
      </select> : <p className="error">没有可用的局域网地址，请连接 Wi-Fi 后重新打开。</p>}
      <label><input type="checkbox" checked={sharing} onChange={event => setSharing(event.target.checked)} />允许互传歌单和 B 站曲目</label>
      <label><input type="checkbox" checked={speaker} onChange={event => setSpeaker(event.target.checked)} />允许手机控制电脑播放</label>
      <button type="button" disabled={!ip || busy} className="primary" onClick={() => void run(async () => {
        setState(await request<LinkStatus>('open', JSON.stringify({ ip, speaker, sharing })))
      })}>开启手机连接</button>
    </> : !error && <p>读取局域网地址…</p>}
    {canTransfer && <div className="library-transfer">
      <strong>互传歌单</strong>
      <p>先发送，再到另一端点「接收并合并」。同名歌单去重合并，不传音频文件和歌词。</p>
      <div>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
          await request('library', archive())
          setFeedback('歌单已发送，请在' + peer + '上接收')
        })}>发送到{peer}</button>
        <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => {
          const data = await request<unknown>('library')
          merge(JSON.stringify(data))
          setFeedback('已合并' + peer + '上的歌单和 B 站曲目')
        })}>接收并合并</button>
      </div>
    </div>}
    {feedback && <p className="pair-feedback" role="status">{feedback}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </dialog>
}
