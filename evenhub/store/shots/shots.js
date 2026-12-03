// 스토어 스크린샷용: 실제 안경 화면 그리기(render)에 예시 데이터를 넣어 차례로 띄웁니다.
// 공식 시뮬레이터에서 열고, 아래로 쓸기(down)마다 다음 장면 → /api/screenshot/glasses 로 캡처.
// 사용법은 make-shots.sh 참고. 앱 번들에는 들어가지 않습니다.
import { connectGlasses } from '../../../src/g2/bridge.js'
import { render } from '../../../src/g2/screens.js'
import { text } from '../../../src/g2/layout.js'

const answer = `오늘 할 일은 3개예요.\n\n1. 10:00 팀 회의\n2. 14:00 API 문서 정리\n3. 저녁 영단어 20개 복습\n\n회의 전에 지난주 회의록을 한 번 보고 가면 좋아요.`

// 커버(1152x576)용: 오른쪽 절반에 이름과 기능. make-shots.sh가 2배로 키워 달 그림 옆에 붙여요.
const cover = { texts: [
  text('title', 300, 40, 276, 40, '달빛 서랍', { level: 2 }),
  text('body', 300, 110, 276, 170, 'Claude에게 묻기\n단어 카드 복습\n오늘 할 일\n메모'),
], capture: 'body' }

export const SCENES = [
  ['cover', null, null, cover],
  ['1-home', { screen: 'home', cursor: 1 }, { aiEnabled: true }],
  ['2-ask', { screen: 'ask', page: 0 }, { aiEnabled: true, voiceEnabled: true, voice: { status: 'idle' }, ai: { status: 'done', question: '오늘 일정 정리해 줘', answer } }],
  ['3-ask-voice', { screen: 'ask', page: 0 }, { aiEnabled: true, voiceEnabled: true, voice: { status: 'recording', seconds: 4 }, ai: { status: 'done', question: '오늘 일정 정리해 줘', answer } }],
  ['4-cards', { screen: 'cards', deckId: 'it-en', queue: ['it-latency', 'it-throughput'], idx: 0, flipped: true, known: 0, unknown: 0, retried: [] }, {}],
  ['5-todos', { screen: 'todos', cursor: 1 }, { todos: [
    { id: 1, text: '팀 회의', timeLabel: '10:00', done: true },
    { id: 2, text: 'API 문서 정리', timeLabel: '14:00', done: false },
    { id: 3, text: '영단어 20개 복습', done: false },
  ] }],
]

const g = await connectGlasses()
let i = 0
const show = () => { const [name, st, data, page] = SCENES[i]; console.log('scene', i, name); g.show(page || render(st, data)) }
g.onGesture((gesture) => {
  if (gesture === 'down') i = Math.min(i + 1, SCENES.length - 1)
  if (gesture === 'up') i = Math.max(i - 1, 0)
  show()
})
show()
