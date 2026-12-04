// PC 소리 통역 — PC 브라우저에서 탭(또는 윈도우 크롬은 시스템 전체) 소리를 잡아 Deepgram으로 실시간 받아 적고,
// 문장이 끝나면 번역해서 서버에 올려요. 안경의 '통역 (PC 소리)' 화면이 1초마다 가져가 보여 줍니다.
// 이어폰을 써도 돼요(소리를 스피커가 아니라 브라우저에서 바로 가져오므로).
import { useEffect, useRef, useState } from 'react'
import { aiApi } from '../lib/api.js'
import { openLive } from './liveStream.js'

const RATE = 16000

function errText(e) {
  if (e?.name === 'NotAllowedError') return '화면 공유를 취소했어요.'
  if (e?.status === 404) return 'PC 소리 통역은 서버 주인 계정에서만 쓸 수 있어요(실시간 인식 키가 필요해요).'
  return e?.message && !/^\d+$/.test(e.message) ? e.message : '시작하지 못했어요.'
}

export default function PcAudioInterp({ onClose }) {
  const [status, setStatus] = useState('idle') // idle | starting | on | error
  const [error, setError] = useState('')
  const [lines, setLines] = useState([])
  const [live, setLive] = useState('')
  const run = useRef(null)
  const listRef = useRef(null)
  const stick = useRef(true) // 맨 아래를 보고 있으면 새 문장이 와도 계속 맨 아래로

  // 새 문장·들리는 말이 오면 맨 아래로(위로 올려 지난 문장을 보는 중이면 그대로)
  useEffect(() => {
    const el = listRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines, live])

  const stop = async () => {
    const r = run.current
    run.current = null
    if (!r) return
    r.on = false
    clearTimeout(r.liveTimer)
    try { r.live?.close() } catch { /* 무시 */ }
    try { r.proc?.disconnect(); r.src?.disconnect() } catch { /* 무시 */ }
    try { await r.ctx?.close() } catch { /* 무시 */ }
    r.stream?.getTracks().forEach((t) => t.stop())
    aiApi.interpretFeedStop().catch(() => {})
    setLive('')
    setStatus('idle')
  }

  // 창을 닫거나 화면을 떠나면 멈춤
  useEffect(() => () => { stop() }, [])

  const start = async () => {
    if (run.current) return
    setError(''); setStatus('starting')
    const r = { on: true, liveAt: 0, liveTimer: null }
    run.current = r
    try {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('이 브라우저는 소리 캡처를 지원하지 않아요. PC 크롬이나 엣지에서 열어 주세요.')
      // 크롬은 영상도 같이 골라야 소리를 줘요 → 받자마자 영상은 끕니다.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
      })
      r.stream = stream
      const track = stream.getAudioTracks()[0]
      if (!track) {
        stream.getTracks().forEach((t) => t.stop())
        throw new Error("소리가 안 잡혔어요. 공유 창에서 '탭 오디오 공유'(윈도우는 '시스템 오디오 공유')를 켜 주세요.")
      }
      stream.getVideoTracks().forEach((t) => t.stop())
      track.onended = () => stop()

      const sendLive = (w) => {
        // 지금 들리는 말은 0.7초에 한 번만 서버로(안경이 1초마다 가져감)
        clearTimeout(r.liveTimer)
        const go = () => { r.liveAt = Date.now(); aiApi.interpretFeedLive(w).catch(() => {}) }
        if (Date.now() - r.liveAt >= 700) go()
        else r.liveTimer = setTimeout(go, 700 - (Date.now() - r.liveAt))
      }
      const onSentence = async (sentence) => {
        const id = Date.now() + Math.random()
        setLines((ls) => [...ls, { id, original: sentence, korean: '' }].slice(-200))
        try {
          const t = await aiApi.interpretTranslate(sentence, true)
          setLines((ls) => ls.map((l) => (l.id === id ? { ...l, korean: t?.korean || '' } : l)))
        } catch (e) {
          setError(errText(e))
        }
      }
      const connect = async () => {
        const g = await aiApi.interpretLiveToken()
        r.live = openLive(g.token, g.model, {
          onWords: (w) => { setLive(w); sendLive(w) },
          onSentence,
          onClose: () => {
            r.live = null
            // 끊기면 새 토큰으로 다시 붙어요(긴 영상도 계속)
            if (r.on) setTimeout(() => { if (r.on && !r.live) connect().catch((e) => setError(errText(e))) }, 800)
          },
        })
      }
      await connect()

      // 브라우저가 16kHz로 바꿔 줘요 → 16bit PCM으로 Deepgram에 그대로
      const ctx = new AudioContext({ sampleRate: RATE })
      const src = ctx.createMediaStreamSource(new MediaStream([track]))
      const proc = ctx.createScriptProcessor(4096, 1, 1)
      proc.onaudioprocess = (ev) => {
        if (!r.on) return
        const f = ev.inputBuffer.getChannelData(0)
        const pcm = new Int16Array(f.length)
        for (let i = 0; i < f.length; i++) {
          const v = Math.max(-1, Math.min(1, f[i]))
          pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff
        }
        r.live?.send(new Uint8Array(pcm.buffer))
      }
      src.connect(proc)
      proc.connect(ctx.destination) // 출력은 무음(처리를 돌리기 위한 연결)
      Object.assign(r, { ctx, src, proc })
      setStatus('on')
    } catch (e) {
      run.current = null
      r.on = false
      try { r.live?.close() } catch { /* 무시 */ }
      r.stream?.getTracks().forEach((t) => t.stop())
      setError(errText(e))
      setStatus('error')
    }
  }

  const on = status === 'on'
  return (
    <div style={S.box} role="dialog" aria-label="PC 소리 통역">
      <div style={S.head}>
        <b>PC 소리 통역</b>
        <span style={{ ...S.dot, background: on ? '#4dff7a' : '#555' }} />
        <span style={S.sub}>{on ? '듣는 중 · 안경에 표시 중' : status === 'starting' ? '시작하는 중...' : '꺼짐'}</span>
        <button type="button" style={S.x} onClick={() => { stop(); onClose() }} aria-label="닫기">×</button>
      </div>
      <div
        style={S.list}
        ref={listRef}
        onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40 }}
      >
        {!lines.length && !live && (
          <p style={S.help}>
            유튜브·회의 같은 <b>PC에서 나오는 영어</b>를 한국어로 옮겨 안경에 띄워요.<br />
            1. 시작 → 공유할 <b>탭</b>을 고르고 <b>'탭 오디오 공유'</b>를 켜요(윈도우는 '전체 화면' + '시스템 오디오 공유'도 돼요).<br />
            2. 안경에서 <b>통역 (PC 소리)</b>를 열어요.
          </p>
        )}
        {lines.slice(-30).map((l) => (
          <div key={l.id} style={S.line}>
            <div style={S.ko}>{l.korean || '…'}</div>
            <div style={S.en}>{l.original}</div>
          </div>
        ))}
        {live && <div style={S.live}>&gt; {live}</div>}
      </div>
      {error && <p style={S.err}>{error}</p>}
      <div style={S.row}>
        {on
          ? <button type="button" style={S.ghost} onClick={stop}>멈추기</button>
          : <button type="button" style={S.primary} onClick={start} disabled={status === 'starting'}>{status === 'starting' ? '시작하는 중...' : '시작'}</button>}
      </div>
    </div>
  )
}

