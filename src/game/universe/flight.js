// 우주선 타기 — 조종석 시점(3D)으로 어디든 날아가 보기 (게임식: 속도는 현실을 무시하고 광속의 수경 배까지)
// · 위치는 실제 자료: 행성(JPL 궤도 요소 근사) · 별(AT-HYG, 겉보기 밝기는 절대등급+거리로 계산) · 외계 행성계(Open Exoplanet Catalogue)
//   · 성운·성단(OpenNGC) · 은하·은하단(문헌 거리) — 모두 태양 중심 적도 좌표(미터)
// · 화면에는 거리를 로그로 줄여 그려요. 물체마다 카메라를 중심으로 똑같은 비율로 줄이므로
//   방향·겉보기 크기(각지름)·앞뒤 순서는 그대로 — 가까이 가면 실제처럼 커지고, 행성 지평선도 실제 모양이에요.
// · 우리은하·안드로메다 등은 모형(나선 팔 점 구름)이고, 먼 우주의 희미한 은하들은 장식이에요.
import * as THREE from 'three';
import { glowTexture } from './closeup.js';
import { makeShipModel } from './ship-model.js';
import { loadShip, saveShip, shipOnMap } from './flight-state.js';
import { koStar, starRoadPlan, WH_LINKS, WH_OFF, wormholeSpots, whRadius, whName, nearestBubble } from './space-links.js';
import { PROBES, probeDistanceAU } from './outer.js';
import { MISSIONS } from './journeys.js';
import { gstime } from 'satellite.js';
import { galaxyModels, GAL, bubbleLayout, BUBBLE_VERT, BUBBLE_FRAG } from './galaxy3d.js';
import { R_CMB } from './deep-universe.js';
import { BH_TARGETS, BH_GLSL } from './blackhole.js';
import { loadDeepStars } from './deep-stars.js';
import galUrl from './galaxies-2mrs.bin?url';
import moonUrl from './moon-map.webp?url';
import { planetPositions } from './planets.js';
import skyUrl from './sky-catalog.json?url';
import exoUrl from './exo-catalog.json?url';
import mercuryUrl from './planets/mercury.webp?url';
import venusUrl from './planets/venus.webp?url';
import earthUrl from './earth-day-2k.webp?url';
import marsUrl from './planets/mars.webp?url';
import jupiterUrl from './planets/jupiter.webp?url';
import saturnUrl from './planets/saturn.webp?url';
import uranusUrl from './planets/uranus.webp?url';
import neptuneUrl from './planets/neptune.webp?url';

const LY = 9.4607e15, AU = 1.495978707e11, PC = 3.0857e16, C = 2.998e8, MLY = 1e6 * LY;
const DEG = Math.PI / 180, EPS = 23.4393 * DEG;
const R_SUN = 6.957e8;

