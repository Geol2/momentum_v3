// NASA 오늘의 천문 사진(APOD) — 새 엔드포인트 응답을 카드용으로 정리하는 순수 함수
// 예전 api.nasa.gov/planetary/apod 는 2026-12-01 아카이브됐어요.
// 새 주소는 WordPress JSON 배열(최신순)이고, explanation·copyright 가 HTML 문자열이에요.
export const APOD_URL = 'https://science.nasa.gov/wp-json/wp/v2/apod-basic'

/** HTML 문자열 → 일반 텍스트 (태그 제거 + 기본 엔티티 복원) */
export function htmlToText(s) {
  return String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&#8217;/g, '’').replace(/&#8216;/g, '‘')
    .replace(/&#8220;/g, '“').replace(/&#8221;/g, '”').replace(/&#8211;/g, '–').replace(/&#8212;/g, '—')
    .replace(/\s+/g, ' ').trim()
}

/** 고해상도 이미지 주소를 카드에 맞는 폭으로 줄이기 (assets.science.nasa.gov 는 w·h 파라미터로 크기 조절) */
export function sizedImage(url, w = 1200) {
  if (!url) return null
  try {
    const u = new URL(url)
    u.searchParams.delete('h')
    u.searchParams.set('w', String(w))
    u.searchParams.set('fit', 'clip')
    return u.toString()
  } catch { return url }
}

/** 응답(배열 또는 객체 하나) → 카드 데이터. 오늘 것이 없으면 가장 최근 것. */
export function parseApod(json) {
  const list = Array.isArray(json) ? json : [json]
  const a = list.filter((x) => x && x.date).sort((p, q) => (p.date < q.date ? 1 : -1))[0]
  if (!a) throw new Error('apod: empty')
  const isImage = a.media_type === 'image'
  return {
    title: htmlToText(a.title),
    date: a.date,
    text: htmlToText(a.explanation),
    img: isImage ? sizedImage(a.hdurl) : null,
    alt: htmlToText(a.alt),
    copyright: htmlToText(a.copyright) || null,
    link: a.permalink || a.url || 'https://science.nasa.gov/',
    video: isImage ? null : (a.permalink || a.url || null),
  }
}
