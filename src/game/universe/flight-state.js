// 우주선 상태 저장 — 다시 타면 그 자리에서 이어서, 우주 지도에는 세워 둔 자리 표시
// p: 태양 중심 적도 좌표(m), q: 방향 쿼터니언 [x, y, z, w], target: 목적지 이름, auto: 자동 비행 중이었는지
import { SUN } from './ux-consts.js';

const KEY = 'momentum.flight.state';
const EPS = 23.4393 * Math.PI / 180;

export function loadShip() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    return v && Array.isArray(v.p) && v.p.length === 3 && v.p.every(Number.isFinite) ? v : null;
  } catch { return null; }
}
export function saveShip(st) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...st, t: Date.now() })); } catch { /* 저장 불가 — 이번만 */ }
}

// 적도 좌표 → 지도(황도면 투영, 지구가 원점)의 위치와 기수 방향(라디안)
const toEcl = ([x, y, z]) => [x, y * Math.cos(EPS) + z * Math.sin(EPS), -y * Math.sin(EPS) + z * Math.cos(EPS)];
export function shipOnMap(st) {
  if (!st) return null;
  const e = toEcl(st.p);
  let ang = 0;
  if (st.q) { // 앞(−Z)을 쿼터니언으로 돌린 방향
    const [qx, qy, qz, qw] = st.q;
    const f = [-(2 * (qx * qz + qw * qy)), -(2 * (qy * qz - qw * qx)), -(1 - 2 * (qx * qx + qy * qy))];
    const fe = toEcl(f); ang = Math.atan2(fe[1], fe[0]);
  }
  const dSun = Math.hypot(...st.p);
  return { wx: SUN[0] + e[0], wy: SUN[1] + e[1], ang, dSun };
}