const font = "'Noto Sans KR', system-ui, sans-serif"
const S = {
  box: { position: 'fixed', right: 16, bottom: 16, zIndex: 900, width: 'min(380px, calc(100vw - 32px))', maxHeight: '70vh', display: 'flex', flexDirection: 'column', background: '#11141b', border: '1px solid #262c36', borderRadius: 14, color: '#e8e8ea', fontFamily: font, boxShadow: '0 20px 60px rgba(0,0,0,.5)' },
  head: { display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', borderBottom: '1px solid #1f2430', fontSize: 14 },
  dot: { width: 8, height: 8, borderRadius: 4, flex: 'none' },
  sub: { fontSize: 12, color: '#8b93a3', flex: 1 },
  x: { background: 'none', border: 0, color: '#8b93a3', fontSize: 18, cursor: 'pointer', lineHeight: 1 },
  list: { flex: 1, overflowY: 'auto', padding: '10px 14px', minHeight: 120 },
  help: { margin: 0, fontSize: 12.5, lineHeight: 1.8, color: '#b0b6c0' },
  line: { marginBottom: 10 },
  ko: { fontSize: 14, color: '#f4f5f7', lineHeight: 1.5 },
  en: { fontSize: 12, color: '#8b93a3', lineHeight: 1.5 },
  live: { fontSize: 12.5, color: '#4dff7a', lineHeight: 1.5 },
  err: { margin: '0 14px 6px', fontSize: 12.5, color: '#ff8a8a' },
  row: { display: 'flex', gap: 8, padding: '10px 14px 14px' },
  ghost: { flex: 1, padding: 10, borderRadius: 8, border: '1px solid #2a2f3a', background: 'none', color: '#b0b6c0', fontSize: 13.5, cursor: 'pointer', fontFamily: font },
  primary: { flex: 1, padding: 10, borderRadius: 8, border: 0, background: '#2f8f57', color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: font },
}
