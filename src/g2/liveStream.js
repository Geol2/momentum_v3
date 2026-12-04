// Deepgram 실시간 받아 적기(WebSocket). 안경 통역과 PC 소리 통역이 같이 씁니다.
// 토큰은 서버가 주는 30초짜리 임시 토큰(진짜 키는 서버에만 있음).
import { createSentenceSplitter } from './liveText.js'

// 실시간 통역(Deepgram 스트리밍): 들리는 단어를 바로 보여 주고, 문장이 끝나면 번역해요.
const LIVE_URL = 'wss://api.deepgram.com/v1/listen?language=en&encoding=linear16&channels=1'
  + '&interim_results=true&smart_format=true&punctuate=true&endpointing=400&utterance_end_ms=1200'
// sampleRate: 보내는 16bit PCM의 샘플레이트(안경 마이크 16000, PC 브라우저는 보통 48000)
export function openLive(token, model, { onWords, onSentence, onClose, onError, sampleRate = 16000 }) {
  const ws = new WebSocket(`${LIVE_URL}&sample_rate=${sampleRate}&model=${encodeURIComponent(model || 'nova-3')}`, ['bearer', token])
  ws.binaryType = 'arraybuffer'
  const pending = [] // 연결되기 전에 들어온 소리
  const sp = createSentenceSplitter(30)
  const emit = (list) => list.forEach(onSentence)
  ws.onopen = () => { while (pending.length) ws.send(pending.shift()) }
  ws.onmessage = (ev) => {
    let m
    try { m = JSON.parse(ev.data) } catch { return }
    if (m.type === 'UtteranceEnd') { emit(sp.push('', true)); onWords(''); return }
    if (m.type !== 'Results') return
    const text = m.channel?.alternatives?.[0]?.transcript || ''
    if (m.is_final) {
      // 확정된 글자만 문장 나누기에 넣어요(온점·물음표에서 끊기, 말이 멈추면 남은 것도)
      emit(sp.push(text, !!m.speech_final))
      onWords(sp.pending())
    } else {
      onWords(`${sp.pending()} ${text}`.trim())
    }
  }
  ws.onerror = () => onError?.('실시간 인식 서버에 연결하지 못했어요.')
  ws.onclose = (ev) => { emit(sp.flush()); onClose?.(ev) }
  return {
    send(chunk) {
      if (ws.readyState === WebSocket.OPEN) ws.send(chunk)
      else if (ws.readyState === WebSocket.CONNECTING) { pending.push(chunk); if (pending.length > 30) pending.shift() }
    },
    /** 멈출 때: 끝나지 않은 말을 돌려주고, 이후 오는 결과는 버려요(멈춘 뒤 같은 문장이 또 들어와 중복되던 것). */
    close() {
      const rest = sp.pending()
      ws.onmessage = null
      ws.onclose = null
      try { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'CloseStream' })) } catch { /* 무시 */ }
      setTimeout(() => { try { ws.close() } catch { /* 무시 */ } }, 300)
      return rest
    },
  }
}
