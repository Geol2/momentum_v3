// 멀티버스 — 다른 우주로 가는 "문"(실제 물리 가설)과, 시드 하나로 만드는 우주.
// 화면(multiverse.js)과 나눠 둔 순수 함수라 테스트할 수 있어요(tests/multiverse.test.mjs).
//
// 정직하게: 모든 문에 근거 수준을 붙입니다. 우주 모습은 상수에서 나온 "대략적 추정 + 상상도"예요.

/** 근거 수준(높은 → 낮은) */
export const EVIDENCE = {
  theory: '확립된 이론에서 나오는 결과',
  math: '방정식의 해(실제 존재는 모름)',
  hypo: '가설',
  unseen: '관측으로 확인된 적 없음',
}

export const GATES = {
  horizon: {
    name: '지평선 너머',
    who: '레벨 1 멀티버스 · 테그마크 분류',
    evidence: ['theory', 'unseen'],
    how: '우주가 끝없이 넓다면, 우리가 볼 수 있는 범위(지름 약 930억 광년) 바깥에도 같은 물리 법칙의 영역이 끝없이 이어져요.',
    trip: '그냥 아주 멀리 가면 돼요. 하지만 우주 팽창이 빛보다 빨리 멀어지게 해서 실제로는 영영 닿을 수 없어요.',
    facts: [
      '은하 배치만 달라요 — 영역이 끝없이 많으면 결국 우리와 똑같은 배치도 어딘가 나와요',
      '나와 똑같은 사람이 있는 영역까지 거리: 대략 10^(10^29) m (테그마크의 추정)',
      '우리가 사는 관측 가능한 우주와 똑같은 영역까지: 대략 10^(10^115) m',
    ],
    vary: 'none',
  },
  bubble: {
    name: '거품 우주',
    who: '영원한 급팽창 · 레벨 2 멀티버스',
    evidence: ['hypo', 'unseen'],
    how: '급팽창이 어떤 곳에선 멈추고 어떤 곳에선 계속되면서, 거품처럼 우주가 끝없이 생긴다는 가설이에요. 거품마다 물리 상수가 다를 수 있어요.',
    trip: '갈 방법은 없어요. 다른 거품과 부딪혔다면 우주배경복사에 원 모양 흔적이 남았을 수 있어서 실제로 찾아봤지만(2011년 WMAP 자료 분석 등) 확실한 흔적은 아직 없어요.',
    facts: ['상수가 크게 다를 수 있어요 — 대부분은 은하도, 별도, 화학도 없는 우주일 거예요'],
    vary: 'wide',
  },
  bh: {
    name: '블랙홀 속 아기 우주',
    who: '스몰린의 우주 자연선택 · 포프와브스키의 튕김 우주',
    evidence: ['hypo', 'unseen'],
    how: '블랙홀 중심에서 물질이 무한히 뭉치지 않고 튕겨 나와 새 우주가 팽창한다는 가설이에요. 스몰린은 그때 물리 상수가 조금씩 바뀐다고 봤어요(부모 우주를 닮은 자식 우주).',
    trip: '블랙홀에 들어가면 돼요 — 다만 돌아올 수 없고, 밖에서 확인할 방법도 없어요. 우리 우주도 어떤 블랙홀 안일 수 있다는 계산(포프와브스키)도 있어요.',
    facts: [
      '스몰린의 예측: 상수가 블랙홀을 가장 많이 만드는 쪽으로 「진화」했다',
      '그래서 중성자별 최대 질량이 약 1.6 태양질량보다 작아야 한다고 했는데, 2 태양질량이 넘는 중성자별이 관측돼 반박 근거로 거론돼요',
    ],
    vary: 'small',
  },
  wormhole: {
    name: '통과 가능한 웜홀',
    who: '모리스-손 웜홀(1988)',
    evidence: ['math', 'unseen'],
    how: '일반상대론 방정식에는 사람이 지나갈 수 있는 웜홀 해가 있어요. 먼 곳이나 다른 우주의 두 지점을 잇는 지름길이에요.',
    trip: '입구가 무너지지 않게 「음의 에너지」를 가진 특이 물질로 받쳐야 해요. 카시미르 효과처럼 아주 작은 음의 에너지는 실험으로 확인됐지만, 웜홀을 받칠 만큼 모으는 방법은 아무도 몰라요.',
    facts: ['회전하는 블랙홀(커 블랙홀) 방정식에도 다른 우주로 나가는 길이 나오지만, 안쪽이 불안정하다는 계산(질량 팽창)이 있어요'],
    vary: 'none',
  },
}

/** 시드가 같으면 늘 같은 수열 */
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const OUR = { G: 1, lambda: 1, alpha: 1 } // 우리 우주 = 1배

/**
 * 우주 하나 만들기. parent는 아기 우주(bh)가 닮을 부모 상수.
 * G: 중력 세기 배율, lambda: 우주 상수(암흑 에너지) 배율, alpha: 전자기력 세기(미세 구조 상수) 배율
 */
