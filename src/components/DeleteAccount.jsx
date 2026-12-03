// 회원 탈퇴 창 — 메인 화면 설정과 g2 화면 메뉴에서 같이 씁니다.
// 비밀번호를 한 번 더 받고, 서버가 이 계정의 데이터를 전부 지웁니다(되돌릴 수 없음).
import { useState } from 'react'
import { apiFetch, clearToken } from '../lib/api.js'

const CONFIRM = '탈퇴'

export default function DeleteAccount({ onClose }) {
  const [pw, setPw] = useState('')
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const can = pw && word.trim() === CONFIRM && !busy

  const submit = async (e) => {
    e.preventDefault()
    if (!can) return
    setBusy(true); setErr('')
    try {
      await apiFetch('/api/auth/delete-account', { method: 'POST', body: JSON.stringify({ password: pw }) })
      clearToken()
      try { localStorage.removeItem('momentum_last_email') } catch { /* 무시 */ }
      window.location.replace('/')
    } catch (e2) {
      setErr(e2?.message && !/^\d+$/.test(e2.message) ? e2.message : '탈퇴하지 못했어요. 비밀번호를 확인해 주세요.')
      setBusy(false)
    }
  }

  return (
    <div style={S.scrim} role="dialog" aria-modal="true" aria-label="회원 탈퇴" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form style={S.box} onSubmit={submit}>
        <h2 style={S.h}>회원 탈퇴</h2>
        <p style={S.p}>탈퇴하면 <b>일기·할 일·메모·습관·설정·AI 대화·등록한 API 키·연결한 기기</b>가 바로 모두 지워지고 <b>되돌릴 수 없어요.</b></p>
        <input style={S.in} type="password" autoComplete="current-password" placeholder="비밀번호" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        <input style={S.in} type="text" placeholder={`확인을 위해 '${CONFIRM}'라고 입력`} value={word} onChange={(e) => setWord(e.target.value)} />
        {err && <p style={S.err}>{err}</p>}
        <div style={S.row}>
          <button type="button" style={S.ghost} onClick={onClose}>취소</button>
          <button type="submit" style={{ ...S.danger, opacity: can ? 1 : 0.5 }} disabled={!can}>{busy ? '지우는 중...' : '탈퇴하기'}</button>
        </div>
      </form>
    </div>
  )
}

const font = "'Noto Sans KR', system-ui, sans-serif"
const S = {
  scrim: { position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 },
  box: { width: '100%', maxWidth: 360, background: '#11141b', border: '1px solid #262c36', borderRadius: 14, padding: 20, color: '#e8e8ea', fontFamily: font, boxShadow: '0 20px 60px rgba(0,0,0,.5)' },
  h: { margin: '0 0 6px', fontSize: 16, fontWeight: 700, color: '#f4f5f7' },
  p: { margin: '0 0 14px', fontSize: 13, lineHeight: 1.6, color: '#b0b6c0' },
  in: { width: '100%', boxSizing: 'border-box', marginBottom: 8, padding: '10px 12px', borderRadius: 8, border: '1px solid #2a2f3a', background: '#0b0d12', color: '#e8e8ea', fontSize: 14, fontFamily: font },
  err: { margin: '2px 0 8px', fontSize: 12.5, color: '#ff8a8a' },
  row: { display: 'flex', gap: 8, marginTop: 6 },
  ghost: { flex: 1, padding: 10, borderRadius: 8, border: '1px solid #2a2f3a', background: 'none', color: '#b0b6c0', fontSize: 13.5, cursor: 'pointer', fontFamily: font },
  danger: { flex: 1, padding: 10, borderRadius: 8, border: 0, background: '#b3403a', color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: font },
}
