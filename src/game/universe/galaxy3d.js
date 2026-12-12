// 우리은하 · 국부은하군 3D 보기 (three.js)
// 단위: 1 = 1광년. 은하 중심 좌표계(은하 중심 = 원점, x = 태양→은하 중심 방향, y = 은하 회전 방향, z = 북쪽 은하극)
// three 좌표 = (x, z, -y) → 은하 원반이 수평면.
// 실제 데이터: 별(AT-HYG · Gaia DR3), 성운·성단·블랙홀(OpenNGC 등), 외계 행성계(Open Exoplanet Catalogue),
// 위성은하. 나선팔·막대·팽대부는 최신 연구(막대 길이 약 5 kpc · 기울기 약 27° · 나선 기울기 약 12°)를 따른 모형.
import * as THREE from 'three';
import { bvRgb } from './deep-stars.js';
import { eclToEq, eqToEclXYZ } from './gaia-tiles.js';
import galUrl from './galaxies-2mrs.bin?url';
import { koStar, starRoadPlan, WH_LINKS, WH_OFF, M31_R, wormholeSpots, whName, nearestBubble } from './space-links.js';
import { loadShip } from './flight-state.js';
import { buildWeb, cmbShell, LANDMARKS, distanceAtZ, distanceAtLookback, atDistance, R_CMB, R_FIRST, fmtYi } from './deep-universe.js';

const R0 = 26670;           // 태양 ~ 은하 중심 거리 (광년, GRAVITY 2019 ~ 8.18 kpc)
const Z0 = 66;              // 태양의 원반 위 높이
const KPC = 3261.56;
const barAngle = Math.PI - (27 * Math.PI) / 180; // 막대 방향: 은하 중심→태양 방향(-x)에서 회전 방향으로 27°

// 적도좌표(J2000) → 은하좌표 회전 행렬
const T = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.4448296300, 0.7469822445],
  [-0.8676661490, -0.1980763734, 0.4559837762],
];
/** 적경·적위(도)·거리(광년) → three 좌표 [x, y, z] */
export function eqTo3(ra, dec, ly) {
  const a = (ra * Math.PI) / 180, d = (dec * Math.PI) / 180;
  const e = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const g = T.map((r) => r[0] * e[0] + r[1] * e[1] + r[2] * e[2]);
  const gx = g[0] * ly - R0, gy = g[1] * ly, gz = g[2] * ly + Z0;
  return [gx, gz, -gy];
}
const gal3 = (gx, gy, gz) => [gx, gz, -gy];
/** 태양 중심 적도 직교(광년) → three 좌표 */
function eqXYZTo3(ex, ey, ez) {
  const gx = T[0][0] * ex + T[0][1] * ey + T[0][2] * ez, gy = T[1][0] * ex + T[1][1] * ey + T[1][2] * ez, gz = T[2][0] * ex + T[2][1] * ey + T[2][2] * ez;
  return [gx - R0, gz + Z0, -gy];
}
/** three 좌표 → 태양 중심 황도 직교(광년) */
function threeToEcl(x, y, z) {
  const gx = x + R0, gy = -z, gz = y - Z0;
  const ex = T[0][0] * gx + T[1][0] * gy + T[2][0] * gz, ey = T[0][1] * gx + T[1][1] * gy + T[2][1] * gz, ez = T[0][2] * gx + T[1][2] * gy + T[2][2] * gz;
  return eqToEclXYZ(ex, ey, ez);
}

function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 점 구름 버퍼 ──
class PointBuf {
  constructor() { this.p = []; this.c = []; this.s = []; }
  add(x, y, z, r, g, b, size) { this.p.push(x, y, z); this.c.push(r, g, b); this.s.push(size); }
  get count() { return this.s.length; }
  build(material) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    geo.setAttribute('size', new THREE.Float32BufferAttribute(this.s, 1));
    geo.computeBoundingSphere();
    const pts = new THREE.Points(geo, material);
    pts.frustumCulled = false;
    return pts;
  }
}

function pointMaterial({ additive = true, opacity = 1, minPx = 0.6, maxPx = 26, fade = [0, 0] } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uScale: { value: 600 }, uOpacity: { value: opacity }, uMin: { value: minPx }, uMax: { value: maxPx }, uFade: { value: new THREE.Vector2(...fade) } },
    vertexShader: `
      attribute float size; attribute vec3 color; varying vec3 vColor; varying float vFade;
      uniform float uScale, uMin, uMax; uniform vec2 uFade;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        float px = size * uScale / max(1.0, -mv.z);
        vFade = clamp(px / max(uMin, 0.001), 0.0, 1.0);   // 아주 작으면 흐리게(깜빡임 방지)
        // 모형 입자는 카메라에 가까워지면 사라짐(가까이선 실제 별을 보여 줌)
        if (uFade.y > 0.0) vFade *= smoothstep(uFade.x, uFade.y, -mv.z);
        gl_PointSize = clamp(px, uMin, uMax);
        vColor = color;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vFade; uniform float uOpacity; uniform vec2 uFade;
      void main(){
        vec2 d = gl_PointCoord - 0.5; float r = length(d);
        if (r > 0.5) discard;
        float a = smoothstep(0.5, 0.0, r); a = a * a;
        gl_FragColor = vec4(vColor, a * uOpacity * (0.35 + 0.65 * vFade) * (uFade.y > 0.0 ? vFade : 1.0));
      }`,
  });
}

// ── 은하 모형 생성기 ──
// 은하 자체 좌표(원반 = xy, 법선 = z)에서 만들고, 마지막에 방향·위치를 입힘
function makeGalaxy(o, seed) {
  const R = rng(seed);
  const gauss = () => { let u = 0; while (!u) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); };
  const stars = new PointBuf(), dust = new PointBuf();
  const tanP = Math.tan((o.pitch * Math.PI) / 180);
  const put = (buf, x, y, z, col, size) => buf.add(x, y, z, col[0], col[1], col[2], size);
  const OLD = [1.0, 0.86, 0.66], DISK = [0.86, 0.88, 1.0], YOUNG = [0.55, 0.72, 1.0], HII = [1.0, 0.35, 0.6], CORE = [1.0, 0.8, 0.5];
  const k = o.scale || 1;
  // 원반(지수 분포)
  for (let i = 0; i < o.nDisk * k; i++) {
    let r = -o.hR * Math.log(R() * R() + 1e-9) * 0.7;
    if (r > o.rMax) r = R() * o.rMax;
    const th = R() * Math.PI * 2;
    put(stars, r * Math.cos(th), r * Math.sin(th), gauss() * o.hZ, R() < 0.5 ? DISK : OLD, o.starSize * (0.6 + R() * 0.8));
  }
  // 나선팔
  for (const arm of o.arms || []) {
    const n = arm.n * k;
    for (let i = 0; i < n; i++) {
      const r = arm.rIn + Math.pow(R(), 0.8) * (arm.rOut - arm.rIn);
      const th = arm.th0 + Math.log(r / arm.r0) / tanP + gauss() * (o.armSpread || 0.06) + (o.flocc ? Math.sin(r * 0.0009 + arm.th0 * 3) * 0.25 : 0);
      const w = arm.width * (0.6 + 0.4 * (r / arm.rOut));
      const dr = gauss() * w;
      const x = (r + dr) * Math.cos(th), y = (r + dr) * Math.sin(th);
      const q = R();
      const col = q < 0.04 ? HII : q < (arm.major ? 0.45 : 0.7) ? YOUNG : DISK;
      put(stars, x, y, gauss() * o.hZ * 0.5, col, o.starSize * (col === HII ? 2.6 : 1.1 + R() * 0.8));
      // 먼지띠(팔 안쪽 가장자리)
      if (o.dust && R() < 0.35) {
        const rd = r - w * 0.9 + gauss() * w * 0.4;
        dust.add(rd * Math.cos(th), rd * Math.sin(th), gauss() * o.hZ * 0.25, 0.09, 0.05, 0.03, o.starSize * 2.2);
      }
    }
  }
  // 고리(안드로메다의 10 kpc 고리 등)
  if (o.ring) {
    for (let i = 0; i < o.ring.n * k; i++) {
      const th = R() * Math.PI * 2, r = o.ring.r + gauss() * o.ring.w;
      put(stars, r * Math.cos(th), r * Math.sin(th), gauss() * o.hZ * 0.5, R() < 0.08 ? HII : YOUNG, o.starSize * 1.4);
      if (o.dust && R() < 0.4) { const rd = r + gauss() * o.ring.w * 0.5; dust.add(rd * Math.cos(th), rd * Math.sin(th), gauss() * 40, 0.09, 0.05, 0.03, o.starSize * 2.4); }
    }
  }
  // 막대
  if (o.bar) {
    const ca = Math.cos(o.bar.angle), sa = Math.sin(o.bar.angle);
    for (let i = 0; i < o.bar.n * k; i++) {
      const u = (R() * 2 - 1) * o.bar.len * Math.sqrt(R());
      const v = gauss() * o.bar.len * 0.22, w = gauss() * o.bar.len * 0.12;
      put(stars, u * ca - v * sa + (o.bar.ox || 0), u * sa + v * ca + (o.bar.oy || 0), w, R() < 0.7 ? OLD : CORE, o.starSize * 1.3);
    }
  }
  // 팽대부
  if (o.bulge) {
    for (let i = 0; i < o.bulge.n * k; i++) {
      const r = Math.abs(gauss()) * o.bulge.r;
      const th = R() * Math.PI * 2, ph = Math.acos(2 * R() - 1);
      put(stars, r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph) * (o.bulge.flat || 0.6), R() < 0.5 ? CORE : OLD, o.starSize * 1.5);
    }
    for (let i = 0; i < 600 * k; i++) put(stars, gauss() * o.bulge.r * 0.08, gauss() * o.bulge.r * 0.08, gauss() * o.bulge.r * 0.05, [1, 0.92, 0.75], o.starSize * 2);
  }
  // 헤일로
  for (let i = 0; i < (o.nHalo || 0) * k; i++) {
    const r = o.rMax * (0.3 + Math.pow(R(), 0.6) * 1.6);
    const th = R() * Math.PI * 2, ph = Math.acos(2 * R() - 1);
    put(stars, r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th), r * Math.cos(ph), [0.75, 0.75, 0.85], o.starSize * 0.8);
  }
  // 덩어리(불규칙 은하·별 탄생 구역)
  for (const c of o.clumps || []) {
    for (let i = 0; i < c.n * k; i++) put(stars, c.x + gauss() * c.r, c.y + gauss() * c.r, gauss() * c.r * 0.4, c.col || HII, o.starSize * (c.size || 1.8));
  }
  return { stars, dust };
}

