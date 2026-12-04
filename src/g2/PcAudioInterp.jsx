// PC 소리 통역 — PC 브라우저에서 탭(또는 윈도우 크롬은 시스템 전체) 소리를 잡아 Deepgram으로 실시간 받아 적고,
// 문장이 끝나면 번역해서 서버에 올려요. 안경의 '통역 (PC 소리)' 화면이 1초마다 가져가 보여 줍니다.
// 이어폰을 써도 돼요(소리를 스피커가 아니라 브라우저에서 바로 가져오므로).
import { useEffect, useRef, useState } from 'react'
import { aiApi, newInterpretSession } from '../lib/api.js'
import { openLive } from './liveStream.js'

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
  const [level, setLevel] = useState(0) // 들어오는 소리 크기(0~5칸) — 0이면 소리가 안 잡히는 것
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
    clearInterval(r.levelTimer)
    setLevel(0)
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
    const r = { on: true, liveAt: 0, liveTimer: null, session: newInterpretSession() } // 시작할 때마다 새 통역 기록
    run.current = r
    // 오디오 처리는 누른 순간에 만들어야 브라우저가 막지 않아요(공유 창을 고르는 동안 시간이 지나도)
    const ctx = new AudioContext()
    r.ctx = ctx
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
        r.words = w
        const go = () => { r.liveAt = Date.now(); aiApi.interpretFeedLive(w, r.level || 0, r.session).catch(() => {}) }
        if (Date.now() - r.liveAt >= 700) go()
        else r.liveTimer = setTimeout(go, 700 - (Date.now() - r.liveAt))
      }
      const onSentence = async (sentence) => {
        const id = Date.now() + Math.random()
        setLines((ls) => [...ls, { id, original: sentence, korean: '' }].slice(-200))
        try {
          const t = await aiApi.interpretTranslate(sentence, true, r.session, 'pc')
          setLines((ls) => ls.map((l) => (l.id === id ? { ...l, korean: t?.korean || '' } : l)))
        } catch (e) {
          setError(errText(e))
        }
      }
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
      const connect = async () => {
        const g = await aiApi.interpretLiveToken()
        r.live = openLive(g.token, g.model, {
          sampleRate: ctx.sampleRate,
          onError: (m) => setError(m),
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

      // 브라우저 기본 샘플레이트 그대로(억지로 16kHz로 바꾸면 일부 브라우저에서 소리가 안 들어와요)
      //  → 16bit PCM으로 바꿔 그 샘플레이트로 Deepgram에 보냅니다.
      const src = ctx.createMediaStreamSource(new MediaStream([track]))
      const proc = ctx.createScriptProcessor(4096, 1, 1)
      proc.onaudioprocess = (ev) => {
        if (!r.on) return
        const f = ev.inputBuffer.getChannelData(0)
        let peak = 0
        for (let i = 0; i < f.length; i += 16) peak = Math.max(peak, Math.abs(f[i]))
        r.peak = Math.max(r.peak || 0, peak)
        const pcm = new Int16Array(f.length)
        for (let i = 0; i < f.length; i++) {
          const v = Math.max(-1, Math.min(1, f[i]))
          pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff
        }
        r.live?.send(new Uint8Array(pcm.buffer))
      }
      src.connect(proc)
      proc.connect(ctx.destination) // 출력은 무음(처리를 돌리기 위한 연결)
      Object.assign(r, { src, proc })
      let beat = 0
      r.levelTimer = setInterval(() => {
        r.level = Math.min(5, Math.round((r.peak || 0) * 12))
        r.peak = 0
        setLevel(r.level)
        // 글자가 없어도 2초마다 '연결됨 + 소리 크기'를 안경에 알림
        if (++beat % 4 === 0 && Date.now() - r.liveAt > 1500) aiApi.interpretFeedLive(r.words || '', r.level, r.session).catch(() => {})
      }, 500)
      aiApi.interpretFeedLive('', 0, r.session).catch(() => {})
      setStatus('on')
    } catch (e) {
      run.current = null
      r.on = false
      try { r.live?.close() } catch { /* 무시 */ }
      r.stream?.getTracks().forEach((t) => t.stop())
      ctx.close().catch(() => {})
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
        <span style={S.sub}>{on ? `듣는 중 · 소리 ${'■'.repeat(level)}${'□'.repeat(5 - level)}` : status === 'starting' ? '시작하는 중...' : '꺼짐'}</span>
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
      {on && level === 0 && !lines.length && <p style={S.warn}>소리가 안 들어와요. 공유한 탭에서 영상이 재생 중인지, 공유할 때 '탭 오디오 공유'를 켰는지 확인해 주세요.</p>}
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
  warn: { margin: '0 14px 6px', fontSize: 12, color: '#ffce6e', lineHeight: 1.6 },
  row: { display: 'flex', gap: 8, padding: '10px 14px 14px' },
  ghost: { flex: 1, padding: 10, borderRadius: 8, border: '1px solid #2a2f3a', background: 'none', color: '#b0b6c0', fontSize: 13.5, cursor: 'pointer', fontFamily: font },
  primary: { flex: 1, padding: 10, borderRadius: 8, border: 0, background: '#2f8f57', color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: font },
}