export function makeUniverse(gate, seed, parent = OUR, gen = 1) {
  const r = rng(seed)
  const g = GATES[gate] ? gate : 'horizon'
  let c
  if (GATES[g].vary === 'wide') {
    c = { G: 10 ** (r() * 2 - 1), lambda: 10 ** (r() * 5 - 1), alpha: 0.6 + r() } // G 0.1~10배, Λ 0.1~1만 배, α 0.6~1.6배
  } else if (GATES[g].vary === 'small') {
    const m = () => 1 + (r() * 2 - 1) * 0.05 // 부모에서 ±5%
    c = { G: parent.G * m(), lambda: parent.lambda * m(), alpha: parent.alpha * m() }
  } else {
    c = { ...OUR }
  }
  const out = judge(c)
  return {
    gate: g,
    seed,
    gen: g === 'bh' ? gen : 1,
    id: `${g[0].toUpperCase()}-${(seed >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`,
    consts: c,
    ...out,
    look: look(r, c, out),
  }
}

/**
 * 상수 → 결과(대략적 추정). 근거가 되는 연구는 문구에 같이 씁니다.
 *  - 은하: 우주 상수가 관측값의 수백 배를 넘으면 물질이 뭉치기 전에 팽창이 이겨 은하가 못 생긴다(와인버그 1987의 논리)
 *  - 별 수명: 단순 모형에서 별의 밝기 ∝ G⁴ → 수명 ∝ 1/G⁴ (태양 같은 별 약 100억 년 기준)
 *  - 화학: 전자기력이 약 4% 넘게 다르면 별 속에서 탄소나 산소 중 하나가 거의 안 만들어진다(오버후머 등, 2000)
 */
export function judge(c) {
  const notes = []
  const galaxyFactor = c.lambda >= 300 ? 0 : 1 / (1 + Math.max(0, c.lambda - 1) / 60)
  if (galaxyFactor === 0) notes.push(['bad', `우주 상수가 ${fmtX(c.lambda)} — 물질이 뭉치기 전에 팽창이 이겨 은하가 생기지 못해요(와인버그의 추정 범위)`])
  else if (c.lambda > 20) notes.push(['warn', `우주 상수가 ${fmtX(c.lambda)} — 은하가 훨씬 적고 듬성듬성해요`])
  else if (c.lambda < 0.5) notes.push(['ok', `우주 상수가 ${fmtX(c.lambda)} — 팽창이 느려 은하가 더 많이 뭉쳐요`])
  const sunLifeYr = 1e10 / c.G ** 4
  if (c.G > 1.4) notes.push([sunLifeYr < 1e9 ? 'bad' : 'warn', `중력이 ${fmtX(c.G)} — 별이 빨리 타서 태양 같은 별 수명 약 ${fmtYears(sunLifeYr)} (단순 모형)`])
  else if (c.G < 0.7) notes.push(['warn', `중력이 ${fmtX(c.G)} — 별이 천천히 타요(수명 약 ${fmtYears(sunLifeYr)}), 대신 뭉치기 어려워 별이 드물어요`])
  const chemOk = Math.abs(c.alpha - 1) <= 0.04
  if (!chemOk) notes.push(['bad', `전자기력이 ${fmtX(c.alpha)} — 별 속에서 탄소나 산소가 거의 안 만들어져 우리 같은 생명 화학은 어려워요(추정)`])
  const stars = galaxyFactor > 0 && sunLifeYr >= 1e8
  const life = stars && chemOk && sunLifeYr >= 1e9 && c.lambda < 100
  if (!notes.length) notes.push(['ok', '상수가 우리 우주와 거의 같아요 — 은하·별·행성이 비슷하게 생겨요'])
  return { galaxyFactor, sunLifeYr, chemOk, stars, life, notes }
}

/** 화면용 모습(상상도): 은하 수·모양·별 색 */
function look(r, c, out) {
  const n = Math.round(out.galaxyFactor * (26 + r() * 20))
  const galaxies = []
  for (let i = 0; i < n; i++) {
    const u = r(), v = r(), w = r()
    const rad = 120 + Math.cbrt(u) * 520
    const th = v * Math.PI * 2, ph = Math.acos(2 * w - 1)
    galaxies.push({
      x: rad * Math.sin(ph) * Math.cos(th), y: rad * Math.cos(ph) * 0.7, z: rad * Math.sin(ph) * Math.sin(th),
      size: 18 + r() * 40,
      arms: r() < 0.25 ? 0 : 2 + Math.floor(r() * 3), // 0 = 타원 은하
      twist: 2 + r() * 4,
      tiltX: r() * Math.PI, tiltZ: r() * Math.PI,
    })
  }
  // 중력이 셀수록 별이 뜨겁고 푸르게(상상도), 약할수록 붉게
  const heat = Math.max(0, Math.min(1, 0.5 + Math.log10(c.G) * 0.5))
  // 은하가 없으면 흩어진 가스만
  const gas = n === 0 ? 1 : Math.min(1, Math.log10(Math.max(1, c.lambda)) / 2.5)
  // 배경은 거의 검게(색은 아주 살짝만 — 뜨거운 우주는 푸른 기, 차가운 우주는 붉은 기)
  return { galaxies, heat, gas, tint: [0.004 + (1 - heat) * 0.006, 0.003, 0.006 + heat * 0.008] }
}

export function fmtX(x) {
  if (x >= 100) return `${Math.round(x).toLocaleString('ko-KR')}배`
  if (x >= 10) return `${x.toFixed(0)}배`
  return `${x.toFixed(2)}배`
}

export function fmtYears(y) {
  if (y >= 1e12) return `${(y / 1e12).toFixed(1)}조 년`
  if (y >= 1e8) return `${Math.round(y / 1e8).toLocaleString('ko-KR')}억 년`
  if (y >= 1e4) return `${Math.round(y / 1e4).toLocaleString('ko-KR')}만 년`
  return `${Math.round(y).toLocaleString('ko-KR')}년`
}