// 은하 자체 좌표 → 월드 좌표: 원반 법선 n(월드)·위치
function orient(buf, normal, pos, spin = 0) {
  const n = new THREE.Vector3(...normal).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  const qs = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin);
  q.multiply(qs);
  const v = new THREE.Vector3();
  for (let i = 0; i < buf.p.length; i += 3) {
    v.set(buf.p[i], buf.p[i + 1], buf.p[i + 2]).applyQuaternion(q);
    buf.p[i] = v.x + pos[0]; buf.p[i + 1] = v.y + pos[1]; buf.p[i + 2] = v.z + pos[2];
  }
}
// 시선 방향(우리→은하)과 경사각으로 원반 법선 만들기
function normalFor(pos, inclDeg, paDeg) {
  const los = new THREE.Vector3(...pos).normalize();
  const up = Math.abs(los.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const e1 = new THREE.Vector3().crossVectors(los, up).normalize();
  const e2 = new THREE.Vector3().crossVectors(los, e1).normalize();
  const pa = (paDeg * Math.PI) / 180, inc = (inclDeg * Math.PI) / 180;
  const perp = e1.multiplyScalar(Math.cos(pa)).add(e2.multiplyScalar(Math.sin(pa)));
  return los.clone().multiplyScalar(-Math.cos(inc)).add(perp.multiplyScalar(Math.sin(inc))).toArray();
}


// 거품 우주(가설) — 관측 가능한 우주 밖의 무지갯빛 비눗방울들. 위치·크기는 상상(시드로 고정)
export const BUBBLE_SEEDS = [0x1a2b3c, 0x77aa31, 0x5e1f90, 0xc0ffee, 0x31337, 0x9e3779, 0x4242aa];
export const BUBBLE_FRAG = `uniform float uA, uT; varying vec3 vN; varying vec3 vV; varying vec3 vP;
void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float rim = pow(f, 2.2);
  vec3 c = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + f * 1.3 + uT * 0.05 + vP.y * 0.000000000002));
  gl_FragColor = vec4(c * (0.35 + rim * 1.2), (0.06 + rim * 0.75) * uA); }`;
export const BUBBLE_VERT = `varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vV = cameraPosition - w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
export function bubbleLayout(R) { // 거품 7개: 지구에서 1.5~3배 우주배경복사 거리, 반지름 0.3~0.7배
  return BUBBLE_SEEDS.map((seed, i) => {
    let a = seed >>> 0; const r = () => ((a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296);
    const th = r() * Math.PI * 2, z = r() * 1.6 - 0.8, k = Math.sqrt(1 - z * z), d = R * (1.5 + r() * 1.5);
    return { seed, id: `B-${(seed >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`, dir: [k * Math.cos(th), z, k * Math.sin(th)], d, r: R * (0.3 + r() * 0.4) };
  });
}
function makeBubbles(scene) {
  const group = new THREE.Group(), geo = new THREE.SphereGeometry(1, 48, 24);
  const mat = new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 }, uT: { value: 0 } }, vertexShader: BUBBLE_VERT, fragmentShader: BUBBLE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const list = bubbleLayout(R_CMB).map((b) => {
    const pos = new THREE.Vector3(...b.dir).multiplyScalar(b.d);
    const m = new THREE.Mesh(geo, mat); m.position.copy(pos); m.scale.setScalar(b.r); group.add(m);
    return { ...b, pos };
  });
  scene.add(group);
  return { group, mat, list };
}

// 우리은하·국부은하군 모형 점들(three 좌표, 1 = 1광년) — 3D 은하 보기와 우주선(flight.js)이 같이 씀
// k: 점 개수 배율(폰은 줄여서)
export function galaxyModels(k = 1) {
  const M31 = eqTo3(10.685, 41.269, 2.5e6), M33 = eqTo3(23.462, 30.660, 2.73e6);
  const LMC = eqTo3(80.894, -69.756, 160000), SMC = eqTo3(13.187, -72.829, 200000);
  // ── 우리은하 ──
  const MW_ARMS = [
    // r0: 태양 방위(θ=180°)에서의 반지름 → 4팔 로그 나선 (나선 기울기 12°)
    { name: '노르마 팔 → 바깥 팔', r0: 3.65 * KPC, major: false },
    { name: '방패-센타우루스 팔', r0: 5.1 * KPC, major: true },
    { name: '궁수-용골 팔', r0: 7.16 * KPC, major: false },
    { name: '페르세우스 팔', r0: 10.0 * KPC, major: true },
  ].map((a) => ({ ...a, th0: Math.PI, rIn: 4.2 * KPC, rOut: 17 * KPC, width: 650, n: a.major ? 26000 : 15000 }));
  // 은하 회전은 θ 감소 방향 → 바깥으로 갈수록 θ 증가(뒤처지는 팔). 은하 자체 좌표 = 은하 좌표 (x,y)
  const mw = makeGalaxy({
    pitch: 12, nDisk: 38000, hR: 8500, rMax: 52000, hZ: 330, starSize: 60, dust: true,
    arms: [...MW_ARMS, { name: '오리온 돌기', th0: Math.PI, r0: R0, rIn: R0 - 2600, rOut: R0 + 3800, width: 380, n: 5000 }].map((a) => a),
    bar: { len: 5 * KPC, angle: barAngle, n: 14000 }, scale: k, bulge: { r: 2600, n: 14000, flat: 0.55 }, nHalo: 2500,
    clumps: [{ x: 0, y: 0, r: 260, n: 1400, col: [1, 0.45, 0.35], size: 1.2 }], // 중심 분자대(CMZ)
  }, 7);
  // 은하 좌표(x,y,z) → three 좌표(x,z,-y)
  const toThree = (buf) => { for (let i = 0; i < buf.p.length; i += 3) { const y = buf.p[i + 1], z = buf.p[i + 2]; buf.p[i + 1] = z; buf.p[i + 2] = -y; } };
  // 오리온 돌기는 피치가 달라서(약 10°) 따로 살짝 비틂 — 위치만 맞으면 충분
  toThree(mw.stars); toThree(mw.dust);

  const m31 = makeGalaxy({ pitch: 8, nDisk: 30000, hR: 17000, rMax: 110000, hZ: 600, starSize: 140, dust: true,
    arms: [{ th0: 0, r0: 30000, rIn: 15000, rOut: 90000, width: 2600, n: 9000, major: true }, { th0: Math.PI, r0: 30000, rIn: 15000, rOut: 90000, width: 2600, n: 9000, major: true }],
    ring: { r: 32600, w: 2200, n: 9000 }, bulge: { r: 9000, n: 16000, flat: 0.75 }, nHalo: 1500, scale: k }, 31);
  orient(m31.stars, normalFor(M31, 77, 38), M31, 0.4); orient(m31.dust, normalFor(M31, 77, 38), M31, 0.4);

  const m33 = makeGalaxy({ pitch: 18, nDisk: 9000, hR: 6000, rMax: 30000, hZ: 300, starSize: 90, flocc: true, armSpread: 0.15,
    arms: [{ th0: 0, r0: 6000, rIn: 1500, rOut: 26000, width: 1300, n: 6000 }, { th0: Math.PI, r0: 6000, rIn: 1500, rOut: 26000, width: 1300, n: 6000 }],
    clumps: [{ x: 9000, y: 6000, r: 400, n: 300 }], bulge: { r: 900, n: 1200, flat: 0.8 }, scale: k }, 33);
  orient(m33.stars, normalFor(M33, 55, 23), M33);
  const lmc = makeGalaxy({ pitch: 20, nDisk: 7000, hR: 4500, rMax: 16000, hZ: 400, starSize: 40,
    arms: [{ th0: 0.5, r0: 4000, rIn: 3000, rOut: 14000, width: 1100, n: 2500 }],
    bar: { len: 4500, angle: 0.3, n: 5000, ox: -1200, oy: 600 }, clumps: [{ x: 5500, y: 3000, r: 350, n: 700 }], scale: k }, 41);
  orient(lmc.stars, normalFor(LMC, 35, 150), LMC);
  const smc = makeGalaxy({ pitch: 20, nDisk: 4000, hR: 3000, rMax: 9000, hZ: 1500, starSize: 40,
    bar: { len: 4000, angle: 1.0, n: 2500 }, clumps: [{ x: 1500, y: -1000, r: 300, n: 300 }], scale: k }, 42);
  orient(smc.stars, normalFor(SMC, 60, 45), SMC);
  return { mw, m31, m33, lmc, smc, centers: { M31, M33, LMC, SMC } };
}
// three 좌표 → 은하 좌표(태양 중심) 변환에 쓰는 상수
export const GAL = { R0, Z0, T };

const CSS3D = `
.g3-root{position:absolute;inset:0;z-index:20;background:#000;overflow:hidden;touch-action:none}
.g3-root canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:grab}
.g3-root canvas:active{cursor:grabbing}
.g3-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.g3-lab{position:absolute;left:0;top:0;white-space:nowrap;font-size:10.5px;font-weight:700;letter-spacing:.03em;
  transform:translate(-50%,-140%);text-shadow:0 0 3px #000,0 0 6px currentColor;opacity:0;transition:opacity .25s}
.g3-lab.big{font-size:11px}
.g3-top{position:absolute;top:10px;left:10px;right:58px;max-width:400px;padding:7px 10px 8px;z-index:3;pointer-events:none}
.g3-top h3{margin:0;font-size:12px;color:var(--g);letter-spacing:.06em;text-shadow:var(--glow)}
.g3-top p{margin:6px 0 0;font-size:10.5px;line-height:1.45;color:var(--gd)}
.g3-bar{position:absolute;left:0;right:0;bottom:0;z-index:3;padding:8px 10px calc(10px + env(safe-area-inset-bottom));
  display:flex;flex-wrap:wrap;gap:6px;justify-content:center;background:linear-gradient(transparent,rgba(1,6,4,.92) 40%)}
.g3-bar button,.g3-close{border:1px solid var(--g2);background:rgba(1,22,11,.78);color:var(--g);font-family:inherit;font-weight:700;
  font-size:10.5px;letter-spacing:.04em;cursor:pointer;text-shadow:var(--glow);padding:7px 10px;
  clip-path:polygon(6px 0,100% 0,100% calc(100% - 6px),calc(100% - 6px) 100%,0 100%,0 6px);box-shadow:inset 0 0 10px rgba(61,255,143,.2)}
.g3-bar button.on{background:rgba(61,255,143,.28);color:#eafff2}
.g3-vbar{top:56px;bottom:auto;left:auto;right:8px;flex-direction:column;align-items:flex-end;padding:0;background:none}
.g3-close{position:absolute;top:10px;right:10px;width:38px;height:38px;padding:0;z-index:4;font-size:11px}
.g3-info{position:absolute;z-index:4;pointer-events:none;padding:7px 10px 8px;max-width:min(320px,calc(100% - 24px));
  background:rgba(1,18,9,.92);border:1px solid rgba(61,255,143,.8);box-shadow:0 0 10px rgba(61,255,143,.5);
  clip-path:polygon(6px 0,100% 0,100% calc(100% - 6px),calc(100% - 6px) 100%,0 100%,0 6px);display:none}
.g3-info b{display:block;color:var(--g);font-size:11px;text-shadow:var(--glow)}
.g3-info span{display:block;color:var(--gd);font-size:10.5px;line-height:1.45;margin-top:2px}
.g3-ring{position:absolute;z-index:3;width:22px;height:22px;margin:-11px 0 0 -11px;border:1.6px solid var(--g);border-radius:50%;
  box-shadow:0 0 10px rgba(61,255,143,.9);pointer-events:none;display:none}
.g3-scale{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(92px + env(safe-area-inset-bottom));z-index:3;font-size:10.5px;color:var(--gd);
  text-shadow:0 0 4px #000;pointer-events:none;white-space:nowrap}
@media (max-width:400px){.g3-bar button{font-size:10.5px;padding:6px 8px}.g3-scale{bottom:calc(118px + env(safe-area-inset-bottom))}}
`;

const fmtLy = (ly) => {
  if (ly < 100) return `${Math.round(ly * 10) / 10}광년`;
  if (ly < 1e4) return `${Math.round(ly).toLocaleString('ko-KR')}광년`;
  if (ly < 1e8) return `${(Math.round(ly / 1e3) / 10).toLocaleString('ko-KR')}만 광년`;
  return `${(Math.round(ly / 1e7) / 10).toLocaleString('ko-KR')}억 광년`;
};

/**
 * 3D 은하 보기 열기
 * @param {HTMLElement} host .mu-root
 * @param {{ sky?:any, exo?:any, dwarfs?:Array, preset?:string, describeStar?:Function, dsoKo?:Object, onClose?:Function }} opts
 */
export function openGalaxy3D(host, opts = {}) {
  const { sky, exo, layers = [], subscribe, gaia, openBH, photoFor, describeDeep, dwarfs = [], preset = 'mw', describeStar, dsoKo = {}, onSolar, onMultiverse, onClose } = opts;
  if (!document.getElementById('g3-style')) {
    const st = document.createElement('style'); st.id = 'g3-style'; st.textContent = CSS3D; document.head.appendChild(st);
  }
  const root = document.createElement('div');
  root.className = 'g3-root';
  root.innerHTML = `
    <div class="g3-labels"></div>
    <div class="g3-top mu-frame"><h3></h3><p></p></div>
    <button class="g3-close" aria-label="3D 보기 닫기">✕</button>
    <div class="g3-ring"></div><div class="g3-info"><b></b><span></span><span></span><img alt="" style="display:none;width:100%;max-height:170px;object-fit:cover;margin-top:5px;border:1px solid rgba(61,255,143,.35)"></div>
    <div class="g3-scale"></div>
    <div class="g3-bar"></div><div class="g3-bar g3-vbar"><button data-v="gal" class="on">은하</button><button data-v="gas" class="on">X선 가스</button><button data-v="dm">암흑물질</button></div>`;
  host.appendChild(root);
  const $ = (q) => root.querySelector(q);

  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 1);
  root.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 1, 1e8);

  const mats = [];
  const addPoints = (buf, matOpts) => { const m = pointMaterial(matOpts); mats.push(m); const p = buf.build(m); scene.add(p); return p; };

  // ── 우리은하 ──
  const GM = galaxyModels();
  const { mw, m31 } = GM;
  addPoints(mw.stars, { opacity: 0.9, maxPx: 16, fade: [900, 5000] });
  addPoints(mw.dust, { additive: false, opacity: 0.55, maxPx: 30, fade: [900, 5000] }).renderOrder = 2; // 먼지는 별 위에 덮어야 어두워짐

  // 페르미 거품 (은하 중심 위·아래 약 2.5만 광년)
  const bubbleMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uCol: { value: new THREE.Color(0.75, 0.35, 1.0) }, uA: { value: 1 } },
    vertexShader: `varying float vF; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vec3 n = normalize(normalMatrix*normal);
      vF = 1.0 - abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vF; uniform vec3 uCol; uniform float uA; void main(){ gl_FragColor = vec4(uCol, pow(vF,3.0)*0.22*uA); }`,
  });
  for (const sgn of [1, -1]) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), bubbleMat);
    m.scale.set(11000, 13000, 11000); m.position.set(0, sgn * 13000, 0);
    scene.add(m);
  }

  // ── 국부은하군 은하들 (실제 방향·거리) ──
  const { M31, M33, LMC, SMC } = GM.centers;
  addPoints(m31.stars, { opacity: 0.85 }); addPoints(m31.dust, { additive: false, opacity: 0.45, maxPx: 40 }).renderOrder = 2;
  addPoints(GM.m33.stars, { opacity: 0.85 }); addPoints(GM.lmc.stars, { opacity: 0.9 }); addPoints(GM.smc.stars, { opacity: 0.85 });
  // 마젤란 흐름: 마젤란 구름에서 남쪽 은하극을 지나 길게 뻗은 가스
  {
    const R = rng(5), buf = new PointBuf();
    const a = new THREE.Vector3(...LMC), b = new THREE.Vector3(...gal3(0, -60000, -180000)), c = new THREE.Vector3(...gal3(40000, -150000, -60000));
    for (let i = 0; i < 4000; i++) {
      const t = R(), u = 1 - t;
      const p = a.clone().multiplyScalar(u * u).add(b.clone().multiplyScalar(2 * u * t)).add(c.clone().multiplyScalar(t * t));
      buf.add(p.x + (R() - 0.5) * 9000, p.y + (R() - 0.5) * 9000, p.z + (R() - 0.5) * 9000, 0.35, 0.55, 0.9, 260);
    }
    addPoints(buf, { opacity: 0.35 });
  }

  // ── 실제 천체 점 ──
  const picks = []; // { pos:Vector3, title, l2, l3, min, max }
  const addPick = (pos, title, l2, l3, min = 0, max = Infinity, bh = null, when = null, act = null) => picks.push({ pos: new THREE.Vector3(...pos), title, l2, l3, min, max, bh, when, act });
  if (sky) {
    const buf = new PointBuf();
    sky.rows.forEach((r, i) => {
      const p = eqTo3(r[2], r[3], r[4]);
      const bv = r[7] == null ? 0.6 : r[7];
      const col = bv < 0 ? [0.7, 0.8, 1] : bv < 0.4 ? [0.9, 0.93, 1] : bv < 0.8 ? [1, 0.95, 0.82] : bv < 1.3 ? [1, 0.8, 0.6] : [1, 0.62, 0.45];
      const am = r[6] == null ? 2 : r[6];
      buf.add(p[0], p[1], p[2], col[0], col[1], col[2], am < -4 ? 3.5 : am < 0 ? 2.4 : am < 3 ? 1.6 : 1.1);
      const info = describeStar ? describeStar(i) : null;
      if (info) addPick(p, info[0], info[1], info[2], 0, 6000);
    });
    addPoints(buf, { opacity: 1, minPx: 1.2, maxPx: 10 });
    for (const d of sky.dso) {
      const p = eqTo3(...d.radec, d.ly);
      addPick(p, d.name, `${fmtLy(d.ly)} · ${dsoKo[d.kind] || ''}`, d.desc, 0, 400000);
    }
  }
  // 맨눈 밖의 별 (기본 11만 + 불러온 묶음들, 실제 위치)
  const deepSets = []; // { d, pos, pts }
  function addLayer(d) {
    const N = d.N, pos = new Float32Array(N * 3), colA = new Float32Array(N * 3), size = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = d.gaia ? eqXYZTo3(...eclToEq(d.ex[i], d.ey[i], d.ez[i])) : eqTo3(d.ra[i], d.dec[i], d.ly[i]);
      pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
      const [r, g, b] = bvRgb(d.bv[i] / 50);
      const k = Math.max(0.1, Math.min(1, Math.pow(10, -0.2 * (d.mag[i] / 10 - 7)))); // 어두운 별은 흐리게(빽빽하면 빛이 쌓임)
      colA[i * 3] = (r / 255) * k; colA[i * 3 + 1] = (g / 255) * k; colA[i * 3 + 2] = (b / 255) * k;
      size[i] = 0.9;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const m = pointMaterial({ opacity: 0.85, minPx: 1.0, maxPx: 6 }); mats.push(m);
    m.uniforms.uScale.value = mats[0].uniforms.uScale.value;
    const pts = new THREE.Points(geo, m); pts.frustumCulled = false; scene.add(pts);
    deepSets.push({ d, pos, pts, m });
  }
  function removeLayer(d) {
    const i = deepSets.findIndex((q) => q.d === d);
    if (i < 0) return;
    const q = deepSets[i]; deepSets.splice(i, 1);
    scene.remove(q.pts); q.pts.geometry.dispose(); q.m.dispose(); mats.splice(mats.indexOf(q.m), 1);
  }
  layers.forEach(addLayer);
  const unsub = subscribe ? subscribe((d, op) => (op === 'remove' ? removeLayer(d) : addLayer(d))) : null;
  if (exo) {
    const buf = new PointBuf();
    exo.rows.forEach((r) => {
      const p = eqTo3(r[1], r[2], r[3]);
      buf.add(p[0], p[1], p[2], 0.45, 1, 0.75, 1.4);
      addPick(p, r[0], `${fmtLy(r[3])} · 외계 행성 ${r[7].length}개`, '', 0, 20000);
    });
    addPoints(buf, { opacity: 0.9, minPx: 1.1, maxPx: 6 });
  }
  for (const d of dwarfs) {
    const p = eqTo3(d.ra, d.dec, d.ly);
    const buf = new PointBuf(); const R = rng(Math.round(d.ly));
    const rr = d.ly > 1e6 ? 2500 : 900;
    for (let i = 0; i < 260; i++) buf.add(p[0] + (R() - 0.5) * rr, p[1] + (R() - 0.5) * rr, p[2] + (R() - 0.5) * rr, 0.85, 0.88, 1, 120);
    addPoints(buf, { opacity: 0.6 });
    addPick(p, d.name, `${fmtLy(d.ly)} · 위성·왜소은하`, d.desc, 20000, Infinity);
  }

  // ── 라벨 ──
  const labLayer = $('.g3-labels');
  const labels = [];
  const addLabel = (pos, text, color, min, max, prio = 1, big = false, when = null) => {
    const el = document.createElement('div');
    el.className = 'g3-lab' + (big ? ' big' : ''); el.textContent = text; el.style.color = color;
    labLayer.appendChild(el);
    labels.push({ el, pos: new THREE.Vector3(...pos), min, max, prio, w: 0, when });
  };
  const SUN = gal3(-R0, 0, Z0);
  addLabel(SUN, '태양 · 여기', '#3dff8f', 0, 400000, 10, true);
  addLabel([0, 0, 0], '궁수자리 A* · 은하 중심', '#ffe0a8', 0, 400000, 9, true);
  addLabel([0, 0, 0], '우리은하', '#ffe8c0', 400000, 1.5e7, 9, true);
  addPick(SUN, '태양 (우리 태양계)', '은하 중심에서 약 2만 6,670광년', '오리온 돌기(국부 팔) 안쪽 · 은하를 한 바퀴 도는 데 약 2억 3천만 년');
  addPick([0, 0, 0], '궁수자리 A*', '태양 질량 430만 배 블랙홀 · 탭하면 블랙홀 체험', '주위를 S2 별이 16년마다 공전 · 2022년 EHT가 그림자 촬영', 0, 400000, 'sgra');
  // ── 태양 이웃: 가장 가까운 별들 (거리는 시차 측정값) — 아주 가까이 확대했을 때 ──
  const NEAR = [
    ['프록시마 센타우리', 217.43, -62.68, 4.24, '가장 가까운 별 · 적색 왜성 · 생명 가능 지대 행성 프록시마 b'],
    ['알파 센타우리 A·B', 219.90, -60.83, 4.37, '태양과 비슷한 쌍성 · 남쪽 하늘에서 세 번째로 밝은 별'],
    ['바너드별', 269.45, 4.69, 5.96, '하늘에서 가장 빨리 움직이는 별(1년에 보름달 지름의 1/180)'],
    ['볼프 359', 164.12, 7.01, 7.86, '아주 어두운 적색 왜성'],
    ['랄랑드 21185', 165.83, 35.97, 8.31, '적색 왜성 · 행성 2개 확인'],
    ['시리우스', 101.29, -16.72, 8.60, '밤하늘에서 가장 밝은 별 · 백색 왜성 짝별'],
    ['루이텐 726-8', 24.76, -17.95, 8.73, '플레어가 잦은 적색 왜성 쌍성'],
    ['로스 154', 282.46, -23.84, 9.69, '적색 왜성'],
    ['엡실론 에리다니', 53.23, -9.46, 10.47, '어린 주황색 별 · 먼지 원반과 행성'],
    ['라카유 9352', 346.47, -35.85, 10.72, '적색 왜성 · 행성 2개'],
    ['로스 128', 176.94, 0.80, 11.01, '조용한 적색 왜성 · 지구형 행성 로스 128 b'],
    ['61 시그니', 316.73, 38.75, 11.40, '처음으로 거리를 잰 별(1838, 베셀)'],
    ['프로키온', 114.83, 5.22, 11.46, '작은개자리 1등성 · 백색 왜성 짝별'],
    ['타우 세티', 26.02, -15.94, 11.91, '태양과 닮은 별 · 외계 문명 탐색(오즈마 계획) 대상'],
    ['알타이르', 297.70, 8.87, 16.7, '견우성 · 빠르게 자전해 납작한 별'],
    ['베가', 279.23, 38.78, 25.0, '직녀성 · 거리 기준이 되는 표준 별'],
  ]
  for (const [nm, ra, dec, ly, d] of NEAR) {
    const P = eqTo3(ra, dec, ly)
    addLabel(P, nm, '#ffe7b0', 0, 80, 6)
    addPick(P, nm, `태양에서 ${ly}광년 · 빛으로 ${ly}년`, d, 0, 200)
  }
  // 오르트 구름: 태양을 감싼 얼음 천체 껍질 (약 0.03~1.6광년, 모형)
  {
    const ob = new PointBuf(), rr = rng(77)
    for (let i = 0; i < 2500; i++) {
      const u = rr() * 2 - 1, th = rr() * Math.PI * 2, r = 0.05 + Math.pow(rr(), 0.6) * 1.55, q = Math.sqrt(1 - u * u)
      ob.add(SUN[0] + r * q * Math.cos(th), SUN[1] + r * q * Math.sin(th), SUN[2] + r * u, 0.35, 0.6, 1.0, 0.04)
    }
    addPoints(ob, { opacity: 0.9, minPx: 1.6, maxPx: 4 })
    addLabel([SUN[0], SUN[1], SUN[2] + 1.6], '오르트 구름 (모형, 약 1.6광년까지)', '#8fb8e8', 0, 12, 4)
    addPick([SUN[0], SUN[1], SUN[2] + 1.0], '오르트 구름', '혜성의 고향으로 생각되는 얼음 천체 껍질 · 약 2천 AU~10만 AU', '직접 관측된 적은 없고, 긴 주기 혜성의 궤도로 존재를 추정 · 보이저 1호도 300년 뒤에야 안쪽 경계에 닿음', 0, 15)
  }
  // ── 우주선의 길: 성간 도로망 · 웜홀 연결망 · 내 우주선 자리 (우주선 화면과 같은 계산 — space-links.js) ──
  let linksOn = true;
  const showLinks = () => linksOn;
  const linkGroup = new THREE.Group(); scene.add(linkGroup);
  {
    const LYm = 9.4607e15, eqM = (ra, dec, ly) => { const a = (ra * Math.PI) / 180, d = (dec * Math.PI) / 180; return [Math.cos(d) * Math.cos(a) * ly * LYm, Math.cos(d) * Math.sin(a) * ly * LYm, Math.sin(d) * ly * LYm]; };
    const to3 = (p) => eqXYZTo3(p[0] / LYm, p[1] / LYm, p[2] / LYm);
    const lineMat = (col, op) => new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending });
    const roadMat = lineMat(0x7fd4ff, 0.75), whMat = lineMat(0xb896ff, 0.8);
    const dots = new PointBuf(), mouths = new PointBuf();
    const addCurve = (pts, mat, col, nDots) => {
      const g = new THREE.BufferGeometry().setFromPoints(pts.map((q) => new THREE.Vector3(...q)));
      const L = new THREE.Line(g, mat); L.frustumCulled = false; linkGroup.add(L);
      for (let i = 0; i <= nDots; i++) { const q = pts[Math.round((i / nDots) * (pts.length - 1))]; dots.add(q[0], q[1], q[2], col[0], col[1], col[2], 1e13); }
    };
    // 성간 도로망: 가까운 외계 행성계 16곳 — 가까운 8곳은 태양(태양계 출구)과, 서로 이웃 2곳씩
    if (exo) {
      const list = exo.rows.map((r) => ({ name: r[0], p: eqM(r[1], r[2], r[3]), ly: r[3], np: r[7].length }));
      const plan = starRoadPlan(list);
      const seg = (A, B) => { const a = to3(A), b = to3(B); return [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * (i / 8))); };
      for (const st of plan.exits) addCurve(seg([0, 0, 0], st.p), roadMat, [0.5, 0.85, 1], 8);
      for (const [A, B] of plan.links) addCurve(seg(A.p, B.p), roadMat, [0.5, 0.85, 1], 8);
      for (const st of plan.nodes) {
        const P = to3(st.p);
        addLabel(P, koStar(st.name), '#8fdcff', 0, 260, 5, false, showLinks);
        addPick(P, `${koStar(st.name)} · 성간 도로 마디`, `태양에서 ${st.ly < 100 ? st.ly.toFixed(1) : Math.round(st.ly)}광년 · 외계 행성 ${st.np}개`, plan.exits.includes(st) ? '태양계 출구에서 바로 이어진 행성계 · 우주선에서 [성간 도로로 가기]로 갈 수 있어요' : '이웃 행성계와 도로로 이어져 있어요 · 우주선에서 [성간 도로로 가기]로 갈 수 있어요', 0, 400);
      }
      addLabel([SUN[0], SUN[1] + 6, SUN[2]], `성간 도로망 · 행성계 ${plan.nodes.length}곳 (하늘색 선)`, '#8fdcff', 25, 900, 6, false, showLinks);
    }
    // 웜홀 연결망(가설): 짝 입구를 보라 곡선으로
    const exT = exo?.rows.find((r) => r[0] === 'TRAPPIST-1');
    const bl = nearestBubble(bubbleLayout(R_CMB));
    const [bx, by, bz] = bl.dir, bEq = [T[0][0] * bx - T[1][0] * bz + T[2][0] * by, T[0][1] * bx - T[1][1] * bz + T[2][1] * by, T[0][2] * bx - T[1][2] * bz + T[2][2] * by]; // three → 적도 방향
    const bl2 = Math.hypot(...bEq);
    const S = wormholeSpots({
      sat: { p: [0, 0, 0] },
      trap: { p: exT ? eqM(exT[1], exT[2], exT[3]) : eqM(346.622, -5.041, 40.7), off: WH_OFF.trap },
      sgr: { p: eqM(266.4168, -29.0078, 26670), off: 4.3e6 * 2953.25 * WH_OFF.sgrRs },
      m31: { p: eqM(10.685, 41.269, 2.537e6), off: M31_R * WH_OFF.m31 },
      bub: { p: bEq.map((x) => (x / bl2) * bl.d * LYm), r: bl.r * LYm, id: bl.id },
    });
    const RANGE = { satA: [0, 1500], satB: [0, 1500], trapA: [0, 2500], trapB: [0, 2500], sgr: [0, 60000], m31A: [15000, 6e6], m31B: [15000, 6e6], bub: [3e10, 4e11] };
    const said = new Set();
    for (const [ka, kb] of WH_LINKS) {
      const A = S[ka], B = S[kb], a = to3(A.p), b = to3(B.p);
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d);
      let px = -d[2], pz = d[0], pl = Math.hypot(px, pz) || 1; px /= pl; pz /= pl; // 수평으로 비켜 휘게
      const c = [(a[0] + b[0]) / 2 + px * L * 0.28, (a[1] + b[1]) / 2 + L * 0.12, (a[2] + b[2]) / 2 + pz * L * 0.28];
      const pts = []; for (let i = 0; i <= 96; i++) { const t = i / 96, u = 1 - t; pts.push([0, 1, 2].map((k) => u * u * a[k] + 2 * u * t * c[k] + t * t * b[k])); }
      addCurve(pts, whMat, [0.78, 0.62, 1], 96);
      for (const [k, X, Y, P] of [[ka, A, B, a], [kb, B, A, b]]) {
        mouths.add(P[0], P[1], P[2], 0.8, 0.65, 1, 1e13);
        const grp = k.replace(/[AB]$/, '');
        if (!said.has(grp)) { said.add(grp); const n = ['sat', 'trap'].includes(grp) ? '웜홀 2곳 · ' : '웜홀 · '; addLabel(P, n + X.at, '#c9b2ff', RANGE[k][0], RANGE[k][1], 7, false, showLinks); }
        addPick(P, whName(X, Y), `${X.at} → ${Y.at} · 들어가면 짝 입구로 나와요`, '아인슈타인 방정식의 해(엘리스 웜홀) · 음의 에너지가 있어야 열려 있어요 — 가설이에요 · 우주선에서 [목적지]에 "웜홀"을 검색하면 갈 수 있어요', RANGE[k][0], RANGE[k][1] * 2, null, showLinks);
      }
    }
    // 내 우주선: 마지막으로 세워 둔 자리
    const st = loadShip();
    if (st) {
      const P = to3(st.p), far = Math.hypot(...st.p) / LYm;
      mouths.add(P[0], P[1], P[2], 0.25, 1, 0.55, 1e13);
      addLabel(P, '내 우주선 · 마지막 자리', '#3dff8f', far < 1 ? 0 : 0, far < 1 ? 60 : Math.max(2000, far * 30), 8, false, showLinks);
      addPick(P, '내 우주선', far < 0.01 ? '태양계 안에 세워 뒀어요' : `태양에서 ${far < 1e4 ? far.toFixed(far < 10 ? 2 : 0) : Math.round(far).toLocaleString('ko-KR')}광년`, '우주선 타기로 다시 타면 이 자리에서 이어서 날아요', 0, Infinity, null, showLinks);
    }
    const dm = pointMaterial({ opacity: 0.9, minPx: 2, maxPx: 3 }), mm = pointMaterial({ opacity: 1, minPx: 8, maxPx: 8 }); mats.push(dm, mm);
    linkGroup.add(dots.build(dm), mouths.build(mm));
  }
  // 팔 이름
  const tanP = Math.tan((12 * Math.PI) / 180);
  const armPt = (r0, r) => { const th = Math.PI + Math.log(r / r0) / tanP; return gal3(r * Math.cos(th), r * Math.sin(th), 0); };
  addLabel(armPt(10 * KPC, 11 * KPC), '페르세우스 팔', '#9fc8ff', 15000, 500000, 5);
  addLabel(armPt(7.16 * KPC, 6.4 * KPC), '궁수-용골 팔', '#9fc8ff', 15000, 500000, 5);
  addLabel(armPt(5.1 * KPC, 5.4 * KPC), '방패-센타우루스 팔', '#9fc8ff', 15000, 500000, 5);
  addLabel(armPt(3.65 * KPC, 4.6 * KPC), '노르마 팔', '#9fc8ff', 15000, 500000, 4);
  addLabel(armPt(3.65 * KPC, 14.5 * KPC), '바깥 팔', '#9fc8ff', 15000, 500000, 4);
  addLabel(gal3(-R0 - 500, -2200, 0), '오리온 돌기 (국부 팔)', '#b8ffd6', 1500, 60000, 6);
  addLabel(gal3(Math.cos(barAngle) * 4.6 * KPC, Math.sin(barAngle) * 4.6 * KPC, 0), '중심 막대 (약 3.2만 광년)', '#ffd08a', 8000, 300000, 4);
  addLabel([0, 0, 900], '중심 분자대 (CMZ)', '#ff9a8a', 200, 12000, 6);
  addLabel([0, 26000, 0], '페르미 거품 (감마선)', '#d8a0ff', 30000, 700000, 3);
  addPick([0, 26000, 0], '페르미 거품', '은하 중심 위·아래로 약 2.5만 광년씩', '수백만 년 전 중심 블랙홀의 폭발 흔적으로 추정 · 2010년 페르미 망원경 발견');
  addLabel(M31, '안드로메다 은하 (M31)', '#e6ddff', 300000, 1.2e7, 8, true);
  addPick(M31, '안드로메다 은하 (M31)', '250만 광년 · 지름 약 22만 광년', '별 약 1조 개 · 약 45억 년 뒤 우리은하와 충돌 가능성(최근 연구로는 약 50%)');
  addLabel(M33, '삼각형자리 은하 (M33)', '#cfe0ff', 300000, 1.2e7, 7);
  addPick(M33, '삼각형자리 은하 (M33)', '273만 광년 · 지름 약 6만 광년', '국부은하군 3번째로 큰 은하 · 솜털 같은 나선팔');
  addLabel(LMC, '대마젤란 은하', '#cfe0ff', 40000, 3e6, 7);
  addPick(LMC, '대마젤란 은하', '16만 광년 · 지름 약 3만 2천 광년', '타란툴라 성운 · 1987년 초신성 · 우리은하와 합쳐질 예정(약 25억 년 뒤)');
  addLabel(SMC, '소마젤란 은하', '#cfe0ff', 40000, 3e6, 6);
  addPick(SMC, '소마젤란 은하', '20만 광년 · 지름 약 1만 9천 광년', '대마젤란 은하에 끌려 찢어지는 중');
  addLabel(gal3(0, -60000, -180000), '마젤란 흐름 (가스)', '#8fb8ff', 80000, 3e6, 3);
  // 은하 중심 블랙홀
  {
    const OC = eqTo3(201.697, -47.479, 17090);
    const BHS = [
      [M31, '◉ M31* 블랙홀', '안드로메다 중심 블랙홀', '태양 질량 약 1억 4천만 배 · 탭하면 블랙홀 체험', 'm31', 20000, 3e6],
      [LMC, '◉ 대마젤란 블랙홀', '대마젤란 은하 중심 블랙홀', '태양 질량 약 60만 배 (2025년, 초고속 별로 찾음) · 탭하면 블랙홀 체험', 'lmc', 5000, 1e6],
      [M33, '삼각형자리: 중심 블랙홀 없음', '삼각형자리 은하 중심', '초대질량 블랙홀이 없어요 — 있어도 태양의 1,500배 이하', null, 20000, 3e6],
      [OC, '◉ 오메가 센타우리 중간질량 블랙홀', '오메가 센타우리 중심', '태양의 8,200배 이상 「중간질량 블랙홀」 (2024) · 탭하면 블랙홀 체험', 'omegacen', 0, 120000],
      [eqTo3(187.706, 12.391, 54e6), '◉ M87* 블랙홀', 'M87* (처녀자리 은하단)', '태양 질량 65억 배 · 최초의 블랙홀 사진 · 탭하면 블랙홀 체험', 'm87', 2e7, 3e10],
      [eqTo3(201.365, -43.019, 12e6), '◉ 센타우루스 A 블랙홀', '센타우루스 A', '태양 질량 5,500만 배 · 거대한 제트 · 탭하면 블랙홀 체험', 'cena', 5e6, 3e10],
      [eqTo3(10.46, -9.30, 700e6), '◉ 홈베리 15A 블랙홀', '홈베리 15A (Abell 85)', '태양 질량 약 400억 배 · 탭하면 블랙홀 체험', 'holm15a', 2e8, 3e10],
    ];
    for (const [pos, lab, title, l2, bh, mn, mx] of BHS) { addLabel(pos, lab, bh ? '#c78cff' : '#9aa3c0', mn, mx, 5); addPick(pos, title, l2, '', mn, mx, bh); }
  }
  if (sky) {
    for (const d of sky.dso) {
      const col = { bh: '#c78cff', neb: '#ff7ab6', pn: '#7af0ff', snr: '#ffb05a', oc: '#bfe3ff', gc: '#ffe08a', psr: '#5affff', mag: '#ff6eff', planet: '#78ffc8' }[d.kind] || '#cfe';
      addLabel(eqTo3(...d.radec, d.ly), d.name.replace(/ \(.*\)$/, ''), col, d.ly < 3000 ? 300 : 3000, 220000, d.kind === 'bh' ? 3 : 2);
    }
    sky.rows.forEach((r, i) => { if (r[0] && r[5] < 1.6) addLabel(eqTo3(r[2], r[3], r[4]), r[0].replace(/ \(.*\)$/, ''), '#a6ffcb', 0, 3500, 2); });
  }
  for (const d of dwarfs) addLabel(eqTo3(d.ra, d.dec, d.ly), d.name, '#c8d4ff', d.ly < 1e6 ? 150000 : 600000, 1.2e7, 1);

  // ── 근처 우주: 2MRS 은하 약 4만 3천 개(실제 방향·거리) + 초은하 좌표계(초은하단·벽·보이드) ──
  const MLY = 1e6;
  const gvec = (lDeg, bDeg) => { const l = (lDeg * Math.PI) / 180, b = (bDeg * Math.PI) / 180; return new THREE.Vector3(Math.cos(b) * Math.cos(l), Math.sin(b), -Math.cos(b) * Math.sin(l)); };
  const SGZ = gvec(47.37, 6.32);                 // 초은하 북극
  const SGX = gvec(137.37, 0);                   // 초은하 경도 0°
  const SGY = new THREE.Vector3().crossVectors(SGZ, SGX).normalize();
  const sunV = new THREE.Vector3(...SUN);
  const sgPoint = (sgl, sgb, d) => { const l = (sgl * Math.PI) / 180, b = (sgb * Math.PI) / 180;
    return sunV.clone().addScaledVector(SGX, d * Math.cos(b) * Math.cos(l)).addScaledVector(SGY, d * Math.cos(b) * Math.sin(l)).addScaledVector(SGZ, d * Math.sin(b)); };
  const cosmos = new THREE.Group(); scene.add(cosmos);
  // 기준면 고리(1억·2억·3억·5억 광년) + 경도축
  const ringMat = new THREE.LineBasicMaterial({ color: 0x2a3cff, transparent: true, opacity: 0.75 });
  for (const r of [100, 200, 300, 500]) {
    const pts = []; for (let k = 0; k <= 128; k++) pts.push(sgPoint((k / 128) * 360, 0, r * MLY));
    cosmos.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
    addLabel(sgPoint(0, 0, r * MLY).toArray(), `${r < 100 ? r : r / 100 + '억'} 광년`.replace('1억', '1억').replace(/^(\d)억/, '$1억'), '#6f7dff', 6e7, 3e10, 2);
  }
  for (const a of [0, 90, 180, 270]) {
    cosmos.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([sunV, sgPoint(a, 0, 500 * MLY)]), ringMat));
    addLabel(sgPoint(a, 0, 530 * MLY).toArray(), `${a}°`, '#6f7dff', 2e8, 3e10, 2);
  }
  // ── 관측 가능한 우주 전체: 실측 지도 바깥은 모형 코스믹 웹 + 우주배경복사 (처음 멀리 나갈 때 만듦) ──
  let deep = null, bubbles = null;
  function buildDeep() {
    const web = buildWeb(PointBuf, SUN);
    const webPts = addPoints(web, { opacity: 0, minPx: 1.6, maxPx: 7 });
    const cmb = cmbShell(SUN); scene.add(cmb);
    const dMat = new THREE.LineBasicMaterial({ color: 0x8a6cff, transparent: true, opacity: 0.6 });
    const ringAt = (d, mat) => { const pts = []; for (let k = 0; k <= 192; k++) pts.push(sgPoint((k / 192) * 360, 0, d)); const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat); scene.add(l); return l; };
    const rings = [];
    // 실측 끝 경계
    rings.push(ringAt(1.5e9, new THREE.LineBasicMaterial({ color: 0x3dff8f, transparent: true, opacity: 0.7 })));
    addLabel(sgPoint(45, 0, 1.5e9).toArray(), '실측 은하 지도(2MRS) 끝 · 바깥은 모형', '#3dff8f', 2e9, 6e10, 5);
    // 빛이 출발한 때 고리
    for (const gy of [5, 10, 13]) {
      const d = distanceAtLookback(gy * 1e9);
      rings.push(ringAt(d, dMat));
      addLabel(sgPoint(-30 - gy * 4, 0, d).toArray(), `빛이 ${gy * 10}억 년 전 출발 · 지금 거리 ${fmtYi(d)} 광년`, '#b9a6ff', 8e9, 3e11, 4);
    }
    rings.push(ringAt(R_FIRST, new THREE.LineBasicMaterial({ color: 0x5a4a9a, transparent: true, opacity: 0.5 })));
    addLabel(sgPoint(160, 0, R_FIRST).toArray(), `첫 은하들 (빅뱅 후 약 3억 년) · ${fmtYi(R_FIRST)} 광년 — 그 너머는 암흑 시대`, '#9b8bd6', 2e10, 3e11, 4);
    addLabel(sgPoint(200, 0, R_CMB).toArray(), `우주배경복사 (빅뱅 후 38만 년의 빛) · 지금 거리 ${fmtYi(R_CMB)} 광년`, '#ff9a5a', 2e10, 3e11, 6);
    // 거품 우주(가설): 관측 가능한 우주(우주배경복사 껍질) 바깥에 떠 있는 다른 거품들 — 탭하면 그 거품 우주로(멀티버스)
    bubbles = makeBubbles(scene);
    for (const b of bubbles.list) {
      addLabel(b.pos.toArray(), `거품 우주 (가설) · ${b.id}`, '#c9a2ff', 4e10, 4e11, 6);
      addPick(b.pos.toArray(), `거품 우주 ${b.id} (가설)`, '영원한 급팽창 가설 · 관측된 적 없음', '급팽창이 곳곳에서 계속되며 거품처럼 생긴다는 다른 우주 · 탭하면 그 우주로 가 봐요(물리 상수가 다를 수 있어요)', 3e10, 1e12, null, null, () => onMultiverse?.(b.seed));
    }
    addPick(sgPoint(200, 0, R_CMB).toArray(), '우주배경복사 (CMB)', `관측 가능한 우주의 끝 · 지금 거리 약 ${fmtYi(R_CMB)} 광년`, '빅뱅 후 38만 년, 우주가 처음 투명해질 때 나온 빛 · 지금은 2.7K 마이크로파 · 무늬는 모형(실제 Planck 지도 아님)', 2e10, 3e11);
    for (const L of LANDMARKS) {
      const d = distanceAtZ(L.z), at = atDistance(d), P = eqTo3(L.ra, L.dec, d);
      addLabel(P, L.name, '#ffd27a', d * 0.6, d * 40, 5);
      addPick(P, L.name, `지금 거리 약 ${fmtYi(d)} 광년 · 빛이 ${fmtYi(at.t)} 년 전 출발 (적색편이 ${L.z})`, L.desc, d * 0.5, d * 60);
    }
    deep = { webPts, cmb, rings };
  }
  // 은하 점: 비동기
  fetch(galUrl).then((r) => r.arrayBuffer()).then((buf) => {
    if (destroyed) return;
    const N = new DataView(buf).getUint32(0, true);
    let o = 4;
    const ra = new Uint16Array(buf, o, N); o += 2 * N; const dec = new Int16Array(buf, o, N); o += 2 * N;
    const ds = new Uint16Array(buf, o, N); o += 2 * N; const lum = new Uint8Array(buf, o, N);
    const b = new PointBuf();
    for (let i = 0; i < N; i++) {
      const dly = (ds[i] / 30) * MLY;
      const p = eqTo3((ra[i] / 65535) * 360, (dec[i] / 32767) * 90, dly);
      const k = 0.55 + Math.min(0.45, lum[i] / 400);
      const warm = lum[i] > 170;
      b.add(p[0], p[1], p[2], k, k * (warm ? 0.92 : 0.97), k * (warm ? 0.8 : 1), 900000 * (0.7 + lum[i] / 255));
    }
    const pts = addPoints(b, { opacity: 1, minPx: 2.0, maxPx: 6 });
    cosmos.add(pts);
    // 처녀자리 은하단 소속 은하: M87에서 8° 안, 거리 2,500만~8,500만 광년
    const vb = new PointBuf(), r0 = (187.706 * Math.PI) / 180, d0 = (12.391 * Math.PI) / 180;
    let nv = 0;
    for (let i = 0; i < N; i++) {
      const raD = (ra[i] / 65535) * 360, deD = (dec[i] / 32767) * 90, mly = ds[i] / 30;
      if (mly < 25 || mly > 85) continue;
      const a = (raD * Math.PI) / 180, d = (deD * Math.PI) / 180;
      const cs = Math.sin(d) * Math.sin(d0) + Math.cos(d) * Math.cos(d0) * Math.cos(a - r0);
      if (cs < Math.cos((8 * Math.PI) / 180)) continue;
      const p = vcPos(raD, deD, mly), warm = lum[i] > 170, k = 0.6 + Math.min(0.4, lum[i] / 400);
      vb.add(p[0], p[1], p[2], k, k * (warm ? 0.9 : 0.96), k * (warm ? 0.76 : 1), 140000 * (0.7 + lum[i] / 255)); nv++;
    }
    const vm = pointMaterial({ opacity: 1, minPx: 2, maxPx: 9 }); mats.push(vm);
    virgo.add(vb.build(vm)); vCount = nv; resize();
  }).catch(() => {});
  // 이름 붙은 구조 [이름, 종류(sc 초은하단·cl 은하단·wall 벽·void 보이드), 적경, 적위, 거리(백만 광년), 설명]
  const STRUCT = [
    ['처녀자리 초은하단 (국부 초은하단)', 'sc', 187.7, 12.4, 54, '우리은하가 속한 초은하단 · 중심은 처녀자리 은하단'],
    ['라니아케아 (거대 인력체)', 'sc', 243.6, -60.9, 220, '우리가 속한 더 큰 초은하단의 중력 중심 쪽'],
    ['히드라-센타우루스 초은하단', 'sc', 192.2, -41.3, 170, '센타우루스·히드라 은하단을 품은 초은하단'],
    ['공작-인디언 초은하단', 'sc', 304.2, -70.9, 190, '라니아케아 안의 초은하단'],
    ['페르세우스-물고기 초은하단', 'sc', 49.95, 41.5, 240, '은하 사슬이 길게 이어진 초은하단 · 라니아케아 바깥'],
    ['머리털자리 초은하단', 'sc', 194.95, 28.0, 321, '머리털자리·사자자리 은하단 · CfA2 장성의 중심'],
    ['헤라클레스 초은하단', 'sc', 241.2, 17.7, 500, '헤라클레스 은하단들의 모임'],
    ['섀플리 초은하단', 'sc', 202.0, -31.5, 650, '근처 우주에서 가장 무거운 구조'],
    ['뱀주인자리 초은하단', 'sc', 258.1, -23.4, 390, '은하수 뒤에 가려진 초은하단'],
    ['사자자리 초은하단', 'sc', 176.2, 19.7, 300, '사자자리 은하단(Abell 1367) 주변'],
    ['CfA2 장성 (머리털자리 벽)', 'wall', 195, 28, 300, '1989년 발견된 은하의 벽 · 길이 약 5억 광년'],
    ['조각가자리 벽', 'wall', 5, -35, 300, '남쪽 하늘의 은하 벽'],
    ['국부 보이드', 'void', 285, 15, 75, '우리 바로 옆의 텅 빈 공간 · 우리를 밀어내는 중'],
    ['목동자리 보이드', 'void', 218, 46, 700, '지름 약 3억 광년의 거대한 빈 공간'],
  ];
  const lineSolid = new THREE.LineBasicMaterial({ color: 0x22b8c8, transparent: true, opacity: 0.7 });
  const lineDash = new THREE.LineDashedMaterial({ color: 0x22b8c8, transparent: true, opacity: 0.45, dashSize: 4e6, gapSize: 4e6 });
  for (const [name, kind, ra, dec, mly, desc] of STRUCT) {
    const p = new THREE.Vector3(...eqTo3(ra, dec, mly * MLY));
    const rel = p.clone().sub(sunV), h = rel.dot(SGZ);
    const foot = p.clone().addScaledVector(SGZ, -h);
    const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([p, foot]), h >= 0 ? lineSolid : lineDash);
    if (h < 0) ln.computeLineDistances();
    cosmos.add(ln);
    const col = kind === 'void' ? '#ff5a6e' : kind === 'wall' ? '#ffe45a' : '#5ae8ff';
    addLabel(p.toArray(), name.replace(/ \(.*\)$/, ''), col, 4e7, 3e10, kind === 'sc' ? 4 : 3);
    addPick(p.toArray(), name, `${mly >= 100 ? (mly / 100).toFixed(1).replace('.0', '') + '억' : mly * 100 + '만'} 광년 · ${{ sc: '초은하단', cl: '은하단', wall: '은하 벽', void: '보이드(빈 공간)' }[kind]}`, desc, 4e7, Infinity);
    if (kind === 'void') { // 보이드는 붉은 점선 구
      const r = (name.startsWith('목동') ? 160 : 60) * MLY;
      const g = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(r, 1));
      const m = new THREE.LineDashedMaterial({ color: 0xff5a6e, transparent: true, opacity: 0.16, dashSize: r * 0.05, gapSize: r * 0.05 });
      const v = new THREE.LineSegments(g, m); v.position.copy(p); v.computeLineDistances(); cosmos.add(v);
    }
  }
  addLabel(SUN, '우리은하 · 여기', '#3dff8f', 4e7, 3e10, 10, true);

  // ── 처녀자리 은하단 내부: 실제 소속 은하(2MRS) + 이름난 은하 + X선 가스·암흑물질(관측 기반 모형) ──
  const VC_D = 54 * MLY;                                   // 은하단 평균 거리(표면밝기 요동법 약 16.5 Mpc)
  const VC = new THREE.Vector3(...eqTo3(187.706, 12.391, VC_D)); // 중심 = M87
  // 적색편이 거리는 은하단 안의 빠른 움직임 때문에 시선 방향으로 길게 늘어나 보여서(「신의 손가락」) 깊이를 40%로 줄여 배치
  const vcPos = (ra, dec, mly) => eqTo3(ra, dec, (54 + (mly - 54) * 0.4) * MLY);
  const virgo = new THREE.Group(); virgo.visible = false; scene.add(virgo);
  const vbar = $('.g3-vbar'); vbar.style.display = 'none';
  let vCount = 0;
  let virgoOn = false;
  const inVirgo = () => virgoOn;
  const VIRGO_GAL = [
    // [이름, 적경, 적위, 거리(백만 광년), 모양(e 타원·s 나선·l 렌즈형), 설명, 블랙홀 체험 키]
    ['M87', 187.706, 12.391, 53.5, 'e', '은하단 한가운데 거대 타원은하 · 구상성단 약 1만 2천 개 · 5천 광년 제트 · 블랙홀 65억 배 · 탭하면 블랙홀 체험', 'm87'],
    ['M49', 187.445, 8.000, 56, 'e', '은하단에서 가장 밝은 은하 · 남쪽 하위 무리(처녀자리 B)의 중심 · 자기만의 뜨거운 가스 덩어리'],
    ['M86', 186.549, 12.946, 55, 'l', '우리 쪽으로 초속 약 240km로 다가오는 드문 은하 · 은하단 가스를 헤치며 X선 가스 꼬리를 끌고 감'],
    ['M84', 186.265, 12.887, 54, 'e', '마카리안 사슬의 첫 은하 · 중심 블랙홀에서 전파 제트'],
    ['눈 은하 NGC 4438·4435', 186.94, 13.01, 54, 's', '두 은하가 스쳐 지나가며 서로 찢긴 한 쌍 · 마카리안 사슬의 일부'],
    ['M60', 190.917, 11.553, 54, 'e', '나선은하 NGC 4647과 짝(Arp 116) · 블랙홀 약 45억 배'],
    ['M89', 188.916, 12.556, 50, 'e', '거의 완벽한 공 모양 타원은하'],
    ['M90', 189.208, 13.163, 55, 's', '우리 쪽으로 다가오는 나선은하 · 은하단 가스에 가스를 빼앗겨 별 탄생이 거의 멈춤'],
    ['M58', 189.431, 11.818, 60, 's', '은하단에서 가장 밝은 막대나선 중 하나'],
    ['M88', 187.997, 14.420, 56, 's', '팔이 촘촘하게 감긴 나선은하'],
    ['M91', 188.860, 14.496, 55, 's', '막대나선은하'],
    ['M98', 183.451, 14.900, 50, 's', '거의 옆으로 누운 나선 · 우리 쪽으로 다가오는 중'],
    ['M99', 184.707, 14.417, 55, 's', '한쪽 팔이 길게 늘어진 비대칭 나선 · 지나가던 은하에 끌린 흔적'],
    ['M100', 185.729, 15.822, 55, 's', '잘 정돈된 큰 나선은하 · 초신성이 여러 번 관측됨'],
    ['M61', 185.479, 4.474, 52, 's', '초신성이 자주 터지는 나선은하 · 은하단 남쪽 끝'],
  ];
  {
    const b = new PointBuf();
    for (const [name, ra, dec, mly, t, desc, bh] of VIRGO_GAL) {
      const p = vcPos(ra, dec, mly);
      const c = t === 'e' ? [1, 0.84, 0.62] : t === 'l' ? [1, 0.92, 0.8] : [0.7, 0.82, 1];
      b.add(p[0], p[1], p[2], ...c, name === 'M87' ? 520000 : t === 'e' ? 360000 : 280000);
      addLabel(p, name, t === 's' ? '#a8c8ff' : '#ffd9a0', 1e6, 4e7, name === 'M87' ? 8 : 6, name === 'M87', inVirgo);
      addPick(p, name === 'M87' ? 'M87 · 처녀자리 은하단 중심' : name, `처녀자리 은하단 · ${{ e: '타원은하', s: '나선은하', l: '렌즈형 은하' }[t]}`, desc, 1e6, 4e7, bh || null, inVirgo);
    }
    const m = pointMaterial({ opacity: 1, minPx: 3, maxPx: 14 }); mats.push(m);
    virgo.add(b.build(m));
    // 마카리안 사슬
    const chain = [[186.265, 12.887], [186.549, 12.946], [186.94, 13.01], [187.06, 13.15], [187.25, 13.24], [187.52, 13.38], [187.56, 13.64]].map(([r, d]) => new THREE.Vector3(...vcPos(r, d, 54.5)));
    virgo.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(chain), new THREE.LineDashedMaterial({ color: 0xffe45a, transparent: true, opacity: 0.35 })));
    addLabel(chain[4].toArray(), '마카리안 사슬', '#ffe45a', 1e6, 1.2e7, 4, false, inVirgo);
    addPick(chain[4].toArray(), '마카리안 사슬', '처녀자리 은하단 · 은하 8개 이상이 활처럼 늘어선 줄', 'M84에서 시작해 M86, 눈 은하로 이어져요 · 실제로 서로 끌어당기는 무리', 1e6, 1.2e7, null, inVirgo);
  }
  // X선 가스(수천만 도): ROSAT·XMM 관측처럼 M87 중심 큰 덩어리 + M49·M86 작은 덩어리. 은하 속 별보다 질량이 많아요
  const gasGrp = new THREE.Group(); virgo.add(gasGrp);
  const dmGrp = new THREE.Group(); virgo.add(dmGrp);
  {
    const R = rng(4486);
    const dir = () => { const z = R() * 2 - 1, a = R() * Math.PI * 2, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), z, q * Math.sin(a)]; };
    const gas = new PointBuf();
    const blob = (c, n, rc, rmax, k, stretch = null) => {
      for (let i = 0; i < n; i++) {
        // 베타 모형(β≈0.5): 밀도 ∝ (1+(r/rc)²)^-1.5 → 밝기는 중심에 몰리고 바깥으로 넓게 퍼짐
        let r; do { r = rc * Math.tan(R() * Math.atan(rmax / rc)); } while (r > rmax);
        const d = dir(); let x = d[0] * r, y = d[1] * r, z = d[2] * r;
        if (stretch) { const t = R() * stretch[3]; x += stretch[0] * t; y += stretch[1] * t; z += stretch[2] * t; }
        const f = Math.exp(-r / (rmax * 0.55)) * k;
        gas.add(c.x + x, c.y + y, c.z + z, 0.32 * f, 0.55 * f, 1.0 * f, 0.6 * MLY + r * 0.45);
      }
    };
    blob(VC, 3600, 0.08 * MLY, 4.5 * MLY, 0.2);
    blob(new THREE.Vector3(...vcPos(187.445, 8.0, 56)), 700, 0.04 * MLY, 1.3 * MLY, 0.1);
    // M86: 다가오며 은하단 가스에 쓸린 꼬리(북서쪽)
    const m86 = new THREE.Vector3(...vcPos(186.549, 12.946, 55)), tail = new THREE.Vector3(...vcPos(186.2, 13.4, 55)).sub(m86).normalize();
    blob(m86, 500, 0.03 * MLY, 0.5 * MLY, 0.12, [tail.x, tail.y, tail.z, 0.5 * MLY]);
    const gm = pointMaterial({ opacity: 0.55, minPx: 2, maxPx: 160 }); mats.push(gm);
    gasGrp.add(gas.build(gm));
    // 암흑물질(NFW 헤일로 모형): 은하단 전체 질량(약 태양의 1조 배의 1천 배)의 80% 이상 · 은하 움직임과 X선 가스 온도로 추정
    const dm = new PointBuf(), rs = 1.3 * MLY, rmax = 7 * MLY;
    const nfwM = (x) => Math.log(1 + x) - x / (1 + x), Mmax = nfwM(rmax / rs);
    for (let i = 0; i < 2600; i++) {
      const u = R() * Mmax; let lo = 0, hi = rmax / rs; // 질량 분포 역함수(이분법)
      for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (nfwM(mid) < u) lo = mid; else hi = mid; }
      const r = lo * rs, d = dir();
      const f = 0.09;
      dm.add(VC.x + d[0] * r, VC.y + d[1] * r * 0.8, VC.z + d[2] * r, 0.75 * f, 0.3 * f, 0.9 * f, 0.9 * MLY);
    }
    const dmm = pointMaterial({ opacity: 0.6, minPx: 2, maxPx: 200 }); mats.push(dmm);
    dmGrp.add(dm.build(dmm)); dmGrp.visible = false;
    // 크기 눈금: 비리얼 반지름(약 550만 광년) 점선 원
    const ring = []; for (let k = 0; k <= 96; k++) { const a = (k / 96) * Math.PI * 2; ring.push(VC.clone().add(new THREE.Vector3(Math.cos(a) * 5.5 * MLY, 0, Math.sin(a) * 5.5 * MLY))); }
    const rl = new THREE.Line(new THREE.BufferGeometry().setFromPoints(ring), new THREE.LineDashedMaterial({ color: 0x5ae8ff, transparent: true, opacity: 0.3, dashSize: 0.3 * MLY, gapSize: 0.3 * MLY }));
    rl.computeLineDistances(); virgo.add(rl);
    addLabel(ring[24].toArray(), '은하단 경계 (약 550만 광년)', '#5ae8ff', 4e6, 4e7, 2, false, inVirgo);
  }
  vbar.querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => {
    const on = btn.classList.toggle('on'), k = btn.dataset.v;
    if (k === 'gas') gasGrp.visible = on;
    else if (k === 'dm') dmGrp.visible = on;
    else virgo.children.forEach((c) => { if (c !== gasGrp && c !== dmGrp && c.isPoints) c.visible = on; });
  }));

  // ── 카메라 (궤도 조작) ──
  const target = new THREE.Vector3();
  let dist = 90000, yaw = -0.6, pitch = 0.9;
  let goal = null; // { target, dist, yaw?, pitch? }
  let autoRot = true;
  // 궤도 기준틀: 평소엔 은하면이 수평, '근처 우주'에선 초은하면이 수평
  const idQ = new THREE.Quaternion();
  const sgQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(SGX, SGZ, SGX.clone().cross(SGZ)));
  const frameQ = new THREE.Quaternion();
  let goalFrame = idQ;
  const view = (n, tilt = 0.45) => { // 원반 법선에서 살짝 기울여 보기
    const v3 = new THREE.Vector3(...n).normalize();
    const pitchN = Math.asin(Math.max(-1, Math.min(1, v3.y))), yawN = Math.atan2(v3.x, v3.z);
    return { pitch: Math.max(-1.45, Math.min(1.45, pitchN - tilt * Math.sign(pitchN || 1))), yaw: yawN };
  };
  const vM31 = view(normalFor(M31, 77, 38)), vM33 = view(normalFor(M33, 55, 23)), vLMC = view(normalFor(LMC, 35, 150));
  const PRESETS = {
    mw: { t: [0, 0, 0], d: 95000, pitch: 0.95, title: '우리은하 3D', desc: '막대 나선 은하 · 지름 약 10만 광년 · 별 1000억~4000억 개. 드래그로 돌리고, 휠·핀치로 확대. 점 위에 올리거나 탭하면 정보.' },
    side: { t: [0, 0, 0], d: 80000, pitch: 0.04, title: '옆에서 본 우리은하', desc: '원반 두께는 약 1천 광년(얇은 원반)으로 지름의 1%. 가운데가 땅콩 모양 팽대부, 위아래 보라색은 페르미 거품.' },
    gc: { t: [0, 0, 0], d: 16000, pitch: 0.55, title: '은하 중심부', desc: '중심 막대와 팽대부의 늙은 별들, 붉은 중심 분자대, 그 한가운데 블랙홀 궁수자리 A*. 아치스·5중 성단은 여기서 가장 무거운 젊은 별들의 무리.' },
    near: { t: SUN, d: 30, pitch: 0.5, title: '태양 이웃 별', desc: '태양에서 25광년 안의 이름난 별들. 가장 가까운 프록시마 센타우리도 빛으로 4.2년 · 지금 가장 빠른 탐사선으로 약 7만 년. 더 확대하면 태양을 감싼 오르트 구름(모형).' },
    sun: { t: SUN, d: 2600, pitch: 0.6, title: '태양 주변 (실제 별)', desc: '실제 별 약 11만 9천 개(Gaia DR3 거리 · 맨눈 별 9,105개 + 망원경 별 11만 개)와 외계 행성계 3,688곳(초록). 은하 전체에 비하면 아주 작은 동네예요.' },
    lmc: { t: LMC, d: 60000, ...vLMC, title: '대마젤란 은하', desc: '우리은하의 가장 큰 위성은하. 한쪽으로 치우친 막대와 거대한 별 탄생 구역 타란툴라 성운(분홍).' },
    m31: { t: M31, d: 270000, ...vM31, title: '안드로메다 은하', desc: '국부은하군에서 가장 큰 은하. 큰 팽대부와 1만 광년대 먼지 고리. 지금도 초속 약 110km로 다가오는 중.' },
    m33: { t: M33, d: 95000, ...vM33, title: '삼각형자리 은하', desc: '안드로메다의 동반 은하로 추정. 팽대부가 거의 없고 나선팔이 솜털처럼 흩어진 은하.' },
    lg: { t: [M31[0] * 0.4, M31[1] * 0.4, M31[2] * 0.4], d: 4.6e6, pitch: 0.55, title: '국부은하군 3D', desc: '우리은하·안드로메다·삼각형자리 은하와 위성은하 수십 개. 실제 방향과 거리로 배치했어요.' },
    virgo: { t: VC.toArray(), d: 1.7e7, pitch: 0.35, title: '처녀자리 은하단 내부', desc: '약 5,400만 광년, 가장 가까운 큰 은하단 · 은하 1,300~2,000개(여기엔 거리를 잰 밝은 은하와 이름난 은하). 파란 안개 = X선으로 보이는 수천만 도 가스, 보라 안개 = 암흑물질(모형). 깊이는 줄여서 배치했어요.' },
    web: { t: SUN, d: 1.05e11, pitch: 0.38, yaw: 0.6, frame: 'sg', title: '관측 가능한 우주 전체', desc: '지름 약 930억 광년. 가운데 초록 고리 안(약 15억 광년)은 실제로 거리를 잰 은하 지도, 바깥은 같은 모양을 흉내 낸 모형 코스믹 웹. 멀리 볼수록 더 오래전 빛이라 젊고 푸른 은하. 첫 은하들 너머는 암흑 시대, 맨 끝은 우주배경복사(빅뱅 후 38만 년). 노란 이름은 실제로 발견된 거대 구조·가장 먼 은하.' },
    cosmos: { t: SUN, d: 1.45e9, pitch: 0.42, yaw: 0.35, frame: 'sg', title: '근처 우주 · 초은하단 지도', desc: '2MASS 적외선 하늘 탐사(2MRS)로 거리를 잰 실제 은하 약 4만 3천 개. 파란 원반은 초은하면(1억~5억 광년), 하늘색=초은하단 · 노랑=은하 벽 · 빨강=보이드. 가운데 빈 띠는 은하수에 가려 못 보는 곳(회피 영역).' },
  };
  const ORDER = [['mw', '우리은하'], ['side', '옆모습'], ['gc', '은하 중심'], ['solar', '태양계'], ['sun', '태양 주변'], ['near', '이웃 별'], ['lmc', '대마젤란'], ['m31', '안드로메다'], ['m33', '삼각형자리'], ['lg', '국부은하군'], ['virgo', '처녀자리 은하단'], ['cosmos', '근처 우주'], ['web', '우주 전체'], ['bh', '블랙홀 체험'], ['gaia', 'Gaia 별 985만'], ['links', '길·웜홀'], ['rot', '자동회전']];
  const bar = $('.g3-bar');
  for (const [k, name] of ORDER) {
    const b = document.createElement('button'); b.textContent = name; b.dataset.k = k;
    b.addEventListener('click', () => { if (k === 'bh') { openBH?.('sgra'); } else if (k === 'solar') { onSolar?.(); } else if (k === 'gaia') { gaia?.toggle(); b.classList.toggle('on', !!gaia?.on); if (gaia?.on && dist > 30000) go('sun'); } else if (k === 'rot') { autoRot = !autoRot; b.classList.toggle('on', autoRot); } else if (k === 'links') { linksOn = !linksOn; linkGroup.visible = linksOn; b.classList.toggle('on', linksOn); } else go(k); });
    bar.appendChild(b);
  }
  bar.querySelector('[data-k="rot"]').classList.add('on'); bar.querySelector('[data-k="links"]').classList.add('on');
  if (gaia?.on) bar.querySelector('[data-k="gaia"]').classList.add('on');
  let lastGaiaT = 0;
  function go(k, instant = false) {
    const p = PRESETS[k];
    $('.g3-top h3').textContent = p.title; $('.g3-top p').textContent = p.desc;
    bar.querySelectorAll('button').forEach((b) => b.dataset.k !== 'rot' && b.dataset.k !== 'gaia' && b.dataset.k !== 'bh' && b.dataset.k !== 'links' && b.classList.toggle('on', b.dataset.k === k));
    goal = { target: new THREE.Vector3(...p.t), dist: p.d, pitch: p.pitch, yaw: p.yaw };
    goalFrame = p.frame === 'sg' ? sgQ : idQ;
    if (p.yaw !== undefined) autoRot = false, bar.querySelector('[data-k="rot"]')?.classList.remove('on');
    if (instant) { target.copy(goal.target); dist = goal.dist; pitch = goal.pitch; if (p.yaw !== undefined) yaw = p.yaw; frameQ.copy(goalFrame); goal = null; }
  }
  go(PRESETS[preset] ? preset : 'mw', true);

  // 입력
  const cv = renderer.domElement;
  const ptrs = new Map();
  let lastPinch = 0, moved = 0, downAt = 0, hoverPt = null, lastTapT = 0;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; downAt = performance.now(); autoRotPause = performance.now(); });
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect();
    hoverPt = e.pointerType === 'mouse' ? [e.clientX - r.left, e.clientY - r.top] : hoverPt;
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      moved += Math.abs(dx) + Math.abs(dy);
      yaw -= dx * 0.006; pitch = Math.max(-1.5, Math.min(1.5, pitch + dy * 0.006));
      goal = goal && { ...goal, pitch: undefined, yaw: undefined };
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (lastPinch) zoomBy(lastPinch / d);
      lastPinch = d; moved += 10;
    }
    autoRotPause = performance.now();
  });
  const up = (e) => {
    ptrs.delete(e.pointerId); if (ptrs.size < 2) lastPinch = 0;
    if (moved < 6 && performance.now() - downAt < 400) {
      const r = cv.getBoundingClientRect();
      const pt = [e.clientX - r.left, e.clientY - r.top];
      const hit = pick(pt);
      const now = performance.now();
      if (hit && hit.bh && openBH) { openBH(hit.bh); lastTapT = 0; tapHit = null; return; }
      if (hit && hit.act) { hit.act(); lastTapT = 0; tapHit = null; return; } // 거품 우주 → 멀티버스
      if (hit && now - lastTapT < 350) { goal = { target: hit.pos.clone(), dist: Math.max(60, Math.min(dist, hit.pos.distanceTo(camera.position) * 0.35)) }; }
      lastTapT = now;
      tapHit = hit; tapPt = pt;
    }
  };
  let tapHit = null, tapPt = null, autoRotPause = 0;
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { hoverPt = null; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0015)); autoRotPause = performance.now(); }, { passive: false });
  function zoomBy(k) { dist = Math.max(1.5, Math.min(3.5e11, dist * k)); if (goal) goal.dist = undefined; } // 거품 우주까지 보이게 3,500억 광년까지

  // 화면 투영
  const v = new THREE.Vector3();
  let W = 1, H = 1;
  const project = (p) => { v.copy(p).project(camera); return v.z < 1 ? [(v.x + 1) * W / 2, (1 - v.y) * H / 2] : null; };
  const vp = new THREE.Matrix4();
  function pickDeep(pt) {
    if (!deepSets.length || dist > 12000) return null;
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const e = vp.elements;
    let best = -1, bd = 7 * 7, bestSet = null;
    for (const set of deepSets) {
    const deepPos = set.pos;
    for (let i = 0, n = deepPos.length / 3; i < n; i++) {
      const x = deepPos[i * 3], y = deepPos[i * 3 + 1], z = deepPos[i * 3 + 2];
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (w <= 0) continue;
      const sx = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w + 1) * W / 2;
      const dx = sx - pt[0]; if (dx > 7 || dx < -7) continue;
      const sy = (1 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w) * H / 2;
      const d2 = dx * dx + (sy - pt[1]) ** 2;
      if (d2 < bd) { bd = d2; best = i; bestSet = set; }
    }
    }
    if (best < 0 || !describeDeep) return null;
    const [title, l2, l3] = describeDeep(bestSet.d, best);
    const P = bestSet.pos;
    return { pos: new THREE.Vector3(P[best * 3], P[best * 3 + 1], P[best * 3 + 2]), title, l2, l3 };
  }
  function pick(pt) {
    let best = null;
    for (const t of picks) {
      if (dist < t.min || dist > t.max || (t.when && !t.when())) continue;
      const s = project(t.pos); if (!s) continue;
      const d = Math.hypot(s[0] - pt[0], s[1] - pt[1]);
      if (d < 14 && (!best || d < best.d)) best = { ...t, d, s };
    }
    if (!best) { const h = pickDeep(pt); if (h) { const s2 = project(h.pos); if (s2) best = { ...h, s: s2 }; } }
    return best;
  }

  function resize() {
    W = root.clientWidth || 1; H = root.clientHeight || 1;
    renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    for (const m of mats) m.uniforms.uScale.value = H * 0.9 * Math.min(2, window.devicePixelRatio || 1) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
  const ro = new ResizeObserver(resize); ro.observe(root); resize();

  const info = $('.g3-info'), ring = $('.g3-ring');
  function showInfo(hit) {
    if (!hit) { info.style.display = 'none'; ring.style.display = 'none'; return; }
    info.children[0].textContent = hit.title; info.children[1].textContent = hit.l2 || ''; info.children[2].textContent = hit.l3 || '';
    const img = info.children[3];
    if (photoFor && img.dataset.k !== hit.title) {
      img.dataset.k = hit.title; img.style.display = 'none';
      photoFor(hit.title).then((ph) => { if (img.dataset.k === hit.title && ph) { img.onload = () => { if (img.dataset.k === hit.title) img.style.display = 'block'; }; img.src = ph.src; } });
    }
    info.style.display = 'block'; ring.style.display = 'block';
    ring.style.left = `${hit.s[0]}px`; ring.style.top = `${hit.s[1]}px`;
    const bw = info.offsetWidth, bh = info.offsetHeight;
    let x = hit.s[0] + 18, y = hit.s[1] - bh - 10;
    if (x + bw > W - 6) x = hit.s[0] - bw - 18;
    x = Math.max(6, Math.min(W - bw - 6, x)); if (y < 6) y = hit.s[1] + 16;
    info.style.left = `${x}px`; info.style.top = `${y}px`;
  }

  let raf = 0, last = performance.now(), destroyed = false, lastPickT = 0, hoverHit = null;
  // 배터리 절약: 2.5초간 손대지 않으면 초당 약 15장
  const __busy = () => !!goal;
  let __lastIn = performance.now(), __lastDraw = 0;
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) root.addEventListener(ev, () => { __lastIn = performance.now(); }, { capture: true, passive: true });
  function frame(now) {
    {const __n = performance.now(); if (__n - __lastIn > 2500 && __n - __lastDraw < 66 && !__busy()) { if (!destroyed) raf = requestAnimationFrame(frame); return; } __lastDraw = __n;}

    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (goal) {
      const k = Math.min(1, dt * 2.6);
      target.lerp(goal.target, k);
      if (goal.dist !== undefined) dist = Math.exp(Math.log(dist) + (Math.log(goal.dist) - Math.log(dist)) * k);
      if (goal.pitch !== undefined) pitch += (goal.pitch - pitch) * k;
      if (goal.yaw !== undefined) { let dy = goal.yaw - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * k; }
      if (target.distanceTo(goal.target) < dist * 0.002 && (goal.dist === undefined || Math.abs(Math.log(dist / goal.dist)) < 0.01)) goal = null;
    }
    if (autoRot && ptrs.size === 0 && now - autoRotPause > 2500) yaw += dt * 0.05;
    frameQ.slerp(goalFrame, Math.min(1, dt * 2.6));
    const off = new THREE.Vector3(dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), dist * Math.cos(pitch) * Math.cos(yaw)).applyQuaternion(frameQ);
    camera.position.copy(target).add(off);
    camera.up.set(0, 1, 0).applyQuaternion(frameQ);
    virgoOn = dist < 4.5e7 && target.distanceTo(VC) < 2e7;
    virgo.visible = virgoOn; vbar.style.display = virgoOn ? '' : 'none';
    cosmos.visible = dist > 2e7 && !virgoOn;
    if (!deep && dist > 8e8) buildDeep();
    if (deep) {
      const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      deep.webPts.material.uniforms.uOpacity.value = ss(1.2e9, 5e9, dist);
      deep.webPts.visible = dist > 1.2e9;
      deep.cmb.material.uniforms.uA.value = ss(1.2e10, 6e10, dist);
      deep.cmb.visible = dist > 1.2e10;
      if (bubbles) { const a = ss(3e10, 8e10, dist); bubbles.mat.uniforms.uA.value = a; bubbles.group.visible = a > 0.01; bubbles.mat.uniforms.uT.value = performance.now() / 1000; }
      for (const l of deep.rings) l.visible = dist > 1.5e9;
    }
    camera.near = Math.max(0.0005, dist * 0.002); camera.far = dist * 60 + 3e7;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    if (gaia?.on && now - lastGaiaT > 300 && dist < 40000) { // 보는 곳 주변의 Gaia 칸 요청
      lastGaiaT = now;
      const [ex, ey] = threeToEcl(target.x, target.y, target.z);
      gaia.view(ex - dist, ex + dist, ey - dist, ey + dist, dist * 0.6);
    }
    bubbleMat.uniforms.uA.value = Math.min(1, Math.max(0, (camera.position.length() - 26000) / 30000));
    renderer.render(scene, camera);

    // 라벨 배치 (우선순위 높은 것부터, 겹치면 숨김)
    const boxes = [];
    const order = labels.slice().sort((a, b) => b.prio - a.prio);
    let shown = 0;
    for (const L of order) {
      let vis = false;
      if (dist >= L.min && dist <= L.max && shown < 40 && (!L.when || L.when())) {
        const s = project(L.pos);
        if (s && s[0] > -40 && s[0] < W + 40 && s[1] > 0 && s[1] < H) {
          if (!L.w) L.w = L.el.offsetWidth || 60;
          const bx = s[0] - L.w / 2, by = s[1] - 22;
          if (!boxes.some((q) => bx < q[0] + q[2] && bx + L.w > q[0] && by < q[1] + 15 && by + 15 > q[1])) {
            boxes.push([bx, by, L.w]); vis = true; shown++;
            L.el.style.transform = `translate(${s[0]}px,${s[1]}px) translate(-50%,-140%)`;
          }
        }
      }
      L.el.style.opacity = vis ? '1' : '0';
    }
    // 호버/탭 정보
    let hit = null;
    if (hoverPt) {
      if (now - lastPickT > 90) { hoverHit = pick(hoverPt) || 0; lastPickT = now; }
      if (hoverHit) { const s2 = project(hoverHit.pos); hit = s2 ? { ...hoverHit, s: s2 } : null; }
    }
    else if (tapHit) { const s = project(tapHit.pos); hit = s ? { ...tapHit, s } : null; }
    showInfo(hit);
    $('.g3-scale').textContent = `시점 거리 ≈ ${fmtLy(dist)} · 드래그 회전 · 휠/핀치 확대 · 두 번 탭하면 그곳으로`;
    if (!destroyed) raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function destroy() {
    if (destroyed) return;
    destroyed = true; cancelAnimationFrame(raf); ro.disconnect(); unsub?.();
    scene.traverse((o) => { o.geometry?.dispose(); });
    mats.forEach((m) => m.dispose()); bubbleMat.dispose();
    renderer.dispose(); root.remove();
    onClose?.();
  }
  $('.g3-close').addEventListener('click', destroy);
  return { destroy, go };
}
