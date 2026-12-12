// 우주선(flight.js)과 3D 은하(galaxy3d.js)가 같이 쓰는 '길' 자료 — 성간 도로망과 웜홀 연결망
// 좌표는 모두 태양 중심 적도 직교 좌표(m). 두 화면이 같은 규칙으로 계산해서 위치가 똑같이 맞아요.

const LY = 9.4607e15, AU = 1.495978707e11;
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// 외계 행성계 한국어 이름(목록 이름이 영어인 것)
export const STAR_KO = { 'Alpha Centauri': '알파 센타우리', 'GJ 411': '랄랑드 21185', 'GJ 887': '라카유 9352', 'Ross 128': '로스 128', 'Gliese 15': '글리제 15', 'YZ Cet': '고래자리 YZ', 'Epsilon Indi': '인디언자리 엡실론', 'tau Ceti': '고래자리 타우', 'GJ 273': '루이텐 별', 'Kapteyn': '캅테인 별', 'Wolf 1061': '울프 1061', 'Gliese 876': '글리제 876', 'Gliese 832': '글리제 832', 'Gliese 674': '글리제 674', 'GJ 687': '글리제 687', 'TRAPPIST-1': '트라피스트-1' };
export const koStar = (n) => STAR_KO[n] || n;

/**
 * 성간 도로망: 가까운 외계 행성계 n곳 — 가까운 8곳은 태양계 출구와, 그리고 서로 가장 가까운 이웃 2곳씩
 * @param list [{ name, p }] (p = 태양 중심 좌표, 단위 무관)
 * @returns { nodes: 고른 행성계(가까운 순), exits: 출구와 이어진 것, links: [[A, B]] }
 */
export function starRoadPlan(list, n = 16) {
  const nodes = list.slice().sort((a, b) => len(a.p) - len(b.p)).slice(0, n);
  const exits = nodes.slice(0, 8), links = [], seen = new Set();
  const dd = (x, y) => len([x.p[0] - y.p[0], x.p[1] - y.p[1], x.p[2] - y.p[2]]);
  for (const A of nodes) {
    for (const B of nodes.filter((x) => x !== A).sort((x, y) => dd(x, A) - dd(y, A)).slice(0, 2)) {
      const key = [A.name, B.name].sort().join('|');
      if (!seen.has(key)) { seen.add(key); links.push([A, B]); }
    }
  }
  return { nodes, exits, links };
}

// ── 웜홀 연결망(가설) ──
// 토성 ↔ 트라피스트-1 ↔ 우리은하 중심, 토성 ↔ 안드로메다 ↔ 거품 우주
export const WH_LINKS = [['satA', 'trapA'], ['trapB', 'sgr'], ['satB', 'm31A'], ['m31B', 'bub']];
export const WH_A = 5e7; // 기본 목 반지름(m) — 상상으로 정한 5만 km

/**
 * 입구 자리 계산
 * @param a { sat:{p}, trap:{p, off}, sgr:{p, off}, m31:{p, off}, bub:{p, r, id} } — off = 기준 천체에서 떨어진 거리(m)
 * @returns { 열쇠: { at: 이름, p } }
 */
export function wormholeSpots(a) {
  const beside = (B, dist, tw) => {
    const o = norm(B.p.some((x) => x) ? B.p : [1, 0, 0]), side = norm(cross(o, Math.abs(o[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), up = cross(o, side);
    const c = Math.cos(tw), s = Math.sin(tw);
    return [0, 1, 2].map((i) => B.p[i] + (side[i] * c + up[i] * s) * dist - o[i] * dist * 0.3);
  };
  const S = {};
  if (a.sat) { S.satA = { at: '토성 근처', p: beside(a.sat, 2e10, 0) }; S.satB = { at: '토성 근처', p: beside(a.sat, 2e10, Math.PI) }; }
  if (a.trap) { S.trapA = { at: '트라피스트-1 근처', p: beside(a.trap, a.trap.off, 0.6) }; S.trapB = { at: '트라피스트-1 근처', p: beside(a.trap, a.trap.off, 0.6 + Math.PI) }; }
  if (a.sgr) S.sgr = { at: '우리은하 중심 근처', p: beside(a.sgr, a.sgr.off, 1.2) };
  if (a.m31) { S.m31A = { at: '안드로메다 은하 근처', p: beside(a.m31, a.m31.off, 0.3) }; S.m31B = { at: '안드로메다 은하 근처', p: beside(a.m31, a.m31.off, 0.3 + Math.PI) }; }
  if (a.bub) { const o = norm(a.bub.p); S.bub = { at: `거품 우주 ${a.bub.id} 앞`, p: a.bub.p.map((x, i) => x - o[i] * a.bub.r * 2.2) }; }
  return S;
}
// 목 반지름: 아주 먼 곳은 64비트 좌표가 듬성듬성해서 그 간격의 수백 배 이상으로
export const whRadius = (A, B) => Math.max(WH_A, len(A.p) * 4e-14, len(B.p) * 4e-14);
export const whShort = (at) => at.replace(/ (근처|앞)$/, '');
export const whName = (A, B) => `웜홀 (${whShort(A.at)} → ${whShort(B.at)})`;
// 기준 천체에서 떨어진 거리(두 화면 공통)
export const WH_OFF = { trap: 0.05 * AU, sgrRs: 2e4, m31: 0.35 };
export const M31_R = 110000 * LY;
// 거품 우주 중 지구에서 가장 가까운 것이 웜홀 끝
export const nearestBubble = (layout) => layout.slice().sort((a, b) => a.d - b.d)[0];