// ── 좌표 ──
const eq = (ra, dec, d) => [d * Math.cos(dec * DEG) * Math.cos(ra * DEG), d * Math.cos(dec * DEG) * Math.sin(ra * DEG), d * Math.sin(dec * DEG)];
const ecl2eq = ([x, y, z]) => [x, y * Math.cos(EPS) - z * Math.sin(EPS), y * Math.sin(EPS) + z * Math.cos(EPS)];
const eq2ecl = ([x, y, z]) => [x, y * Math.cos(EPS) + z * Math.sin(EPS), -y * Math.sin(EPS) + z * Math.cos(EPS)];
// 우주 도로: 행성 순서대로 이웃끼리 잇는 길(+ 지구–달)
const ROAD_CHAIN = ['수성', '금성', '지구', '화성', '목성', '토성', '천왕성', '해왕성'];
const GM_SUN = 1.32712440018e20;
// 도로 띠: 가운데가 밝고 가장자리로 갈수록 흐려지는 빛줄기 + 흐르는 점선
const ROAD_VERT = `attribute float along; attribute float side; varying float vAl; varying float vSd; void main(){ vAl = along; vSd = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const ROAD_FRAG = `uniform float uTime, uOpacity, uDash; uniform vec3 uCol; varying float vAl; varying float vSd;
void main(){ float d = fract(vAl * uDash - uTime * 0.5); float dash = smoothstep(0.0, 0.08, d) * smoothstep(0.55, 0.45, d);
  float edge = 1.0 - vSd * vSd; float core = pow(edge, 6.0);
  gl_FragColor = vec4(uCol * (1.0 + core * 0.8), uOpacity * (edge * (0.25 + 0.55 * dash) + core * 0.5)); }`;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const GC = eq(266.405, -28.936, 26670 * LY);
const NGP = norm(eq(192.859, 27.128, 1)); // 은하 북극(우리은하 원반의 법선)

// 화면 거리: 실제 거리(m)를 로그로 — 1km → 30, 지구 반지름 → 68, 1광년 → 160, 관측 가능한 우주 → 266
const comp = (d) => 10 * Math.log10(Math.max(d, 1));

// ── 숫자·거리·속도 (한국어 단위) ──
const trim = (v) => (v >= 100 ? Math.round(v).toLocaleString('ko-KR') : v >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(2).replace(/\.?0+$/, ''));
function bigKo(n) {
  for (const [u, k] of [[1e20, '해'], [1e16, '경'], [1e12, '조'], [1e8, '억'], [1e4, '만']]) if (n >= u) return trim(n / u) + k;
  return trim(n);
}
function fmtDist(m) {
  if (m < 1e3) return `${Math.round(m)} m`;
  if (m < 1e10) return `${bigKo(m / 1e3)} km`;
  if (m < 0.05 * LY) return `${trim(m / AU)} AU`;
  return `${bigKo(m / LY)} 광년`;
}
function fmtSpeed(v) {
  if (v < 1) return '정지';
  if (v < 1e3) return `초속 ${Math.round(v)} m`;
  if (v < 0.01 * C) return `초속 ${bigKo(v / 1e3)} km`;
  if (v < C) return `광속의 ${trim((v / C) * 100)}%`;
  return `광속 × ${bigKo(v / C)}`;
}
function fmtTime(sec) {
  if (!isFinite(sec)) return '—';
  if (sec < 60) return `${Math.max(1, Math.round(sec))}초`;
  if (sec < 3600) return `${Math.round(sec / 60)}분`;
  if (sec < 86400 * 2) return `${trim(sec / 3600)}시간`;
  if (sec < 86400 * 365 * 2) return `${trim(sec / 86400)}일`;
  return `${bigKo(sec / (86400 * 365.25))}년`;
}
// B-V 색지수 → 별 색(온도)
function bvColor(bv) {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  return tempColor(t);
}
function tempColor(t) {
  const k = Math.max(0, Math.min(1, (t - 3000) / 7000));
  const c = new THREE.Color();
  if (k < 0.45) c.setRGB(1, 0.55 + k * 0.9, 0.3 + k * 1.2); else c.setRGB(1 - (k - 0.45) * 0.55, 0.95 - (k - 0.45) * 0.2, 1);
  return c;
}

const CSS = `
.fl-root{position:absolute;inset:0;z-index:30;background:#000;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
.fl-root canvas{position:absolute;inset:0;width:100%;height:100%;cursor:grab}
.fl-canopy{position:absolute;inset:0;pointer-events:none;z-index:1}
.fl-labs{position:absolute;inset:0;pointer-events:none;z-index:2;overflow:hidden}
.fl-lab{position:absolute;left:0;top:0;font-size:10.5px;font-weight:700;white-space:nowrap;text-shadow:0 0 3px #000,0 0 6px #000;pointer-events:auto;cursor:pointer;padding:2px 4px;color:#bfffd9}
.fl-lab small{font-weight:400;opacity:.75;margin-left:4px}
.fl-lab.tg{color:#ffe27a}
.fl-ret{position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;border:1px solid rgba(61,255,143,.45);border-radius:50%;pointer-events:none;z-index:2}
.fl-ret:before,.fl-ret:after{content:'';position:absolute;background:rgba(61,255,143,.6)}
.fl-ret:before{left:50%;top:-8px;bottom:-8px;width:1px}.fl-ret:after{top:50%;left:-8px;right:-8px;height:1px}
.fl-arrow{position:absolute;left:0;top:0;width:0;height:0;border-left:9px solid transparent;border-right:9px solid transparent;border-bottom:16px solid #ffe27a;pointer-events:none;z-index:2;filter:drop-shadow(0 0 4px #000)}
.fl-info{position:absolute;top:10px;left:10px;right:58px;max-width:420px;padding:7px 10px;z-index:3;pointer-events:none}
.fl-info h3{margin:0;color:var(--g);font-size:12px;letter-spacing:.04em;text-shadow:var(--glow)}
.fl-info .l{color:var(--gd);font-size:10.5px;margin-top:2px;line-height:1.45}
.fl-info .l b{color:var(--g)}
.fl-close{position:absolute;top:10px;right:10px;width:38px;height:38px;z-index:4}
.fl-wide{position:absolute;top:56px;right:10px;width:38px;height:38px;z-index:4;border:1px solid var(--g2);background:rgba(1,22,11,.82);color:var(--g);font:inherit;font-weight:700;font-size:15px;cursor:pointer}
.fl-root.clean .fl-info,.fl-root.clean .fl-bar,.fl-root.clean .fl-canopy{display:none}
.fl-root.clean .fl-wide{background:rgba(61,255,143,.3)}
.fl-mbtn{position:absolute;top:102px;right:10px;width:38px;height:38px;z-index:4;border:1px solid var(--g2);background:rgba(1,22,11,.82);color:var(--g);font:inherit;font-weight:700;font-size:16px;cursor:pointer}
.fl-menu{position:absolute;top:102px;right:54px;z-index:6;display:flex;flex-direction:column;gap:4px;padding:8px;min-width:190px;max-height:70%;overflow:auto}
.fl-menu button{text-align:left;border:1px solid var(--g3);background:rgba(1,22,11,.85);color:var(--g);font:inherit;font-size:11.5px;padding:8px 10px;cursor:pointer}
.fl-menu button small{display:block;color:var(--gd);font-size:9.5px;margin-top:1px}
.fl-menu .h{color:var(--gd);font-size:10px;margin:4px 2px 0}
.fl-act{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;flex-basis:100%}
.fl-act:empty{display:none}
.fl-act button{border-color:#ffe27a!important;color:#ffe27a!important}
.fl-root.clean .fl-mbtn,.fl-root.clean .fl-menu{display:none}
.fl-bar{position:absolute;left:0;right:0;bottom:0;z-index:3;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;align-items:center;
  padding:10px 10px calc(10px + env(safe-area-inset-bottom));background:linear-gradient(transparent,rgba(1,8,5,.95) 45%)}
.fl-bar button,.fl-close,.fl-dest button{border:1px solid var(--g2);background:rgba(1,22,11,.82);color:var(--g);font-family:inherit;font-weight:700;font-size:11px;cursor:pointer;
  text-shadow:var(--glow);padding:8px 11px;clip-path:polygon(6px 0,100% 0,100% calc(100% - 6px),calc(100% - 6px) 100%,0 100%,0 6px)}
.fl-bar button.on{background:rgba(61,255,143,.3);color:#eafff2}
.fl-thr{display:flex;align-items:center;gap:6px;color:var(--gd);font-size:10.5px;flex-basis:100%;justify-content:center}
.fl-thr input{width:min(70vw,420px);accent-color:#3dff8f}
.fl-dest{position:absolute;left:50%;top:60px;transform:translateX(-50%);width:min(92vw,420px);max-height:62%;display:flex;flex-direction:column;z-index:5;padding:10px}
.fl-dest input{background:rgba(0,0,0,.6);border:1px solid var(--g2);color:var(--g);font:inherit;font-size:13px;padding:7px 9px;margin-bottom:6px}
.fl-dest .list{overflow:auto;display:flex;flex-direction:column;gap:3px}
.fl-dest .list button{text-align:left;clip-path:none;font-weight:400;padding:6px 8px}
.fl-dest .list button b{font-weight:700}
.fl-dest .list button span{display:block;color:var(--gd);font-size:10px}
.fl-root [hidden]{display:none!important}
.fl-root.tp .fl-canopy,.fl-root.tp .fl-ret{display:none}
.fl-flash{position:absolute;inset:0;z-index:5;pointer-events:none;background:radial-gradient(circle,#fff,#b9a3ff 40%,transparent 75%);animation:flflash .9s ease-out forwards}@keyframes flflash{from{opacity:1}to{opacity:0}}
.fl-toast{position:absolute;left:50%;top:38%;transform:translateX(-50%);padding:8px 12px;z-index:4;pointer-events:none;opacity:0;transition:opacity .4s;color:var(--g);font-size:12px;text-align:center;max-width:86vw}
.fl-toast.show{opacity:1}
`;

const CANOPY = `<svg class="fl-canopy" viewBox="0 0 100 100" preserveAspectRatio="none">
  <defs><linearGradient id="flg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#031a0e" stop-opacity=".0"/><stop offset="1" stop-color="#010805" stop-opacity=".85"/></linearGradient></defs>
  <path d="M0 0 L14 0 L4 100 L0 100 Z" fill="#020c07" opacity=".92"/><path d="M100 0 L86 0 L96 100 L100 100 Z" fill="#020c07" opacity=".92"/>
  <path d="M14 0 L4 100 M86 0 L96 100" stroke="#3dff8f" stroke-opacity=".35" stroke-width=".25" vector-effect="non-scaling-stroke" fill="none"/>
  <path d="M0 0 L100 0 L100 5 Q50 10 0 5 Z" fill="#020c07" opacity=".9"/>
  <path d="M0 5 Q50 10 100 5" stroke="#3dff8f" stroke-opacity=".3" stroke-width=".25" vector-effect="non-scaling-stroke" fill="none"/>
  <rect x="0" y="78" width="100" height="22" fill="url(#flg)"/>
</svg>`;

// 행성 반지름(km)·색
const PLANETS = {
  수성: [2439.7, mercuryUrl], 금성: [6051.8, venusUrl], 지구: [6371, earthUrl], 화성: [3389.5, marsUrl],
  목성: [69911, jupiterUrl], 토성: [58232, saturnUrl], 천왕성: [25362, uranusUrl], 해왕성: [24622, neptuneUrl],
};
const DSO_R = { neb: 15, pn: 1, snr: 10, oc: 8, gc: 80, bh: 0.001, psr: 0.001, mag: 0.001, ns: 0.001, gal: 30000, star: 0.001 }; // 광년
const DEEP_R = { grp: 1.5, cl: 6, sc: 60, wall: 200, void: 80, far: 0.03, bh: 0.002, gal: 0.15 }; // 백만 광년
const DEEP_KO = { grp: '은하군', cl: '은하단', sc: '초은하단', wall: '거대 구조', void: '보이드', far: '가장 먼 천체', bh: '블랙홀', gal: '은하' };

// 점 셰이더: 크기·밝기·색을 점마다
const PT_VERT = `attribute float aSize; attribute float aAlpha; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uPR;
void main(){ vC=color; vA=aAlpha; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uPR; }`;
const PT_FRAG = `varying vec3 vC; varying float vA;
void main(){ float r=length(gl_PointCoord-0.5)*2.0; if(r>1.0) discard; float a=pow(1.0-r,2.2); gl_FragColor=vec4(vC*(0.75+0.6*(1.0-r)),a*vA); }`;
// GPU에서 거리 압축: 점 위치(광년, 어떤 좌표계든) → uM으로 적도 방향으로 돌리고 우주선 기준 로그 거리로
// (수십만 개 점을 매 프레임 CPU로 옮기지 않아도 돼서 우리은하·안드로메다를 점 수십만 개로 그릴 수 있음)
const GPU_HEAD = `uniform vec3 uShip; uniform mat3 uM; uniform float uPR;
vec3 compressed(vec3 pos, out float d){ vec3 rel = uM * (pos - uShip); d = max(length(rel), 1e-7); return rel / d * (10.0 * (log2(d) * 0.30103 + 15.97594)); }`;
// 은하 모형 점: size = 점 하나가 대표하는 크기(광년) → 겉보기 픽셀
const GAL_VERT = `attribute float size; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uFocal, uMin, uMax; uniform vec2 uFade; ${GPU_HEAD}
void main(){ float d; vec3 p = compressed(position, d); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  float px = size / d * uFocal; float f = clamp(px / uMin, 0.0, 1.0); float fd = uFade.y > 0.0 ? smoothstep(uFade.x, uFade.y, d) : 1.0;
  vA = (0.35 + 0.65 * f) * fd; vC = color; gl_PointSize = clamp(px, uMin, uMax) * uPR; }`;
const GAL_FRAG = `varying vec3 vC; varying float vA; uniform float uOpacity;
void main(){ float r = length(gl_PointCoord - 0.5); if (r > 0.5) discard; float a = smoothstep(0.5, 0.0, r); gl_FragColor = vec4(vC, a * a * uOpacity * vA); }`;
// 실제 별(맨눈 밖 11만 개): 절대등급 → 우주선 위치에서의 겉보기 등급으로 크기·밝기
const STAR_VERT = `attribute float absMag; attribute vec3 color; varying vec3 vC; varying float vA; ${GPU_HEAD}
void main(){ float d; vec3 p = compressed(position, d); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  float m = absMag + 5.0 * log2(d / 32.616) * 0.30103; vA = clamp((8.0 - m) / 3.2, 0.0, 1.0); vC = color;
  gl_PointSize = clamp((6.8 - m) * 1.15, 1.3, 22.0) * uPR; }`;

// 행성: 실제 태양 방향으로만 밝게(밤쪽은 어둡게)
const PL_VERT = `varying vec3 vN; varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const PL_FRAG = `uniform sampler2D map; uniform vec3 uSun; uniform float uGain; uniform vec3 uAtm; varying vec3 vN; varying vec2 vUv; varying vec3 vW;
void main(){ vec3 n=normalize(vN); float l=max(dot(n,uSun),0.0); vec3 c=texture2D(map,vUv).rgb*uGain;
  float rim=pow(1.0-max(dot(n,normalize(cameraPosition-vW)),0.0),3.0);
  gl_FragColor=vec4(c*(0.03+0.97*pow(l,0.8))+uAtm*rim*smoothstep(-0.2,0.4,dot(n,uSun)),1.0); }`;

/**
 * @param host 붙일 요소
 * @param opts.world ux-world 자료(왜소은하·은하단 목록을 씀)
 * @param opts.start 시작할 천체 이름(없으면 지구 옆)
 */
// 실제 블랙홀 위치(적경·적위·광년)와 모습(원반 밝기·온도·제트)
const BH_POS = { sgra: [266.4168, -29.0078, 26670], lmc: [80.894, -69.756, 163000], m31: [10.6847, 41.2690, 2.537e6], cena: [201.365, -43.019, 1.2e7],
  m87: [187.7059, 12.3911, 5.5e7], holm15a: [10.46, -9.30, 7e8], ton618: [186.6, 31.48, 1.82e10], cygx1: [299.5903, 35.2016, 7200], gaiabh3: [294.83, 14.93, 1926], omegacen: [201.697, -47.48, 17000] };
const BH_LOOK = { sgra: [0.35, 0.55, 0], m87: [1, 0.8, 1], ton618: [1, 1.25, 0.8], cygx1: [1, 1.35, 0.3], cena: [0.8, 0.8, 1], m31: [0.3, 0.5, 0], lmc: [0, 0, 0], holm15a: [0, 0, 0], gaiabh3: [0, 0, 0], omegacen: [0, 0, 0] };
const RS_SUN = 2953.25; // 태양 질량 블랙홀의 슈바르츠실트 반지름(m)
// 블랙홀 주변 빛 휘어짐(광선 추적) — 우주선 화면을 배경으로. 단위 rs = 1, 블랙홀 좌표(원반 = xz 평면)
const BHL_FRAG = `
uniform sampler2D uScene; uniform vec3 uCam; uniform mat3 uRot; uniform mat3 uRotT; uniform float uTan, uAspect, uTime, uDisk, uHot, uJet;
varying vec2 vUv;
${BH_GLSL}
vec3 sceneDir(vec3 d){ // 블랙홀 좌표 방향 → 화면에 그려진 우주선 장면에서 그 방향의 색
  vec3 c = uRotT * d;
  if (c.z > -1e-4) return stars(d) * 0.7;
  vec2 uv = c.xy / -c.z / vec2(uTan * uAspect, uTan) * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return stars(d) * 0.7; // 화면 밖에서 휘어 들어온 빛은 근사 하늘로
  return texture2D(uScene, uv).rgb;
}
void main(){
  vec2 q = vUv * 2.0 - 1.0;
  vec3 dir = normalize(uRot * vec3(q.x * uTan * uAspect, q.y * uTan, -1.0));
  vec3 pos = uCam; float camR = length(pos);
  vec3 h3 = cross(pos, dir); float hh = dot(h3, h3), b = sqrt(hh);
  float toward = dot(dir, -pos);
  // 멀리 지나가는 빛: 약한 중력 렌즈 해석식(블랙홀 쪽으로 2/b 라디안 꺾임) — 계산이 가벼움
  if (b > 60.0 || toward < 0.0 && camR > 30.0) {
    if (toward < 0.0) { gl_FragColor = texture2D(uScene, vUv); return; }
    vec3 perp = normalize(-pos - dir * toward);
    float a = 2.0 / b;
    gl_FragColor = vec4(sceneDir(normalize(dir * cos(a) + perp * sin(a))), 1.0); return;
  }
  vec3 vel = dir; vec3 emit = vec3(0.0); float alpha = 1.0;
  for (int i = 0; i < 700; i++) {
    float r = length(pos);
    if (r < 1.0) { alpha = 0.0; break; }
    float dt = clamp(0.035 * r * r / (r + 2.0), 0.008, 0.05 * r + 1.5);
    vec3 acc = -1.5 * hh * pos / pow(r, 5.0);
    vec3 np = pos + vel * dt + 0.5 * acc * dt * dt;
    vec3 nacc = -1.5 * hh * np / pow(length(np), 5.0);
    vel += 0.5 * (acc + nacc) * dt;
    if (uJet > 0.0) {
      float ay = abs(np.y), rho2 = dot(np.xz, np.xz), w = 0.35 + 0.09 * ay;
      if (ay > 1.6 && ay < 70.0) emit += alpha * vec3(0.55, 0.75, 1.0) * uJet * exp(-rho2 / (w * w)) * dt * 0.45 * (0.6 + 0.4 * n2(vec2(ay * 1.5 - uTime * 3.0, 0.0))) / (1.0 + ay * 0.04);
    }
    if (uDisk > 0.0 && pos.y * np.y < 0.0) {
      float t = pos.y / (pos.y - np.y); vec3 hit = mix(pos, np, t); float rr = length(hit.xz);
      if (rr > 3.0 && rr < 16.0) {
        float ang = atan(hit.z, hit.x), om = 1.0 / pow(rr, 1.5);
        float aa = ang - uTime * om * 2.5; // ±180° 이음매 안 보이게 섞음
        float tur = mix(fbm(vec2(rr * 2.2, aa * 3.2)), fbm(vec2(rr * 2.2, (aa - 6.2831853) * 3.2)), smoothstep(2.3, 3.1415927, ang)), streak = 0.55 + 0.75 * tur * tur;
        float temp = pow(3.0 / rr, 0.75) * (0.85 + 0.3 * tur);
        vec3 vdisk = normalize(vec3(-hit.z, 0.0, hit.x)) * sqrt(0.5 / rr);
        float g = sqrt(1.0 - 1.5 / rr) / (1.0 - dot(vdisk, normalize(-vel)));
        float edge = smoothstep(3.0, 3.25, rr) * smoothstep(16.0, 9.0, rr);
        emit += bb(temp * g * uHot) * pow(g, 3.0) * streak * edge * 1.7 * uDisk * alpha; alpha *= 0.12;
        if (alpha < 0.01) break;
      }
    }
    pos = np;
    if (r > max(80.0, camR * 1.05) && dot(pos, vel) > 0.0) break;
  }
  vec3 col = sceneDir(normalize(vel)) * alpha + (vec3(1.0) - exp(-emit * 1.1));
  gl_FragColor = vec4(col, 1.0);
}`;

// 웜홀(엘리스 웜홀 — 통과할 수 있는 웜홀의 가장 단순한 해) 빛 휘어짐. 단위: 목 반지름 a = 1, 좌표는 적도 좌표 그대로
// 목 옆을 지나는 빛(b > a)은 2K(a/b) − π 만큼 꺾이고, 목 안으로 들어간 빛(b < a)은 건너편 우주로 나가 2(b/a)K(b/a)만큼 돈 방향에서 옴
// K = 제1종 완전 타원 적분(산술·기하 평균으로 계산) — 멀리서 본다고 어림한 해석식이라 광선을 한 걸음씩 따라가지 않아 가벼움
const WHL_FRAG = `
uniform sampler2D uScene; uniform samplerCube uOther; uniform vec3 uCam; uniform mat3 uRot; uniform mat3 uRotT; uniform float uTan, uAspect, uHave;
varying vec2 vUv;
${BH_GLSL}
float ellK(float k){ float a = 1.0, b = sqrt(max(1e-7, 1.0 - k * k)); for (int i = 0; i < 7; i++) { float an = 0.5 * (a + b); b = sqrt(a * b); a = an; } return 1.5707963 / a; }
vec3 own(vec3 d){
  vec3 c = uRotT * d;
  if (c.z > -1e-4) return stars(d) * 0.7;
  vec2 uv = c.xy / -c.z / vec2(uTan * uAspect, uTan) * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return stars(d) * 0.7;
  return texture2D(uScene, uv).rgb;
}
void main(){
  vec2 q = vUv * 2.0 - 1.0;
  vec3 dir = normalize(uRot * vec3(q.x * uTan * uAspect, q.y * uTan, -1.0));
  float D = length(uCam); vec3 c = -uCam / D;
  float ct = dot(dir, c);
  if (ct <= 0.0) { gl_FragColor = texture2D(uScene, vUv); return; } // 웜홀 반대쪽을 보는 빛은 그대로
  float b = D * sqrt(max(0.0, 1.0 - ct * ct));
  vec3 n = c - dir * ct; float nl = length(n); n = nl > 1e-6 ? n / nl : vec3(0.0);
  vec3 col;
  if (b > 1.0) {
    float al = 2.0 * ellK(1.0 / b) - 3.1415927;
    col = own(normalize(dir * cos(al) + n * sin(al)));
  } else {
    float ph = 2.0 * b * ellK(b);
    vec3 d2 = normalize(dir * cos(ph) - n * sin(ph));
    col = uHave > 0.5 ? textureCube(uOther, d2).rgb : stars(d2) * 0.8;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const GIANTS = new Set(['스티븐슨 2-18', 'UY 방패자리', '에타 카리나이', '베텔게우스', 'VY 큰개자리']);

/**
 * @param opts.onAction (종류, 자료) — 가까이 보기·블랙홀·멀티버스·비행 계획·오늘의 우주 등 우주 화면의 다른 기능을 열어 달라고 부탁
 * @param opts.onExit 우주 화면 전체 닫기(✕)
 * @param opts.onClose 우주선에서 내려 지도로(정보: 지도 위치)
 */
// 멀리서 본 블랙홀 그림(빌보드): 검은 그림자 + 빛 고리(광자 고리) + 비스듬한 원반(뒤쪽은 휘어 그림자 위로)
// hot = 원반이 밝게 빛나는 블랙홀(주황), 아니면 옅은 푸른 고리만 — 가까이 가면 진짜 광선 추적 모습으로 바뀜
function bhBillboardTexture(hot) {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), m = S / 2;
  const col = hot ? [255, 170, 80] : [150, 190, 255];
  const rgba = (k, a) => `rgba(${Math.round(col[0] * k)},${Math.round(col[1] * k)},${Math.round(col[2] * k)},${a})`;
  let gr = g.createRadialGradient(m, m, S * 0.1, m, m, S * 0.5); // 바깥 빛무리
  gr.addColorStop(0, rgba(1, hot ? 0.55 : 0.35)); gr.addColorStop(0.45, rgba(1, hot ? 0.22 : 0.14)); gr.addColorStop(1, rgba(1, 0));
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  const disk = (from, to) => { // 원반(납작한 타원 고리)
    g.save(); g.translate(m, m); g.scale(1, 0.24);
    for (let i = 0; i < 6; i++) { g.strokeStyle = rgba(1 + i * 0.05, (hot ? 0.5 : 0.25) * (1 - i / 7)); g.lineWidth = S * (0.07 - i * 0.009); g.beginPath(); g.arc(0, 0, S * (0.3 + i * 0.012), from, to); g.stroke(); }
    g.restore();
  };
  if (hot) disk(Math.PI, Math.PI * 2); // 원반 뒤쪽
  if (hot) { // 휘어 그림자 위로 보이는 원반 뒤쪽(아치)
    g.strokeStyle = rgba(1.05, 0.75); g.lineWidth = S * 0.035; g.beginPath(); g.ellipse(m, m, S * 0.2, S * 0.17, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  }
  g.fillStyle = '#000'; g.beginPath(); g.arc(m, m, S * 0.15, 0, Math.PI * 2); g.fill(); // 그림자
  g.strokeStyle = 'rgba(255,245,225,0.9)'; g.lineWidth = S * 0.012; g.beginPath(); g.arc(m, m, S * 0.158, 0, Math.PI * 2); g.stroke(); // 광자 고리
  if (hot) disk(0, Math.PI); // 원반 앞쪽(그림자 위로 지나감)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function openFlight(host, { world = null, start = null, onClose, onAction = null, onExit = null, getSats = null } = {}) {
  if (!document.getElementById('fl-style')) { const st = document.createElement('style'); st.id = 'fl-style'; st.textContent = CSS; document.head.appendChild(st); }
  const root = document.createElement('div');
  root.className = 'fl-root';
  root.innerHTML = `${CANOPY}<div class="fl-labs"></div><div class="fl-ret"></div><div class="fl-arrow" hidden></div>
    <div class="fl-info mu-frame"><h3>우주선 · 조종석</h3><div class="l l1"></div><div class="l l2"></div><div class="l l3"></div></div>
    <button class="fl-close mu-frame" aria-label="닫기">✕</button><button class="fl-wide" aria-label="화면 넓게 보기" title="정보·버튼 숨기고 넓게 보기">⤢</button><button class="fl-mbtn" aria-label="메뉴">≡</button><div class="fl-menu mu-frame" hidden></div>
    <div class="fl-toast mu-frame"></div>
    <div class="fl-dest mu-frame" hidden><input type="search" placeholder="목적지 (예: 화성, 시리우스, 안드로메다, 트라피스트)" autocomplete="off"><div class="list"></div></div>
    <div class="fl-bar">
      <label class="fl-thr">속도 <input type="range" min="0" max="1000" value="0" aria-label="속도"> <span class="thr-v"></span></label>
      <div class="fl-act"></div>
      <button class="b-dest">목적지</button><button class="b-auto">자동 비행</button><button class="b-stop">멈춤</button><button class="b-home">지구로</button><button class="b-view">3인칭</button><button class="b-boost">부스트</button><button class="b-map">지도</button>
    </div>`;
  host.appendChild(root);
  const $ = (q) => root.querySelector(q);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
  const PR = Math.min(2, window.devicePixelRatio || 1);
  renderer.setPixelRatio(PR);
  root.prepend(renderer.domElement);
  const cv = renderer.domElement;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 4000);
  scene.add(camera);
  let W = 1, H = 1;
  const resize = () => { W = root.clientWidth || 1; H = root.clientHeight || 1; renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(root); resize();
  // 블랙홀 빛 휘어짐 패스(필요할 때만 만듦)
  const lens = {
    rt: null, mat: null, scene: null, cam: null, scale: 1, low: null, blitScene: null, blitMat: null,
    ensureLow() {
      const w = Math.max(64, Math.round(W * PR * this.scale)), h = Math.max(64, Math.round(H * PR * this.scale));
      if (!this.blitMat) {
        this.blitMat = new THREE.ShaderMaterial({ uniforms: { tex: { value: null } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D tex; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tex, vUv); }', depthTest: false, depthWrite: false });
        this.blitScene = new THREE.Scene(); const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMat); m.frustumCulled = false; this.blitScene.add(m);
        disposers.push(() => { this.low?.dispose(); this.blitMat.dispose(); m.geometry.dispose(); });
      }
      if (!this.low || Math.abs(this.low.width - w) > 8 || Math.abs(this.low.height - h) > 8) { this.low?.dispose(); this.low = new THREE.WebGLRenderTarget(w, h); this.blitMat.uniforms.tex.value = this.low.texture; }
    },
    ensure() {
      const w = Math.round(W * PR), h = Math.round(H * PR);
      if (!this.mat) {
        this.mat = new THREE.ShaderMaterial({
          uniforms: { uScene: { value: null }, uCam: { value: new THREE.Vector3() }, uRot: { value: new THREE.Matrix3() }, uRotT: { value: new THREE.Matrix3() }, uTan: { value: 0.5 }, uAspect: { value: 1 }, uTime: { value: 0 }, uDisk: { value: 0 }, uHot: { value: 0 }, uJet: { value: 0 } },
          vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BHL_FRAG, depthTest: false, depthWrite: false,
        });
        this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); m.frustumCulled = false; this.scene.add(m);
        disposers.push(() => { this.rt?.dispose(); this.mat.dispose(); m.geometry.dispose(); });
      }
      if (!this.rt || this.rt.width !== w || this.rt.height !== h) { this.rt?.dispose(); this.rt = new THREE.WebGLRenderTarget(w, h); this.mat.uniforms.uScene.value = this.rt.texture; }
    },
  };
  const focalPx = () => (H / 2) / Math.tan((camera.fov * DEG) / 2);
  // 웜홀 빛 휘어짐 패스 + 건너편 우주(목 건너편 입구에서 본 하늘을 큐브맵으로) — 필요할 때만 만듦
  // 층(layer) 1 = 우주선 화면에만 보이는 것(도로·위성·우주선 모형·속도선) — 건너편 하늘엔 안 그림
  camera.layers.enable(1);
  const mainOnly = (o) => { o.traverse((x) => x.layers.set(1)); return o; };
  const whl = {
    mat: null, scene: null, cube: null, cubeCam: null, from: null, faces: [], done: 0, at: 0,
    ensure() {
      if (this.mat) return;
      const S = Math.min(512, renderer.capabilities.maxCubemapSize || 512) >= 512 && PR > 1.5 ? 384 : 256;
      this.cube = new THREE.WebGLCubeRenderTarget(S, { generateMipmaps: false, minFilter: THREE.LinearFilter }); this.cubeCam = new THREE.CubeCamera(0.05, 4000, this.cube); this.cubeCam.layers.set(0);
      this.mat = new THREE.ShaderMaterial({
        uniforms: { uScene: { value: null }, uOther: { value: this.cube.texture }, uCam: { value: new THREE.Vector3() }, uRot: { value: new THREE.Matrix3() }, uRotT: { value: new THREE.Matrix3() }, uTan: { value: 0.5 }, uAspect: { value: 1 }, uHave: { value: 0 }, uTime: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: WHL_FRAG, depthTest: false, depthWrite: false,
      });
      this.scene = new THREE.Scene();
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); m.frustumCulled = false; this.scene.add(m);
      disposers.push(() => { this.cube.dispose(); this.mat.dispose(); m.geometry.dispose(); });
    },
  };

  // ── 우주선 상태 (위치는 실수 64비트 미터, 화면 장면은 늘 우주선이 원점) ──
  const ship = { p: [0, 0, 0], q: new THREE.Quaternion(), v: 0, thr: 0, auto: false, target: null };
  const bodies = []; // { name, kind, p, r(m), sub, mesh?, sprite?, stop }
  // 시점: 1인칭(조종석) ↔ 3인칭(뒤에서 우주선을 보며) — yaw/pitch는 카메라를 우주선 둘레로 돌려본 각도
  const steer = { yaw: 0, pitch: 0, roll: 0 }; // 아직 반영 안 된 회전(라디안)
  const view = { third: false, dist: 8, yaw: 0, pitch: 0, lastOrbit: 0, turn: 0, bank: 0, camQ: new THREE.Quaternion(), boost: false };
  const disposers = [];

  // ── 태양과 행성 ──
  const loader = new THREE.TextureLoader();
  const sphereGeo = new THREE.SphereGeometry(1, 64, 48);
  const sunMesh = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0xfff1c4 }));
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture([255, 236, 190]), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(sunMesh, sunGlow);
  bodies.push({ name: '태양', kind: 'sun', p: [0, 0, 0], r: R_SUN, sub: 'G2V 별 · 태양계의 중심', mesh: sunMesh, glow: sunGlow, lum: 1, color: new THREE.Color(1, 0.95, 0.8) });
  const eclN = [0, -Math.sin(EPS), Math.cos(EPS)];
  const poleQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...eclN));
  const pp = planetPositions(new Date());
  for (const [name, [km, url]] of Object.entries(PLANETS)) {
    const tex = loader.load(url); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, uSun: { value: new THREE.Vector3() }, uGain: { value: name === '지구' ? 1.7 : 1 }, uAtm: { value: new THREE.Color(name === '지구' ? 0x4f8fff : name === '금성' ? 0xffe0a0 : name === '화성' ? 0x7a3a20 : 0x000000) } }, vertexShader: PL_VERT, fragmentShader: PL_FRAG });
    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.quaternion.copy(poleQ);
    scene.add(mesh);
    const p = ecl2eq(pp[name].pos).map((v) => v * AU);
    const b = { name, kind: 'planet', p, r: km * 1000, sub: `태양에서 ${trim(pp[name].r)} AU`, mesh, mat };
    if (name === '토성') {
      const rg = new THREE.RingGeometry(1.24, 2.27, 96);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xd8c79e, side: THREE.DoubleSide, transparent: true, opacity: 0.55, depthWrite: false });
      const ring = new THREE.Mesh(rg, ringMat);
      ring.rotation.x = Math.PI / 2; mesh.add(ring);
    }
    bodies.push(b);
  }
  const earth = bodies.find((b) => b.name === '지구');
  earth.spin = true; // 지구는 실제 자전축(천구 북극)과 지금 자전 각도로 — 위성이 실제 땅 위에 오게
  // 달: 지구 중심 황도 경도·위도·거리 (간단식, 오차 약 0.5° 이내) → 적도 좌표
  {
    const dd = (Date.now() - Date.UTC(2000, 0, 1, 12)) / 86400000;
    const L0 = (218.316 + 13.176396 * dd) * DEG, M = (134.963 + 13.064993 * dd) * DEG, F = (93.272 + 13.22935 * dd) * DEG;
    const lon = L0 + 6.289 * DEG * Math.sin(M), lat = 5.128 * DEG * Math.sin(F), dist = (385001 - 20905 * Math.cos(M)) * 1000;
    const g = ecl2eq([dist * Math.cos(lat) * Math.cos(lon), dist * Math.cos(lat) * Math.sin(lon), dist * Math.sin(lat)]);
    const p = [earth.p[0] + g[0], earth.p[1] + g[1], earth.p[2] + g[2]];
    // 위상: 태양-지구-달 각도
    const sunDir = norm(sub([0, 0, 0], earth.p)), md = norm(g);
    const cosE = sunDir[0] * md[0] + sunDir[1] * md[1] + sunDir[2] * md[2];
    const illum = Math.round((1 - cosE) / 2 * 100);
    const tex = loader.load(moonUrl); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, uSun: { value: new THREE.Vector3() }, uGain: { value: 1.15 }, uAtm: { value: new THREE.Color(0) } }, vertexShader: PL_VERT, fragmentShader: PL_FRAG });
    const mesh = new THREE.Mesh(sphereGeo, mat);
    // 늘 같은 면(앞면)이 지구를 보게
    const X = norm(sub(earth.p, p)), Z = norm(cross(X, eclN)), Y = cross(Z, X);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(...X), new THREE.Vector3(...Y), new THREE.Vector3(...Z)));
    scene.add(mesh);
    bodies.push({ name: '달', kind: 'planet', moon: true, p, r: 1737400, sub: `지구에서 ${bigKo(Math.round(dist / 1000))} km · 오늘 ${illum}% 밝음`, mesh, mat });
  }

  // ── 우주 도로: 이웃 행성끼리 태양 둘레로 휘어 이어지는 길 + 성간 도로망. 빛나는 띠(화면에서 일정한 굵기)에 흐르는 점선·길가 등·오가는 빛 점 ──
  const roads = [];
  let roadsOn = true, roadPref = true;
  try { roadsOn = localStorage.getItem('momentum.flight.roads') !== '0'; roadPref = localStorage.getItem('momentum.flight.roadpref') !== '0'; } catch { /* */ }
  const RN = 220;
  function roadCurve(A, B) { // 황도면 극좌표로 반지름·각도·높이를 부드럽게 이어 태양을 돌아가는 곡선
    const a = eq2ecl(A.p), b = eq2ecl(B.p), P = new Float64Array(RN * 3);
    const straight = A.moon || B.moon || A.star || B.star; // 지구–달·성간 도로는 살짝 휜 직선
    const rA = Math.hypot(a[0], a[1]), rB = Math.hypot(b[0], b[1]), tA = Math.atan2(a[1], a[0]);
    let dT = Math.atan2(b[1], b[0]) - tA; while (dT > Math.PI) dT -= 2 * Math.PI; while (dT < -Math.PI) dT += 2 * Math.PI;
    const pl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    for (let i = 0; i < RN; i++) {
      const t = i / (RN - 1), e = t * t * (3 - 2 * t);
      let q;
      if (straight) {
        const bend = Math.sin(Math.PI * t) * 0.08 * pl;
        q = [a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / pl * bend, a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / pl * bend, a[2] + (b[2] - a[2]) * t];
      } else { const r = rA + (rB - rA) * t, th = tA + dT * e; q = [r * Math.cos(th), r * Math.sin(th), a[2] + (b[2] - a[2]) * t]; } // 양 끝은 해에서 바깥(안)쪽으로 곧게, 도는 건 가운데에서 — 이어지는 도로끼리 나들목에서 방향이 맞음(되돌아가는 U턴이 없게)
      P.set(ecl2eq(q), i * 3);
    }
    // 행성·별 안을 지나지 않게 양 끝을 나들목(행성 반지름 4배·별은 도착 거리)에서 끊고 다시 고르게 나눔
    const dA = (i) => Math.hypot(P[i * 3] - A.p[0], P[i * 3 + 1] - A.p[1], P[i * 3 + 2] - A.p[2]), dB = (i) => Math.hypot(P[i * 3] - B.p[0], P[i * 3 + 1] - B.p[1], P[i * 3 + 2] - B.p[2]);
    let i0 = 0, i1 = RN - 1;
    const endA = A.trim ?? A.r * 4, endB = B.trim ?? B.r * 4;
    while (i0 < RN - 2 && dA(i0) < endA) i0++;
    while (i1 > i0 + 1 && dB(i1) < endB) i1--;
    if (i0 === 0 && i1 === RN - 1) return P;
    const Q = new Float64Array(RN * 3);
    for (let i = 0; i < RN; i++) {
      const f = i0 + (i1 - i0) * (i / (RN - 1)), k = Math.min(RN - 2, Math.floor(f)), w = f - k;
      for (let c = 0; c < 3; c++) Q[i * 3 + c] = P[k * 3 + c] + (P[(k + 1) * 3 + c] - P[k * 3 + c]) * w;
    }
    return Q;
  }
  // 띠(리본) 지오메트리: 점마다 왼쪽·오른쪽 두 꼭짓점, 굵기는 매 프레임 화면 픽셀 기준으로
  const ribbonIdx = []; for (let i = 0; i < RN - 1; i++) ribbonIdx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  function addRoadBetween(A, B, opt = {}) {
    const P = roadCurve(A, B), cum = new Float64Array(RN);
    for (let i = 1; i < RN; i++) cum[i] = cum[i - 1] + Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2], P[i * 3 + 2] - P[i * 3 - 1]);
    const geo = new THREE.BufferGeometry(), along = new Float32Array(RN * 2), side = new Float32Array(RN * 2);
    for (let i = 0; i < RN; i++) { along[2 * i] = along[2 * i + 1] = cum[i] / cum[RN - 1]; side[2 * i] = -1; side[2 * i + 1] = 1; }
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RN * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('along', new THREE.BufferAttribute(along, 1));
    geo.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geo.setIndex(ribbonIdx);
    const moon = A.moon || B.moon, star = !!opt.star;
    const mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.9 }, uDash: { value: moon ? 14 : star ? 40 : 60 }, uCol: { value: new THREE.Color(opt.ramp ? 0xffc04d : star ? 0x7fd4ff : 0x3dff8f) } }, vertexShader: ROAD_VERT, fragmentShader: ROAD_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 4; scene.add(mainOnly(mesh));
    // 오가는 빛 점: 초록·하늘(한쪽으로) · 주황(반대쪽으로)
    const M = moon ? 8 : 18, lg = makePoints(M * 2, 5); mainOnly(lg.pts);
    for (let i = 0; i < M * 2; i++) { lg.col.set(i < M ? (star ? [0.7, 0.9, 1] : [0.55, 1, 0.75]) : [1, 0.78, 0.4], i * 3); lg.size[i] = 6; }
    lg.geo.attributes.color.needsUpdate = true; lg.geo.attributes.aSize.needsUpdate = true;
    // 길가 등
    const lamps = makePoints(RN / 4, 4); mainOnly(lamps.pts);
    for (let i = 0; i < RN / 4; i++) { lamps.col.set(star ? [0.6, 0.85, 1] : [0.45, 1, 0.65], i * 3); lamps.size[i] = 3.4; lamps.alpha[i] = 0.75; }
    lamps.geo.attributes.color.needsUpdate = true; lamps.geo.attributes.aSize.needsUpdate = true; lamps.geo.attributes.aAlpha.needsUpdate = true;
    const r1 = len(A.p), r2 = len(B.p);
    const days = moon ? 3 : Math.PI * Math.sqrt(((r1 + r2) / 2) ** 3 / GM_SUN) / 86400; // 실제 '최소 연료 길(호만 전이)' 걸리는 시간
    const mid = P.slice(Math.floor(RN / 2) * 3, Math.floor(RN / 2) * 3 + 3);
    const lyLen = len(sub(B.p, A.p)) / LY;
    const label = star
      ? { name: opt.name, kind: 'road', p: Array.from(mid), r: 1, sub: `${trim(lyLen)}광년 · 빛으로 ${trim(lyLen)}년 · 보이저 1호 속도(초속 17km)로 약 ${bigKo(Math.round(lyLen * 17600))}년${opt.sub ? ' · ' + opt.sub : ''}` }
      : opt.ramp ? { name: `${A.name} → ${B.name.replace('태양계 출구 → ', '')} 출구 연결로`, kind: 'road', p: Array.from(mid), r: 1, sub: `태양계 도로에서 성간 도로로 갈아타는 길 · 길이 ${fmtDist(cum[RN - 1])}` }
      : { name: `${A.name}–${B.name} 도로`, kind: 'road', p: Array.from(mid), r: 1, sub: `길이 ${fmtDist(cum[RN - 1])} · 실제 우주선(호만 전이)으로 약 ${days < 400 ? Math.round(days) + '일' : trim(days / 365.25) + '년'}` };
    const road = { na: opt.na || A.name, nb: opt.nb || B.name, a: opt.ea || A, b: opt.eb || B, P, cum, len: cum[RN - 1], mesh, mat, lg, M, label, lamps, star, ramp: !!opt.ramp, c: new Float32Array(RN * 3) };
    label.road = road;
    bodies.push(label); roads.push(road);
    return road;
  }
  function addRoad(an, bn) {
    const A = bodies.find((x) => x.name === an), B = bodies.find((x) => x.name === bn);
    if (A && B) addRoadBetween(A, B);
  }
  for (let i = 0; i < ROAD_CHAIN.length - 1; i++) addRoad(ROAD_CHAIN[i], ROAD_CHAIN[i + 1]);
  addRoad('지구', '달');
  // 성간 도로망(2단계): 가까운 외계 행성계 16곳 — 태양계 출구(약 120 AU)에서 가까운 8곳으로, 그리고 행성계끼리 가장 가까운 이웃 2곳씩
  const koName = koStar;
  const planetsOf = (st) => (st.sub.match(/행성 (\d+)개/) || [])[1] || '?';
  const gates = new Map(); // 태양계 출구(약 120 AU) 마디
  const gateGeo = new THREE.TorusGeometry(1, 0.12, 10, 48), gateMat = new THREE.MeshBasicMaterial({ color: 0xffc04d, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  disposers.push(() => { gateGeo.dispose(); gateMat.dispose(); });
  function addStarRoads(n = 16) {
    const plan = starRoadPlan(bodies.filter((b) => b.kind === 'exo'), n), exos = plan.nodes; // 3D 은하와 같은 규칙
    const ep = (st) => ({ name: st.name, p: st.p, r: st.r, star: true, trim: stopDist(st) });
    exos.forEach((st, i) => {
      st.starNode = true;
      if (i < 8) {
        const J = { name: '태양계 출구', p: norm(st.p).map((x) => x * 120 * AU), r: 0, star: true, trim: 0 };
        const gid = `GATE:${st.name}`, ko = koName(st.name);
        const gate = { id: gid, name: `태양계 출구 → ${ko}`, kind: 'gate', p: J.p, r: 1, star: st, sub: `${trim(len(st.p) / LY)}광년 · 행성 ${planetsOf(st)}개 · 탭하면 이 출구로 나가요` };
        gates.set(gid, gate); bodies.push(gate);
        // 출구 문: 바깥을 향한 주황 고리(화면에서 일정 크기) — 이 고리를 지나면 태양계 밖
        const ring = new THREE.Mesh(gateGeo, gateMat); ring.frustumCulled = false; ring.renderOrder = 6;
        ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...norm(J.p))); scene.add(mainOnly(ring)); gate.ring = ring;
        addRoadBetween(J, ep(st), { star: true, name: `태양계–${ko} 성간 도로`, sub: `행성 ${planetsOf(st)}개`, na: gid, nb: st.name, ea: gate, eb: st });
        // 해왕성 → 출구: 태양계 도로에서 성간 도로로 갈아타는 주황 연결로(이 색을 따라가면 태양계를 나가요)
        const nep = bodies.find((b) => b.name === '해왕성');
        if (nep) addRoadBetween(nep, { name: gate.name, p: J.p, r: 0, trim: 0, star: true }, { ramp: true, na: '해왕성', nb: gid, ea: nep, eb: gate }); // 살짝 휜 직선으로 곧게 뻗어 나감
      }
    });
    for (const [A, B] of plan.links) addRoadBetween(ep(A), ep(B), { star: true, name: `${koName(A.name)}–${koName(B.name)} 성간 도로`, na: A.name, nb: B.name, ea: A, eb: B });
  }
  // 지금 타고 있는 길: 우주선이 실제로 따라가는 경로(나들목 곡선·다듬기 포함)를 그대로 그린 띠
  // 원래 도로 띠는 경로와 몇백~몇천 km 어긋날 수 있는데, 화면은 거리를 로그로 줄여서 가까운 어긋남이 크게 보였음(선이 옆으로 튐)
  // → 우주선 자리를 가운데 점으로, 앞뒤로 로그 간격(가까울수록 촘촘)으로 점을 찍어 우주선 바로 밑을 지나가게
  const AH = 110, AN = AH * 2 + 1;
  const actGeo = new THREE.BufferGeometry(), actAlong = new Float32Array(AN * 2), actSide = new Float32Array(AN * 2);
  for (let i = 0; i < AN; i++) { actSide[2 * i] = -1; actSide[2 * i + 1] = 1; }
  actGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AN * 6), 3).setUsage(THREE.DynamicDrawUsage));
  actGeo.setAttribute('along', new THREE.BufferAttribute(actAlong, 1).setUsage(THREE.DynamicDrawUsage));
  actGeo.setAttribute('side', new THREE.BufferAttribute(actSide, 1));
  { const idx = []; for (let i = 0; i < AN - 1; i++) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); actGeo.setIndex(idx); }
  const actMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.95 }, uDash: { value: 60 }, uCol: { value: new THREE.Color(0x3dff8f) } }, vertexShader: ROAD_VERT, fragmentShader: ROAD_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const actMesh = new THREE.Mesh(actGeo, actMat); actMesh.frustumCulled = false; actMesh.renderOrder = 5; actMesh.visible = false; scene.add(mainOnly(actMesh));
  const actC = new Float32Array(AN * 3);
  disposers.push(() => { actGeo.dispose(); actMat.dispose(); });
  function drawActiveRoad(now, fp, cx, cy, cz) {
    const R = ship.road;
    const on = roadsOn && R && R.rail && R.s != null;
    actMesh.visible = !!on; if (!on) return false;
    const tot = R.cum[R.n - 1], s0 = Math.min(R.s, tot);
    for (let j = -AH; j <= AH; j++) {
      const room = j > 0 ? tot - s0 : s0, a = Math.abs(j) / AH;
      const l = j === 0 ? 0 : room > 300 ? 300 * Math.pow(room / 300, a) : room * a;
      const sv = s0 + Math.sign(j) * l, p = pathAt(R, sv).p, i = j + AH;
      const dx = p[0] - ship.p[0], dy = p[1] - ship.p[1], dz = p[2] - ship.p[2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, k = comp(d) / d;
      actC[i * 3] = dx * k; actC[i * 3 + 1] = dy * k; actC[i * 3 + 2] = dz * k;
      actAlong[2 * i] = actAlong[2 * i + 1] = sv / tot;
    }
    const pos = actGeo.attributes.position.array, px = 5 / fp;
    for (let i = 0; i < AN; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(AN - 1, i + 1);
      const tx = actC[i1 * 3] - actC[i0 * 3], ty = actC[i1 * 3 + 1] - actC[i0 * 3 + 1], tz = actC[i1 * 3 + 2] - actC[i0 * 3 + 2];
      const vx = actC[i * 3] - cx, vy = actC[i * 3 + 1] - cy, vz = actC[i * 3 + 2] - cz, vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
      let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx; const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
      const hw = px * vl; sx = sx / sl * hw; sy = sy / sl * hw; sz = sz / sl * hw;
      pos[i * 6] = actC[i * 3] - sx; pos[i * 6 + 1] = actC[i * 3 + 1] - sy; pos[i * 6 + 2] = actC[i * 3 + 2] - sz;
      pos[i * 6 + 3] = actC[i * 3] + sx; pos[i * 6 + 4] = actC[i * 3 + 1] + sy; pos[i * 6 + 5] = actC[i * 3 + 2] + sz;
    }
    actGeo.attributes.position.needsUpdate = true; actGeo.attributes.along.needsUpdate = true;
    actMat.uniforms.uTime.value = now / 1000; actMat.uniforms.uDash.value = Math.max(60, tot / 2e10);
    actMat.uniforms.uCol.value.setHex(len(ship.p) > 300 * AU ? 0x7fd4ff : 0x3dff8f);
    return true;
  }
  // 매 프레임: 길 점들을 화면 거리로 압축 → 카메라를 향한 띠로 펼침(화면에서 늘 몇 픽셀 굵기)
  function drawRoads(now) {
    const dS = len(ship.p), fp = focalPx(), cx = camera.position.x, cy = camera.position.y, cz = camera.position.z;
    const riding = drawActiveRoad(now, fp, cx, cy, cz);
    for (const g of gates.values()) {
      const show = roadsOn && dS < 3 * LY; g.ring.visible = show; if (!show) continue;
      const v = sub(g.p, ship.p), d = Math.max(len(v), 1), k = comp(d) / d;
      g.ring.position.set(v[0] * k, v[1] * k, v[2] * k);
      const vl = Math.hypot(v[0] * k - cx, v[1] * k - cy, v[2] * k - cz);
      g.ring.scale.setScalar((11 + 3 * Math.sin(now / 400)) * vl / fp); // 화면에서 약 22px, 숨 쉬듯 커졌다 작아짐
    }
    for (const R of roads) {
      const lim = R.star ? 80 * LY : 400 * AU, show = roadsOn && dS < lim;
      R.mesh.visible = show; R.lg.pts.visible = show; R.lamps.pts.visible = show; R.shown = show;
      if (!show) continue;
      const c = R.c, P = R.P;
      for (let i = 0; i < RN; i++) {
        const dx = P[i * 3] - ship.p[0], dy = P[i * 3 + 1] - ship.p[1], dz = P[i * 3 + 2] - ship.p[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, k = comp(d) / d;
        c[i * 3] = dx * k; c[i * 3 + 1] = dy * k; c[i * 3 + 2] = dz * k;
      }
      // 태양계 안에서는 성간 도로를 옅고 가늘게(행성 도로가 잘 보이게) — 타고 있는 도로는 굵게
      const onIt = ship.road && ship.road.roads?.has(R), dim = R.star && dS < 300 * AU && !onIt ? 0.3 : 1;
      if (onIt && riding) R.mesh.visible = false; // 타는 길은 위의 '실제 경로 띠'로 그림
      const pos = R.mesh.geometry.attributes.position.array, px = (onIt ? 5 : 3.2 * (dim < 1 ? 0.6 : 1)) / fp;
      for (let i = 0; i < RN; i++) {
        const i0 = Math.max(0, i - 1), i1 = Math.min(RN - 1, i + 1);
        const tx = c[i1 * 3] - c[i0 * 3], ty = c[i1 * 3 + 1] - c[i0 * 3 + 1], tz = c[i1 * 3 + 2] - c[i0 * 3 + 2];
        const vx = c[i * 3] - cx, vy = c[i * 3 + 1] - cy, vz = c[i * 3 + 2] - cz, vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
        let sx = ty * vz - tz * vy, sy = tz * vx - tx * vz, sz = tx * vy - ty * vx; const sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
        const hw = px * vl; sx = sx / sl * hw; sy = sy / sl * hw; sz = sz / sl * hw;
        pos[i * 6] = c[i * 3] - sx; pos[i * 6 + 1] = c[i * 3 + 1] - sy; pos[i * 6 + 2] = c[i * 3 + 2] - sz;
        pos[i * 6 + 3] = c[i * 3] + sx; pos[i * 6 + 4] = c[i * 3 + 1] + sy; pos[i * 6 + 5] = c[i * 3 + 2] + sz;
      }
      R.mesh.geometry.attributes.position.needsUpdate = true;
      for (let i = 0; i < RN / 4; i++) R.lamps.pos.set(c.subarray(i * 12, i * 12 + 3), i * 3);
      R.lamps.geo.attributes.position.needsUpdate = true;
      R.mat.uniforms.uTime.value = now / 1000;
      R.mat.uniforms.uOpacity.value = Math.min(0.95, 0.95 * (lim - dS) / (lim / 4)) * dim;
      const g = R.lg, cyc = R.star ? 30 : 22;
      for (let j = 0; j < R.M * 2; j++) {
        let u = (j % R.M) / R.M + (now / 1000) / cyc; u -= Math.floor(u);
        if (j >= R.M) u = 1 - u;
        const f = u * (RN - 1), i0 = Math.floor(f), i1 = Math.min(RN - 1, i0 + 1), w = f - i0;
        const x = P[i0 * 3] + (P[i1 * 3] - P[i0 * 3]) * w - ship.p[0], y = P[i0 * 3 + 1] + (P[i1 * 3 + 1] - P[i0 * 3 + 1]) * w - ship.p[1], z = P[i0 * 3 + 2] + (P[i1 * 3 + 2] - P[i0 * 3 + 2]) * w - ship.p[2];
        const d = Math.sqrt(x * x + y * y + z * z) || 1, k = comp(d) / d;
        g.pos[j * 3] = x * k; g.pos[j * 3 + 1] = y * k; g.pos[j * 3 + 2] = z * k; g.alpha[j] = 0.95;
      }
      g.geo.attributes.position.needsUpdate = true; g.geo.attributes.aAlpha.needsUpdate = true;
    }
  }
  // 도로 그래프에서 가장 짧은 길(다익스트라) → 길 점들을 이어 붙인 경로
  const pathMemo = new Map();
  function graphPath(from, to) {
    if (from === to) return null;
    const key = from + '>' + to;
    if (!pathMemo.has(key)) pathMemo.set(key, graphPathRaw(from, to));
    const c = pathMemo.get(key);
    return c && { ...c, i: 0, said: new Set(), s: undefined, rail: false }; // 탈 때마다 새 진행 상태(점 배열은 같이 씀)
  }
  function graphPathRaw(from, to) {
    const dist = new Map([[from, 0]]), prev = new Map(), todo = new Set([from]);
    while (todo.size) {
      let u = null, ud = Infinity; for (const n of todo) { const d = dist.get(n); if (d < ud) { ud = d; u = n; } }
      todo.delete(u);
      if (u === to) break;
      for (const R of roads) {
        const v = R.na === u ? R.nb : R.nb === u ? R.na : null;
        if (v == null) continue;
        const nd = ud + R.len;
        if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, [u, R]); todo.add(v); }
      }
    }
    if (!prev.has(to)) return null;
    const seq = []; let cur = to;
    while (cur !== from) { const [u, R] = prev.get(cur); seq.unshift([u, cur, R]); cur = u; }
    const pts = [], bounds = [], used = new Set();
    const nodePos = (id) => (id === 'SUN' ? [0, 0, 0] : gates.get(id)?.p || bodies.find((b) => b.name === id)?.p);
    seq.forEach(([u, v, R], si) => {
      const fwdDir = R.na === u;
      // 앞 구간 → 이 구간 사이(지나쳐 가는 나들목): 나들목 가까이는 잘라 내고 두 도로 방향을 잇는 완만한 곡선(에르미트)으로
      // 행성은 바로 옆(반지름 6배 이상 떨어져)으로 스쳐 지나감 — 예전엔 행성 둘레를 도는 작은 호라 기수가 휙휙 돌았음
      let skip = 0;
      if (si > 0 && pts.length > 6) {
        const C = nodePos(u), nb = bodies.find((b) => b.name === u), nodeR = nb && nb.kind !== 'gate' ? nb.r : 0;
        if (C) {
          const q = (k) => { const j = fwdDir ? k : RN - 1 - k; return [R.P[j * 3], R.P[j * 3 + 1], R.P[j * 3 + 2]]; };
          const Dcut = Math.max(nodeR * 40, Math.min(seq[si - 1][2].len, R.len) * 0.06);
          while (pts.length > 9 && len(sub(pts.slice(-3), C)) < Dcut) pts.length -= 3;
          while (skip < RN - 3 && len(sub(q(skip), C)) < Dcut) skip++;
          const E = pts.slice(-3), din = norm(sub(E, pts.slice(-6, -3))), S = q(skip), dout = norm(sub(q(skip + 1), S));
          const L = len(sub(S, E)), m = 28, cur = [];
          for (let k = 1; k < m; k++) {
            const t = k / m, t2 = t * t, t3 = t2 * t, h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
            cur.push([0, 1, 2].map((c) => h00 * E[c] + h10 * din[c] * L + h01 * S[c] + h11 * dout[c] * L));
          }
          // 행성에 너무 가까우면 옆으로 살짝 비켜 감(가운데가 가장 많이)
          const clear = nodeR * 6;
          if (clear > 0) {
            let md = Infinity, mp = null; for (const p of cur) { const d = len(sub(p, C)); if (d < md) { md = d; mp = p; } }
            if (md < clear) {
              const ch = norm(sub(S, E)); let off = sub(mp, C); const dp = off[0] * ch[0] + off[1] * ch[1] + off[2] * ch[2];
              off = [off[0] - ch[0] * dp, off[1] - ch[1] * dp, off[2] - ch[2] * dp];
              const side = len(off) > nodeR * 0.01 ? norm(off) : norm(cross(ch, Math.abs(ch[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
              cur.forEach((p, k) => { const w = Math.sin(Math.PI * ((k + 1) / m)) * (clear - md + nodeR); p[0] += side[0] * w; p[1] += side[1] * w; p[2] += side[2] * w; });
            }
          }
          for (const p of cur) pts.push(p[0], p[1], p[2]);
        }
      }
      for (let k = skip; k < RN; k++) { const q = fwdDir ? k : RN - 1 - k; pts.push(R.P[q * 3], R.P[q * 3 + 1], R.P[q * 3 + 2]); }
      bounds.push({ idx: pts.length / 3 - 1, name: v === 'SUN' ? '태양계 출구' : gates.has(v) ? '태양계 출구' : koName(v) });
      used.add(R);
    });
    // 남은 꺾임은 이웃 점 평균으로 살짝 다듬기(양 끝은 그대로)
    for (let pass = 0; pass < 2; pass++) {
      const src = pts.slice();
      for (let k = 2; k < pts.length / 3 - 2; k++) for (let c = 0; c < 3; c++) pts[k * 3 + c] = (src[(k - 2) * 3 + c] + src[(k - 1) * 3 + c] * 2 + src[k * 3 + c] * 2 + src[(k + 1) * 3 + c] * 2 + src[(k + 2) * 3 + c]) / 8;
    }
    const n = pts.length / 3, P = new Float64Array(pts), cum = new Float64Array(n);
    for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + Math.hypot(P[k * 3] - P[k * 3 - 3], P[k * 3 + 1] - P[k * 3 - 2], P[k * 3 + 2] - P[k * 3 - 1]);
    return { P, cum, n, i: 0, bounds, said: new Set(), hops: seq.length, roads: used };
  }
  // 경로 위 거리 s의 위치와 진행 방향
  function pathAt(R, sv) {
    const c = R.cum; let lo = 0, hi = R.n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= sv) lo = m; else hi = m; }
    const w = Math.max(0, Math.min(1, (sv - c[lo]) / ((c[hi] - c[lo]) || 1))), P = R.P;
    const p = [P[lo * 3] + (P[hi * 3] - P[lo * 3]) * w, P[lo * 3 + 1] + (P[hi * 3 + 1] - P[lo * 3 + 1]) * w, P[lo * 3 + 2] + (P[hi * 3 + 2] - P[lo * 3 + 2]) * w];
    // 방향은 양 끝 꼭짓점의 접선(앞뒤 점을 잇는 방향)을 섞어서 — 점을 지날 때마다 기수가 툭 꺾이지 않게
    const vt = (k) => { const a = Math.max(0, k - 1), b = Math.min(R.n - 1, k + 1); return norm([P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]]); };
    const ta = vt(lo), tb = vt(hi);
    return { p, t: norm([ta[0] + (tb[0] - ta[0]) * w, ta[1] + (tb[1] - ta[1]) * w, ta[2] + (tb[2] - ta[2]) * w]) };
  }
  // 태양계 도로: 달은 지구에 붙은 마디
  const roadPath = (fromName, toName) => graphPath(fromName, toName);
  function nearestPlanetName() {
    let best = '지구', bd = Infinity;
    for (const b of bodies) if (b.kind === 'planet') { const d = len(sub(b.p, ship.p)); if (d < bd) { bd = d; best = b.name; } }
    return best;
  }

  // ── 점 묶음(별·은하 점 구름): 실제 위치(Float64) → 매 프레임 화면 위치로 ──
  function makePoints(n, renderOrder = 0) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), alpha = new Float32Array(n);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({ uniforms: { uPR: { value: PR } }, vertexShader: PT_VERT, fragmentShader: PT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false; pts.renderOrder = renderOrder;
    scene.add(pts);
    return { geo, pts, pos, col, size, alpha, P: new Float64Array(n * 3), n };
  }

  const clouds = []; // { pts, unit(m: 점 하나가 대표하는 크기), near(m: 이보다 가까우면 흐려짐), off(숨김) }
  function addCloud(list, unit, near, bright = 1) {
    const g = makePoints(list.length, 1);
    list.forEach(([p, c], i) => { g.P.set(p, i * 3); g.col.set(c, i * 3); });
    g.geo.attributes.color.needsUpdate = true;
    const c = { g, unit, near, bright, off: false };
    clouds.push(c);
    return c;
  }
  // ── 우리은하·국부은하군: 3D 은하 보기와 같은 모형(실제 연구 기반 나선팔 4개·막대·팽대부·먼지띠·중심 분자대) ──
  const gpuSets = []; // { mat, frame: 'three' | 'eq' }
  // three 좌표(은하 중심 원점) → 적도 방향 회전 = Tᵀ · (x, -z, y)
  const T3 = GAL.T, M3E = new THREE.Matrix3().set(
    T3[0][0], T3[2][0], -T3[1][0],
    T3[0][1], T3[2][1], -T3[1][1],
    T3[0][2], T3[2][2], -T3[1][2]);
  const IDM = new THREE.Matrix3();
  const glowTex = glowTexture([255, 255, 255]);
  disposers.push(() => glowTex.dispose());
  // 멀리서 점 수만~십만 개가 몇 픽셀 안에 겹쳐 그려지면(덧칠) 폰 그래픽이 크게 느려짐 — 화면에서 작아지면 점 대신 빛무리 하나로
  // 기준 반지름 = 점이 픽셀 하나에 25개쯤 겹치는 크기(점이 많을수록 더 크게 보일 때까지만 점으로)
  function lodOf({ c, R, rgb = [235, 225, 255], a = 0.8 }, n) {
    const m = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const sp = new THREE.Sprite(m); sp.visible = false; sp.renderOrder = 2; scene.add(sp);
    return { c, R, minPx: Math.max(14, Math.sqrt(n / (Math.PI * 25))), sp, a };
  }
  function gpuPoints(buf, frame, { additive = true, opacity = 1, minPx = 0.6, maxPx = 16, fade = [0, 0] } = {}, order = 1, lod = null) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.p, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.c, 3));
    geo.setAttribute('size', new THREE.Float32BufferAttribute(buf.s, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uShip: { value: new THREE.Vector3() }, uM: { value: frame === 'three' ? M3E : IDM }, uPR: { value: PR }, uFocal: { value: 600 }, uMin: { value: minPx }, uMax: { value: maxPx }, uFade: { value: new THREE.Vector2(...fade) }, uOpacity: { value: opacity } },
      vertexShader: GAL_VERT, fragmentShader: GAL_FRAG, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = order; scene.add(pts);
    gpuSets.push({ mat, frame, pts, lod: lod && lodOf(lod, buf.s.length) });
    return pts;
  }
  {
    const small = Math.min(innerWidth, innerHeight) < 700 && (navigator.maxTouchPoints || 0) > 0;
    const G = galaxyModels(small ? 0.55 : 1);
    // 가까이선 덩어리가 아니라 별처럼 작게(최대 7px), 멀리선 최소 0.9px로 원반이 보이게
    const M31C = eq(10.685, 41.269, 2.537e6 * LY), M33C = eq(23.462, 30.66, 2.73e6 * LY), LMCC = eq(80.89, -69.76, 1.6e5 * LY), SMCC = eq(13.19, -72.83, 2.0e5 * LY);
    gpuPoints(G.mw.stars, 'three', { opacity: 0.75, minPx: 0.9, maxPx: 7, fade: [250, 1800] }, 1, { c: GC, R: 5e4 * LY, rgb: [255, 235, 205] });
    gpuPoints(G.mw.dust, 'three', { additive: false, opacity: 0.5, minPx: 1.2, maxPx: 26, fade: [250, 1800] }, 2, { c: GC, R: 5e4 * LY, a: 0 }); // 먼지띠는 별 위에 덮어 어둡게
    gpuPoints(G.m31.stars, 'three', { opacity: 0.8, maxPx: 8 }, 1, { c: M31C, R: 1.1e5 * LY });
    gpuPoints(G.m31.dust, 'three', { additive: false, opacity: 0.45, maxPx: 40 }, 2, { c: M31C, R: 1.1e5 * LY, a: 0 });
    gpuPoints(G.m33.stars, 'three', { opacity: 0.85 }, 1, { c: M33C, R: 3e4 * LY }); gpuPoints(G.lmc.stars, 'three', { opacity: 0.9 }, 1, { c: LMCC, R: 1.4e4 * LY }); gpuPoints(G.smc.stars, 'three', { opacity: 0.85 }, 1, { c: SMCC, R: 7e3 * LY });
  }
  // 맨눈 밖의 실제 별 약 11만 개(AT-HYG·Gaia) — 다가가면 하나하나 밝아짐
  loadDeepStars().then((d) => {
    if (dead) return;
    const N = d.N, pos = new Float32Array(N * 3), col = new Float32Array(N * 3), am = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const e = eq(d.ra[i], d.dec[i], d.ly[i]); pos.set(e, i * 3);
      const c = bvColor(d.bv[i] / 50); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      am[i] = d.mag[i] / 10 - 5 * Math.log10(Math.max(d.ly[i], 1) / 32.616); // 절대등급
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('absMag', new THREE.BufferAttribute(am, 1));
    const mat = new THREE.ShaderMaterial({ uniforms: { uShip: { value: new THREE.Vector3() }, uM: { value: IDM }, uPR: { value: PR } }, vertexShader: STAR_VERT, fragmentShader: PT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; pts.renderOrder = 3; scene.add(pts);
    gpuSets.push({ mat, frame: 'eq', pts, lod: lodOf({ c: [0, 0, 0], R: 3000 * LY, a: 0 }, N) });
  }).catch(() => { /* 없어도 됨 */ });
  // ── 멀티버스 공간(가설): 관측 가능한 우주(우주배경복사 껍질, 지금 거리 약 457억 광년) 바깥에 떠 있는 거품 우주들 ──
  // 3D 은하 '우주 전체'와 같은 배치(시드 고정). 크기·위치는 상상이에요 — 관측된 적 없어요.
  const RC = R_CMB * LY;
  const shellMat = new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 }, uT: { value: 0 } }, vertexShader: BUBBLE_VERT,
    fragmentShader: `uniform float uA, uT; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); float rim = pow(f, 2.0);
        gl_FragColor = vec4(mix(vec3(0.15, 0.3, 0.9), vec3(1.0, 0.5, 0.18), rim), (0.05 + rim * 0.7) * uA); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48), shellMat); shell.frustumCulled = false; shell.renderOrder = 1; scene.add(shell);
  const bubbleMat = new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 }, uT: { value: 0 } }, vertexShader: BUBBLE_VERT, fragmentShader: BUBBLE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const bubbleGeo = new THREE.SphereGeometry(1, 64, 32);
  disposers.push(() => { bubbleGeo.dispose(); bubbleMat.dispose(); });
  const bubbles = bubbleLayout(R_CMB).map((bl) => {
    const v = new THREE.Vector3(...bl.dir).applyMatrix3(M3E).normalize(); // 3D 은하 좌표 방향 → 적도
    const mesh = new THREE.Mesh(bubbleGeo, bubbleMat); mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh);
    const b = { name: `거품 우주 ${bl.id}`, kind: 'bubble', seed: bl.seed, p: [v.x * bl.d * LY, v.y * bl.d * LY, v.z * bl.d * LY], r: bl.r * LY, mesh, sub: '가설(영원한 급팽창) · 관측된 적 없음 · 물리 상수가 다를 수 있어요' };
    bodies.push(b); return b;
  });
  // 실제 은하 약 4만 개(2MRS, 약 15억 광년 안) — 은하단·필라멘트가 실제 모양대로
  fetch(galUrl).then((r) => r.arrayBuffer()).then((buf) => {
    if (dead) return;
    const N = new DataView(buf).getUint32(0, true);
    let o = 4;
    const ra = new Uint16Array(buf, o, N); o += 2 * N; const dec = new Int16Array(buf, o, N); o += 2 * N;
    const ds = new Uint16Array(buf, o, N); o += 2 * N; const lum = new Uint8Array(buf, o, N);
    const b = { p: new Float32Array(N * 3), c: new Float32Array(N * 3), s: new Float32Array(N) };
    for (let i = 0; i < N; i++) {
      b.p.set(eq((ra[i] / 65535) * 360, (dec[i] / 32767) * 90, (ds[i] / 30) * 1e6), i * 3);
      const k = 0.55 + Math.min(0.45, lum[i] / 400), warm = lum[i] > 170;
      b.c.set([k, k * (warm ? 0.92 : 0.97), k * (warm ? 0.8 : 1)], i * 3);
      b.s[i] = 60000 * (0.7 + lum[i] / 255); // 은하 하나 지름 대략(광년)
    }
    gpuPoints(b, 'eq', { opacity: 1, minPx: 1.2, maxPx: 12 }, 1, { c: [0, 0, 0], R: 1.5e9 * LY, rgb: [200, 210, 255], a: 0.5 });
  }).catch(() => { /* 없어도 됨 */ });
  const LG = [
    { name: '안드로메다 은하', ra: 10.685, dec: 41.269, ly: 2.537e6, r: 110000, n: 9000, tilt: [0.5, 0.2], sub: '이웃 큰 나선은하 · 약 45억 년 뒤 우리은하와 합쳐져요' },
    { name: '삼각형자리 은하', ra: 23.462, dec: 30.66, ly: 2.73e6, r: 30000, n: 3000, tilt: [-0.3, 0.6], sub: '국부은하군 세 번째로 큰 나선은하' },
    { name: '대마젤란 은하', ra: 80.894, dec: -69.756, ly: 163000, r: 7000, n: 2500, tilt: [0.9, -0.2], sub: '우리은하의 위성은하 · 남반구 맨눈으로 보여요', arms: 1 },
    { name: '소마젤란 은하', ra: 13.187, dec: -72.829, ly: 200000, r: 3500, n: 1500, tilt: [-0.6, 0.4], sub: '우리은하의 위성은하', arms: 1 },
  ];
  for (const g of LG) {
    const c = eq(g.ra, g.dec, g.ly * LY);
    const nrm = norm([Math.cos(g.tilt[0]) * Math.cos(g.tilt[1]), Math.sin(g.tilt[0]) * Math.cos(g.tilt[1]), Math.sin(g.tilt[1])]);
    bodies.push({ name: g.name, kind: 'galaxy', big: true, p: c, r: g.r * LY, sub: `${bigKo(g.ly)}광년 · ${g.sub}` });
  }
  bodies.push({ name: '우리은하 중심', kind: 'galaxy', p: GC, r: 1500 * LY, sub: '궁수자리 A* 블랙홀(태양 질량 430만 배) · 태양에서 2.67만 광년' });
  bodies.push({ name: '우리은하 (밖에서 보기)', kind: 'galaxy', p: [GC[0] + NGP[0] * 90000 * LY, GC[1] + NGP[1] * 90000 * LY, GC[2] + NGP[2] * 90000 * LY], r: 1, stopAt: 3000 * LY, view: GC, sub: '은하 북극 쪽 9만 광년 위에서 내려다보기' });
  // 먼 우주의 희미한 은하들(장식) — 어디로 날아가도 배경이 비지 않게
  {
    let s = 99; const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const list = [];
    for (let i = 0; i < 9000; i++) {
      const d = 1500 * MLY + Math.pow(rnd(), 0.5) * 30000 * MLY, th = rnd() * Math.PI * 2, z = 2 * rnd() - 1; // 실측(2MRS) 바깥만 장식
      const k = Math.sqrt(1 - z * z);
      // 실처럼 이어진 거대 구조 느낌: 몇몇 방향에 몰리게
      list.push([[d * k * Math.cos(th), d * k * Math.sin(th), d * z], [0.85 + rnd() * 0.15, 0.82 + rnd() * 0.1, 0.9 + rnd() * 0.1]]);
    }
    addCloud(list, 0.08 * MLY, 0.6 * MLY, 2.5);
  }
  // 왜소은하·은하단·거대 구조 (ux-world 자료)
  for (const d of world?.lgDwarfs || []) if (d.ra != null) bodies.push({ name: d.name, kind: 'galaxy', p: eq(d.ra, d.dec, d.ly * LY), r: 2000 * LY, sub: `${bigKo(d.ly)}광년 · ${d.desc}` });
  for (const d of world?.deepSpace || []) if (d.ra != null && d.kind !== 'void') bodies.push({ name: d.name, kind: 'deep', bh: d.kind === 'bh', p: eq(d.ra, d.dec, d.mly * MLY), r: (DEEP_R[d.kind] || 1) * MLY, sub: `${DEEP_KO[d.kind] || '천체'} · ${bigKo(d.mly * 1e6)}광년 · ${d.desc.replace(/ · 탭하면.*$/, '')}` });

  // 블랙홀(실제 위치·질량) — 가까이 가면 빛이 휘는 모습을 광선 추적으로
  for (const [key, [ra, dec, ly]] of Object.entries(BH_POS)) {
    const T = BH_TARGETS[key]; if (!T) continue;
    const rs = T.mass * RS_SUN;
    let sd = 0; for (const ch of key) sd = (sd * 31 + ch.charCodeAt(0)) >>> 0;
    const rnd = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296);
    const axis = key === 'sgra' ? NGP : norm([rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]); // 원반 축(우리은하 중심은 은하 북극 쪽)
    const b = { name: T.name, kind: 'bh', bh: true, bhKey: key, p: eq(ra, dec, ly * LY), r: rs, axis, look: BH_LOOK[key] || [0, 0, 0], sub: `${T.sub} · 사건의 지평선 반지름 ${fmtDist(rs)}` };
    bodies.push(b);
  }
  // 같은 블랙홀이 성운·은하단 목록에도 있으면 하나로(이름표·목적지 중복 방지)
  function dedupeBH() {
    const bhs = bodies.filter((b) => b.kind === 'bh');
    for (let i = bodies.length - 1; i >= 0; i--) {
      const o = bodies[i];
      if (o.kind === 'bh' || !o.bh) continue;
      if (bhs.some((h) => len(sub(o.p, h.p)) < len(h.p) * 0.05)) { if (o.sprite) scene.remove(o.sprite); bodies.splice(i, 1); }
    }
  }
  // 탐사선(보이저·뉴호라이즌스 등) — 지금 방향(적경·적위)과 거리
  for (const [name, ra, dec, base, rate, desc] of PROBES) {
    const au = probeDistanceAU(base, rate);
    bodies.push({ name, kind: 'probe', p: eq(ra, dec, au * AU), r: 5, sub: `태양에서 ${trim(au)} AU · ${desc}` });
  }
  // 성운·성단·은하 등 반짝이는 덩어리(스프라이트)
  dedupeBH();
  function addSprite(b, rgb, a = 0.9) {
    const m = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255), transparent: true, opacity: a, depthWrite: false, blending: THREE.AdditiveBlending });
    b.sprite = new THREE.Sprite(m); b.sprite.renderOrder = 2; b.spriteA = a; scene.add(b.sprite);
  }
  for (const b of bodies) {
    if (b.kind === 'deep') addSprite(b, b.name.includes('블랙홀') ? [255, 170, 90] : [200, 210, 255], 0.5);
    if (b.kind === 'galaxy' && !LG.some((g) => g.name === b.name) && b.stopAt == null) addSprite(b, [230, 220, 255], 0.55);
  }

  // 블랙홀 빌보드: 멀리서도 '블랙홀이 저기 있다'가 보이게(그림자·고리·원반) — 가까이(지평선의 2000배 안) 가면 광선 추적으로 바뀜
  const bhTex = [bhBillboardTexture(false), bhBillboardTexture(true)];
  disposers.push(() => bhTex.forEach((t) => t.dispose()));
  const bhList = bodies.filter((b) => b.kind === 'bh');
  for (const b of bhList) {
    b.bb = new THREE.Sprite(new THREE.SpriteMaterial({ map: bhTex[b.look[0] > 0 ? 1 : 0], transparent: true, depthWrite: false, depthTest: false }));
    b.bb.renderOrder = 6; b.bb.visible = false; scene.add(mainOnly(b.bb));
  }

  // ── 웜홀 연결망(가설): 입구 둘이 한 쌍 — 들어가면 짝 입구로 나와요 ──
  // 토성 ↔ 트라피스트-1 ↔ 우리은하 중심, 토성 ↔ 안드로메다 ↔ 거품 우주. 목 반지름은 상상으로 정한 5만 km
  const whs = [];
  function addWormholes() {
    if (whs.length) return;
    const by = (n) => bodies.find((b) => b.name === n);
    const sat = by('토성'), trap = by('TRAPPIST-1'), sgr = bodies.find((b) => b.bhKey === 'sgra'), m31 = by('안드로메다 은하');
    const bl = nearestBubble(bubbles.map((b) => ({ d: len(b.p), b }))), bub = bl && bl.b;
    const S = wormholeSpots({ // 3D 은하와 같은 계산(space-links.js)
      sat: sat && { p: sat.p },
      trap: trap && { p: trap.p, off: Math.max(stopDist(trap) * 6, WH_OFF.trap) },
      sgr: sgr && { p: sgr.p, off: sgr.r * WH_OFF.sgrRs },
      m31: m31 && { p: m31.p, off: m31.r * WH_OFF.m31 },
      bub: bub && { p: bub.p, r: bub.r, id: bub.name.slice(-8) },
    });
    const sub2 = (A, B, r) => `${A.at} · 목 반지름 ${fmtDist(r)} · 통과하면 ${B.at}로 · 가설(아인슈타인 방정식의 해 · 음의 에너지가 있어야 열려 있어요)`;
    for (const [ka, kb] of WH_LINKS) {
      const A = S[ka], B = S[kb]; if (!A || !B) continue;
      const r = whRadius(A, B);
      const a = { name: whName(A, B), kind: 'wh', wh: true, p: A.p, r, at: A.at, sub: sub2(A, B, r) };
      const b = { name: whName(B, A), kind: 'wh', wh: true, p: B.p, r, at: B.at, sub: sub2(B, A, r) };
      a.to = b; b.to = a; bodies.push(a, b); whs.push(a, b);
      addSprite(a, [190, 150, 255], 0.7); addSprite(b, [190, 150, 255], 0.7);
    }
  }
  let whCool = 0;
  // 웜홀 통과: 들어간 방향 그대로 짝 입구 반대편으로 나옴
  function passWormhole(M, now) {
    const T = M.to, d = ship.vd || fwd();
    ship.p = [T.p[0] + d[0] * T.r * 1.4, T.p[1] + d[1] * T.r * 1.4, T.p[2] + d[2] * T.r * 1.4];
    ship.through = null; ship.road = null; route = null; ship.escape = null; ship.lookGoal = null;
    if (ship.auto) { ship.auto = false; $('.b-auto').classList.remove('on'); }
    ship.target = null; ship.thr = 0; thrIn.value = '0'; ship.v = Math.min(ship.v, T.r * 0.8);
    whCool = now + 1500; whl.from = null;
    const fl = document.createElement('div'); fl.className = 'fl-flash'; root.appendChild(fl); setTimeout(() => fl.remove(), 900);
    toast(`웜홀 통과 → ${T.at} · 뒤돌아보면 건너온 쪽이 보여요`);
    updateActs();
  }
  // ── 별·외계 행성계 (목록을 받은 뒤) ──
  let stars = null; // { g, M(절대등급), R(m), names, idx }
  const toast = (msg) => { const t = $('.fl-toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600); };
  Promise.all([fetch(skyUrl).then((r) => r.json()), fetch(exoUrl).then((r) => r.json())]).then(([sky, exo]) => {
    if (dead) return;
    const rows = sky.stars.filter((r) => r[4] > 0);
    const n = rows.length + exo.length;
    const g = makePoints(n, 3);
    const M = new Float32Array(n), R = new Float32Array(n), names = new Array(n);
    rows.forEach((r, i) => {
      g.P.set(eq(r[2], r[3], r[4] * LY), i * 3);
      const c = bvColor(r[7] ?? 0.6); g.col.set([c.r, c.g, c.b], i * 3);
      M[i] = r[6] ?? 4.8;
      const t = 4600 * (1 / (0.92 * (r[7] ?? 0.6) + 1.7) + 1 / (0.92 * (r[7] ?? 0.6) + 0.62));
      R[i] = R_SUN * Math.sqrt(Math.pow(10, (4.83 - M[i]) / 2.5)) * Math.pow(5778 / t, 2); // 광도·온도로 어림한 반지름
      names[i] = r[0] || r[1] || '';
      if (r[0]) bodies.push({ name: r[0].replace(/ \(.*\)$/, ''), kind: 'star', p: g.P.slice(i * 3, i * 3 + 3), r: R[i], sub: `${r[8] || ''} 별 · ${trim(r[4])}광년${sky.con?.[r[9]] ? ' · ' + sky.con[r[9]] : ''}`, si: i });
    });
    exo.forEach((r, j) => {
      const i = rows.length + j;
      g.P.set(eq(r[1], r[2], r[3] * LY), i * 3);
      const c = tempColor(r[4] || 5600); g.col.set([c.r, c.g, c.b], i * 3);
      M[i] = 4.83 - 10 * Math.log10((r[4] || 5600) / 5778) * 0.9; // 온도로 어림(주계열성)
      R[i] = R_SUN * Math.max(0.1, Math.pow((r[4] || 5600) / 5778, 1.4));
      names[i] = r[0];
      bodies.push({ name: r[0], kind: 'exo', p: g.P.slice(i * 3, i * 3 + 3), r: R[i], sub: `외계 행성 ${r[7].length}개 · ${r[3] < 1000 ? trim(r[3]) : bigKo(Math.round(r[3]))}광년`, si: i });
    });
    g.geo.attributes.color.needsUpdate = true;
    stars = { g, M, R, names };
    for (const d of sky.dso) {
      const b = { name: d[0].replace(/ \(.*\)$/, ''), kind: 'dso', bh: d[1] === 'bh', ly: d[4], p: eq(d[2], d[3], d[4] * LY), r: (DSO_R[d[1]] || 5) * LY, sub: `${trim(d[4])}광년 · ${d[5]}` };
      bodies.push(b);
      addSprite(b, d[1] === 'neb' ? [255, 120, 160] : d[1] === 'snr' ? [140, 220, 255] : d[1] === 'pn' ? [120, 255, 200] : [255, 235, 200], DSO_R[d[1]] > 0.01 ? 0.75 : 0);
    }
    dedupeBH();
    addStarRoads();
    addWormholes();
    buildDest();
    if (start) startAt(start);
    if (pendingTarget) { ship.target = bodies.find((b) => b.name === pendingTarget) || null; if (!ship.target) ship.auto = false; }
  }).catch((e) => { console.error('flight data', e); toast('별 목록을 불러오지 못했어요'); });

  // ── 시작 위치 ──
  function lookAt(p) {
    const dir = norm(sub(p, ship.p));
    const m = new THREE.Matrix4().lookAt(new THREE.Vector3(0, 0, 0), new THREE.Vector3(...dir), new THREE.Vector3(...eclN));
    ship.q.setFromRotationMatrix(m);
  }
  function stopDist(b) {
    if (b.stopAt != null) return b.stopAt;
    if (b.kind === 'planet') return b.r * 3.2;
    if (b.kind === 'sun') return b.r * 12;
    if (b.kind === 'star' || b.kind === 'exo') return Math.max(b.r * 40, 0.3 * AU);
    if (b.kind === 'probe') return 2e5;
    if (b.kind === 'sat') return 1500;
    if (b.kind === 'bh') return b.r * 40;
    if (b.kind === 'bubble') return b.r * 1.7;
    if (b.kind === 'wh') return b.r * 6;
    return b.r * 2.6;
  }
  function placeNear(b) {
    const away = norm(b.kind === 'planet' ? sub([0, 0, 0], b.p) : sub([0, 0, 0], b.p)); // 해 쪽(행성은 낮인 면이 보이게)
    const side = norm(cross(away, eclN));
    const d = stopDist(b);
    ship.p = [b.p[0] + (away[0] * 0.94 + side[0] * 0.34) * d, b.p[1] + (away[1] * 0.94 + side[1] * 0.34) * d, b.p[2] + (away[2] * 0.94 + side[2] * 0.34) * d];
    if (len(b.p) === 0) ship.p = [b.p[0] + side[0] * d, b.p[1] + side[1] * d, b.p[2] + side[2] * d];
    lookAt(b.view || b.p);
    ship.v = 0; ship.auto = false; ship.target = b; ship.vd = null;
  }
  function startAt(name) {
    const b = bodies.find((x) => x.name === name) || bodies.find((x) => x.name.startsWith(name) || name.startsWith(x.name));
    if (b) { placeNear(b); toast(`${b.name} 근처에서 출발`); }
  }
  placeNear(earth); ship.target = null;
  const saved = start ? null : loadShip();
  let pendingTarget = null;
  if (saved) {
    ship.p = saved.p.slice(); if (saved.q) ship.q.set(...saved.q).normalize();
    ship.target = bodies.find((b) => b.name === saved.target) || null;
    if (!ship.target && saved.target) pendingTarget = saved.target; // 별이면 목록을 받은 뒤
    ship.auto = !!saved.auto && !!saved.target;
    toast(`지난번 자리에서 이어서${saved.target ? ` · 목적지 ${saved.target}${saved.auto ? '(자동 비행 계속)' : ''}` : ''}`);
  } else toast('드래그로 방향 · 아래 막대로 속도 · 이름을 탭하면 목적지');
  const snapshot = () => ({ p: ship.p.slice(), q: ship.q.toArray(), target: ship.target?.name || null, auto: ship.auto && !!ship.target });
  let lastSave = 0;

  // ── 입력: 드래그 = 방향 돌리기, 탭 = 이름 고르기, 휠 = 속도 ──
  const ptr = new Map(); let moved = 0;
  const rot = (axis, ang) => ship.q.multiply(new THREE.Quaternion().setFromAxisAngle(axis, ang)).normalize();
  const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
  let orbitBtn = false;
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; orbitBtn = e.button === 2 || e.shiftKey; });
  cv.addEventListener('pointermove', (e) => {
    if (!ptr.has(e.pointerId)) return;
    const p = ptr.get(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]);
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy);
    const k = (camera.fov * DEG) / H;
    if (view.third && (ptr.size >= 2 || orbitBtn)) { // 카메라만 우주선 둘레로
      const f = ptr.size >= 2 ? 0.5 : 1;
      if (ptr.size >= 2) {
        const [a, b] = [...ptr.values()], pd = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) view.dist = Math.max(2.6, Math.min(26, view.dist * (pinch / pd)));
        pinch = pd;
      }
      view.yaw -= dx * k * 1.6 * f; view.pitch = Math.max(-1.3, Math.min(1.3, view.pitch - dy * k * 1.6 * f)); view.lastOrbit = performance.now();
      return;
    }
    if (ptr.size === 1) {
      // 두 시점 모두 끈 쪽으로 기수(오른쪽으로 끌면 오른쪽으로) — 바로 돌리지 않고 쌓았다가 부드럽게
      steer.yaw -= dx * k * 0.9; steer.pitch -= dy * k * 0.9;
      if (moved > 8 && ship.auto) { ship.auto = false; $('.b-auto').classList.remove('on'); toast('수동 조종 — [자동 비행]을 누르면 다시 목적지로'); }
    }
  });
  let lastTap = 0;
  cv.addEventListener('dblclick', () => { view.yaw = 0; view.pitch = 0; });
  cv.addEventListener('pointerup', (e) => { if (moved < 8 && e.pointerType === 'touch') { const t = performance.now(); if (t - lastTap < 320) { view.yaw = 0; view.pitch = 0; } lastTap = t; } });
  const up = (e) => {
    if (ptr.has(e.pointerId) && moved < 8) pick(e.clientX - cv.getBoundingClientRect().left, e.clientY - cv.getBoundingClientRect().top);
    ptr.delete(e.pointerId); if (ptr.size < 2) pinch = 0;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', (e) => ptr.delete(e.pointerId));
  // 휠: 3인칭은 카메라 멀리·가까이, 1인칭은 속도
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (view.third) view.dist = Math.max(2.6, Math.min(26, view.dist * Math.exp(e.deltaY * 0.0015)));
    else setThr(ship.thr - e.deltaY * 0.0006);
  }, { passive: false });
  let pinch = 0;
  const keys = new Set();
  const onKey = (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type === 'search') return;
    if (e.type === 'keydown') {
      keys.add(e.code);
      if (e.code === 'Space') { e.preventDefault(); stop(); }
      if (e.code === 'KeyV') setView(!view.third);
      if (e.code === 'Escape') { if (!$('.fl-dest').hidden) $('.fl-dest').hidden = true; else destroy(); }
    } else keys.delete(e.code);
  };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
  disposers.push(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); });

  // 속도 막대: 0 → 정지, 1 → 광속 × 1해(10^20) — 로그로 (초속 100m부터)
  const thrIn = $('.fl-thr input');
  const thrToV = (t) => (t <= 0.001 ? 0 : Math.pow(10, 2 + t * 26.5));
  function setThr(t) { ship.thr = Math.max(0, Math.min(1, t)); thrIn.value = String(Math.round(ship.thr * 1000)); ship.auto = false; $('.b-auto').classList.remove('on'); }
  thrIn.addEventListener('input', () => setThr(Number(thrIn.value) / 1000));
  function stop() { ship.through = null; ship.auto = false; ship.thr = 0; thrIn.value = '0'; ship.v = 0; $('.b-auto').classList.remove('on'); }
  $('.b-stop').onclick = stop;
  $('.b-home').onclick = () => goSmart(earth);
  $('.b-auto').onclick = () => {
    if (!ship.target) { toast('목적지를 먼저 골라 주세요 (이름을 탭하거나 목적지 버튼)'); return; }
    ship.auto = !ship.auto; $('.b-auto').classList.toggle('on', ship.auto);
  };
  function setTarget(b) { ship.target = b; toast(`목적지 · ${b.name} (${fmtDist(len(sub(b.p, ship.p)))})`); updateActs(); }

  // 목적지 목록
  const destBox = $('.fl-dest'), destIn = destBox.querySelector('input'), destList = destBox.querySelector('.list');
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) destBox.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  const KIND_ORDER = { sun: 0, planet: 1, wh: 2, gate: 2, road: 2, sat: 2, bh: 3, probe: 3, galaxy: 3, dso: 4, deep: 5, star: 6, exo: 7 };
  const QUICK = ['달', '화성', '목성', '토성', '프록시마 센타우리', '시리우스', '베텔게우스', '오리온 성운', '트라피스트-1', '우리은하 중심', '우리은하 (밖에서 보기)', '대마젤란 은하', '안드로메다 은하', '처녀자리 은하단', 'TON 618 블랙홀', 'MoM-z14', '거품 우주', '웜홀 (토성 → 트라피스트-1)'];
  const normName = (t) => String(t || '').toLowerCase().replace(/[\s\-·()_.,']/g, '');
  function buildDest() { renderDest(); }
  function renderDest() {
    const q = normName(destIn.value);
    let L;
    if (!q) L = QUICK.map((n) => bodies.find((b) => normName(b.name) === normName(n)) || bodies.find((b) => normName(b.name).startsWith(normName(n)))).filter(Boolean);
    else {
      const rank = (b) => (normName(b.name) === q ? 0 : normName(b.name).startsWith(q) ? 1 : 2) * 10 + (b.big ? 0 : 1);
      L = bodies.filter((b) => normName(b.name).includes(q)).sort((a, b) => rank(a) - rank(b) || (KIND_ORDER[a.kind] - KIND_ORDER[b.kind]) || a.name.length - b.name.length).slice(0, 40);
    }
    destList.innerHTML = L.map((b, i) => `<button data-i="${i}"><b>${b.name}</b><span>${b.sub || ''} · 지금 ${fmtDist(len(sub(b.p, ship.p)))}</span></button>`).join('') || '<div class="l" style="color:var(--gd);font-size:11px">찾는 천체가 없어요</div>';
    destList.querySelectorAll('button').forEach((el) => { el.onclick = () => { const b = L[Number(el.dataset.i)]; destBox.hidden = true; goSmart(b); }; });
  }
  destIn.addEventListener('input', renderDest);
  destIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') destList.querySelector('button')?.click(); if (e.key === 'Escape') destBox.hidden = true; });
  $('.b-dest').onclick = () => { destBox.hidden = !destBox.hidden; if (!destBox.hidden) { destIn.value = ''; renderDest(); setTimeout(() => destIn.focus(), 30); } };

  // ── 이름표 ──
  const labs = $('.fl-labs');
  const labPool = [];
  for (let i = 0; i < 22; i++) { const el = document.createElement('div'); el.className = 'fl-lab'; el.style.opacity = '0'; labs.appendChild(el); labPool.push({ el, b: null }); el.addEventListener('click', () => { const L = labPool[i]; if (L.b) goSmart(L.b); }); }
  let shown = []; // 이번 프레임 화면에 보이는 이름 [x, y, b]
  function pick(x, y) {
    let best = null, bd = 34;
    for (const [sx, sy, b] of shown) { const d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = b; } }
    if (best) { goSmart(best); return; }
    // 이름이 없으면 도로 띠를 눌렀는지(화면에서 22px 안) — 누른 도로를 바로 탐
    const R = roadAtScreen(x, y);
    if (R) boardRoad(R);
  }
  const pjv = new THREE.Vector3();
  function roadAtScreen(x, y) {
    let best = null, bd = 22;
    for (const R of roads) {
      if (!R.shown) continue;
      let px0 = null;
      for (let i = 0; i < RN; i += 3) {
        pjv.set(R.c[i * 3], R.c[i * 3 + 1], R.c[i * 3 + 2]).project(camera);
        const ok = pjv.z < 1 && pjv.z > -1, sx = (pjv.x * 0.5 + 0.5) * W, sy = (-pjv.y * 0.5 + 0.5) * H;
        if (ok && px0) { // 선분까지 거리
          const [ax, ay] = px0, dx = sx - ax, dy = sy - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
          const d = Math.hypot(x - ax - dx * t, y - ay - dy * t); if (d < bd) { bd = d; best = R; }
        }
        px0 = ok ? [sx, sy] : null;
      }
    }
    return best;
  }
  // 도로 타기: 지금 위치에서 먼 쪽 끝으로(태양계 출구 쪽 끝이면 지구로)
  function boardRoad(R) {
    const dA = len(sub(R.a.p, ship.p)), dB = len(sub(R.b.p, ship.p));
    const farNode = dA < dB ? R.nb : R.na;
    if (farNode === 'SUN') return goByRoad(earth);
    if (gates.has(farNode)) return goByRoad(gates.get(farNode).star);
    const far = bodies.find((b) => b.name === farNode);
    if (far) goByRoad(far);
  }
  // 지금 가까이 있는 도로(태양계 도로는 2 AU, 성간 도로는 2광년 안)
  function nearestRoad() {
    let best = null, bd = Infinity;
    const inSolar = len(ship.p) < 300 * AU;
    for (const R of roads) {
      if (!R.shown || R.star === inSolar) continue; // 태양계 안에선 행성 도로만, 밖에선 성간 도로만
      const lim = R.star ? 3 * LY : 400 * AU; // 태양계 안이면 가장 가까운 행성 도로
      for (let i = 0; i < RN; i += 4) { const d = Math.hypot(R.P[i * 3] - ship.p[0], R.P[i * 3 + 1] - ship.p[1], R.P[i * 3 + 2] - ship.p[2]); if (d < lim && d / lim < bd) { bd = d / lim; best = R; } }
    }
    return best;
  }
  // 목적지로 자동 비행 시작
  function go(b) {
    if (b.kind === 'road') return boardRoad(b.road);
    if (b.kind === 'gate') return goByRoad(b.star); // 출구를 고르면 그 너머 행성계까지 도로로
    ship.road = null; ship.escape = null;
    setTarget(b); ship.auto = true; ship.lookGoal = null; view.yaw = 0; view.pitch = 0; $('.b-auto').classList.add('on');
  }
  // 도로 우선: 도로로 갈 수 있으면 도로로(메뉴에서 끌 수 있음)
  function goSmart(b) {
    if (b.kind === 'gate') { go(b); return; }
    if (roadPref && (b.kind === 'planet' || b.kind === 'sun' || b.starNode) && roadRouteFor(b)) goByRoad(b); else go(b);
  }
  function nearestStarNode(lim = 3 * LY) {
    let best = null, bd = lim;
    for (const b of bodies) if (b.starNode) { const d = len(sub(b.p, ship.p)); if (d < bd) { bd = d; best = b.name; } }
    return best;
  }
  // 목적지까지 도로 경로(없으면 null)
  // 도로망은 하나로 이어져 있음: 행성 도로 — (해왕성) 출구 연결로 — 태양계 출구 — 성간 도로 — 외계 행성계
  function roadRouteFor(target) {
    const inSolar = len(ship.p) < 300 * AU;
    const from = inSolar ? nearestPlanetName() : nearestStarNode();
    if (!from) return null;
    if (target.kind === 'gate') return graphPath(from, target.id);
    if (target.starNode || (target.kind === 'planet')) return graphPath(from, target.name);
    if (target.kind === 'sun') return inSolar ? null : graphPath(from, '지구');
    return null;
  }
  function goByRoad(target) {
    const path = roadRouteFor(target);
    if (!path) { go(target); return; }
    // 길 위에서 지금 위치와 가장 가까운 점부터
    let bi = 0, bd = Infinity;
    for (let k = 0; k < path.n; k++) { const d = Math.hypot(path.P[k * 3] - ship.p[0], path.P[k * 3 + 1] - ship.p[1], path.P[k * 3 + 2] - ship.p[2]); if (d < bd) { bd = d; bi = k; } }
    path.i = bi;
    ship.escape = null;
    setTarget(target); ship.road = path; ship.auto = true; ship.lookGoal = null; view.yaw = 0; view.pitch = 0; $('.b-auto').classList.add('on');
    toast(`${path.roads && [...path.roads][0]?.star ? '성간' : '우주'} 도로로 ${koName(target.name)}까지 · ${path.hops}구간 · ${fmtDist(path.cum[path.n - 1] - path.cum[bi])}`);
    updateActs();
  }

  // ── 우주선 모형 (3인칭에서 보임, 길이 약 1.6 장면 단위) ──
  // ── 우주선 모형 (3인칭에서 보임) — ship-model.js ──
  const model = makeShipModel(renderer);
  const craft = model.root; craft.visible = false; scene.add(mainOnly(craft));
  disposers.push(() => model.dispose());
  const prevQ = new THREE.Quaternion();
  const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.4), amb = new THREE.AmbientLight(0x3a4650, 0.3);
  scene.add(sunLight, sunLight.target, amb);
  function setView(third, quiet = false) {
    view.third = third; craft.visible = third; root.classList.toggle('tp', third);
    $('.b-view').textContent = third ? '1인칭' : '3인칭';
    view.camQ.copy(ship.q); view.yaw = 0; view.pitch = 0;
    camera.fov = third ? 74 : 60; camera.updateProjectionMatrix();
    try { localStorage.setItem('momentum.flight.view', third ? '3' : '1'); } catch { /* 저장 불가 — 이번만 */ }
    if (third && !quiet) toast('3인칭 · 드래그 = 조종 · 두 손가락(오른쪽 버튼) = 카메라 돌리기 · 핀치(휠) = 멀리/가까이 · 두 번 탭 = 뒤로');
  }
  $('.b-view').onclick = () => setView(!view.third);
  if (ship.auto) $('.b-auto').classList.add('on');
  try { if (localStorage.getItem('momentum.flight.view') === '3') setView(true, true); } catch { /* 저장 불가 */ }
  $('.fl-wide').onclick = () => root.classList.toggle('clean');
  // 부스트: 누르는 동안 10배 (자동 비행 중에도)
  const bb = $('.b-boost');
  const boostOn = (on) => { view.boost = on; bb.classList.toggle('on', on); };
  bb.addEventListener('pointerdown', () => boostOn(true)); for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) bb.addEventListener(ev, () => boostOn(false));

  // ── 속도선(빠를수록 길어지는 별빛 줄) — 카메라에 붙은 장식 ──
  const NS = 260;
  const sPos = new Float32Array(NS * 6), sSeed = [];
  const sGeo = new THREE.BufferGeometry(); sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3).setUsage(THREE.DynamicDrawUsage));
  const sMat = new THREE.LineBasicMaterial({ color: 0xbfffe0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  const streaks = new THREE.LineSegments(sGeo, sMat); streaks.frustumCulled = false; streaks.renderOrder = 5;
  camera.add(mainOnly(streaks));
  for (let i = 0; i < NS; i++) sSeed.push([(Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, -Math.random() * 80]);

  // ── 매 프레임 ──
  const tmp = new THREE.Vector3();
  const spinM = new THREE.Matrix4(), spinX = new THREE.Vector3(), spinY = new THREE.Vector3(), spinZ = new THREE.Vector3();
  // ── 인공위성·우주 쓰레기: 지구 근처(40만 km 안)에서만, 실제 궤도 요소(CelesTrak)로 지금 위치 ──
  const SAT_COL = { station: [1, 0.85, 0.3], starlink: [0.72, 0.84, 1], active: [0.45, 1, 0.65], debris: [1, 0.45, 0.3] };
  const SAT_KO = (n) => (/^ISS/.test(n) ? '국제우주정거장 (ISS)' : /^CSS|TIANHE/.test(n) ? '톈궁 우주정거장' : n);
  let satG = null, satCap = 0, satColored = 0, satInfo = null;
  const satBodies = new Map();
  function updateSats() {
    const dE = len(sub(earth.p, ship.p));
    const S = getSats && dE < 4e8 ? getSats() : null;
    if (!S || !S.count) { if (satG) satG.pts.visible = false; satInfo = null; return; }
    S.step(3);
    const n = S.count;
    if (!satG || n > satCap) {
      if (satG) { scene.remove(satG.pts); satG.geo.dispose(); satG.pts.material.dispose(); }
      satCap = Math.ceil(n * 1.25); satG = makePoints(satCap, 4); mainOnly(satG.pts); satColored = 0;
    }
    for (; satColored < n; satColored++) satG.col.set(SAT_COL[S.sats[satColored].kind] || SAT_COL.active, satColored * 3);
    satG.geo.attributes.color.needsUpdate = true;
    const g = gstime(new Date()), cg = Math.cos(g), sg = Math.sin(g), pos = S.pos, ok = S.ok, RE_M = 6371000;
    for (let i = 0; i < satCap; i++) {
      if (i >= n || !ok[i]) { satG.alpha[i] = 0; satG.size[i] = 0; continue; }
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      // 지구 고정 좌표 → 관성(적도) 좌표: 그리니치 항성시만큼 돌림
      const dx = (x * cg - y * sg) * RE_M + earth.p[0] - ship.p[0], dy = (x * sg + y * cg) * RE_M + earth.p[1] - ship.p[1], dz = z * RE_M + earth.p[2] - ship.p[2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, R = comp(d);
      satG.pos[i * 3] = dx / d * R; satG.pos[i * 3 + 1] = dy / d * R; satG.pos[i * 3 + 2] = dz / d * R;
      const kind = S.sats[i].kind;
      satG.size[i] = kind === 'station' ? 5 : 1.9;
      satG.alpha[i] = (kind === 'starlink' ? 0.5 : kind === 'debris' ? 0.65 : 0.85) * Math.min(1, 6e7 / d);
    }
    satG.geo.attributes.position.needsUpdate = true; satG.geo.attributes.aSize.needsUpdate = true; satG.geo.attributes.aAlpha.needsUpdate = true;
    satG.pts.visible = true;
    // 우주정거장은 목적지로 고를 수 있게(이름표·자동 비행)
    for (let i = 0; i < Math.min(n, 80); i++) {
      if (S.sats[i].kind !== 'station' || !ok[i]) continue;
      let b = satBodies.get(i);
      if (!b) { b = { name: SAT_KO(S.sats[i].name), kind: 'sat', r: 60, p: [0, 0, 0] }; bodies.push(b); satBodies.set(i, b); }
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      b.p = [(x * cg - y * sg) * RE_M + earth.p[0], (x * sg + y * cg) * RE_M + earth.p[1], z * RE_M + earth.p[2]];
      b.sub = `고도 ${Math.round(S.alt[i])} km · 초속 ${S.vel[i].toFixed(1)} km · 90분에 지구 한 바퀴`;
    }
    satInfo = S.counts;
  }
  const fwd = () => tmp.set(0, 0, -1).applyQuaternion(ship.q).toArray();
  let bhWarned = false, fpsEma = 0.016, outside = false;
  let dead = false, raf = 0, last = performance.now(), nearInfo = { d: Infinity, b: null };
  function render(p, R, d) { return [(p[0] - ship.p[0]) / d * R, (p[1] - ship.p[1]) / d * R, (p[2] - ship.p[2]) / d * R]; }
  // 장면 배치: 눈(E) 위치를 원점으로 모든 천체를 거리 압축해 놓음 — 우주선 화면, 그리고 웜홀 건너편(큐브맵)을 그릴 때도 씀
  function placeScene(E, fp, now, appMag = null) {
    const renderE = (p, R, d) => [(p[0] - E[0]) / d * R, (p[1] - E[1]) / d * R, (p[2] - E[2]) / d * R];
    // 태양·행성: 카메라 기준으로 같은 비율로 줄여서
    for (const b of bodies) {
      if (!b.mesh && !b.sprite) continue;
      const d = Math.max(len(sub(b.p, E)), 1), R = comp(d), k = R / d;
      const rp = renderE(b.p, R, d);
      if (b.mesh) {
        b.mesh.position.set(...rp); b.mesh.scale.setScalar(b.r * k);
        if (b.spin) { // 본초 자오선(그림 가운데)이 적경 = 그리니치 항성시 쪽, 위는 천구 북극
          const g = gstime(new Date());
          b.mesh.quaternion.setFromRotationMatrix(spinM.makeBasis(spinX.set(Math.cos(g), Math.sin(g), 0), spinY.set(0, 0, 1), spinZ.set(Math.sin(g), -Math.cos(g), 0)));
        }
        if (b.mat) { const s = norm(sub([0, 0, 0], b.p)); b.mat.uniforms.uSun.value.set(...s); }
      }
      if (b.glow) { // 태양 빛무리: 멀리서도 보이게(겉보기 크기 최소 몇 픽셀)
        const px = (b.r / d) * fp;
        const sz = Math.max(px * 7, 14 * Math.max(0.15, Math.min(1, 7e16 / d))) / fp * R;
        b.glow.position.set(...rp); b.glow.scale.setScalar(sz * 2);
        b.glow.material.opacity = Math.min(1, Math.max(0.05, 3e17 / d));
      }
      if (b.sprite) {
        const px = (b.r / d) * fp;
        // 은하단·거대 구조는 실제로 아주 희미하게 퍼진 은하 무리라, 멀리서는 옅은 안개 정도로만
        const big = b.kind === 'deep';
        const sz = Math.max(px * (big ? 1.2 : 2.2), 5) / fp * R;
        b.sprite.position.set(...rp); b.sprite.scale.setScalar(sz * 2);
        const fade = big ? Math.min(0.22, 0.04 + 6 / Math.max(px, 1)) : Math.min(1, Math.max(0.12, px / 12));
        b.sprite.material.opacity = b.spriteA * fade * (d < b.r * 0.6 ? d / (b.r * 0.6) : 1) * (b.wh ? Math.max(0, Math.min(1, (d / b.r - 300) / 1500)) : 1);
      }
    }
    // 멀티버스 공간: 지구에서 150억 광년 넘게 나가면 우리 우주 껍질이, 300억 광년 넘으면 거품 우주들이 보이기 시작
    {
      const dS = len(E), aS = Math.max(0, Math.min(1, (dS / LY - 1.5e10) / 1.5e10)), aB = Math.max(0, Math.min(1, (dS / LY - 3e10) / 1.6e10));
      shell.visible = aS > 0.01; bubbleMat.uniforms.uA.value = aB; bubbleMat.uniforms.uT.value = now / 1000;
      for (const b of bubbles) b.mesh.visible = aB > 0.01;
      if (shell.visible) {
        const d = Math.max(dS, 1), k = comp(d) / d;
        shell.position.set(-E[0] * k, -E[1] * k, -E[2] * k); shell.scale.setScalar(RC * k);
        shellMat.uniforms.uA.value = aS;
      }
    }
    // GPU 점들: 우주선 위치(광년)와 초점 거리
    {
      const ex = E[0] / LY, ey = E[1] / LY, ez = E[2] / LY;
      const T = GAL.T, gx = T[0][0] * ex + T[0][1] * ey + T[0][2] * ez, gy = T[1][0] * ex + T[1][1] * ey + T[1][2] * ez, gz = T[2][0] * ex + T[2][1] * ey + T[2][2] * ez;
      const s3x = gx - GAL.R0, s3y = gz + GAL.Z0, s3z = -gy, fpx = fp;
      for (const g of gpuSets) {
        const u = g.mat.uniforms;
        if (g.lod) { // 화면에서 작아지면 점들 대신 빛무리
          const L = g.lod, v = sub(L.c, E), d = Math.max(len(v), 1), px = (L.R / d) * fp, on = px > L.minPx;
          g.pts.visible = on; L.sp.visible = !on && L.a > 0;
          if (L.sp.visible) { const R = comp(d); L.sp.position.set(v[0] / d * R, v[1] / d * R, v[2] / d * R); L.sp.scale.setScalar(Math.max(px * 1.6, 6) / fp * R * 2); L.sp.material.opacity = L.a * Math.min(1, Math.max(0.25, px / L.minPx)); }
          if (!on) continue;
        }
        if (g.frame === 'three') u.uShip.value.set(s3x, s3y, s3z); else u.uShip.value.set(ex, ey, ez);
        if (u.uFocal) u.uFocal.value = fpx;
      }
    }
    // 은하 점 구름
    for (const c of clouds) {
      if (c.off) continue;
      const { g } = c, P = g.P;
      for (let i = 0; i < g.n; i++) {
        const dx = P[i * 3] - E[0], dy = P[i * 3 + 1] - E[1], dz = P[i * 3 + 2] - E[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, R = comp(d);
        g.pos[i * 3] = dx / d * R; g.pos[i * 3 + 1] = dy / d * R; g.pos[i * 3 + 2] = dz / d * R;
        const px = (c.unit / d) * fp;
        // 표면 밝기는 거리와 상관없이 일정 — 점이 1.6px보다 작아지면 그만큼만 어둡게
        g.size[i] = Math.min(22, Math.max(1.6, px * 1.2));
        g.alpha[i] = 0.13 * Math.min(1, (px * 1.2 / 1.6) ** 2) * c.bright * Math.min(1, d / c.near);
      }
      g.geo.attributes.position.needsUpdate = true; g.geo.attributes.aSize.needsUpdate = true; g.geo.attributes.aAlpha.needsUpdate = true;
    }
    // 별: 겉보기 등급 = 절대등급 + 5·log10(거리/10pc)
    if (stars) {
      const { g, M, R: SR } = stars, P = g.P;
      for (let i = 0; i < g.n; i++) {
        const dx = P[i * 3] - E[0], dy = P[i * 3 + 1] - E[1], dz = P[i * 3 + 2] - E[2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1, R = comp(d);
        g.pos[i * 3] = dx / d * R; g.pos[i * 3 + 1] = dy / d * R; g.pos[i * 3 + 2] = dz / d * R;
        const m = M[i] + 5 * Math.log10(d / PC) - 5;
        const discPx = (SR[i] / d) * fp; // 아주 가까우면 별 원반이 보임
        g.size[i] = Math.min(Math.max(1.3, (6.8 - m) * 1.15), 22) + Math.min(discPx * 6, 400);
        g.alpha[i] = Math.max(0, Math.min(1, (8 - m) / 3.2));
        if (appMag && m < 3.5) appMag.push([m, i]);
      }
      g.geo.attributes.position.needsUpdate = true; g.geo.attributes.aSize.needsUpdate = true; g.geo.attributes.aAlpha.needsUpdate = true;
    }
  }
  function frame(now) {
    if (dead) return;
    // 다른 화면(가까이 보기·블랙홀 등)이 위에 열려 있으면 그리지 않고 기다림
    // (그 화면의 층(z-index)이 우주선보다 낮아도 보이도록 잠시 우주선을 아래로 내림)
    if (root.nextElementSibling) { root.style.zIndex = '10'; last = now; raf = requestAnimationFrame(frame); return; }
    if (root.style.zIndex) root.style.zIndex = '';
    const rawDt = (now - last) / 1000;
    // 꾸준히 느리면 실제 시간만큼 움직이고(블랙홀 근처 등), 한 프레임만 툭 늦으면(쓰레기 수거·셰이더 준비) 그만큼 순간이동하지 않게 평소 간격의 2.5배까지만
    const dt = Math.min(0.2, rawDt, Math.max(1 / 30, fpsEma * 2.5)); last = now;
    fpsEma = fpsEma * 0.9 + Math.min(0.5, rawDt) * 0.1;
    // ── 회전: 키보드·드래그가 쌓은 회전을 부드럽게 반영(관성) ──
    const kr = 1.3 * dt;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) steer.yaw += kr;
    if (keys.has('ArrowRight') || keys.has('KeyD')) steer.yaw -= kr;
    if (keys.has('ArrowUp')) steer.pitch += kr;
    if (keys.has('ArrowDown')) steer.pitch -= kr;
    const rolling = keys.has('KeyQ') || keys.has('KeyE');
    if (keys.has('KeyQ')) steer.roll += kr;
    if (keys.has('KeyE')) steer.roll -= kr;
    if (keys.has('KeyW')) setThr(ship.thr + dt * 0.12);
    if (keys.has('KeyS')) setThr(ship.thr - dt * 0.12);
    {
      const a = Math.min(1, dt * 7);
      const y = steer.yaw * a, p = steer.pitch * a, r = steer.roll * a;
      steer.yaw -= y; steer.pitch -= p; steer.roll -= r;
      if (y) rot(AX.y, y); if (p) rot(AX.x, p); if (r) rot(AX.z, r);
      view.turn += y;
    }
    // 기준 '위' 방향: 태양계 안은 황도 북쪽, 밖은 은하 북쪽 — 손을 떼면 천천히 수평을 되찾아 덜 어지럽게
    const wUp = Math.max(0, Math.min(1, (Math.log10(Math.max(len(ship.p), 1) / AU) - 2.5) / 2)); // 300 AU → 3만 AU 사이에서 섞음
    const refUp = norm([eclN[0] * (1 - wUp) + NGP[0] * wUp, eclN[1] * (1 - wUp) + NGP[1] * wUp, eclN[2] * (1 - wUp) + NGP[2] * wUp]);
    const f0 = fwd();
    if (!rolling && Math.abs(steer.roll) < 1e-3 && !ship.auto) {
      const dot = refUp[0] * f0[0] + refUp[1] * f0[1] + refUp[2] * f0[2];
      const du = [refUp[0] - f0[0] * dot, refUp[1] - f0[1] * dot, refUp[2] - f0[2] * dot];
      if (len(du) > 0.25) {
        const u = norm(du), upNow = tmp.set(0, 1, 0).applyQuaternion(ship.q).toArray();
        const c = cross(upNow, u), ang = Math.atan2(c[0] * f0[0] + c[1] * f0[1] + c[2] * f0[2], upNow[0] * u[0] + upNow[1] * u[1] + upNow[2] * u[2]);
        rot(AX.z, -ang * Math.min(1, dt * 1.2));
      }
    }

    // 가장 가까운 표면(충돌 방지·속도 제한)
    let dNear = Infinity, bNear = null;
    for (const b of bodies) {
      if (b.kind !== 'planet' && b.kind !== 'sun' && b.kind !== 'bh') continue;
      const ds = len(sub(b.p, ship.p)) - b.r * (b.kind === 'bh' ? 2 : 1); if (ds < dNear) { dNear = ds; bNear = b; }
    }
    if (stars) {
      const P = stars.g.P, R = stars.R;
      for (let i = 0; i < stars.g.n; i++) {
        const dx = P[i * 3] - ship.p[0], dy = P[i * 3 + 1] - ship.p[1], dz = P[i * 3 + 2] - ship.p[2];
        const ds = Math.sqrt(dx * dx + dy * dy + dz * dz) - R[i];
        if (ds < dNear) { dNear = ds; bNear = { si: i }; }
      }
    }
    nearInfo = { d: dNear, b: bNear };

    // ── 목표 속도 ──
    let want = thrToV(ship.thr), moveDir = fwd(), left = Infinity;
    if (ship.auto && ship.target) {
      // 행성·달은 해가 비치는 쪽(낮)으로 도착하도록, 행성 옆 '해 쪽 지점'을 목표로
      const tb = ship.target, lit = tb.kind === 'planet' || tb.kind === 'bh';
      let tp = tb.p;
      if (tb.kind === 'planet') { const sd = norm(sub([0, 0, 0], tb.p)), sdist = stopDist(tb); tp = [tb.p[0] + sd[0] * sdist, tb.p[1] + sd[1] * sdist, tb.p[2] + sd[2] * sdist]; }
      if (tb.kind === 'bh') { // 블랙홀은 원반을 비스듬히(약 11°) 내려다보는 자리로 — 원반 뒤쪽이 휘어 위아래로 보이는 모습
        const ax = tb.axis, w = sub(ship.p, tb.p), k = w[0] * ax[0] + w[1] * ax[1] + w[2] * ax[2];
        let sd = norm([w[0] - ax[0] * k, w[1] - ax[1] * k, w[2] - ax[2] * k]);
        sd = norm([sd[0] * 0.98 + ax[0] * 0.2 * Math.sign(k || 1), sd[1] * 0.98 + ax[1] * 0.2 * Math.sign(k || 1), sd[2] * 0.98 + ax[2] * 0.2 * Math.sign(k || 1)]);
        const sdist = stopDist(tb); tp = [tb.p[0] + sd[0] * sdist, tb.p[1] + sd[1] * sdist, tb.p[2] + sd[2] * sdist];
      }
      // 도로 위면: 길 위의 몇 점 앞을 겨냥하고, 남은 길이만큼 속도 — 끝에 다 오면 보통 도착 방식으로
      let roadLeft = null, roadRail = false, railCap = Infinity;
      if (ship.road) {
        // 도로 = 레일: 길에 올라타면(가까워지면) 길 위의 거리 s만 늘려 가며 길을 그대로 따라감 — 빠를 때 길에서 튕겨 나가 맴돌던 것 방지
        const R = ship.road, total = R.cum[R.n - 1], step = total / R.n;
        if (R.s == null) R.s = R.cum[R.i];
        const at = pathAt(R, R.s), off = len(sub(at.p, ship.p));
        if (!R.rail && off < Math.max(step * 3, ship.v * 0.3, 1e7)) {
          // 지금 자리에서 가장 가까운 길 위 점으로 진행 거리를 맞추고, 남은 어긋남은 1초쯤에 걸쳐 녹여 없앰
          let bk = R.i, bd2 = Infinity;
          for (let k = Math.max(0, R.i - 40); k < Math.min(R.n, R.i + 400); k++) { const d = Math.hypot(R.P[k * 3] - ship.p[0], R.P[k * 3 + 1] - ship.p[1], R.P[k * 3 + 2] - ship.p[2]); if (d < bd2) { bd2 = d; bk = k; } }
          R.s = Math.max(R.s, R.cum[bk]); R.offV = sub(ship.p, pathAt(R, R.s).p); R.rail = true; toast('도로에 올라탔어요');
        }
        for (const bd of R.bounds) { const k = Math.min(bd.idx, R.n - 1); if (R.s >= R.cum[Math.max(0, k - 2)] && !R.said.has(bd.name) && bd.name !== koName(tb.name) && bd.name !== tb.name) { R.said.add(bd.name); toast(`${bd.name} 나들목 통과`); } } // 그 나들목 바로 앞 점을 지날 때(구간마다 점 간격이 달라 전체 평균 간격을 쓰면 한꺼번에 떴음)
        const remain = total - R.s + (R.rail ? 0 : off);
        if (remain < stopDist(tb) * 4 || R.s >= total - step) ship.road = null;
        else {
          const ahead = pathAt(R, Math.min(total, R.s + Math.max(ship.v * 0.6, step * 4)));
          tp = R.rail ? ahead.p : at.p; roadLeft = remain; roadRail = R.rail;
          // 굽은 곳 앞에선 감속: 앞으로 갈 길의 꺾임을 거리별로 재서, 기수가 초당 1.4rad 안쪽으로 따라 돌 수 있는 속도까지만
          if (R.rail) {
            const t0 = at.t, rem = total - R.s;
            for (let l = step * 0.25; l < rem && l < Math.max(ship.v * 3, step * 8); l *= 2) {
              const t1 = pathAt(R, R.s + l).t, th = Math.acos(Math.max(-1, Math.min(1, t0[0] * t1[0] + t0[1] * t1[1] + t0[2] * t1[2])));
              if (th > 0.03) railCap = Math.min(railCap, (1.4 * l) / th);
            }
          }
        }
      }
      const toT = sub(tp, ship.p), dist = len(toT), dir = norm(toT);
      // 기수: 최대 초당 1.6rad로 목적지 쪽으로(위 방향은 기준 '위'에 맞춰 뒤틀리지 않게)
      const upV = Math.abs(dir[0] * refUp[0] + dir[1] * refUp[1] + dir[2] * refUp[2]) > 0.98 ? tmp.set(0, 1, 0).applyQuaternion(ship.q).clone() : new THREE.Vector3(...refUp);
      const goal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...dir), upV));
      if (roadRail) {
        // 레일 위: 조금 앞의 길 방향을 보며 부드럽게 — 남은 각도에 비례해 돌되(뚝 멈추지 않게) 초당 1.5rad 넘게는 안 돎(휙 돌지 않게)
        // 바라볼 곳 = 길 위 조금 앞 점(로그로 줄인 화면에서도 방향은 그대로라, 그 점 쪽을 보면 화면의 선을 따라 보게 됨)
        const R = ship.road, tot2 = R.cum[R.n - 1], here = pathAt(R, R.s), ahd = Math.min(tot2 - R.s, Math.max(ship.v * 0.4, (tot2 / R.n) * 1.5));
        const la = ahd > 1 ? norm(sub(pathAt(R, R.s + ahd).p, here.p)) : here.t;
        const g2 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...la), upV));
        ship.q.rotateTowards(g2, Math.min(ship.q.angleTo(g2) * (1 - Math.exp(-dt * 4)), 1.5 * dt));
      } else ship.q.rotateTowards(goal, (roadLeft != null ? 3 : 1.6) * dt);
      const f = fwd(), cosA = f[0] * dir[0] + f[1] * dir[1] + f[2] * dir[2];
      left = roadLeft != null ? roadLeft : lit ? dist : dist - stopDist(ship.target);
      // 기수가 맞을수록 빠르게(돌아서는 동안은 천천히), 남은 거리에 비례해 감속 → 반드시 그 자리에 멈춤
      // 도로 위에선 길을 따라 도는 중이라 거의 안 줄임(전에는 꺾일 때마다 멈췄다 다시 가속해 끊겼음)
      const align = roadRail ? 1 : roadLeft != null ? 0.55 + 0.45 * Math.max(0, Math.min(1, (cosA - 0.3) / 0.7)) : Math.max(0, (cosA - 0.4) / 0.6) ** 2;
      want = Math.max(20, left * 1.3) * align;
      if (roadRail) want = Math.min(want, Math.max(20, railCap));
      moveDir = dir; // 실제 이동은 목적지 쪽으로(옆으로 새지 않게)
      if (left < Math.max(stopDist(ship.target) * 0.02, 20)) {
        ship.auto = false; want = 0; ship.v = 0; $('.b-auto').classList.remove('on'); thrIn.value = '0'; ship.thr = 0;
        if (lit) ship.lookGoal = tb.p; // 도착하면 행성 쪽으로 돌아봄(해는 등 뒤)
        if (ship.target.view) { ship.lookGoal = ship.target.view; ship.target = bodies.find((b) => b.p === ship.target.view) || null; } // 도착하면 볼 곳으로 고개 돌리기
        if (route && route.steps[route.i]?.b === ship.target) routeArrived();
        else toast(`${ship.target.name} 도착${ship.target.sub ? ' · ' + ship.target.sub : ''}`);
        updateActs();
      }
    }
    // 블랙홀 탈출: 바깥쪽으로 돌아서 지평선 반지름 5000배까지 빠르게
    if (ship.escape) {
      const B = ship.escape, out = norm(sub(ship.p, B.p)), dR = len(sub(ship.p, B.p));
      const goal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...out), new THREE.Vector3(...refUp)));
      ship.q.rotateTowards(goal, 3 * dt);
      moveDir = out; want = Math.max(dR * 2.5, B.r);
      if (dR > B.r * 5000) { ship.escape = null; want = 0; ship.thr = 0; thrIn.value = '0'; toast(`${B.name}에서 빠져나왔어요 · 지평선 반지름의 5000배 거리`); updateActs(); }
    }
    // 웜홀 통과 비행: 목 한가운데로 곧장
    if (ship.through) {
      const M = ship.through, to = sub(M.p, ship.p), dist = len(to), dir = norm(to);
      const goal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...dir), new THREE.Vector3(...refUp)));
      ship.q.rotateTowards(goal, 2.5 * dt);
      moveDir = dir; want = Math.max(dist * 1.6, M.r * 0.7);
    }
    if (view.boost || keys.has('ShiftLeft') || keys.has('ShiftRight')) want *= 10;
    // ── 속도: 로그로 부드럽게(초당 최대 2.2자리씩 가속, 6자리씩 감속) — 순간이동처럼 튀지 않게 ──
    {
      const lv = Math.log10(Math.max(ship.v, 1)), lw = Math.log10(Math.max(want, 1));
      const nl = lv + Math.max(-6 * dt, Math.min(2.2 * dt, lw - lv));
      ship.v = want < 1 && nl < 0.5 ? 0 : Math.pow(10, nl);
    }
    // 가까운 표면 앞에선 저절로 감속(부딪히지 않게) — 별은 아주 가까울 때(0.05광년 안)만
    // 별은 수동 비행에서 0.05광년 안 + 앞쪽에 있을 때만(자동 비행은 행성·태양만) — 지나가는 별 때문에 갑자기 느려지지 않게
    let dCap = dNear;
    if (bNear && bNear.si != null) {
      const P = stars.g.P, i = bNear.si, toS = [P[i * 3] - ship.p[0], P[i * 3 + 1] - ship.p[1], P[i * 3 + 2] - ship.p[2]];
      const ahead = (toS[0] * moveDir[0] + toS[1] * moveDir[1] + toS[2] * moveDir[2]) > 0;
      if (ship.auto || dNear > 0.05 * LY || !ahead) {
        dCap = Infinity;
        for (const b of bodies) if (b.kind === 'planet' || b.kind === 'sun') dCap = Math.min(dCap, len(sub(b.p, ship.p)) - b.r);
      }
    }
    // 멀어지는 중이면 막지 않음(블랙홀·행성에서 빠져나올 땐 마음껏)
    if (bNear && bNear.p) { const to = norm(sub(bNear.p, ship.p)); if (to[0] * moveDir[0] + to[1] * moveDir[1] + to[2] * moveDir[2] < 0.2) dCap = Infinity; }
    if (ship.escape) dCap = Infinity;
    ship.v = Math.min(ship.v, Math.max(20, dCap * 1.2));
    if (ship.auto) ship.v = Math.min(ship.v, Math.max(20, left * 2)); // 목적지를 지나치지 않게
    // 이동 방향은 기수(또는 목적지) 쪽으로 서서히 — 급회전해도 살짝 미끄러지듯
    const vd = ship.vd || (ship.vd = fwd());
    const k = Math.min(1, dt * (ship.auto ? 6 : 3));
    ship.vd = norm([vd[0] + (moveDir[0] - vd[0]) * k, vd[1] + (moveDir[1] - vd[1]) * k, vd[2] + (moveDir[2] - vd[2]) * k]);
    const p0 = ship.p;
    if (ship.road && ship.road.rail && ship.auto) {
      const R = ship.road; R.s = Math.min(R.cum[R.n - 1], R.s + ship.v * dt);
      const at = pathAt(R, R.s); ship.vd = at.t;
      if (R.offV) { const f = Math.exp(-dt * 2.5); R.offV = [R.offV[0] * f, R.offV[1] * f, R.offV[2] * f]; ship.p = [at.p[0] + R.offV[0], at.p[1] + R.offV[1], at.p[2] + R.offV[2]]; } else ship.p = at.p;
    } else if (ship.v > 0) ship.p = [ship.p[0] + ship.vd[0] * ship.v * dt, ship.p[1] + ship.vd[1] * ship.v * dt, ship.p[2] + ship.vd[2] * ship.v * dt];
    // 웜홀 목을 지났으면(이번 프레임 이동 선분이 목 안을 스치면) 짝 입구로
    if (now > whCool) for (const M of whs) {
      const a = sub(p0, M.p), mv = sub(ship.p, p0), l2 = mv[0] * mv[0] + mv[1] * mv[1] + mv[2] * mv[2];
      const t = l2 > 0 ? Math.max(0, Math.min(1, -(a[0] * mv[0] + a[1] * mv[1] + a[2] * mv[2]) / l2)) : 0;
      if (len([a[0] + mv[0] * t, a[1] + mv[1] * t, a[2] + mv[2] * t]) < M.r) { passWormhole(M, now); break; }
    }
    // 그래도 표면 안으로 들어갔으면 밖으로
    for (const b of bodies) {
      if (b.kind !== 'planet' && b.kind !== 'sun' && b.kind !== 'bh') continue;
      const v = sub(ship.p, b.p), d = len(v);
      const mg = b.kind === 'bh' ? 2.2 : view.third ? 1.08 : 1.02;
      if (b.kind === 'bh' && d < b.r * mg && !bhWarned) { bhWarned = true; toast('사건의 지평선 바로 앞 — 더 들어가면 돌아올 수 없어요 (빠져나가기 버튼으로 탈출)'); }
      if (d < b.r * mg) {
        const n = norm(v); ship.p = [b.p[0] + n[0] * b.r * mg, b.p[1] + n[1] * b.r * mg, b.p[2] + n[2] * b.r * mg];
        if (!ship.vd || ship.vd[0] * n[0] + ship.vd[1] * n[1] + ship.vd[2] * n[2] < 0) ship.v = 0; // 안쪽으로 가던 중일 때만 멈춤
      }
    }
    if (ship.lookGoal && !ship.auto) {
      const dir = norm(sub(ship.lookGoal, ship.p));
      const goal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), new THREE.Vector3(...dir), new THREE.Vector3(...refUp)));
      ship.q.slerp(goal, Math.min(1, dt * 1.6));
      if (ship.q.angleTo(goal) < 0.01 || ptr.size) ship.lookGoal = null;
    }
    if (view.third) {
      view.camQ.slerp(ship.q, Math.min(1, dt * 4)); // 카메라가 살짝 늦게 따라와 회전이 느껴지게
      const oq = new THREE.Quaternion().setFromEuler(new THREE.Euler(view.pitch, view.yaw, 0, 'YXZ'));
      const cq = view.camQ.clone().multiply(oq);
      const off = new THREE.Vector3(0, 0.2 * view.dist, view.dist).applyQuaternion(cq); // 뒤·위에서(거리는 휠·핀치로)
      camera.position.copy(off);
      camera.quaternion.copy(cq).multiply(new THREE.Quaternion().setFromAxisAngle(AX.x, -0.06));
      craft.quaternion.copy(ship.q);
      // 돌 때 날개가 기울게, 엔진 불꽃은 속도(로그)만큼
      // 이번 프레임 회전량(우주선 기준 축) → 기울기·자세 제어 분사
      const dq = prevQ.clone().invert().multiply(ship.q);
      const ang = 2 * Math.acos(Math.min(1, Math.abs(dq.w))), sn = Math.sqrt(Math.max(1e-12, 1 - dq.w * dq.w)), sg = dq.w < 0 ? -1 : 1;
      const yawRate = ang > 1e-5 ? (sg * dq.y / sn) * ang / Math.max(dt, 1e-3) : 0, pitchRate = ang > 1e-5 ? (sg * dq.x / sn) * ang / Math.max(dt, 1e-3) : 0;
      const thrust = ship.v > 0 ? Math.max(0.08, Math.min(1, Math.log10(Math.max(ship.v, 10) / 10) / 18)) : 0;
      model.update(dt, { thrust, yawRate, pitchRate, boost: view.boost || keys.has('ShiftLeft') });
      view.turn = 0;
      const sd = norm(sub([0, 0, 0], ship.p));
      sunLight.position.set(sd[0] * 10, sd[1] * 10, sd[2] * 10); sunLight.target.position.set(0, 0, 0);
      sunLight.intensity = Math.max(0.15, Math.min(2.4, 2.4 * (2 * AU / Math.max(len(ship.p), AU)) ** 2 * 4)); // 태양에서 멀면 어둡게(그래도 형체는 보이게)
    } else {
      view.turn = 0;
      camera.position.set(0, 0, 0);
      camera.quaternion.copy(ship.q);
    }
    prevQ.copy(ship.q);
    if (now - lastSave > 2000) { lastSave = now; saveShip(snapshot()); }

    const appMag = [];
    placeScene(ship.p, focalPx(), now, appMag);
    { const dS = len(ship.p); if (dS > RC && !outside) { outside = true; toast('관측 가능한 우주를 벗어났어요 — 여기부터는 가설의 공간(거품 우주들)'); updateActs(); } if (dS < RC * 0.97) outside = false; }
    updateSats();
    drawRoads(now);
    // 블랙홀 빌보드: 이름이 보일 만한 거리에서, 지평선의 2000배 → 300배로 다가가면 진짜 모습(광선 추적)으로 바꿔 줌
    {
      const fp = focalPx();
      for (const b of bhList) {
        const v = sub(b.p, ship.p), d = Math.max(len(v), 1), inRange = d < b.r * 5e4 || d < 3e4 * LY || (b.look[0] > 0 && d < 2e10 * LY);
        const a = inRange ? Math.max(0, Math.min(1, (d / b.r - 300) / 1700)) : 0;
        b.bb.visible = a > 0.01; if (!b.bb.visible) continue;
        const R = comp(d), px = Math.min(H * 0.5, Math.max(26, ((b.r * 30) / d) * fp));
        b.bb.position.set(v[0] / d * R, v[1] / d * R, v[2] / d * R);
        const vl = Math.hypot(b.bb.position.x - camera.position.x, b.bb.position.y - camera.position.y, b.bb.position.z - camera.position.z);
        b.bb.scale.setScalar((px / fp) * vl); b.bb.material.opacity = a;
      }
    }
    // 속도선
    const vis = ship.v > 0 ? Math.min(140, Math.max(0, Math.log10(ship.v / 50)) * 7) : 0;
    sMat.opacity = Math.min(0.55, vis / 60);
    const L = Math.min(40, vis * 0.08);
    for (let i = 0; i < NS; i++) {
      const s = sSeed[i]; s[2] += vis * dt;
      if (s[2] > 2) { s[0] = (Math.random() - 0.5) * 60; s[1] = (Math.random() - 0.5) * 60; s[2] = -80; }
      sPos.set([s[0], s[1], s[2], s[0], s[1], s[2] - L], i * 6);
    }
    sGeo.attributes.position.needsUpdate = true;

    // 블랙홀이 가까우면(지평선 반지름의 3000배 안) 장면을 텍스처로 그린 뒤 빛 휘어짐 패스
    let bhA = null, bhD = Infinity;
    for (const b of bodies) if (b.kind === 'bh') { const d = len(sub(b.p, ship.p)) / b.r; if (d < bhD) { bhD = d; bhA = b; } }
    let whA = null, whD = Infinity;
    for (const M of whs) { const d = len(sub(ship.p, M.p)) / M.r; if (d < whD) { whD = d; whA = M; } }
    if (whA && whD < 150) {
      // 웜홀: 짝 입구 자리에서 본 하늘을 큐브맵으로(세 프레임에 한 번) → 목 안쪽에 비침
      whl.ensure(); lens.ensure();
      const u = whl.mat.uniforms;
      if (whl.from !== whA) { whl.from = whA; whl.faces = [0, 1, 2, 3, 4, 5]; whl.done = 0; u.uHave.value = 0; }
      if (!whl.faces.length && now - whl.at > 2000) whl.faces = [0, 1, 2, 3, 4, 5]; // 건너편 자리는 그대로라 가끔만 새로
      if (whl.faces.length) {
        // 프레임마다 2면씩(한꺼번에 6면을 그리면 그 프레임이 끊겼음)
        const cc = whl.cubeCam;
        if (cc.coordinateSystem !== renderer.coordinateSystem) { cc.coordinateSystem = renderer.coordinateSystem; cc.updateCoordinateSystem(); }
        cc.updateMatrixWorld(true);
        placeScene(whA.to.p, whl.cube.width / 2, now);
        for (const f of whl.faces.splice(0, 2)) { renderer.setRenderTarget(whl.cube, f); renderer.render(scene, cc.children[f]); }
        renderer.setRenderTarget(null);
        placeScene(ship.p, focalPx(), now);
        if (!whl.faces.length) { u.uHave.value = 1; whl.at = now; }
      }
      const v = sub(ship.p, whA.p);
      u.uCam.value.set(v[0] / whA.r, v[1] / whA.r, v[2] / whA.r);
      camera.updateMatrixWorld();
      const R = new THREE.Matrix3().setFromMatrix4(camera.matrixWorld);
      u.uRot.value.copy(R); u.uRotT.value.copy(R).transpose();
      u.uTan.value = Math.tan((camera.fov * DEG) / 2); u.uAspect.value = camera.aspect; u.uScene.value = lens.rt.texture;
      renderer.setRenderTarget(lens.rt); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.render(whl.scene, lens.cam);
    } else if (bhA && bhD < 3000) {
      lens.ensure();
      const v = sub(ship.p, bhA.p).map((x) => x / bhA.r);
      // 블랙홀 좌표: y = 원반 축
      const yA = bhA.axis, xA = norm(cross(yA, Math.abs(yA[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), zA = cross(xA, yA);
      const Bt = new THREE.Matrix3().set(xA[0], xA[1], xA[2], yA[0], yA[1], yA[2], zA[0], zA[1], zA[2]); // 적도 → 블랙홀
      const cam = new THREE.Matrix3().setFromMatrix4(camera.matrixWorld);
      const R = Bt.clone().multiply(cam), u = lens.mat.uniforms;
      u.uCam.value.set(xA[0] * v[0] + xA[1] * v[1] + xA[2] * v[2], yA[0] * v[0] + yA[1] * v[1] + yA[2] * v[2], zA[0] * v[0] + zA[1] * v[1] + zA[2] * v[2]);
      u.uRot.value.copy(R); u.uRotT.value.copy(R).transpose();
      u.uTan.value = Math.tan((camera.fov * DEG) / 2); u.uAspect.value = camera.aspect; u.uTime.value = now / 1000;
      [u.uDisk.value, u.uHot.value, u.uJet.value] = bhA.look;
      renderer.setRenderTarget(lens.rt); renderer.render(scene, camera);
      // 광선 추적은 무거워서, 느려지면(초당 25장 아래) 낮은 해상도로 계산하고 늘려 보여줌
      if (fpsEma > 0.04) lens.scale = Math.max(0.35, lens.scale * 0.97); else if (fpsEma < 0.025) lens.scale = Math.min(1, lens.scale * 1.01);
      if (lens.scale > 0.95) { renderer.setRenderTarget(null); renderer.render(lens.scene, lens.cam); }
      else { lens.ensureLow(); renderer.setRenderTarget(lens.low); renderer.render(lens.scene, lens.cam); renderer.setRenderTarget(null); renderer.render(lens.blitScene, lens.cam); }
    } else renderer.render(scene, camera);
    drawLabels(appMag);
    drawHud();
    raf = requestAnimationFrame(frame);
  }

  // 이름표: 행성·태양·목적지·밝게 보이는 별·은하·성운 중 보이는 것만, 겹치지 않게
  const pv = new THREE.Vector3();
  function screenOf(p) {
    const d = Math.max(len(sub(p, ship.p)), 1), rp = render(p, comp(d), d);
    pv.set(...rp).project(camera);
    if (pv.z > 1 || pv.z < -1) return null;
    return [(pv.x * 0.5 + 0.5) * W, (-pv.y * 0.5 + 0.5) * H, d];
  }
  let labTick = 0;
  function drawLabels(appMag) {
    if (++labTick % 2) return; // 이름표는 두 프레임에 한 번
    const cand = [], exoNear = [];
    const fp = focalPx();
    for (const b of bodies) {
      if (b.kind === 'star') continue;
      if (b.kind === 'exo') { const d = len(sub(b.p, ship.p)); if (d < 300 * LY) exoNear.push([d, b]); continue; }
      const d = len(sub(b.p, ship.p));
      let score;
      if (b.kind === 'planet' || b.kind === 'sun') score = d < 200 * AU ? 100 + (b.r / d) * fp : (b.kind === 'sun' && d < 30 * LY ? 50 : -1);
      else if (b.kind === 'probe') score = d < 400 * AU ? 70 : -1;
      else if (b.kind === 'sat') score = d < 3e7 ? 85 : -1;
      else if (b.kind === 'dso' && d < 4000 * LY) score = 26 - d / LY / 400; // 가까운 성운·성단·펄서는 작아도 이름 표시
      else if (b.kind === 'wh') score = d < 3e11 ? 90 : d < 2 * LY ? 34 : -1;
      else if (b.kind === 'bubble') score = len(ship.p) > 3e10 * LY ? 80 : -1;
      else if (b.kind === 'gate') score = roadsOn && len(ship.p) < 400 * AU ? 75 : -1;
      else if (b.kind === 'road') score = !roadsOn ? -1 : b.road.star ? (len(ship.p) > 300 * AU && len(ship.p) < 80 * LY && d < 25 * LY ? 40 : -1) : (len(ship.p) < 120 * AU && d < 40 * AU ? 42 : -1);
      else if (b.kind === 'bh') score = d < b.r * 5e4 ? 95 : d < 3e4 * LY ? 24 : b.look[0] > 0 && d < 2e10 * LY ? 12 : -1;
      else { const px = (b.r / d) * fp; score = (b.kind === 'deep' || b.kind === 'galaxy' ? px > 6 && px < W * 1.5 : px > 3) ? 20 + Math.min(60, px / 4) - (b.kind === 'deep' ? 15 : 0) : -1; }
      if (b === ship.target) score = 1000;
      if (score > 0) cand.push([score, b]);
    }
    if (stars) {
      appMag.sort((a, b) => a[0] - b[0]);
      const byIdx = new Map(); for (const b of bodies) if (b.si != null) byIdx.set(b.si, b);
      for (const [m, i] of appMag.slice(0, 40)) { const b = byIdx.get(i); if (b && b !== ship.target) cand.push([40 - m * 4, b]); }
      if (ship.target && ship.target.si != null) cand.push([1000, ship.target]);
    }
    // 가까운 외계 행성계 6곳
    exoNear.sort((a, b) => a[0] - b[0]);
    for (const [d, b] of exoNear.slice(0, 6)) if (b !== ship.target) cand.push([30 - d / LY / 20, b]);
    cand.sort((a, b) => b[0] - a[0]);
    // 행성·태양 뒤에 가려진 이름은 빼기
    const occ = [];
    for (const b of bodies) {
      if (b.kind !== 'planet' && b.kind !== 'sun') continue;
      const v = sub(b.p, ship.p), d = len(v);
      if ((b.r / d) * fp > 2) occ.push([norm(v), d, Math.asin(Math.min(1, b.r / d)), b]);
    }
    const hiddenBehind = (b) => {
      if (!occ.length) return false;
      const v = sub(b.p, ship.p), d = len(v), u = norm(v);
      return occ.some(([o, od, ang, ob]) => ob !== b && od < d && Math.acos(Math.max(-1, Math.min(1, o[0] * u[0] + o[1] * u[1] + o[2] * u[2]))) < ang);
    };
    const boxes = []; shown = [];
    let k = 0;
    for (const [, b] of cand) {
      if (k >= labPool.length) break;
      const s = screenOf(b.p); if (!s || hiddenBehind(b)) continue;
      const [x, y, d] = s;
      if (x < -40 || x > W + 40 || y < 30 || y > H - (root.classList.contains('clean') ? 16 : 90)) continue;
      const w = 130, rpx = (b.r / d) * fp;
      const ly = y - Math.min(rpx, H * 0.4) - 6;
      if (boxes.some((q) => Math.abs(q[0] - x) < w * 0.75 && Math.abs(q[1] - ly) < 15)) continue;
      boxes.push([x, ly]); shown.push([x, y, b]);
      const L = labPool[k++]; L.b = b;
      const txt = `${b.name}<small>${fmtDist(Math.max(0, d - (b.kind === 'planet' || b.kind === 'sun' ? b.r : 0)))}</small>`;
      if (L.txt !== txt) { L.el.innerHTML = txt; L.txt = txt; }
      L.el.classList.toggle('tg', b === ship.target);
      L.el.style.transform = `translate(${x}px,${ly}px) translate(-50%,-100%)`; L.el.style.opacity = '1';
    }
    for (; k < labPool.length; k++) { labPool[k].el.style.opacity = '0'; labPool[k].b = null; }
    // 화면 밖 목적지: 가장자리 화살표
    const ar = $('.fl-arrow');
    if (ship.target) {
      const dir = norm(sub(ship.target.p, ship.p));
      const v = new THREE.Vector3(...dir).applyQuaternion(ship.q.clone().invert());
      const onScreen = shown.some((s) => s[2] === ship.target) && v.z < 0;
      if (!onScreen) {
        const a = Math.atan2(-v.y, v.x), cx = W / 2, cy = H / 2, rr = Math.min(W, H) * 0.36;
        ar.hidden = false; ar.style.transform = `translate(${cx + Math.cos(a) * rr - 9}px,${cy + Math.sin(a) * rr - 8}px) rotate(${a + Math.PI / 2}rad)`;
      } else ar.hidden = true;
    } else ar.hidden = true;
  }

  // 위치 설명: 어디쯤 와 있는지 (큰 구조 → 작은 구조)
  function whereText() {
    const dSun = len(ship.p), dGC = len(sub(ship.p, GC));
    if (dSun > RC) return `관측 가능한 우주 밖 · 가설의 공간 · 지구에서 ${fmtDist(dSun)}`;
    if (dSun < 60 * AU) return `태양계 · 태양에서 ${fmtDist(dSun)}`;
    if (dSun < 2 * LY) return `태양계 바깥(오르트 구름) · 태양에서 ${fmtDist(dSun)}`;
    if (dGC < 60000 * LY) return `우리은하 · 태양에서 ${fmtDist(dSun)} · 은하 중심에서 ${fmtDist(dGC)}`;
    if (dGC < 200000 * LY) return `우리은하 바로 바깥 · 은하 중심에서 ${fmtDist(dGC)} · 지구에서 ${fmtDist(dSun)}`;
    let best = null, bd = Infinity;
    for (const b of bodies) if ((b.kind === 'galaxy' && b.r > 1) || b.kind === 'deep') { const d = len(sub(b.p, ship.p)) / b.r; if (d < bd && d < 1) { bd = d; best = b; } }
    if (best) return `${best.name} 근처 · 지구에서 ${fmtDist(dSun)}`;
    if (dSun < 5 * MLY) return `국부은하군 · 지구에서 ${fmtDist(dSun)}`;
    return `은하 사이 공간 · 지구에서 ${fmtDist(dSun)}`;
  }
  let hudTick = 0;
  function drawHud() {
    if (++hudTick % 6) return;
    $('.l1').innerHTML = `<b>${fmtSpeed(ship.v)}</b>${ship.auto ? ' · 자동 비행' : ''} · ${whereText()}`;
    const t = ship.target;
    if (t) {
      const d = len(sub(t.p, ship.p)) - (t.kind === 'planet' || t.kind === 'sun' ? t.r : 0);
      const eta = ship.auto ? null : ship.v > 0 ? d / ship.v : Infinity;
      $('.l2').innerHTML = `목적지 <b>${t.name}</b> · ${fmtDist(Math.max(0, d))}${eta != null && isFinite(eta) ? ' · 이 속도로 ' + fmtTime(eta) : ''}${d > 0 ? ` · 빛으로 ${fmtTime(d / C)}` : ''}`;
    } else $('.l2').textContent = '목적지 없음 — 이름을 탭하거나 [목적지]를 눌러요';
    const nb = nearInfo.b;
    const nName = nb ? (nb.name || stars?.names[nb.si] || '별') : '';
    $('.l3').textContent = (nb && isFinite(nearInfo.d) ? `가장 가까운 천체 · ${nName.replace(/ \(.*\)$/, '')} ${fmtDist(Math.max(0, nearInfo.d))}` : '')
      + (satInfo ? ` · 위성 ${(satInfo.active + satInfo.station + satInfo.starlink).toLocaleString('ko-KR')}(스타링크 ${satInfo.starlink.toLocaleString('ko-KR')}) · 우주 쓰레기 ${satInfo.debris.toLocaleString('ko-KR')}` : '');
    $('.thr-v').textContent = ship.auto ? '자동' : fmtSpeed(thrToV(ship.thr));
  }

  // ── 목적지에 따라 할 수 있는 것(가까이 보기·블랙홀·비행 계획·멀티버스…) ──
  const act = (kind, data) => onAction?.(kind, data);
  let actSig = '';
  function updateActs() {
    const t = ship.target, L = [];
    if (t) {
      if (t.kind === 'planet') {
        if (t === earth) L.push(['지구로 들어가기 · 위성·우주 쓰레기·근접 소행성', () => act('enterEarth', {})]);
        L.push([`${t.name} 가까이 보기`, () => act('planet3d', { name: t.name })]);
        const fromP = nearestPlanetName();
        if (!ship.road && len(ship.p) < 300 * AU && fromP !== t.name) { const pth = roadPath(fromP, t.name); if (pth) L.push([`우주 도로로 가기 · ${pth.hops}구간`, () => goByRoad(t)]); }
        if (!t.moon) {
          let from = '지구', bd = Infinity;
          for (const b of bodies) if (b.kind === 'planet' && !b.moon && b !== t) { const d = len(sub(b.p, ship.p)); if (d < bd) { bd = d; from = b.name; } }
          L.push([`비행 계획 ${from}→${t.name}`, () => act('mission', { from, to: t.name })]);
        }
      }
      if (t.kind === 'sun') L.push(['태양계 3D', () => act('solar3d', {})]);
      if (t.kind === 'exo') L.push(['행성계 3D', () => act('system3d', { name: t.name })]);
      if (t.starNode && !ship.road && len(sub(t.p, ship.p)) > stopDist(t) * 3 && roadRouteFor(t)) L.push(['성간 도로로 가기', () => goByRoad(t)]);
      if ((t.kind === 'planet' || t.kind === 'sun') && len(ship.p) > 300 * AU && !ship.road && roadRouteFor(t)) L.push(['성간 도로로 돌아가기', () => goByRoad(t)]);
      if (ship.road) L.push(['도로 말고 곧장 가기', () => go(t)]);
      if (t.kind === 'bh' && len(sub(t.p, ship.p)) > t.r * 3000) L.push(['블랙홀 안내', () => toast(`${t.name} — 직접 날아가서 가까이(사건의 지평선의 수천 배 안) 가면 빛이 휘는 진짜 모습이 보여요 · ${t.sub}`)]);
      if (GIANTS.has(t.name)) L.push(['실제 크기 비교 3D', () => act('giant', { name: t.name, ly: t.ly || len(t.p) / LY })]);
    }
    if (t !== earth && len(sub(earth.p, ship.p)) < 1e9) L.push(['지구로 들어가기', () => act('enterEarth', {})]);
    { // 블랙홀 가까이(지평선 반지름 300배 안)면 탈출 버튼
      let nb = null, nd = Infinity;
      for (const b of bodies) if (b.kind === 'bh') { const d = len(sub(b.p, ship.p)) / b.r; if (d < nd) { nd = d; nb = b; } }
      if (nb && nd < 300 && !ship.escape) L.unshift([`블랙홀에서 빠져나가기 (지평선 ${Math.round(nd)}배)`, () => {
        ship.auto = false; ship.road = null; route = null; $('.b-auto').classList.remove('on');
        ship.escape = nb; ship.v = Math.max(ship.v, nb.r * 0.5); ship.vd = norm(sub(ship.p, nb.p)); toast('탈출 비행 — 바깥쪽으로 전속력');
        updateActs();
      }]);
    }
    { // 웜홀 가까이(목 반지름 80배 안)면 통과 버튼 — 고른 웜홀이 먼저
      const near = whs.map((M) => [len(sub(M.p, ship.p)) / M.r, M]).filter(([d]) => d < 80).sort((x, y) => (y[1] === t) - (x[1] === t) || x[0] - y[0]);
      for (const [, M] of near.slice(0, 2).reverse()) if (ship.through !== M) L.unshift([`웜홀 통과하기 → ${M.to.at}`, () => {
        ship.auto = false; ship.road = null; route = null; ship.escape = null; $('.b-auto').classList.remove('on');
        ship.through = M; ship.target = M; toast('웜홀 목으로 들어가요 — 안쪽에 건너편 우주가 비쳐요'); updateActs();
      }]);
      if (t && t.kind === 'wh' && !near.some(([, M]) => M === t)) L.push([`웜홀 건너편: ${t.to.at}`, () => toast(t.sub)]);
    }
    if (!ship.road && len(ship.p) < 300 * AU && gates.size) L.push([`태양계 나가기 · 출구 ${gates.size}곳`, () => { destBox.hidden = false; destIn.value = '태양계 출구'; renderDest(); }]);
    if (!ship.road && !ship.escape) { const nr = nearestRoad(); if (nr) L.push([`가까운 도로 타기 · ${nr.label.name}`, () => boardRoad(nr)]); }
    if (route) {
      L.push(['다음 경유지 ▸', () => routeNext()]);
      L.push(['실제 궤적 재현', () => act('journeys', { id: route.m.id })]);
      L.push(['따라가기 그만', () => { route = null; updateActs(); }]);
    }
    if (t && t.kind === 'bubble') L.push([`거품 우주 ${t.name.slice(-8)} 들어가기 (가설)`, () => act('multiverse', { gate: 'bubble', seed: t.seed })]);
    if (len(ship.p) > 3e10 * LY && (!t || t.kind !== 'bubble')) {
      let nb = bubbles[0], nd = Infinity; for (const b of bubbles) { const d = len(sub(b.p, ship.p)); if (d < nd) { nd = d; nb = b; } }
      L.push([`가까운 거품 우주로 · ${nb.name.slice(-8)}`, () => go(nb)]);
      L.push(['멀티버스 문 열기', () => act('multiverse', {})]);
    }
    if (len(ship.p) > RC) L.push(['우리 우주로 돌아가기', () => go(earth)]);
    const sig = L.map((x) => x[0]).join('|');
    if (sig === actSig) return; actSig = sig;
    const box = $('.fl-act'); box.innerHTML = '';
    for (const [label, fn] of L) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; box.appendChild(b); }
  }
  // 탐사선 따라가기: 실제 탐사선이 들른 행성을 차례로(날짜·사건 안내) → 지금 그 탐사선이 있는 곳까지
  let route = null;
  function startRoute(m) {
    const steps = [];
    for (const [date, base, text] of m.way) { const b = typeof base === 'string' ? bodies.find((x) => x.name === base) : null; if (b) steps.push({ b, text: `${date} · ${text}` }); }
    const pb = bodies.find((x) => x.kind === 'probe' && x.name === m.probe);
    if (pb) steps.push({ b: pb, text: `지금 ${m.probe} — ${pb.sub}` });
    if (!steps.length) return;
    route = { m, steps, i: 0 };
    toast(`${m.name} 따라가기 · 경유지 ${steps.length}곳`);
    go(steps[0].b);
  }
  function routeArrived() {
    const st = route.steps[route.i];
    toast(`${route.m.name} · ${st.text}`);
    if (route.i >= route.steps.length - 1) {
      const ev = route.m.events || [];
      ev.slice(-3).forEach(([d, t], k) => setTimeout(() => { if (!dead) toast(`${d} · ${t}`); }, 3200 * (k + 1)));
      route = null; return;
    }
    const cur = route;
    setTimeout(() => { if (!dead && route === cur) routeNext(); }, 3500);
  }
  function routeNext() { if (!route) return; route.i = Math.min(route.i + 1, route.steps.length - 1); go(route.steps[route.i].b); updateActs(); }

  // ── 메뉴(≡): 탐사선 따라가기 · 오늘의 우주 · 밤하늘 · 3D 은하 · 소리 ──
  const menu = $('.fl-menu');
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) menu.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  function renderMenu() {
    const items = [
      ['h', '탐사선 따라가기'],
      ...MISSIONS.map((m) => [m.name, () => startRoute(m), m.way.map((w) => (w[1] === 'pluto' ? '명왕성' : w[1])).filter((x) => typeof x === 'string').join(' → ')]),
      ['멀티버스 공간으로', () => go(bubbles[0]), '관측 가능한 우주 밖 · 거품 우주들(가설)'],
      ['h', '우주 화면'],
      ['오늘의 우주', () => act('today'), '오늘의 천문 사진·뉴스·오늘 밤 하늘'],
      ['밤하늘', () => act('sky'), '내 위치에서 지금 올려다본 하늘'],
      ['3D 은하', () => { const dS = len(ship.p), dG = len(sub(ship.p, GC)); act('g3', { preset: dS < 3000 * LY ? 'sun' : dG < 2e5 * LY ? 'mw' : dS < 6e6 * LY ? 'lg' : 'cosmos' }); }, '지금 있는 곳의 은하·국부은하군 3D 모형'],
      [roadsOn ? '우주 도로 숨기기' : '우주 도로 보이기', () => { roadsOn = !roadsOn; try { localStorage.setItem('momentum.flight.roads', roadsOn ? '1' : '0'); } catch { /* */ } }, '이웃 행성끼리 잇는 길 · 지구–달'],
      [roadPref ? '도로 우선 비행 끄기' : '도로 우선 비행 켜기', () => { roadPref = !roadPref; try { localStorage.setItem('momentum.flight.roadpref', roadPref ? '1' : '0'); } catch { /* */ } toast(roadPref ? '목적지를 고르면 도로가 있으면 도로로 가요' : '목적지로 곧장 가요'); }, '목적지를 고르면 도로가 있으면 도로를 타고 가기'],
      ['소리 켜기/끄기', () => act('sound'), '펄서·플라스마·블랙홀 소리'],
      ['지도로 보기', () => destroy(), '2D 우주 지도(우주선 자리 표시)'],
    ];
    menu.innerHTML = '';
    for (const [a, fn, sub2] of items) {
      if (a === 'h') { const d = document.createElement('div'); d.className = 'h'; d.textContent = fn; menu.appendChild(d); continue; }
      const b = document.createElement('button'); b.innerHTML = `${a}${sub2 ? `<small>${sub2}</small>` : ''}`;
      b.onclick = () => { menu.hidden = true; fn(); }; menu.appendChild(b);
    }
  }
  $('.fl-mbtn').onclick = () => { menu.hidden = !menu.hidden; if (!menu.hidden) renderMenu(); };
  const actT = setInterval(() => { if (!dead) updateActs(); }, 700);
  disposers.push(() => clearInterval(actT));

  raf = requestAnimationFrame(frame);
  if (import.meta.env?.DEV) { root.__ship = ship; root.__scene = scene; } // 개발 서버에서만(움직임 확인용)
  // 셰이더 미리 준비: 처음 보이는 순간(블랙홀·웜홀 렌즈, 출구 고리 등) 셰이더를 만드느라 멈칫하던 것 — 시작 3초 뒤 한가할 때
  setTimeout(() => {
    if (dead) return;
    (window.requestIdleCallback || ((f) => setTimeout(f, 0)))(() => {
      if (dead) return;
      try {
        lens.ensure(); whl.ensure();
        const warm = renderer.compileAsync ? (sc, cam) => renderer.compileAsync(sc, cam).catch(() => {}) : (sc, cam) => renderer.compile(sc, cam);
        const hid = []; scene.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } });
        warm(scene, camera); hid.forEach((o) => { o.visible = false; });
        warm(lens.scene, lens.cam); warm(whl.scene, lens.cam);
      } catch { /* 미리 못 해도 처음 쓸 때 만들어짐 */ }
    });
  }, 3000);
  function destroy() {
    if (dead) return; dead = true; cancelAnimationFrame(raf); ro.disconnect();
    scene.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.uniforms?.map?.value?.dispose?.(); m.dispose(); }); });
    const st = snapshot(); saveShip(st);
    disposers.forEach((f) => f()); renderer.dispose(); root.remove(); onClose?.({ ...shipOnMap(st), where: whereText() });
  }
  $('.fl-close').onclick = () => { destroy(); onExit?.(); };
  $('.b-map').onclick = destroy;
  return { destroy };
}
