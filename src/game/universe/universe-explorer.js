/**
 * 우리 우주 탐험 — Momentum 숨겨진 게임
 *
 * 지구에서 출발해 관측 가능한 우주 끝까지 줌아웃하며 12개 지점을 발견하는 게임.
 * 의존성 없음 (Vanilla JS + Canvas 2D). 어떤 프레임워크에도 붙일 수 있음.
 *
 *   import { mountUniverseExplorer } from './universe-explorer.js';
 *   const game = mountUniverseExplorer(document.getElementById('host'), {
 *     onClose: () => game.destroy(),
 *     storageKey: 'momentum.universe.v1',
 *   });
 */


import { createEarthRenderer, solarElevation } from './earth.js';
import sdfUrl from './earth-sdf.webp';
import { createEarthGL, canUseWebGL } from './earth-gl.js';
import { earthSeason, PERIOD_DAYS } from './planets.js';
import { MOONS, PLANET_INFO, moonStates } from './moons.js';
import { SYSTEMS, exoStates, catalogToSystem, linkFeatured, teffColor } from './exoplanets.js';
import catalogUrl from './exo-catalog.json?url';
import skyUrl from './sky-catalog.json?url';
import { loadShip, shipOnMap } from './flight-state.js';
import { loadDeepStars, deepSpect, starId, bvRgb } from './deep-stars.js';
import { createGaiaTiles, bpColorKo } from './gaia-tiles.js';
import { createSatellites, azKo } from './sats.js';
import { createSound } from './sound.js';
import { photoTitle, getPhoto } from './photos.js';
import { loadSmallBodies, CLASS_KO, CLASS_COL, diamKm, orbitLine, jdNow } from './small-bodies.js';
import dayUrl from './earth-day.webp';
import reliefUrl from './earth-relief.webp';
import day2kUrl from './earth-day-2k.webp';
import relief2kUrl from './earth-relief-2k.webp';
import moonUrl from './moon-map.webp';
import { loadDepth, nearestStation, drawStations } from './ux-subway.js';
import { loadNeo, neoList, drawNeo, sizeText, whenText, LD_AU } from './neo.js';
// 실제 크기 비교(3D)가 있는 거대한 별
const GIANT_NAMES = new Set(['스티븐슨 2-18', 'UY 방패자리', '에타 카리나이']);
import { LY, AU, MLY, R_OBS, C, DEG, S_MIN, S_MAX, S_START, clamp, smooth, band, P, TODAY, SUN, skyPosM, MOON, GC, ANDROMEDA, M33, LMC, SMC, LG_CENTER, VIRGO, GA, LANI, camAt, LEVELS } from './ux-consts.js';
import { buildWorld } from './ux-world.js';
import { fmtKo, fmtLy, fmtMly, PLANET_PHYS, MOON_TEMP, DSO_KO, DEEP_KO, starTypeKo, fmtLength, fmtLightTime, fmtDuration } from './ux-format.js';
import { STYLE_ID, CSS } from './ux-style.js';

// ───────────────────────── 메인 ─────────────────────────
export function mountUniverseExplorer(container, opts = {}) {
  const { onClose, storageKey = 'momentum.universe.v1', location: fixedLocation, geolocate = true } = opts;

  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID; st.textContent = CSS;
    document.head.appendChild(st);
  }
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';

  const root = document.createElement('div');
  root.className = 'mu-root';
  root.innerHTML = `
    <canvas class="mu-canvas"></canvas>
    <canvas class="mu-canvas mu-overlay"></canvas>
    <div class="mu-top mu-frame">
      <div class="mu-title"><span class="mu-step"></span><span class="mu-name"></span></div>
      <div class="mu-desc"></div>
      <div class="mu-where"></div>
    </div>
    <button class="mu-close" aria-label="닫기">✕</button>
    <button class="mu-3d mu-g3" hidden aria-label="3D로 은하 보기">3D</button>
    <button class="mu-3d mu-ship" aria-label="우주선 타기" title="조종석에 앉아 어디든 직접 날아가 보기">SHIP</button>
    <button class="mu-3d mu-plan" aria-label="비행 계획" title="행성에서 행성으로 — 출발일·연료 계산과 스윙바이">PLAN</button>
    <button class="mu-3d mu-trip" hidden aria-label="탐사선 여행" title="보이저·뉴호라이즌스가 실제로 날아간 길">TRIP</button>
    <button class="mu-3d mu-today" aria-label="오늘의 우주" title="오늘의 천문 사진 · 우주 뉴스 · 오늘 밤 하늘">NEWS</button>
    <button class="mu-3d mu-find" aria-label="천체 찾기" title="이름으로 천체 찾기">찾기</button>
    <div class="mu-findbox mu-frame" hidden><input type="search" placeholder="천체 이름 (예: 트라피스트, 시리우스, M87)" autocomplete="off"><div class="mu-findlist"></div></div>
    <button class="mu-3d mu-sky" hidden aria-label="밤하늘 모드" title="내 위치에서 지금 올려다본 하늘">SKY</button>
    <button class="mu-3d mu-multi" hidden aria-label="멀티버스" title="관측 가능한 우주 너머 — 실제 물리 가설로 가 보는 다른 우주들">MULTI</button>
    <div class="mu-photo mu-frame" hidden><img alt=""><span></span></div>
    <button class="mu-warp" hidden>▶▶ 광속 이동</button>
    <button class="mu-3d mu-snd" aria-label="소리 켜기" title="우주 소리 (펄서·플라스마·블랙홀)">♪</button>
    <button class="mu-3d mu-more" hidden aria-label="Gaia 별 약 985만 개 켜기" title="Gaia DR3 별 약 985만 개 (보이는 곳만 받기)">G★</button>
    <div class="mu-toast mu-frame"></div>
    <div class="mu-hint mu-frame">드래그로 이동 · 핀치·휠로 가리킨 곳 확대 · 두 번 탭하면 그곳으로</div>
    <div class="mu-bottom">
      <div class="mu-scalebar" aria-label="축척"><span class="mu-sb-lab"></span><span class="mu-sb-bar"></span></div>
      <button class="mu-citybtn" hidden aria-label="3D 건물 보기">3D 건물</button>
      <button class="mu-tiltbtn" hidden aria-label="지구 기울여 보기">2D</button>
      <button class="mu-neobtn" hidden aria-label="지구 근접 소행성">근접 소행성</button>
      <div class="mu-neop" hidden></div>
      <div class="mu-focusbar" hidden>
        <button class="mu-back">← 태양계로</button>
        <button class="mu-speed">SPD · 1초=1시간</button>
        <button class="mu-sys3d" hidden>3D로 보기</button>
      </div>
      <div class="mu-credit" hidden>위성 영상: <a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless - https://s2maps.eu</a> by <a href="https://eox.at" target="_blank" rel="noopener">EOX IT Services GmbH</a> (Contains modified Copernicus Sentinel data 2024, 일부 2016) · CC BY-NC-SA 4.0 · 지형 음영: AWS Terrain Tiles (SRTM 등) · 야경: NASA Black Marble · 구름: NASA GIBS VIIRS (어제 영상) · 도로: <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 기여자 · 지하철역 깊이: 서울교통공사(공공누리 1유형)</div>
      <div class="mu-lvtext"></div>
      <div class="mu-controls">
        <button data-zoom="-1" aria-label="가까이">＋</button>
        <div class="mu-ladder" role="slider" aria-label="배율 (1~12단계)"><div class="mu-lvmark"></div>${LEVELS.map((l, i) => `<button class="mu-lv" data-i="${i}" title="${l.name}" tabindex="-1">${i + 1}</button>`).join('')}</div>
        <button data-zoom="1" aria-label="멀리">－</button>
        <button class="mu-home" aria-label="지구로 귀환">⌂</button>
      </div>
    </div>
    <div class="mu-modal" hidden>
      <div class="mu-card mu-frame">
        <h2>// 우리 우주 주소 완성</h2>
        <p class="mu-time"></p>
        <div class="mu-addr"></div>
        <button class="primary mu-go-home">지구로 귀환</button>
        <button class="mu-stay">더 둘러보기</button>
        <button class="mu-reset">기록 초기화하고 처음부터</button>
      </div>
    </div>`;
  container.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const canvas = $('.mu-canvas');
  const overlay = $('.mu-overlay');
  const baseCtx = canvas.getContext('2d');
  const octx = overlay.getContext('2d');
  let ctx = baseCtx; // 지구보다 위에 그릴 것은 octx 로 바꿔서 그린다
  const ui = {
    step: $('.mu-step'), name: $('.mu-name'), desc: $('.mu-desc'),
    ladder: $('.mu-ladder'), lvMark: $('.mu-lvmark'), lvText: $('.mu-lvtext'), sbBar: $('.mu-sb-bar'), sbLab: $('.mu-sb-lab'), sb: $('.mu-scalebar'), where: $('.mu-where'),
    credit: $('.mu-credit'), toast: $('.mu-toast'), focusbar: $('.mu-focusbar'), speed: $('.mu-speed'), hint: $('.mu-hint'), modal: $('.mu-modal'), time: $('.mu-time'), addr: $('.mu-addr'),
  };

  const world = buildWorld();
  // 전체 외계 행성계 카탈로그(비동기)
  let catalog = null; // { rows, x, y, groups: Map(color → idx[]) }
  const sysCache = new Map(); // 카탈로그 행성계 모델 캐시
  let nearCtx = null; // 자동 상세 보기 중인(화면 중앙 근처) 행성/행성계
  // 별·외계 행성 목록은 지구가 먼저 뜬 뒤(또는 멀리 나갈 때) 받는다 — 첫 화면을 빠르게
  let catalogsAsked = false;
  let sky = null; // 실제 별 목록(아래 loadCatalogs에서 채움)
  function loadCatalogs() {
  if (catalogsAsked) return; catalogsAsked = true;
  fetch(catalogUrl).then((r) => r.json()).then((rows) => {
    if (destroyed) return;
    const byName = new Map(rows.map((r) => [r[0], r]));
    linkFeatured(byName);
    const featuredNames = new Set(SYSTEMS.map((q) => q.catalog));
    const x = new Float64Array(rows.length), y = new Float64Array(rows.length);
    const groups = new Map();
    rows.forEach((r, i) => {
      const p = skyPosM(r[1], r[2], r[3] * LY);
      x[i] = p[0]; y[i] = p[1];
      const col = `rgba(${teffColor(r[4])},0.9)`;
      if (!groups.has(col)) groups.set(col, []);
      groups.get(col).push(i);
    });
    const nPlanets = rows.reduce((a, r) => a + r[7].length, 0);
    catalog = { rows, x, y, groups, featuredNames, nPlanets };
  }).catch(() => { /* 오프라인 등 — 추천 행성계 5곳만 표시 */ });
  // 실제 별(AT-HYG v3.2 · Gaia DR3 거리) + 성운·성단·블랙홀·펄서
  fetch(skyUrl).then((r) => r.json()).then((d) => {
    if (destroyed) return;
    const n = d.stars.length;
    const x = new Float64Array(n), y = new Float64Array(n);
    const buckets = new Map();
    d.stars.forEach((r, i) => {
      const p = skyPosM(r[2], r[3], r[4] * LY);
      x[i] = p[0]; y[i] = p[1];
      const bv = r[7] == null ? 0.6 : r[7];
      const teff = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
      const am = r[6] == null ? 2 : r[6];
      const size = am <= -5 ? 3.2 : am <= -2 ? 2.6 : am <= 1 ? 2.1 : am <= 4 ? 1.6 : 1.2;
      const key = `${teffColor(teff)}|${size}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(i);
    });
    const dso = d.dso.map(([name, kind, ra, dec, ly, desc]) => ({ name, kind, ly, desc, radec: [ra, dec], pos: skyPosM(ra, dec, ly * LY) }));
    sky = { rows: d.stars, con: d.con, conKeys: d.conKeys || Object.keys(d.con), x, y, buckets: [...buckets].map(([k, idx]) => { const [rgb, sz] = k.split('|'); return { rgb, size: +sz, idx }; }), dso };
  }).catch(() => {});
  }
  setTimeout(() => { if (!destroyed) loadCatalogs(); }, 1500);
  // 맨눈 밖의 별: 기본 약 11만 개(이웃 별 단계에서 자동) + Gaia DR3 약 985만 개(보이는 구역만 받기)
  const starLayers = []; // { d, x, y (광년, 월드), cb, box? }
  let deepReq = false, deepA = 0, layerVer = 0, gaiaOn = false;
  const g3Listeners = new Set();
  // 색 팔레트(B-V 32단계) · 밝기(등급 → 빛의 양)
  const BV_PAL = new Float32Array(32 * 3);
  for (let k = 0; k < 32; k++) { const [r, g, b] = bvRgb(-0.4 + (k / 31) * 2.4); BV_PAL[k * 3] = r / 255; BV_PAL[k * 3 + 1] = g / 255; BV_PAL[k * 3 + 2] = b / 255; }
  const FLUX = new Float32Array(256);
  for (let m = 0; m < 256; m++) FLUX[m] = Math.min(2.5, Math.pow(10, -0.4 * (m / 10 - 7.2)));
  const sunLyX = SUN[0] / LY, sunLyY = SUN[1] / LY;
  function addStarLayer(d) {
    const x = new Float32Array(d.N), y = new Float32Array(d.N), cb = new Uint8Array(d.N);
    for (let i = 0; i < d.N; i++) {
      if (d.gaia) { x[i] = sunLyX + d.ex[i]; y[i] = sunLyY + d.ey[i]; }
      else { const p = skyPosM(d.ra[i], d.dec[i], d.ly[i] * LY); x[i] = p[0] / LY; y[i] = p[1] / LY; } // 광년 단위(Float32 정밀도)
      cb[i] = Math.max(0, Math.min(31, Math.round(((d.bv[i] / 50 + 0.4) / 2.4) * 31)));
    }
    const L = { d, x, y, cb, box: d.box ? [sunLyX + d.box[0], sunLyY + d.box[1], sunLyX + d.box[2], sunLyY + d.box[3]] : null };
    starLayers.push(L);
    layerVer++;
    for (const f of g3Listeners) f(d, 'add');
    return L;
  }
  function removeStarLayer(d) {
    const i = starLayers.findIndex((L) => L.d === d);
    if (i >= 0) { starLayers.splice(i, 1); layerVer++; }
    for (const f of g3Listeners) f(d, 'remove');
  }
  function requestDeep() {
    if (deepReq) return;
    deepReq = true;
    loadDeepStars().then((d) => { if (!destroyed) addStarLayer(d); }).catch(() => { deepReq = false; });
  }
  const gaia = createGaiaTiles({ onLoad: (d) => { if (!destroyed && gaiaOn) addStarLayer(d); }, onEvict: (d) => removeStarLayer(d) });
  function toggleGaia() {
    gaiaOn = !gaiaOn;
    btnMore.classList.toggle('on', gaiaOn);
    if (gaiaOn) {
      if (gaia.failed) { gaiaOn = false; btnMore.classList.remove('on'); toast('Gaia 별 목록을 불러올 수 없어요'); return; }
      for (const d of gaia.layers()) if (!starLayers.some((L) => L.d === d)) addStarLayer(d);
      toast(`Gaia DR3 별 ${gaia.total ? gaia.total.toLocaleString('ko-KR') : '약 985만'}개 — 보이는 곳만 받아요. 확대할수록 더 어두운 별까지`);
    } else {
      for (const L of starLayers.slice()) if (L.d.gaia) removeStarLayer(L.d);
      toast('Gaia 별 끔 — 기본 별 약 11만 9천 개만 표시');
    }
  }
  /** 화면 영역(월드 m)에 맞춰 Gaia 칸 요청 */
  function gaiaView(cxw, cyw, halfW, halfH) {
    if (!gaiaOn) return;
    const x = cxw / LY - sunLyX, y = cyw / LY - sunLyY, hw = halfW / LY, hh = halfH / LY;
    gaia.update(x - hw, x + hw, y - hh, y + hh, Math.max(hw, hh) * 0.75);
  }
  const deepCv = document.createElement('canvas');
  const deepCtx = deepCv.getContext('2d');
  let deepImg = null, deepBuf = null, deepAcc = null, deepCacheKey = '';
  function drawDeep(a, camX, camY, mpp) {
    deepA = a;
    if (a > 0.02) gaiaView(camX, camY, (W / 2) * mpp, (H / 2) * mpp);
    if (!starLayers.length || a < 0.02) return;
    const Wd = Math.max(1, Math.round(W * dpr)), Hd = Math.max(1, Math.round(H * dpr));
    const key = `${Wd}|${Hd}|${camX}|${camY}|${mpp}|${layerVer}`;
    if (key !== deepCacheKey) { // 화면이 바뀔 때만 다시 그림 — 빛을 더해 쌓기(빽빽한 곳은 은하수처럼 번짐)
      deepCacheKey = key;
      const Wc = Math.max(1, Math.round(W)), Hc = Math.max(1, Math.round(H));
      if (deepCv.width !== Wc || deepCv.height !== Hc) { deepCv.width = Wc; deepCv.height = Hc; deepImg = null; }
      if (!deepImg) { deepImg = deepCtx.createImageData(Wc, Hc); deepBuf = new Uint32Array(deepImg.data.buffer); deepAcc = new Float32Array(Wc * Hc * 3); }
      deepAcc.fill(0);
      const k = LY / mpp, ox = W / 2, oy = H / 2;
      const cX = camX / LY, cY = camY / LY;
      const vx0 = cX - (W / 2) / k, vx1 = cX + (W / 2) / k, vy0 = cY - (H / 2) / k, vy1 = cY + (H / 2) / k;
      const gLim = gaiaOn ? gaia.magLimit(vx0 - sunLyX, vx1 - sunLyX, vy0 - sunLyY, vy1 - sunLyY) : 255;
      for (const { x, y, cb, d, box } of starLayers) {
        if (box && (box[2] < vx0 || box[0] > vx1 || box[3] < vy0 || box[1] > vy1)) continue; // 화면 밖 칸은 건너뜀
        const mag = d.mag, lim = d.gaia ? gLim : 255;
        for (let i = 0, n = x.length; i < n; i++) {
          if (mag[i] > lim) continue;
          const X = (ox + (x[i] - cX) * k) | 0;
          if (X < 0 || X >= Wc) continue;
          const Y = (oy - (y[i] - cY) * k) | 0;
          if (Y < 0 || Y >= Hc) continue;
          const j = (Y * Wc + X) * 3, f = FLUX[mag[i]], c = cb[i] * 3;
          deepAcc[j] += BV_PAL[c] * f; deepAcc[j + 1] += BV_PAL[c + 1] * f; deepAcc[j + 2] += BV_PAL[c + 2] * f;
        }
      }
      for (let p = 0, n = Wc * Hc; p < n; p++) {
        const j = p * 3, r = deepAcc[j], g = deepAcc[j + 1], b = deepAcc[j + 2];
        if (r + g + b === 0) { deepBuf[p] = 0; continue; }
        const R = 255 * (1 - Math.exp(-r * 1.4)), G = 255 * (1 - Math.exp(-g * 1.4)), B = 255 * (1 - Math.exp(-b * 1.4));
        const A = Math.max(R, G, B);
        deepBuf[p] = ((A << 24) | ((B * 255 / A) << 16) | ((G * 255 / A) << 8) | (R * 255 / A)) >>> 0;
      }
      deepCtx.putImageData(deepImg, 0, 0);
    }
    ctx.globalAlpha = a;
    ctx.drawImage(deepCv, 0, 0, W, H);
  }
  let deepPickCache = { t: 0, px: -1, py: -1, hit: null };
  function pickDeep(px, py, r) {
    if (!starLayers.length || deepA < 0.3) return null;
    const now = performance.now();
    const c = deepPickCache;
    if (c.px === px && c.py === py && now - c.t < 250) return c.hit;
    const [camX, camY] = getCam(s), m = mppAt(s) / LY;
    const cX = camX / LY, cY = camY / LY;
    let best = null, bd = r * r;
    const rx = r * m;
    for (const L of starLayers) {
      const { x, y, box } = L;
      if (box) { const wx = cX + (px - W / 2) * m, wy = cY - (py - H / 2) * m; if (wx < box[0] - rx || wx > box[2] + rx || wy < box[1] - rx || wy > box[3] + rx) continue; }
      for (let i = 0, n = x.length; i < n; i++) {
        const dx = W / 2 + (x[i] - cX) / m - px;
        if (dx > r || dx < -r) continue;
        const dy = H / 2 - (y[i] - cY) / m - py;
        const d2 = dx * dx + dy * dy;
        if (d2 < bd) { bd = d2; best = { L, i }; }
      }
    }
    const hit = best && { deepStar: best, hoverOnly: true, x: W / 2 + (best.L.x[best.i] - cX) / m, y: H / 2 - (best.L.y[best.i] - cY) / m, wx: best.L.x[best.i] * LY, wy: best.L.y[best.i] * LY };
    deepPickCache = { t: now, px, py, hit };
    return hit;
  }
  function deepInfo(d, i) {
    if (d.gaia) {
      const m = d.mag[i] / 10;
      return ['Gaia DR3 별', `${fmtLy(d.ly[i])} · ${bpColorKo(d.bv[i])}`, `G ${m.toFixed(1)}등급 · 망원경으로만 보여요 · 거리는 연주시차 기준`];
    }
    const con = sky ? sky.con[sky.conKeys[d.con[i]]] || '' : '';
    const m = d.mag[i] / 10;
    return [starId(d, i), `${fmtLy(d.ly[i])} · ${starTypeKo(deepSpect(d.sp[i]))}`, `${con ? con + ' · ' : ''}${m.toFixed(1)}등급 · ${m > 8.5 ? '망원경으로만' : '쌍안경으로'} 보여요`];
  }
  const seasonInfo = earthSeason(TODAY);
  // 3D(WebGL2) 지구 — 안 되면 2D 지구로 자동 전환
  let earth = null;
  if (canUseWebGL()) {
    try { earth = createEarthGL(root, { sdfUrl, dayUrl, reliefUrl, day2kUrl, relief2kUrl, moonUrl, before: overlay }); } catch (err) { console.warn('3D 지구 초기화 실패, 2D로 전환', err); }
  }
  if (!earth) earth = createEarthRenderer({ sdfUrl });

  // ── 내 위치 ──
  let destroyed = false;
  // 기본값은 서울. 브라우저 위치 권한이 허용되면 실제 위치로 바꾼다.
  const DEFAULT_LOC = { lat: 37.5665, lon: 126.978, label: '서울', approx: true };
  let myLoc = fixedLocation ? { approx: false, label: '내 위치', ...fixedLocation } : DEFAULT_LOC;
  earth.setView(myLoc.lat, myLoc.lon);
  if (!fixedLocation && geolocate && navigator.geolocation) {
    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (destroyed) return;
          myLoc = { lat: pos.coords.latitude, lon: pos.coords.longitude, label: '내 위치', approx: false };
          earth.setView(myLoc.lat, myLoc.lon);
          toast('위치 신호 수신 완료');
        },
        () => { /* 거부·실패 → 서울 기본값 유지 */ },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 30 * 60 * 1000 },
      );
    } catch { /* 샌드박스 등에서 차단 */ }
  }

  // ── 저장 상태 ──
  const load = () => {
    try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; }
  };
  const save = () => {
    try { localStorage.setItem(storageKey, JSON.stringify(store)); } catch { /* 저장 불가 환경 무시 */ }
  };
  const store = Object.assign({ found: [], bestMs: null }, load());
  const found = new Set(store.found);
  found.add('earth');
  let sessionStart = performance.now();
  let completedThisSession = found.size === LEVELS.length;

  // ── 카메라 상태 ──
  let s = S_START, targetS = S_START, zoomVel = 0;
  let W = 0, H = 0, dpr = 1;
  let raf = 0, last = performance.now();
  let interacted = false;
  // ── 배터리 절약: 가만히 있으면 초당 15장, 느린 폰이면 해상도 자동 낮춤 ──
  let dprCap = 2, lastInput = performance.now(), lastDraw = 0;
  const perf = { t0: performance.now(), n: 0, sum: 0, good: 0, lowered: 0 };
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) root.addEventListener(ev, () => { lastInput = performance.now(); }, { capture: true, passive: true });

  function resize() {
    const r = root.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    canvas.width = overlay.width = Math.round(W * dpr);
    canvas.height = overlay.height = Math.round(H * dpr);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  resize();

  // 태양에서 1광년 넘게 떨어진 곳(다른 별로 날아간 경우)은 그 별의 행성·소천체 자료가 없어서,
  // 별이 보이는 '이웃 별들' 배율(폭 약 1광년)보다 더 확대하지 않아요 — 더 들어가면 별이 사라져 빈 화면이 되고,
  // 계속 확대하면 지구 쪽으로 끌려와 태양계가 나오던 것도 막아요.
  const AWAY_MIN_S = 17.4;
  const farFromSun = () => { if (focus) return false; const c = getCam(s); return Math.hypot(c[0] - SUN[0], c[1] - SUN[1]) > LY; };
  const setTarget = (v) => { targetS = clamp(v, farFromSun() ? Math.max(S_MIN, AWAY_MIN_S) : S_MIN, S_MAX); };
  const markInteracted = () => {
    if (!interacted) { interacted = true; ui.hint.style.opacity = '0'; }
  };

  // ── 자유 카메라: 기본 경로(camAt) + 사용자 이동(pan) ──
  let pan = [0, 0];
  let panVel = [0, 0];
  let anchor = null; // 가리킨 지점으로 확대: { mode:'pan'|'earth', x, y, wx, wy, R }
  const mppAt = (sv) => Math.pow(10, sv) / Math.min(W, H);
  function baseCam(sv) {
    let [x, y] = camAt(sv);
    if (focus) { const t = smooth(0, 1, focus.blend); x += (focus.pos[0] - x) * t; y += (focus.pos[1] - y) * t; }
    return [x, y];
  }
  function getCam(sv) { const b = baseCam(sv); return [b[0] + pan[0], b[1] + pan[1]]; }
  function setAnchor(x, y) {
    const er = earthRadiusPx();
    if (canSpin()) {
      const [cxw, cyw] = getCam(s), m = mppAt(s);
      const ex = W / 2 - cxw / m, ey = H / 2 + cyw / m; // 지구 중심 화면 위치
      anchor = { mode: 'earth', dx: x - ex, dy: y - ey, R: er };
    } else {
      const [cxw, cyw] = getCam(s), m = mppAt(s);
      // 자석: 손가락 근처(40px)에 천체가 있으면 그 천체를 붙잡고 확대 → 확대해도 화면에 남음
      let mag = null;
      for (const t of lastPlanetScreen) {
        if (t.wx === undefined) continue;
        const d = Math.hypot(t.x - x, t.y - y);
        if (d < 40 && (!mag || d < mag.d)) mag = { d, t };
      }
      anchor = mag ? { mode: 'pan', x: mag.t.x, y: mag.t.y, wx: mag.t.wx, wy: mag.t.wy } : { mode: 'pan', x, y, wx: cxw + (x - W / 2) * m, wy: cyw - (y - H / 2) * m };
    }
    panVel = [0, 0];
  }
  function applyAnchor() {
    if (!anchor) return;
    if (anchor.mode === 'pan') {
      const m = mppAt(s), b = baseCam(s);
      pan = [anchor.wx - (anchor.x - W / 2) * m - b[0], anchor.wy + (anchor.y - H / 2) * m - b[1]];
    } else if (earth.gl) {
      // 가리킨 지점이 손가락 아래에 머물도록 지구를 돌림
      const R2 = earthRadiusPx();
      if (R2 > 1 && anchor.R > 1) {
        const k = 1 / anchor.R - 1 / R2;
        earth.rotateBy(-anchor.dx * k, -anchor.dy * k);
        anchor.R = R2;
      }
    }
    if (Math.abs(targetS - s) < 0.002 && pointers.size < 2) anchor = null;
  }

  // ── 입력: 휠 ──
  const onWheel = (e) => {
    e.preventDefault(); markInteracted();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const r = root.getBoundingClientRect();
    setAnchor(e.clientX - r.left, e.clientY - r.top);
    setTarget(targetS + d * 0.0018);
  };
  overlay.addEventListener('wheel', onWheel, { passive: false });

  // ── 입력: 드래그(1손가락) / 핀치(2손가락) ──
  const pointers = new Map();
  let lastPinch = 0;
  const pinchDist = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  // ── 행성 포커스(위성 보기) ──
  const SPEEDS = [[1, '실시간'], [3600, '1초=1시간'], [86400, '1초=1일'], [86400 * 365.25, '1초=1년']];
  let speedIdx = 1;
  let simAnchor = { real: performance.now(), sim: Date.now() };
  const simDate = () => new Date(simAnchor.sim + (performance.now() - simAnchor.real) * SPEEDS[speedIdx][0]);
  let focus = null; // { name, pos, rKm, sView, blend, on }
  const lastPlanetScreen = [];
  const lastMoonScreen = [];
  function enterFocus(name) {
    const p = world.planets.find((q) => q.name === name);
    if (!p) return;
    const ms = MOONS[name] || [];
    const info = PLANET_INFO[name];
    const reach = ms.length ? Math.max(...ms.map((m) => m[1])) * 1000 : info.radiusKm * 1000 * 12;
    const sView = Math.log10(reach * 2 * 1.35);
    simAnchor = { real: performance.now(), sim: Date.now() };
    pan = [0, 0]; panVel = [0, 0]; anchor = null;
    focus = { kind: 'planet', name, pos: p.pos, rKm: info.radiusKm, sView, blend: focus ? focus.blend : 0, on: true, returnS: s };
    setTarget(sView);
    if (speedIdx > 2) setSpeedIdx(1);
    $('.mu-back').textContent = '← 태양계로';
    $('.mu-sys3d').hidden = false; // 실제 지도 텍스처로 3D
    ui.focusbar.hidden = false;
  }
  function setSpeedIdx(i) {
    simAnchor = { real: performance.now(), sim: simDate().getTime() };
    speedIdx = i;
    ui.speed.textContent = `SPD · ${SPEEDS[speedIdx][1]}`;
  }
  // 외계 행성계로 이동
  function enterSystem(id) {
    const ws = world.systems.find((q) => q.sys.id === id);
    if (ws) enterSystemModel(ws.sys, ws.pos);
  }
  function enterCatalog(i) {
    const row = catalog.rows[i];
    const feat = world.systems.find((q) => q.sys.catalog === row[0]);
    if (feat) return enterSystemModel(feat.sys, feat.pos);
    enterSystemModel(catalogToSystem(row), [catalog.x[i], catalog.y[i]]);
  }
  function enterSystemModel(sys, pos) {
    const ws = { sys, pos };
    const reach = (sys.view || Math.max(...sys.planets.map((p) => p.au))) * 1.496e11; // 행성계마다 보기 좋은 반경(AU)
    const sView = Math.log10(reach * 2 * 1.3);
    simAnchor = { real: performance.now(), sim: Date.now() };
    const returnS = focus && focus.on ? focus.returnS : s;
    pan = [0, 0]; panVel = [0, 0]; anchor = null;
    focus = { kind: 'star', sys, name: sys.name, pos: ws.pos, sView, blend: focus ? focus.blend : 0, on: true, returnS,
      toEarth: Math.atan2(SUN[1] - ws.pos[1], SUN[0] - ws.pos[0]) };
    setTarget(sView);
    setSpeedIdx(Math.max(0, SPEEDS.findIndex(([k]) => k === sys.speed)));
    $('.mu-back').textContent = '← 돌아가기';
    $('.mu-sys3d').hidden = false;
    ui.focusbar.hidden = false;
  }
  function exitFocus() {
    if (!focus) return;
    focus.on = false;
    // 돌아갈 때 카메라가 튀지 않도록 지금 위치를 pan 으로 넘김
    { const cur = getCam(s); pan = [0, 0]; const b = baseCam(s); pan = [cur[0] - b[0], cur[1] - b[1]]; anchor = null; }
    setTarget(focus.returnS || (focus.kind === 'star' ? 17.6 : 12.4));
    ui.focusbar.hidden = true;
  }
  $('.mu-back').addEventListener('click', exitFocus);
  $('.mu-sys3d').addEventListener('click', () => openSys3D());
  ui.speed.addEventListener('click', () => setSpeedIdx((speedIdx + 1) % SPEEDS.length));
  const fmtPeriod = (d) => (d < 2 ? `${(d * 24).toFixed(1)}시간` : d < 1000 ? `${d.toFixed(1)}일` : `${Math.round(d / 365.25)}년`);
  function handleTap(x, y) {
    const body = lastMoonScreen.find((m) => Math.hypot(m.x - x, m.y - y) < 22);
    if (body && !(focus && focus.on)) {
      toast(bodyInfo(body));
      return;
    }
    if (focus && focus.on) {
      const hit = body;
      if (hit && hit.kind === 'exo' && focus.kind === 'star') {
        const pl = focus.sys.planets.find((p) => hit.name === p.name || hit.name.endsWith(' ' + p.name) || hit.short === p.name);
        openSys3D(pl ? pl.name : null);
      } else if (hit && hit.kind === 'exo') {
        const size = hit.reKnown ? `지구 크기의 ${hit.re}배` : `크기 추정 지구의 ${hit.re}배`;
        toast(`${hit.name} · 별에서 ${hit.au} AU · 공전 ${fmtPeriod(hit.periodDays)} · ${size}${hit.teq ? ` · 약 ${Math.round(hit.teq - 273)}°C` : ''}${hit.note ? ' · ' + hit.note : ''} · ${hit.exact ? '위치 실제' : '위치 추정'}`);
      } else if (hit) {
        toast(`${hit.name} · ${focus.name}에서 ${fmtKo(hit.distKm)} km · 공전 ${fmtPeriod(hit.periodDays)}${hit.retro ? ' (역행)' : ''}`);
      }
      return;
    }
    let best = null;
    for (const p of lastPlanetScreen) {
      if (p.hoverOnly) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < (p.cat !== undefined ? 8 : 30) && (!best || d < best.d - (p.sys ? 6 : 0))) best = { ...p, d };
    }
    if (best && best.probe) {
      const pr = best.probe;
      soundFor(best);
      const tripId = { '보이저 1호': 'v1', '보이저 2호': 'v2', 뉴호라이즌스: 'nh', '파이어니어 10호': 'p10', '파이어니어 11호': 'p11' }[pr.name];
      if (tripId) setTimeout(() => openTrip(tripId), 900);
      toast(`${pr.name} · 태양에서 약 ${Math.round(pr.au)} AU · 빛으로 ${(pr.au * 1.496e11 / 2.998e8 / 3600).toFixed(1)}시간 · ${pr.desc}`);
    } else if (best && best.sys) enterSystem(best.sys);
    else if (best && best.cat !== undefined) enterCatalog(best.cat);
    else if (best) enterFocus(best.name);
    else if (infoTap(x, y)) { /* 정보 표시 */ }
    else {
      // 빈 곳 두 번 탭 → 그 지점으로 한 단계 확대
      const now = performance.now();
      if (lastTap && now - lastTap.t < 350 && Math.hypot(lastTap.x - x, lastTap.y - y) < 30) {
        setAnchor(x, y);
        setTarget(targetS - 0.8);
        lastTap = null;
      } else lastTap = { x, y, t: now };
    }
  }
  let lastTap = null;
  let tapStart = null;
  function bodyInfo(hit) {
    if (hit.kind === 'exo') {
      const size = hit.reKnown ? `지구 크기의 ${hit.re}배` : `크기 추정 지구의 ${hit.re}배`;
      return `${hit.name} · 별에서 ${hit.au} AU · 공전 ${fmtPeriod(hit.periodDays)} · ${size}${hit.teq ? ` · 약 ${Math.round(hit.teq - 273)}°C` : ''}${hit.note ? ' · ' + hit.note : ''} · ${hit.exact ? '위치 실제' : '위치 추정'}`;
    }
    return `${hit.name} · ${hit.parent}에서 ${fmtKo(hit.distKm)} km · 공전 ${fmtPeriod(hit.periodDays)}${hit.retro ? ' (역행)' : ''}`;
  }

  // ── 호버(마우스) / 꾹 누르기(터치): 강조 테두리 + 이름 ──
  let hoverPt = null;
  let holdTimer = 0;
  function hoverLabel(t) {
    if (t.kind === 'exo') {
      const srcKo = (t) => t.src === 'transit' ? '위치 실제(별 앞 통과 기록으로 계산)' : t.src === 'periastron' ? '위치 실제(근점 통과 기록으로 계산)' : '위치 추정(궤도 위 어디인지 아직 모름)';
      // 평형 온도: 목록 값, 없으면 별 온도·반지름·거리로 추정 (반사율 0.3)
      let T = t.teq, est = false;
      if (!T && t.starT && t.au) { T = t.starT * Math.sqrt(((t.starR || 1) * 6.957e8) / (2 * t.au * 1.496e11)) * 0.915; est = true; }
      const tTxt = T ? `온도 약 ${Math.round(T - 273)}°C${est ? ' (추정)' : ''}` : '온도 미상';
      const size = t.reKnown && t.re ? (t.re > 6 ? `목성의 ${(t.re / 11.21).toFixed(1)}배 크기` : `지구의 ${t.re.toFixed(1)}배 크기`) : '크기 미상';
      const spin = t.periodDays < 10 ? '자전 = 공전 (조석 고정 추정 · 한쪽만 낮)' : '자전 주기 미상';
      return [t.name, `공전 ${fmtPeriod(t.periodDays)} · 별에서 ${t.au} AU${t.ecc > 0.02 ? ` (타원 궤도 · 이심률 ${t.ecc.toFixed(2)} · 지금 ${t.rAU.toFixed(t.rAU < 0.1 ? 4 : 2)} AU)` : ''} · ${size}`, `${tTxt} · ${spin}`, srcKo(t), focus && focus.on ? '탭하면 3D로 가까이' : ''];
    }
    if (t.kind === 'moon') {
      const temp = MOON_TEMP[t.name];
      const spin = t.name === '네레이드' ? '자전 약 11.6시간' : '자전 = 공전 (조석 고정 · 늘 같은 면)';
      return [t.name, `${t.parent}의 위성 · 공전 ${fmtPeriod(t.periodDays)}${t.retro ? ' (역행)' : ''} · 반지름 ${fmtKo(Math.round(t.radiusKm))}km`, `${temp !== undefined ? `평균 약 ${temp}°C · ` : ''}${spin}`];
    }
    if (t.cat !== undefined && catalog) {
      const r = catalog.rows[t.cat];
      const dist = r[3] < 1000 ? `${r[3]}광년` : `${fmtKo(Math.round(r[3]))}광년`;
      return [r[0], `${dist} · 행성 ${r[7].length}개 · 탭하면 방문`];
    }
    if (t.sys) { const q = SYSTEMS.find((z) => z.id === t.sys); return [q.name, `${q.distLy}광년 · 행성 ${q.planets.length}개 · 탭하면 방문`]; }
    if (t.probe) return [t.probe.name, `태양에서 약 ${Math.round(t.probe.au)} AU`];
    if (t.sky !== undefined && sky) {
      const r = sky.rows[t.sky];
      const con = sky.con[r[9]] || r[9];
      return [r[0] ? `${r[0]}${r[1] ? ' · ' + r[1] : ''}` : r[1] || '이름 없는 별',
        `${fmtLy(r[4])} · ${starTypeKo(r[8])}`,
        `${con} · ${r[5].toFixed(1)}등급${r[10] ? ' · 거리: Gaia DR3' : ''}`];
    }
    if (t.deepStar) return deepInfo(t.deepStar.L.d, t.deepStar.i);
    if (t.sat !== undefined && satSys) return [...satInfo(t.sat), '탭하면 생김새 보기'];
    if (t.lgal) {
      const B = { 우리은하: ['궁수자리 A* · 태양 질량 430만 배', '탭하면 블랙홀 체험'], 안드로메다: ['M31* · 태양 질량 약 1억 4천만 배', '탭하면 블랙홀 체험'],
        '삼각형자리 은하': ['중심 블랙홀이 없어요! (있어도 태양의 1,500배 이하)', '큰 은하인데 초대질량 블랙홀이 없는 드문 예'], '대마젤란 은하': ['약 60만 배 블랙홀 (2025년 발견)', '튕겨 나온 초고속 별로 찾아냄 · 탭하면 블랙홀 체험'],
        '소마젤란 은하': ['중심 블랙홀은 아직 못 찾았어요', ''] }[t.lgal.name] || ['', ''];
      return [t.lgal.name, `중심: ${B[0]}`, B[1]];
    }
    if (t.earthMoon) { const mi = earth.moon; const km = Math.round(Math.hypot(...mi.pos) * 6371); return ['달', `${mi.phase} · 밝은 면 ${Math.round(mi.illum * 100)}% · 지금 ${km.toLocaleString('ko-KR')}km (빛으로 ${(km / 299792).toFixed(2)}초)`, '늘 같은 면이 지구를 향해요(조석 고정) — 자전·공전 모두 27.3일 · 매년 3.8cm씩 멀어지는 중']; }
    if (t.small) return smallInfo(t.small);
    if (t.comet) { const c = t.comet; return [c.name, `${c.kind === 'iso' ? '성간 천체 · 태양계 밖에서 옴' : '혜성'} · 지금 태양에서 ${c.r.toFixed(1)} AU`, c.desc]; }
    if (t.dso) return [t.dso.name, `${fmtLy(t.dso.ly)} · ${DSO_KO[t.dso.kind]}${GIANT_NAMES.has(t.dso.name) ? ' · 탭하면 실제 크기 비교(3D)' : ''}${t.dso.kind === 'bh' || t.dso.name === '오메가 센타우리' ? ' · 탭하면 블랙홀 체험' : (t.dso.kind === 'psr' || t.dso.kind === 'mag') && sound.on ? ' · ♪ 신호음' : ''}`, t.dso.desc];
    if (t.gal) return [t.gal.name, `${fmtLy(t.gal.ly)} · 국부은하군`, t.gal.desc];
    if (t.deep && t.deep.kind === 'bh') return [t.deep.name, `${fmtMly(t.deep.mly)}${t.deep.mly > 5000 ? ' (공동 거리)' : ''} · 초대질량 블랙홀`, t.deep.desc];
    if (t.deep) return [t.deep.name, `${fmtMly(t.deep.mly)}${t.deep.kind === 'far' || t.deep.mly > 5000 ? ' (공동 거리)' : ''} · ${DEEP_KO[t.deep.kind]}`, t.deep.desc];
    if (t.name) {
      const d = PERIOD_DAYS[t.name], ph = PLANET_PHYS[t.name];
      if (ph) return [t.name, `공전 ${fmtPeriod(d)} · ${ph[1]}`, `${ph[0]}${MOONS[t.name] ? ' · 탭하면 위성 보기' : ''}`];
      return [t.name, d ? `공전 ${fmtPeriod(d)}${MOONS[t.name] ? ' · 탭하면 위성 보기' : ''}` : ''];
    }
    return null;
  }
  // 정보만 있는 천체(별·성운 등) 탭 → 토스트로 정보
  function infoTap(x, y) {
    let best = null;
    for (const p of lastPlanetScreen) {
      if (!p.hoverOnly) continue;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < 18 && (!best || d < best.d)) best = { p, d };
    }
    const hit = best ? best.p : pickSat(x, y, 12) || pickSmall(x, y, 10) || pickDeep(x, y, 10);
    if (hit && hit.sat !== undefined) { soundFor(hit); toast(satInfo(hit.sat).filter(Boolean).join(' · ')); openSat3D(hit.sat); return true; }
    if (hit && hit.dso && hit.dso.kind === 'bh') { openBH(bhTarget(hit.dso.name)); return true; }
    if (hit && hit.dso && GIANT_NAMES.has(hit.dso.name)) { openCloseup('openGiant3D', { name: hit.dso.name, ly: hit.dso.ly }); return true; }
    if (hit && hit.deep && hit.deep.kind === 'bh') { openBH(bhTarget(hit.deep.name)); return true; }
    if (hit && hit.lgal) { const k = { 우리은하: 'sgra', 안드로메다: 'm31', '대마젤란 은하': 'lmc' }[hit.lgal.name]; if (k) { openBH(k); return true; } }
    if (hit && hit.dso && hit.dso.name === '오메가 센타우리') { toast('오메가 센타우리 중심에 중간질량 블랙홀(태양의 8,200배 이상) — 블랙홀 체험으로'); openBH('omegacen'); return true; }
    soundFor(hit);
    const lab = hit && hoverLabel(hit);
    if (!lab) return false;
    toast(lab.filter(Boolean).join(' · '));
    offerWarp(hit);
    clearTimeout(photoTimer); showPhoto(hit, null); photoTimer = setTimeout(() => { photoTimer = 0; photoEl.hidden = true; photoKey = ''; }, 5000);
    return true;
  }
  function pickHover() {
    if (!hoverPt) return null;
    let best = null;
    const consider = (t, r) => {
      const d = Math.hypot(t.x - hoverPt.x, t.y - hoverPt.y);
      if (d < r && (!best || d < best.d)) best = { t, d };
    };
    for (const t of lastMoonScreen) consider(t, 16);
    if (!best) for (const t of lastPlanetScreen) consider(t, t.cat !== undefined || t.sky !== undefined ? 10 : 20);
    if (!best) { const st = pickSat(hoverPt.x, hoverPt.y, 7) || pickSmall(hoverPt.x, hoverPt.y, 6); if (st) return st; }
    if (!best) return pickDeep(hoverPt.x, hoverPt.y, 6);
    return best && best.t;
  }
  let lastSoundKey = '';
  function drawHover(time) {
    const t = pickHover();
    if (!t && photoKey && !photoTimer) { photoEl.hidden = true; photoKey = ''; }
    const sk = t ? (t.dso ? t.dso.name : t.probe ? t.probe.name : '') : '';
    if (sk !== lastSoundKey) { lastSoundKey = sk; soundFor(t); }
    overlay.style.cursor = t ? 'pointer' : '';
    if (!t) return;
    const lab = hoverLabel(t);
    if (!lab) return;
    const g = octx;
    const r = 10 + 1.5 * Math.sin(time * 5);
    g.globalAlpha = 1;
    // 네온 조준 링 + 십자선
    g.strokeStyle = '#3dff8f'; g.lineWidth = 1.6;
    g.shadowColor = 'rgba(61,255,143,.9)'; g.shadowBlur = 10;
    g.beginPath(); g.arc(t.x, t.y, r, 0, Math.PI * 2); g.stroke();
    g.beginPath();
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(t.x + ax * (r + 3), t.y + ay * (r + 3)); g.lineTo(t.x + ax * (r + 8), t.y + ay * (r + 8)); }
    g.stroke();
    g.shadowBlur = 0;
    const MONO = '"SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace';
    // 줄바꿈(화면 폭에 맞춤)
    const maxW = Math.min(360, W - 40);
    const lines = [{ text: lab[0], font: `700 12px ${MONO}`, color: '#3dff8f' }];
    lab.slice(1).filter(Boolean).forEach((txt, k) => {
      const font = `500 10.5px ${MONO}`;
      g.font = font;
      let cur = '';
      for (const word of txt.split(' ')) {
        const tryS = cur ? cur + ' ' + word : word;
        if (cur && g.measureText(tryS).width > maxW) { lines.push({ text: cur, font, color: k ? '#7fdcaa' : '#a6ffcb' }); cur = word; } else cur = tryS;
      }
      if (cur) lines.push({ text: cur, font, color: k ? '#7fdcaa' : '#a6ffcb' });
    });
    let bw = 0;
    for (const L of lines) { g.font = L.font; bw = Math.max(bw, g.measureText(L.text).width); }
    bw += 16;
    const bh = 10 + lines.length * 14;
    let bx = t.x + 16, by = t.y - bh - 8;
    if (bx + bw > W - 6) bx = t.x - bw - 16;
    bx = Math.max(6, Math.min(W - bw - 6, bx)); // 화면 밖으로 안 나가게
    if (by < 6) by = t.y + 14;
    // 각진 네온 패널 + 연결선
    const ch = 6;
    g.beginPath();
    g.moveTo(bx + ch, by); g.lineTo(bx + bw, by); g.lineTo(bx + bw, by + bh - ch); g.lineTo(bx + bw - ch, by + bh); g.lineTo(bx, by + bh); g.lineTo(bx, by + ch); g.closePath();
    g.fillStyle = 'rgba(1,18,9,.9)'; g.fill();
    g.strokeStyle = 'rgba(61,255,143,.8)'; g.lineWidth = 1; g.shadowColor = 'rgba(61,255,143,.7)'; g.shadowBlur = 8; g.stroke(); g.shadowBlur = 0;
    g.strokeStyle = 'rgba(61,255,143,.5)'; g.beginPath(); g.moveTo(t.x, t.y); g.lineTo(bx < t.x ? bx + bw : bx, by + bh / 2); g.stroke();
    g.textAlign = 'left';
    g.shadowColor = 'rgba(61,255,143,.9)'; g.shadowBlur = 6;
    lines.forEach((L, i) => { g.font = L.font; g.fillStyle = L.color; g.fillText(L.text, bx + 8, by + 16 + i * 14); });
    g.shadowBlur = 0;
    showPhoto(t, { x: bx, y: by, w: bw, h: bh });
  }

  // 지구가 화면을 크게 차지할 때: 1손가락 드래그 = 지구 회전 (관성 포함)
  let spin = { vx: 0, vy: 0 };
  const earthRadiusPx = () => 6.371e6 / (Math.pow(10, s) / Math.min(W, H));
  const canSpin = () => earth.gl && !focus && earthRadiusPx() > 40 && s < 9.6 && Math.hypot(pan[0], pan[1]) < mppAt(s) * Math.min(W, H) * 0.4;
  overlay.addEventListener('pointerleave', () => { if (pointers.size === 0) hoverPt = null; });
  overlay.addEventListener('pointerdown', (e) => {
    overlay.setPointerCapture(e.pointerId);
    if (e.pointerType !== 'mouse') {
      // 꾹 누르기(0.35초) → 이름 보기
      const r0 = root.getBoundingClientRect();
      const pt = { x: e.clientX - r0.left, y: e.clientY - r0.top };
      clearTimeout(holdTimer);
      holdTimer = setTimeout(() => { if (pointers.size === 1) hoverPt = pt; }, 350);
    }
    spin = { vx: 0, vy: 0 };
    tapStart = pointers.size === 0 ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    panVel = [0, 0];
    if (pointers.size === 2) { lastPinch = pinchDist(); anchor = null; }
    markInteracted();
  });
  overlay.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && pointers.size === 0) {
      const r0 = root.getBoundingClientRect();
      hoverPt = { x: e.clientX - r0.left, y: e.clientY - r0.top };
    }
    const p = pointers.get(e.pointerId);
    if (!p) return;
    if (e.pointerType !== 'mouse' && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 8) { clearTimeout(holdTimer); hoverPt = null; }
    if (pointers.size === 1) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      // 마우스 오른쪽 버튼·Shift 드래그: 위아래 = 기울이기, 좌우 = 방향 돌리기
      if (canSpin() && earth.setTilt && (e.shiftKey || (e.buttons & 2))) {
        earth.setTilt(earth.tilt + dy * 0.006); earth.setHeading(earth.heading + dx * 0.006);
        tiltLabel(); p.x = e.clientX; p.y = e.clientY; return;
      }
      if (canSpin()) {
        const r = earthRadiusPx();
        earth.rotateBy(dx / r, dy / r);
        spin = { vx: dx / r, vy: dy / r };
      } else {
        // 드래그 = 이동 (손가락을 따라 우주가 움직임)
        const m = mppAt(s);
        pan = [pan[0] - dx * m, pan[1] + dy * m];
        panVel = [-dx * m, dy * m];
        anchor = null;
      }
    }
    const pPrev = { x: p.x, y: p.y };
    p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 2) {
      // 두 손가락: 함께 위아래로 밀기 = 기울이기, 비틀기 = 방향 돌리기 (지구가 보이는 동안)
      if (canSpin() && earth.setTilt) {
        const [a, b] = [...pointers.values()];
        const other = a === p ? b : a;
        const ang1 = Math.atan2(other.y - p.y, other.x - p.x), ang0 = Math.atan2(other.y - pPrev.y, other.x - pPrev.x);
        let dA = ang1 - ang0; if (dA > Math.PI) dA -= 2 * Math.PI; if (dA < -Math.PI) dA += 2 * Math.PI;
        if (Math.abs(dA) < 0.3) earth.setHeading(earth.heading + dA);
        // 손가락 둘이 같은 방향으로 움직일 때만 기울이기 (중점 이동의 절반)
        const dyMid = (p.y - pPrev.y) / 2;
        if (Math.abs(dyMid) > 0.2) { earth.setTilt(earth.tilt + dyMid * 0.008); tiltLabel(); }
      }
      const d = pinchDist();
      if (lastPinch > 0 && d > 0) {
        const [a, b] = [...pointers.values()];
        const r = root.getBoundingClientRect();
        if (!anchor) setAnchor((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        setTarget(targetS - Math.log10(d / lastPinch) * 2.2);
      }
      lastPinch = d;
    }
  });
  const endPointer = (e) => { pointers.delete(e.pointerId); lastPinch = pointers.size === 2 ? pinchDist() : 0; };
  overlay.addEventListener('pointerup', (e) => {
    clearTimeout(holdTimer);
    if (e.pointerType !== 'mouse' && hoverPt) { hoverPt = null; tapStart = null; endPointer(e); return; } // 꾹 누르기 후엔 탭 동작 안 함
    const wasSingle = pointers.size === 1;
    endPointer(e);
    if (wasSingle && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 8 && performance.now() - tapStart.t < 450) {
      const r = root.getBoundingClientRect();
      handleTap(e.clientX - r.left, e.clientY - r.top);
    }
    tapStart = null;
  });
  overlay.addEventListener('pointercancel', (e) => { endPointer(e); spin = { vx: 0, vy: 0 }; });

  // ── 입력: 버튼 길게 누르기 ──
  root.querySelectorAll('[data-zoom]').forEach((btn) => {
    const dir = Number(btn.dataset.zoom);
    btn.addEventListener('pointerdown', (e) => { e.preventDefault(); markInteracted(); zoomVel = dir * 2.4; setTarget(targetS + dir * 0.15); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => btn.addEventListener(ev, () => { zoomVel = 0; }));
  });
  // 안내 상자는 처음 몇 초만
  setTimeout(() => { if (!destroyed) ui.hint.style.opacity = '0'; }, 6000);
  $('.mu-home').addEventListener('click', () => {
    if (focus) exitFocus();
    pan = [0, 0]; panVel = [0, 0]; anchor = null; // 먼저 태양 쪽으로 돌려놔야 확대 제한(다른 별 근처)에 안 걸려요
    setTarget(S_START); spin = { vx: 0, vy: 0 }; earth.setView(myLoc.lat, myLoc.lon);
  });

  // ── 키보드 ──
  const onKey = (e) => {
    if (e.key === 'Escape') { close(); return; }
    if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') { setTarget(targetS - 0.25); markInteracted(); }
    if (e.key === '-' || e.key === '_' || e.key === 'ArrowDown') { setTarget(targetS + 0.25); markInteracted(); }
  };
  window.addEventListener('keydown', onKey);

  // ── 모달 ──
  $('.mu-close').addEventListener('click', () => close());
  // 소리
  const sound = createSound();
  const btnSnd = $('.mu-snd');
  btnSnd.addEventListener('click', () => { const on = sound.toggle(); btnSnd.classList.toggle('on', on); toast(on ? '소리 켬 — 펄서·보이저에 올리면 실제 주기로 재현한 소리, 블랙홀에선 중력파 처프' : '소리 끔'); });
  function soundFor(t) {
    if (!sound.on) return;
    if (t && t.dso) sound.hover(t.dso.kind, t.dso.name);
    else if (t && t.probe && /보이저 1/.test(t.probe.name)) sound.hover('voyager');
    else sound.hover(null);
  }
  // 실제 사진
  const photoEl = $('.mu-photo'), photoImg = photoEl.querySelector('img'), photoCap = photoEl.querySelector('span');
  let photoKey = '', photoTimer = 0;
  function photoName(t) {
    if (!t) return null;
    if (t.dso) return t.dso.name; if (t.gal) return t.gal.name; if (t.deep) return t.deep.name; if (t.comet) return t.comet.name;
    if (t.sat !== undefined && satSys) return satSys.sats[t.sat].name;
    if (t.sys) { const q = SYSTEMS.find((z) => z.id === t.sys); return q && q.name; }
    if (t.earthMoon) return '달';
    if (t.kind === 'moon' || t.name) return t.name;
    return null;
  }
  function showPhoto(t, rect) {
    const title = photoTitle(photoName(t));
    if (!title) { photoEl.hidden = true; photoKey = ''; return; }
    const place = () => {
      const w = 180, h = photoEl.offsetHeight || 150;
      let x = rect ? rect.x : W / 2 - w / 2, y = rect ? rect.y + rect.h + 6 : 70;
      if (y + h > H - 150) y = rect ? rect.y - h - 6 : 70;
      photoEl.style.left = `${Math.max(6, Math.min(W - w - 6, x))}px`; photoEl.style.top = `${Math.max(6, y)}px`;
    };
    if (photoKey === title) { place(); return; }
    photoKey = title;
    getPhoto(title).then((ph) => {
      if (photoKey !== title) return;
      if (!ph) { photoEl.hidden = true; return; }
      photoImg.onload = () => { if (photoKey === title) { photoEl.hidden = false; place(); } };
      photoImg.src = ph.src; photoCap.textContent = '실제 사진 · Wikipedia/Wikimedia Commons';
    });
    place();
  }
  // 빛의 속도로 여행
  const btnWarp = $('.mu-warp');
  let warpTarget = null, warpHideT = 0;
  function warpCandidate(t) {
    if (!t) return null;
    if (t.sky !== undefined && sky) { const r = sky.rows[t.sky]; return { name: r[0] || r[1] || '별', ly: r[4], wx: t.wx, wy: t.wy, s: 17.0 }; }
    if (t.deepStar) { const d = t.deepStar.L.d, i = t.deepStar.i; return { name: deepInfo(d, i)[0], ly: d.ly[i], wx: t.wx, wy: t.wy, s: 17.2 }; }
    if (t.dso) return { name: t.dso.name, ly: t.dso.ly, wx: t.dso.pos[0], wy: t.dso.pos[1], s: t.dso.ly > 20000 ? 19.6 : 18.2 };
    if (t.gal) return { name: t.gal.name, ly: t.gal.ly, wx: t.gal.pos[0], wy: t.gal.pos[1], s: 21.4 };
    if (t.deep) return { name: t.deep.name, ly: t.deep.mly * 1e6, wx: t.deep.pos[0], wy: t.deep.pos[1], s: Math.log10(t.deep.mly * MLY) - 0.2 };
    if (t.cat !== undefined && catalog) { const r = catalog.rows[t.cat]; return { name: r[0], ly: r[3], wx: catalog.x[t.cat], wy: catalog.y[t.cat], s: 17.0 }; }
    return null;
  }
  function offerWarp(t) {
    const c = warpCandidate(t);
    if (!c || !(c.ly > 0)) return;
    warpTarget = c;
    btnWarp.textContent = `▶▶ 광속으로 ${c.name.replace(/ \(.*\)$/, '')}까지`;
    btnWarp.hidden = false;
    clearTimeout(warpHideT); warpHideT = setTimeout(() => { btnWarp.hidden = true; }, 9000);
  }
  let warping = null, arrival = null;
  // 세워 둔 우주선: 지도 위에 작은 우주선 모양 + 이름 (우주선 타기에서 닫으면 그 자리)
  let parked = shipOnMap(loadShip()), lastFlightClose = 0;
  function drawParked() {
    if (!parked || !Number.isFinite(parked.wx) || flView) return;
    const [cx0, cy0] = getCam(s), m = mppAt(s);
    const X = W / 2 + (parked.wx - cx0) / m, Y = H / 2 - (parked.wy - cy0) / m;
    if (X < -30 || X > W + 30 || Y < -30 || Y > H + 30) return;
    const g = octx;
    g.save(); g.translate(X, Y);
    g.shadowColor = 'rgba(61,255,143,.9)'; g.shadowBlur = 8;
    g.save(); g.rotate(-parked.ang);
    g.beginPath(); g.moveTo(10, 0); g.lineTo(-7, 6); g.lineTo(-3, 0); g.lineTo(-7, -6); g.closePath();
    g.fillStyle = '#eafff2'; g.fill(); g.strokeStyle = '#3dff8f'; g.lineWidth = 1.2; g.stroke();
    g.restore();
    g.font = '700 11px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace'; g.textAlign = 'center'; g.fillStyle = '#3dff8f';
    g.fillText('우주선', 0, 22); g.shadowBlur = 0; g.restore(); // 별 이름과 안 겹치게 아래에
  }
  // 우주선에서 내렸을 때: 그 자리가 보이게 지도를 옮김
  function showShip(info) {
    if (!info || !Number.isFinite(info.wx)) return;
    if (focus) { exitFocus(); focus = null; }
    const dEarth = Math.hypot(info.wx, info.wy);
    let sv;
    if (dEarth < 2e9) sv = clamp(Math.log10(Math.max(dEarth * 5, 6e7)), S_MIN, 9.2);
    else if (info.dSun < LY) sv = clamp(Math.log10(Math.max(info.dSun, dEarth) * 2.5), 12.4, 17.3);
    else sv = clamp(Math.log10(info.dSun * 0.4), 17.4, 26.5);
    s = targetS = sv;
    const b = baseCam(s); pan = [info.wx - b[0], info.wy - b[1]]; panVel = [0, 0]; anchor = null;
    if (info.where) setTimeout(() => toast(`우주선 위치 · ${info.where}`), 600); // 단계 발견 알림 뒤에
  }
  function drawArrival(time) {
    if (!arrival) return;
    const age = (performance.now() - arrival.t0) / 1000;
    if (age > 10) { arrival = null; return; }
    const [cx0, cy0] = getCam(s), m = mppAt(s);
    const X = W / 2 + (arrival.wx - cx0) / m, Y = H / 2 - (arrival.wy - cy0) / m;
    const g = octx, a = Math.min(1, (10 - age) / 2);
    g.globalAlpha = a; g.strokeStyle = '#3dff8f'; g.lineWidth = 1.5; g.shadowColor = 'rgba(61,255,143,.9)'; g.shadowBlur = 10;
    for (const k of [0, 0.5]) { const r = 8 + (((age + k) % 1) * 26); g.globalAlpha = a * (1 - ((age + k) % 1)); g.beginPath(); g.arc(X, Y, r, 0, Math.PI * 2); g.stroke(); }
    g.globalAlpha = a; g.fillStyle = '#eafff2'; g.beginPath(); g.arc(X, Y, 3, 0, Math.PI * 2); g.fill();
    g.font = '700 12px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace'; g.textAlign = 'center'; g.fillStyle = '#3dff8f';
    g.fillText(`도착 · ${arrival.name}`, X, Y - 30); g.shadowBlur = 0;
  }
  btnWarp.addEventListener('click', async () => {
    if (!warpTarget || warping) return;
    const tg = warpTarget; btnWarp.hidden = true;
    const { warpTo } = await import('./warp.js');
    warping = warpTo(root, { name: tg.name, ly: tg.ly, onArrive: () => {
      warping = null;
      arriveAt(tg);
      toast(`${tg.name} 도착 · 지구에서 ${fmtLy(tg.ly)} — 실제 광속이면 ${tg.ly < 1 ? Math.round(tg.ly * 365) + '일' : fmtLy(tg.ly).replace('광년', '년')} 걸려요`);
    } });
  });
  function arriveAt(tg) {
    if (focus) { exitFocus(); focus = null; }
    s = targetS = Math.max(tg.s, AWAY_MIN_S); // 다른 별은 이름·점이 또렷이 보이는 배율로
    const b = baseCam(s); pan = [tg.wx - b[0], tg.wy - b[1]]; panVel = [0, 0]; anchor = null;
    arrival = { wx: tg.wx, wy: tg.wy, name: tg.name.replace(/ \(.*\)$/, ''), t0: performance.now() };
    visited = { wx: arrival.wx, wy: arrival.wy, name: arrival.name, t: performance.now() };
  }
  // 다른 별·천체로 날아가 있는지: 화면 가운데가 태양에서 멀면(화면 폭보다, 그리고 0.3광년보다) 그 거리, 아니면 0.
  // 이때는 '이웃 별들·오르트 구름·태양계…' 같은 태양 기준 설명과 태양계 3D를 쓰지 않아요.
  let visited = null;
  function awayFromSun() {
    if (focus) return 0;
    const c = getCam(s), dSun = Math.hypot(c[0] - SUN[0], c[1] - SUN[1]);
    return dSun > Math.max(mppAt(s) * Math.min(W, H) * 0.6, 0.3 * LY) ? dSun : 0;
  }
  // 지금 보고 있는 곳의 이름: 방금 날아온 곳 → 가까운 이름 있는 천체 → 없으면 성간 공간
  function hereName() {
    const c = getCam(s), span = Math.pow(10, s);
    if (visited && Math.hypot(c[0] - visited.wx, c[1] - visited.wy) < Math.max(span * 0.6, 2 * LY)) return visited.name;
    return nearestNamed(c, span);
  }
  // ── 이름으로 찾기 ──
  const findBox = $('.mu-findbox'), findIn = findBox.querySelector('input'), findList = findBox.querySelector('.mu-findlist');
  const norm = (t) => String(t || '').toLowerCase().replace(/[\s\-·()_.,']/g, '');
  const bigrams = (t) => { const a = []; for (let i = 0; i < t.length - 1; i++) a.push(t.slice(i, i + 2)); return a; };
  let findIdx = null;
  function buildFindIndex() {
    const idx = [], seen = new Set();
    const add = (names, label, sub, go, w = 0) => {
      const keys = names.filter(Boolean).map(norm).filter(Boolean);
      if (!keys.length || seen.has(label + sub)) return; seen.add(label + sub);
      idx.push({ keys, label, sub, go, w });
    };
    for (const n of Object.keys(PLANET_INFO)) add([n], n, '태양계 행성', () => enterFocus(n), 5);
    for (const ws of world.systems) add([ws.sys.name, ws.sys.catalog, ws.sys.id], ws.sys.name, `외계 행성계 · ${ws.sys.distLy}광년 · 행성 ${ws.sys.planets.length}개`, () => enterSystem(ws.sys.id), 4);
    const featCat = new Set(world.systems.map((ws) => ws.sys.catalog));
    if (catalog) catalog.rows.forEach((r, i) => !featCat.has(r[0]) && add([r[0]], r[0], `외계 행성계 · ${r[3] < 1000 ? r[3] : fmtKo(Math.round(r[3]))}광년 · 행성 ${r[7].length}개`, () => enterCatalog(i), 1));
    for (const g of world.lgGalaxies) add([g.name], g.name, '국부은하군 은하', () => arriveAt({ name: g.name, ly: 0, wx: g.pos[0], wy: g.pos[1], s: 21.4 }), 3);
    for (const d of world.lgDwarfs || []) if (d.pos) add([d.name], d.name, '왜소은하', () => arriveAt({ name: d.name, ly: d.ly || 0, wx: d.pos[0], wy: d.pos[1], s: 21.4 }), 1);
    for (const d of world.deepSpace) add([d.name], d.name, `${DEEP_KO[d.kind] || '천체'} · ${fmtLy(d.mly * 1e6)}`, () => arriveAt({ name: d.name, ly: d.mly * 1e6, wx: d.pos[0], wy: d.pos[1], s: Math.log10(d.mly * MLY) - 0.2 }), 2);
    if (sky) {
      for (const d of sky.dso) add([d.name, DSO_KO?.[d.kind]], d.name, `${DSO_KO?.[d.kind] || '천체'} · ${fmtLy(d.ly)}${GIANT_NAMES.has(d.name) ? ' · 3D 크기 비교' : ''}`, () => {
        arriveAt({ name: d.name, ly: d.ly, wx: d.pos[0], wy: d.pos[1], s: d.ly > 20000 ? 19.6 : 18.2 });
        // 거대한 별: 은하 지도에선 점이라, 바로 실제 크기 비교 화면으로
        if (GIANT_NAMES.has(d.name)) setTimeout(() => openCloseup('openGiant3D', { name: d.name, ly: d.ly }), 1400);
      }, 2);
      sky.rows.forEach((r, i) => { if (r[0] || r[1]) add([r[0], r[1]], (r[0] || r[1]).replace(/ \(.*\)$/, ''), `별 · ${fmtLy(r[4])}`, () => arriveAt({ name: r[0] || r[1], ly: r[4], wx: sky.x[i], wy: sky.y[i], s: 17.0 }), r[5] < 2 ? 2 : 0); });
    }
    return idx;
  }
  function findSearch(q) {
    const k = norm(q); if (!k) return [];
    const kb = bigrams(k);
    const out = [];
    for (const e of findIdx) {
      let best = 0;
      for (const key of e.keys) {
        let sc = 0;
        if (key === k) sc = 100; else if (key.startsWith(k)) sc = 80; else if (key.includes(k)) sc = 60;
        else if (kb.length) { const b = bigrams(key); const hit = kb.filter((x) => b.includes(x)).length; const dice = (2 * hit) / (kb.length + b.length); if (dice >= 0.4) sc = dice * 50; }
        best = Math.max(best, sc);
      }
      if (best) out.push([best + e.w, e]);
    }
    return out.sort((a, b) => b[0] - a[0]).slice(0, 10).map((x) => x[1]);
  }
  function renderFind() {
    const res = findSearch(findIn.value);
    findList.innerHTML = '';
    if (findIn.value.trim() && !res.length) { findList.innerHTML = '<div class="none">찾는 천체가 없어요</div>'; return; }
    for (const e of res) {
      const b = document.createElement('button'); b.textContent = e.label;
      const sp = document.createElement('span'); sp.textContent = e.sub; b.appendChild(sp);
      b.onclick = () => { findBox.hidden = true; findIn.blur(); e.go(); toast(`${e.label} · ${e.sub}`); };
      findList.appendChild(b);
    }
  }
  $('.mu-find').addEventListener('click', () => {
    findBox.hidden = !findBox.hidden;
    if (!findBox.hidden) { findIdx = buildFindIndex(); findIn.value = ''; renderFind(); setTimeout(() => findIn.focus(), 30); }
  });
  findIn.addEventListener('input', renderFind);
  findIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') findList.querySelector('button')?.click(); if (e.key === 'Escape') findBox.hidden = true; });
  for (const ev of ['pointerdown', 'wheel', 'touchstart']) findBox.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  // 탐사선 여행
  // ── 오른쪽 도구 메뉴 (열고 닫기) ──
  const menuBtn = document.createElement('button');
  menuBtn.className = 'mu-menu'; menuBtn.textContent = '≡'; menuBtn.setAttribute('aria-label', '메뉴 열기');
  const tools = document.createElement('div'); tools.className = 'mu-tools';
  const TOOL_LABEL = [['.mu-find', ''], ['.mu-g3', '은하 보기'], ['.mu-sky', '밤하늘'], ['.mu-ship', '3D 우주(우주선)'], ['.mu-more', 'Gaia 별'], ['.mu-today', '오늘의 우주'], ['.mu-snd', '소리']];
  for (const [sel, lab] of TOOL_LABEL) { const b = root.querySelector(sel); if (!b) continue; b.dataset.label = lab; tools.appendChild(b); }
  root.querySelector('.mu-close').after(menuBtn, tools);
  const setMenu = (open) => { tools.classList.toggle('open', open); menuBtn.classList.toggle('on', open); menuBtn.textContent = '≡'; menuBtn.setAttribute('aria-label', open ? '메뉴 닫기' : '메뉴 열기'); if (open) menuBtn.classList.remove('ping'); };
  menuBtn.addEventListener('click', () => setMenu(!tools.classList.contains('open')));
  tools.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.matches('.mu-snd,.mu-more')) setMenu(false); });
  root.addEventListener('pointerdown', (e) => { if (tools.classList.contains('open') && !tools.contains(e.target) && e.target !== menuBtn) setMenu(false); }, true);
  // 새 버튼(3D·밤하늘 등)이 생기면 메뉴에 점 표시
  let toolSig = '';
  const watchTools = () => { const sig = [...tools.children].filter((b) => !b.hidden).map((b) => b.className).join('|'); if (toolSig && sig !== toolSig && sig.length > toolSig.length && !tools.classList.contains('open')) menuBtn.classList.add('ping'); toolSig = sig; };
  // 지구 3D 기울기: 처음부터 3D(비스듬히)로, 버튼으로 2D(위에서) ↔ 3D 전환
  const btnTilt = $('.mu-tiltbtn');
  const TILT_3D = 0.62;
  if (earth.setTilt) earth.setTilt(store.earth2D ? 0 : TILT_3D);
  const tiltLabel = () => { btnTilt.textContent = earth.tilt > 0 ? '2D로' : '3D로'; };
  tiltLabel();
  overlay.addEventListener('contextmenu', (e) => { if (canSpin()) e.preventDefault(); });
  btnTilt.addEventListener('click', () => {
    if (earth.setHeading) earth.setHeading(0);
    earth.setTilt(earth.tilt > 0 ? 0 : TILT_3D);
    store.earth2D = earth.tilt === 0; save(); tiltLabel();
  });
  // 지구 근접 소행성 목록 (NASA JPL)
  let neoSel = null;
  const btnNeo = $('.mu-neobtn'), neoP = $('.mu-neop');
  for (const ev of ['wheel', 'touchstart', 'pointerdown']) neoP.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  const renderNeo = () => {
    const L = neoList();
    if (!L) { neoP.innerHTML = '<button class="x" data-close aria-label="닫기">×</button><div class="t">지구 근접 소행성</div><p>불러오는 중… (로그인 필요)</p>'; return; }
    const now = Date.now();
    const rows = L.map((it) => `<button data-d="${it.des}" class="${it.des === neoSel ? 'on' : ''} ${it.t < now ? 'past' : ''}">
      <b>${it.name.replace(/^\(|\)$/g, '')}</b>${it.pha ? '<i>잠재적 위험</i>' : ''}
      <span>${whenText(it, now)}</span>
      <span>최소 ${(it.distAu / LD_AU).toFixed(2)} 달 거리 (${Math.round(it.distAu * 149597870.7).toLocaleString('ko-KR')}km) · ${it.vRel.toFixed(1)}km/s · ${sizeText(it)}</span></button>`).join('');
    neoP.innerHTML = `<button class="x" data-close aria-label="닫기">×</button><div class="t">지구 근접 소행성 · 지난 7일~앞으로 60일</div><p>0.05 AU(달 거리 약 19배) 안으로 오는 것 · 탭하면 궤적 강조</p>${rows || '<p>없음</p>'}<p class="src">자료: NASA/JPL CNEOS · 궤적은 궤도 요소로 계산한 근사</p>`;
  };
  btnNeo.addEventListener('click', () => {
    neoP.hidden = !neoP.hidden; btnNeo.classList.toggle('on', !neoP.hidden);
    if (!neoP.hidden) { renderNeo(); loadNeo()?.then(renderNeo); }
  });
  const closeNeo = () => { neoP.hidden = true; btnNeo.classList.remove('on'); };
  neoP.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) { closeNeo(); return; }
    const b = e.target.closest('button[data-d]'); if (!b) return;
    neoSel = neoSel === b.dataset.d ? null : b.dataset.d; renderNeo();
    const it = neoList()?.find((x) => x.des === neoSel);
    if (it) { setTarget(9.4); toast(`${it.name.replace(/^\(|\)$/g, '')} — 달 거리 ×${(it.distAu / LD_AU).toFixed(1)}`); }
  });
  // 3D 동네 (지표를 최대로 확대했을 때)
  const btnCity = $('.mu-citybtn');
  btnCity.addEventListener('click', () => {
    const c = earth.viewCenter ? earth.viewCenter() : null;
    if (!c) return;
    openCloseup('openCity3D', { lat: c.lat, lon: c.lon, my: myLoc.approx ? null : myLoc, date: new Date() });
  });
  $('.mu-plan').addEventListener('click', () => openCloseup('openMission', {}));
  const btnTrip = $('.mu-trip');
  let tripView = null;
  async function openTrip(id = 'v1') {
    if (tripView) return;
    tripView = 'loading';
    try {
      const { openJourneys } = await import('./journeys.js');
      if (destroyed) return;
      cancelAnimationFrame(raf);
      tripView = openJourneys(root, { start: id, sound, onClose: () => { tripView = null; if (!destroyed && !g3) { last = performance.now(); raf = requestAnimationFrame(frame); } } });
    } catch (e) { tripView = null; toast('탐사선 여행을 열 수 없어요'); }
  }
  btnTrip.addEventListener('click', () => openTrip('v1'));
  // 오늘의 우주 카드 (하루 한 번 자동)
  const btnToday = $('.mu-today');
  async function showToday() {
    try { const { openToday } = await import('./today.js'); if (!destroyed) openToday(root, { loc: myLoc }); } catch { /* */ }
  }
  btnToday.addEventListener('click', showToday);
  try {
    const key = 'momentum.universe.today', d = new Date().toDateString();
    if (localStorage.getItem(key) !== d) { localStorage.setItem(key, d); setTimeout(() => { if (!destroyed) showToday(); }, 1200); }
  } catch { /* */ }
  // 밤하늘 모드
  const btnSky = $('.mu-sky');
  let skyView = null;
  btnSky.addEventListener('click', async () => {
    if (skyView) return;
    skyView = 'loading';
    try {
      const { openNightSky } = await import('./nightsky.js');
      if (destroyed) return;
      cancelAnimationFrame(raf);
      const base = starLayers.find((L) => !L.d.gaia);
      skyView = openNightSky(root, { sky, deep: base && base.d, loc: myLoc, sats: satSys, describeStar: (i) => hoverLabel({ sky: i }),
        onClose: () => { skyView = null; if (!destroyed && !g3) { last = performance.now(); raf = requestAnimationFrame(frame); } } });
    } catch (e) { skyView = null; toast('밤하늘 모드를 열 수 없어요'); }
  });
  // 멀티버스(관측 가능한 우주 너머 · 블랙홀 속 아기 우주) — 필요할 때만 불러옴
  let mvView = null;
  const btnMulti = $('.mu-multi');
  async function openMV(gate, seed = null) {
    if (mvView) return;
    mvView = 'loading';
    try {
      const { openMultiverse } = await import('./multiverse.js');
      if (destroyed) return;
      const paused = !g3;
      if (paused) cancelAnimationFrame(raf);
      mvView = openMultiverse(root, { gate, seed, sound, onClose: () => { mvView = null; if (paused && !destroyed && !g3) { last = performance.now(); raf = requestAnimationFrame(frame); } } });
    } catch (e) { mvView = null; console.error('multiverse', e); toast('멀티버스를 열 수 없어요'); }
  }
  btnMulti.addEventListener('click', () => openMV('horizon'));
  // 우주선에서 부탁한 기능 열기(가까이 보기·블랙홀·멀티버스·비행 계획·탐사선·오늘의 우주·밤하늘·3D 은하·소리)
  async function flightAction(kind, a = {}) {
    if (kind === 'enterEarth') { // 우주선에서 내려 지구로(위성·우주 쓰레기·근접 소행성·달 정보가 있는 기존 지구 화면)
      skipShipView = true; flView?.destroy?.();
      setTimeout(() => { $('.mu-home').click(); toast('지구 · 위성·우주 쓰레기는 확대해서, 근접 소행성은 아래 버튼으로 — 3D 버튼으로 우주선 복귀'); }, 30);
      return;
    }
    if (kind === 'planet3d') openCloseup('openPlanet3D', { name: a.name, date: new Date() });
    else if (kind === 'solar3d') openCloseup('openSolar3D', { date: new Date() });
    else if (kind === 'mission') openCloseup('openMission', { from: a.from, to: a.to });
    else if (kind === 'giant') openCloseup('openGiant3D', { name: a.name, ly: a.ly });
    else if (kind === 'bh') openBH(a.key || bhTarget(a.name));
    else if (kind === 'multiverse') openMV(a.gate || 'horizon', a.seed ?? null);
    else if (kind === 'journeys') openTrip(a.id);
    else if (kind === 'today') showToday();
    else if (kind === 'sky') btnSky.click();
    else if (kind === 'g3') open3D(a.preset || 'mw');
    else if (kind === 'sound') $('.mu-snd').click();
    else if (kind === 'system3d') {
      const feat = world.systems.find((q) => q.sys.name === a.name || q.sys.catalog === a.name);
      let sys = feat?.sys;
      if (!sys) {
        try { const rows = catalog?.rows || await fetch(catalogUrl).then((r) => r.json()); const row = rows.find((r) => r[0] === a.name); if (row) sys = catalogToSystem(row); } catch { /* */ }
      }
      if (sys) openCloseup('openSystem3D', { sys, startDate: new Date() }); else toast('이 행성계 자료를 찾지 못했어요');
    }
  }
  // 우주선 타기(조종석 3D) — 다른 별 근처에 와 있으면 거기서 출발
  let flView = null, skipShipView = false;
  $('.mu-ship').addEventListener('click', async () => {
    if (flView) return;
    flView = 'loading';
    try {
      const { openFlight } = await import('./flight.js');
      if (destroyed) return;
      const paused = !g3;
      if (paused) cancelAnimationFrame(raf);
      // 이번에 '찾기'·워프로 다른 곳에 가 있으면 거기서, 아니면 지난번 세워 둔 자리에서 이어서
      const start = visited && visited.t > lastFlightClose && awayFromSun() ? hereName() : null;
      flView = openFlight(root, { world, start, onAction: flightAction, getSats: () => (satSys ||= createSatellites()), onExit: () => close(), onClose: (info) => {
        flView = null; lastFlightClose = performance.now();
        if (info) { parked = info; if (!skipShipView) showShip(info); }
        skipShipView = false;
        if (paused && !destroyed && !g3) { last = performance.now(); raf = requestAnimationFrame(frame); }
      } });
    } catch (e) { flView = null; console.error('flight', e); toast('우주선을 띄울 수 없어요'); }
  });
  // 우주 화면은 3D 우주선으로 시작(2D 지도는 우주선의 [지도] 버튼으로)
  setTimeout(() => { if (!destroyed && !flView) $('.mu-ship').click(); }, 0);
  // 블랙홀 체험
  let bhView = null;
  // 가까이 보기(행성계 3D · 인공위성 생김새)
  let cuView = null;
  async function openCloseup(fn, opts) {
    if (cuView || bhView) return;
    cuView = 'loading';
    try {
      const mod = fn === 'openSolar3D' ? await import('./solar3d.js') : fn === 'openPlanet3D' ? await import('./planet3d.js') : fn === 'openGiant3D' ? await import('./giant3d.js') : fn === 'openCity3D' ? await import('./city3d.js') : fn === 'openMission' ? await import('./mission.js') : await import('./closeup.js');
      if (destroyed) return;
      const paused = !g3;
      if (paused) cancelAnimationFrame(raf);
      cuView = mod[fn](root, { ...opts, onClose: () => { cuView = null; if (paused && !destroyed && !g3) { last = performance.now(); raf = requestAnimationFrame(frame); } } });
    } catch (e) { cuView = null; console.error('closeup', e); toast('가까이 보기를 열 수 없어요'); }
  }
  function openSys3D(planetName = null) {
    if (focus && focus.kind === 'planet') { openCloseup('openPlanet3D', { name: focus.name, date: simDate() }); return; }
    if (!focus || focus.kind !== 'star') return;
    const sys = focus.sys;
    openCloseup('openSystem3D', { sys, focusPlanet: planetName, toEarth: focus.toEarth || 0, startDate: simDate() });
  }
  function openSat3D(i) {
    const q = satSys.sats[i];
    openCloseup('openObject3D', { q: { ...q, alt: satSys.alt[i], vel: satSys.vel[i], desc: q.kind === 'debris' ? satSys.debrisKo(q.group) : `NORAD ${q.id}${q.year ? ` · ${q.year}년 발사` : ''}` } });
  }
  async function openBH(target) {
    if (bhView) return;
    bhView = 'loading';
    try {
      const { openBlackHole } = await import('./blackhole.js');
      if (destroyed) return;
      const paused = !g3; // 3D가 열려 있으면 2D는 이미 멈춤
      if (paused) cancelAnimationFrame(raf);
      bhView = openBlackHole(root, { target, sound,
        // 특이점까지 떨어진 뒤 '아기 우주로' — 블랙홀 체험을 닫고 멀티버스(스몰린 가설)로
        onBeyond: () => { const v = bhView; bhView = null; v?.destroy?.(); openMV('bh'); },
        onClose: () => { bhView = null; if (paused && !destroyed && !g3) { last = performance.now(); raf = requestAnimationFrame(frame); } } });
    } catch (e) { bhView = null; toast('블랙홀 체험을 열 수 없어요'); }
  }
  const bhTarget = (name) => (/궁수자리 A/.test(name) ? 'sgra' : /백조자리 X-1|V404|GRS|A0620/.test(name) ? 'cygx1' : /가이아/.test(name) ? 'gaiabh3' : /M87/.test(name) ? 'm87'
    : /센타우루스 A/.test(name) ? 'cena' : /홈베리/.test(name) ? 'holm15a' : /TON 618/.test(name) ? 'ton618' : 'sgra');
  // ── 태양의 은하 공전 ──
  // 은하 중심(궁수자리 A*)에서 약 2만 6천 광년, 초속 약 230 km로 한 바퀴 약 2억 3천만 년(은하년).
  // 실제 궤도는 완전한 원이 아니고 원반 위아래로도 출렁이지만, 위에서 내려다본 모습은 거의 원이에요.
  const ORBIT_V = 230;            // km/s (관측값 약 220~240)
  const GAL_YEAR = 2.3e8;         // 년
  const orbitOpenedAt = performance.now();
  // 태양이 향하는 방향: 백조자리 쪽(은경 90°, 은위 0° ≈ 적경 318°, 적위 +48°) → 그 쪽으로 도는 방향을 고름
  const apex = skyPosM(318.0, 48.3, 1000 * LY);
  function drawSunOrbit(a, X, Y, mpp, label) {
    if (a < 0.02) return;
    const R = Math.hypot(SUN[0] - GC[0], SUN[1] - GC[1]);
    const th0 = Math.atan2(SUN[1] - GC[1], SUN[0] - GC[0]);
    const tx = -(SUN[1] - GC[1]) / R, ty = (SUN[0] - GC[0]) / R; // 반시계 방향 접선
    const dir = (apex[0] - SUN[0]) * tx + (apex[1] - SUN[1]) * ty >= 0 ? 1 : -1;
    const rPx = R / mpp;
    ctx.save();
    // 궤도(점선)
    ctx.globalAlpha = a * 0.55; ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 1.2; ctx.setLineDash([5, 6]);
    ctx.beginPath(); ctx.arc(X(GC[0]), Y(GC[1]), rPx, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    // 과거 위치(몇 년 전엔 궤도 어디쯤?) — 화면 각도는 y가 뒤집혀 있어 부호 주의
    const at = (yearsAgo) => { const th = th0 - dir * (yearsAgo / GAL_YEAR) * Math.PI * 2; return [GC[0] + R * Math.cos(th), GC[1] + R * Math.sin(th)]; };
    const marks = [[6.6e7, '6600만 년 전 · 공룡 멸종'], [1.15e8, '반 바퀴 전 · 1억 1500만 년 전'], [2.3e8, '']];
    const big = smooth(110, 200, rPx); // 궤도가 화면에서 충분히 클 때만 과거 위치 글자(작을 땐 다른 라벨과 겹침)
    for (const [ya, txt] of marks) {
      if (!txt) continue;
      const p = at(ya);
      ctx.globalAlpha = a * 0.8; ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 2.5, 0, Math.PI * 2); ctx.fill();
      label(txt, p[0], p[1], a * 0.85 * big, { dy: -8, color: '#e8d6a0', size: 10 });
    }
    // 진행 방향 화살표(태양에서 접선 방향)
    const L = Math.min(70, Math.max(26, rPx * 0.35));
    const sxp = X(SUN[0]), syp = Y(SUN[1]);
    const ux = dir * tx, uy = -dir * ty; // 화면 좌표(y 아래로)
    const ex = sxp + ux * L, ey = syp + uy * L;
    ctx.globalAlpha = a; ctx.strokeStyle = '#ffe08a'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(sxp, syp); ctx.lineTo(ex, ey); ctx.stroke();
    const ang = Math.atan2(uy, ux);
    ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - 9 * Math.cos(ang - 0.45), ey - 9 * Math.sin(ang - 0.45)); ctx.lineTo(ex - 9 * Math.cos(ang + 0.45), ey - 9 * Math.sin(ang + 0.45)); ctx.closePath(); ctx.fillStyle = '#ffe08a'; ctx.fill();
    ctx.restore();
    // 속도·주기·이 화면을 연 뒤 움직인 거리
    const secs = (performance.now() - orbitOpenedAt) / 1000;
    const km = Math.round(ORBIT_V * secs);
    const lines = [
      `초속 약 ${ORBIT_V} km (시속 약 83만 km) · 백조자리 방향`,
      `한 바퀴 약 2억 3천만 년 · 태어나서 약 20바퀴`,
      `이 화면을 연 뒤에도 ${km.toLocaleString('ko-KR')} km 이동`,
    ];
    // 글자는 태양 옆이 아니라 화면 왼쪽 아래 고정 상자에(은하 라벨과 겹치지 않게)
    ctx.save();
    ctx.globalAlpha = a;
    ctx.font = '600 11px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace';
    const head = '태양의 은하 공전 (점선 궤도 · 화살표 = 가는 방향)';
    const bw = Math.max(...[head, ...lines].map((t) => ctx.measureText(t).width)) + 22, bh = 34 + lines.length * 16;
    const bx = 14, by = H - 112 - bh;
    ctx.fillStyle = 'rgba(8,14,10,0.78)'; ctx.strokeStyle = 'rgba(255,224,138,0.55)'; ctx.lineWidth = 1;
    ctx.fillRect(bx, by, bw, bh); ctx.strokeRect(bx + 0.5, by + 0.5, bw, bh);
    ctx.fillStyle = '#ffe08a'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(head, bx + 11, by + 8);
    lines.forEach((t, i) => { ctx.fillStyle = i === 2 ? '#9dffc4' : '#ffe8a8'; ctx.fillText(t, bx + 11, by + 26 + i * 16); });
    ctx.restore();
  }

  // 3D 은하 보기 (필요할 때만 불러옴)
  let g3 = null;
  const btn3d = $('.mu-g3');
  const btnMore = $('.mu-more');
  btnMore.addEventListener('click', () => toggleGaia());
  btn3d.addEventListener('click', () => open3D());
  async function open3D(presetIn) {
    if (g3) return;
    g3 = 'loading';
    const preset = presetIn || (s < 19.6 ? 'sun' : s < 22.2 ? 'mw' : s < 23.8 ? 'lg' : 'cosmos');
    try {
      const { openGalaxy3D } = await import('./galaxy3d.js');
      if (destroyed) return;
      cancelAnimationFrame(raf); // 2D 화면은 잠시 멈춤
      g3 = openGalaxy3D(root, {
        sky, exo: catalog, layers: starLayers.map((L) => L.d), describeDeep: deepInfo, subscribe: (f) => { g3Listeners.add(f); return () => g3Listeners.delete(f); },
        gaia: { toggle: () => toggleGaia(), get on() { return gaiaOn; }, view: (x0, x1, y0, y1, cell) => { if (gaiaOn) gaia.update(x0, x1, y0, y1, cell); } }, dwarfs: world.lgDwarfs, preset, dsoKo: DSO_KO,
        describeStar: (i) => hoverLabel({ sky: i }), openBH: (k) => openBH(k), onMultiverse: (seed) => openMV('bubble', seed), onSolar: () => openCloseup('openSolar3D', { date: simDate() }), photoFor: (name) => getPhoto(photoTitle(name)),
        onClose: () => { g3 = null; if (!destroyed) { last = performance.now(); raf = requestAnimationFrame(frame); } },
      });
    } catch (e) { g3 = null; toast('3D 보기를 열 수 없어요'); }
  }
  // ── 3D 은하: 처음부터 항상 보이는 버튼 (지금 보는 단계에 맞는 곳에서 열림) ──
  {
    const q = document.createElement('button'); q.className = 'mu-q3'; q.textContent = '3D'; q.setAttribute('aria-label', '3D 우주로(우주선)');
    root.querySelector('.mu-close').after(q);
    // 우주 화면의 기본은 3D 우주선 — 지도에서 이 버튼으로 다시 3D로
    q.addEventListener('click', () => $('.mu-ship').click());
  }
  $('.mu-go-home').addEventListener('click', () => { ui.modal.hidden = true; $('.mu-home').click(); });
  $('.mu-stay').addEventListener('click', () => { ui.modal.hidden = true; });
  $('.mu-reset').addEventListener('click', () => {
    found.clear(); found.add('earth');
    store.found = [...found]; save();
    completedThisSession = false; sessionStart = performance.now();
    ui.modal.hidden = true; s = targetS = S_START;
  });

  function close() {
    if (onClose) onClose(); else destroy();
  }

  // ── 발견 처리 ──
  let toastTimer = 0;
  function toast(msg) {
    ui.hint.style.opacity = '0';
    ui.toast.textContent = msg;
    ui.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove('show'), 2200);
  }
  function checkDiscoveries() {
    // 정해진 경로(내 위치 중심) 근처에서만 단계 발견 — 다른 천체로 날아가 확대한 경우 제외
    if (focus || nearCtx || Math.hypot(pan[0], pan[1]) > mppAt(s) * Math.min(W, H) * 0.6) return;
    let newly = null;
    for (const lv of LEVELS) {
      if (s >= lv.at && !found.has(lv.id)) { found.add(lv.id); newly = lv; }
    }
    if (!newly) return;
    store.found = [...found]; save();
    toast(`새 구역 발견 · ${newly.name} [${found.size}/${LEVELS.length}]`);
    if (found.size === LEVELS.length && !completedThisSession) {
      completedThisSession = true;
      const ms = performance.now() - sessionStart;
      const isBest = store.bestMs == null || ms < store.bestMs;
      if (isBest) { store.bestMs = ms; save(); }
      setTimeout(() => showComplete(ms, isBest), 900);
    }
  }
  function showComplete(ms, isBest) {
    ui.time.textContent = `탐험 시간 ${fmtDuration(ms)}${isBest ? ' · 최고 기록 갱신' : ` · 최고 ${fmtDuration(store.bestMs)}`}`;
    const addr = LEVELS.filter((l) => l.addr).map((l) => l.addr).reverse();
    ui.addr.innerHTML = addr.map((a) => `<div>${a}</div>`).join('') + '<div class="me">나 (여기)</div>';
    ui.modal.hidden = false;
  }

  // ── HUD 갱신 ──
  const hudCache = {};
  const setText = (key, el, v, html = false) => { if (hudCache[key] !== v) { hudCache[key] = v; if (html) el.innerHTML = v; else el.textContent = v; } };
  // 화면 가운데에서 가장 가까운 이름 있는 천체 (배율에 맞는 종류만)
  function nearestNamed(c, span) {
    let best = null, bd = span * 0.18;
    const test = (name, x, y) => { const d = Math.hypot(c[0] - x, c[1] - y); if (d < bd) { bd = d; best = name; } };
    if (s >= 15.5 && s < 20.6) {
      test('태양', SUN[0], SUN[1]);
      if (sky) {
        for (let i = 0; i < sky.rows.length; i++) { const r = sky.rows[i]; if (r[0]) test(r[0].replace(/ \(.*\)$/, ''), sky.x[i], sky.y[i]); }
        if (s > 17.3) for (const d of sky.dso) test(d.name.replace(/ \(.*\)$/, ''), d.pos[0], d.pos[1]);
      }
    } else if (s >= 20.6 && s < 23.2) {
      if (Math.hypot(c[0] - GC[0], c[1] - GC[1]) < 60000 * LY) return null; // 우리은하 안이면 '우리은하'로 충분
      for (const g of world.lgGalaxies) test(g.name, g.pos[0], g.pos[1]);
      for (const d of world.lgDwarfs || []) if (d.pos) test(d.name, d.pos[0], d.pos[1]);
    } else if (s >= 23.2) {
      for (const d of world.deepSpace) test(d.name.replace(/ \(.*\)$/, ''), d.pos[0], d.pos[1]);
    }
    return best;
  }
  // 지금 화면 가운데가 우주의 어디인지 (큰 구조 → 작은 구조)
  function whereLine() {
    const c = getCam(s);
    const d = (p) => Math.hypot(c[0] - p[0], c[1] - p[1]);
    // [이름, 크기(반지름 m)] — 화면 폭에 비해 너무 작은 곳은 빼고 보여 줌
    const chain = [['관측 가능한 우주', Infinity]];
    if (d(LANI) < 260 * MLY) chain.push(['라니아케아 초은하단', 260 * MLY]);
    if (d(VIRGO) < 62 * MLY) chain.push(['처녀자리 초은하단', 55 * MLY]);
    if (d(VIRGO) < 7 * MLY) chain.push(['처녀자리 은하단', 7 * MLY]);
    if (d(LG_CENTER) < 5 * MLY) chain.push(['국부은하군', 5 * MLY]);
    const dGC = d(GC), dSun = d(SUN);
    if (dGC < 60000 * LY) {
      chain.push(['우리은하', 50000 * LY]);
      if (dGC < 4000 * LY) chain.push(['은하 중심부', 4000 * LY]);
      else if (dSun < 3000 * LY) chain.push(['오리온 팔', 3000 * LY]);
    } else if (d(ANDROMEDA) < 120000 * LY) chain.push(['안드로메다 은하', 110000 * LY]);
    else if (d(M33) < 40000 * LY) chain.push(['삼각형자리 은하', 30000 * LY]);
    else if (d(LMC) < 15000 * LY) chain.push(['대마젤란 은하', 15000 * LY]);
    else if (d(SMC) < 8000 * LY) chain.push(['소마젤란 은하', 8000 * LY]);
    if (focus && focus.on && focus.kind === 'star') {
      if (focus.sys.distLy < 50) chain.push(['태양 이웃', 50 * LY]);
      chain.push([`${focus.name} 행성계`, Infinity]);
    } else if (dSun < 50 * LY) {
      chain.push(['태양 이웃', 50 * LY]);
      if (dSun < 1.6 * LY) {
        if (dSun > 2000 * AU) chain.push(['오르트 구름', 1.6 * LY]);
        else if (dSun > 120 * AU) { chain.push(['태양계', 1.6 * LY]); chain.push(['태양권 바깥', 1000 * AU]); }
        else {
          chain.push(['태양계', 60 * AU]);
          if (focus && focus.on && focus.kind === 'planet') chain.push([focus.name, Infinity]);
          else if (Math.hypot(c[0], c[1]) < 1.2e9) chain.push(s < 8.7 ? ['지구', 6.4e6] : ['지구와 달', 4e8]);
        }
      }
    }
    const span = Math.pow(10, s);
    const vis = chain.filter(([, r], i) => i === 0 || r >= span * 0.12).map(([n]) => n);
    const near = !(focus && focus.on) && nearestNamed(c, span);
    if (near && !vis.includes(near)) vis.push(`${near} 근처`);
    const shown = vis.length > 5 ? ['…', ...vis.slice(-4)] : vis;
    return '위치 · ' + shown.map((t, i) => (i === shown.length - 1 ? `<b>${t}</b>` : t)).join(' › ');
  }
  // 1~12 단계 바 = 배율 슬라이더: 끌면 연속 확대·축소, 숫자를 탭하면 그 단계로
  const ladderS = (clientX) => {
    const r = ui.ladder.getBoundingClientRect();
    const f = Math.max(0, Math.min(0.9999, (clientX - r.left) / r.width)) * LEVELS.length;
    const i = Math.floor(f), a = i === 0 ? S_MIN : LEVELS[i].at, b = i + 1 < LEVELS.length ? LEVELS[i + 1].at : S_MAX;
    return { i, s: a + (f - i) * (b - a) };
  };
  let ladDrag = null;
  ui.ladder.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); ui.ladder.setPointerCapture(e.pointerId); ladDrag = { x: e.clientX, moved: false }; markInteracted(); });
  ui.ladder.addEventListener('pointermove', (e) => {
    if (!ladDrag) return;
    if (!ladDrag.moved && Math.abs(e.clientX - ladDrag.x) < 5) return;
    ladDrag.moved = true; setTarget(ladderS(e.clientX).s);
  });
  const ladUp = (e) => {
    if (!ladDrag) return;
    if (!ladDrag.moved) {
      const i = ladderS(e.clientX).i;
      if (focus) exitFocus();
      pan = [0, 0]; panVel = [0, 0]; anchor = null;
      const a = LEVELS[i].at, nx = i + 1 < LEVELS.length ? LEVELS[i + 1].at : S_MAX;
      setTarget(i === 0 ? S_START : Math.min(S_MAX, a + Math.min(0.6, (nx - a) * 0.4)));
    }
    ladDrag = null;
  };
  ui.ladder.addEventListener('pointerup', ladUp); ui.ladder.addEventListener('pointercancel', () => { ladDrag = null; });
  // 축척 막대: 화면에서 이 길이가 실제로 얼마인지 (1·2·5 단위로 딱 떨어지게)
  function updateScaleBar() {
    const mpp = mppAt(s);
    const want = mpp * 90; // 약 90px
    const unit = want < 5e11 ? [1000, 'km'] : want < 3e15 ? [AU, 'AU'] : [LY, '광년'];
    let v = want / unit[0];
    const p10 = Math.pow(10, Math.floor(Math.log10(v)));
    const nice = [5, 2, 1].map((k) => k * p10).find((x) => x <= v) || p10;
    const px = (nice * unit[0]) / mpp;
    const lab = `${fmtKo(nice)} ${unit[1]}`;
    const key = lab + '|' + px.toFixed(0);
    if (hudCache.sb !== key) { hudCache.sb = key; ui.sbBar.style.width = `${px.toFixed(1)}px`; ui.sbLab.textContent = lab; }
  }
  const awayIdx = (idx) => idx <= 5 && !!awayFromSun();
  function updateHud() {
    if (s > 10.5 || focus) loadCatalogs();
    btn3d.hidden = false;
    btnSky.hidden = s > 12.5;
    btnTrip.hidden = true; // 탐사선 여행 → 우주선 메뉴 '탐사선 따라가기'로 합침
    btnMore.hidden = s < 16.5 || s > 21.8;
    btnMulti.hidden = true; // 멀티버스 → 우주선으로 우주 끝까지 가면
    let idx = 0;
    for (let i = 0; i < LEVELS.length; i++) if (s >= LEVELS[i].at) idx = i;
    // 지구에서 멀리 벗어나 있으면 지구·달 단계 설명 대신 태양계 단계로
    if (idx < 2 && !focus && Math.hypot(pan[0], pan[1]) > mppAt(s) * Math.min(W, H) * 0.6) idx = 2;
    const lv = LEVELS[idx];
    btnCity.hidden = !(earth.gl && s < 3.75 && idx === 0 && !focus);
    btnTilt.hidden = !(earth.gl && earth.setTilt && idx <= 1 && !focus);
    btnNeo.hidden = !(earth.gl && s > 6.3 && s < 11.2 && !focus);
    if (btnNeo.hidden && !neoP.hidden) { neoP.hidden = true; btnNeo.classList.remove('on'); }
    const neoMb = btnTilt.hidden ? 8 : (btnCity.hidden ? 46 : 84);
    btnNeo.style.marginBottom = `${neoMb}px`;
    // 목록은 버튼 바로 위에 — 버튼이 위로 올라가면(3D 건물·2D 버튼이 보일 때) 목록이 버튼을 덮어서 닫히지 않던 것
    neoP.style.bottom = `calc(100% + ${neoMb + 38}px)`;
    btnTilt.style.marginBottom = btnCity.hidden ? '8px' : '46px';
    const fmtCoord = (v, pos, neg) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? pos : neg}`;
    let locLine = '';
    if (idx === 0) {
      const now = new Date();
      const elev = solarElevation(myLoc.lat, myLoc.lon, now);
      const phase = elev > 0 ? '낮' : elev > -6 ? '해질녘·새벽' : elev > -18 ? '어스름' : '밤';
      const hhmm = now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
      locLine = ` · ${myLoc.label}${myLoc.approx ? '(기본값)' : ''} ${fmtCoord(myLoc.lat, 'N', 'S')}, ${fmtCoord(myLoc.lon, 'E', 'W')} · ${hhmm} ${phase} (태양 고도 ${elev.toFixed(0)}°)`;
      const au = earth.sources?.aurora;
      if (au && au.kp !== null) {
        const kp = au.kp, mood = kp < 4 ? '조용' : kp < 5 ? '활발' : kp < 7 ? '자기 폭풍' : '강한 자기 폭풍';
        const where = au.edgeLat ? (au.edgeLat <= Math.abs(myLoc.lat) + 2 ? ` · 지금 ${myLoc.label}에서도 북쪽 하늘에 보일 수 있어요!` : ` · 북위 약 ${Math.round(au.edgeLat)}° 위에서 보여요`) : '';
        locLine += ` · 오로라 Kp ${kp.toFixed(1)}(${mood})${where}`;
      }
      if (Math.pow(10, s) < 30000) {
        loadDepth();
        const ns = nearestStation(myLoc.lat, myLoc.lon, earth.stations);
        if (ns) locLine += ` · ${ns}`;
      }
    }
    const showCredit = !!earth.detailActive;
    if (hudCache.credit !== showCredit) { hudCache.credit = showCredit; ui.credit.hidden = !showCredit; }
    let extra = '';
    if (lv.id === 'solar' && seasonInfo) {
      const si = seasonInfo;
      const dateTxt = `${TODAY.getMonth() + 1}월 ${TODAY.getDate()}일`;
      extra = ` · 행성 배치는 오늘(${dateTxt}) 실제 위치 · 지구는 태양에서 ${fmtKo(si.distKm)} km, 초속 ${si.speedKms.toFixed(1)}km로 공전 중 · 북반구 ${si.season} · ${si.next.label}까지 ${si.next.days}일, 근일점까지 ${si.toPeri}일`;
    }
    if (lv.id === 'moon' && earth.gl && earth.moon) {
      const m = earth.moon;
      extra = ` · 오늘은 ${m.phase} (밝기 ${Math.round(m.illum * 100)}%) · 지금 거리 ${Math.round(m.distKm).toLocaleString('ko-KR')}km`;
    }
    if (lv.id === 'solar') extra += ' · 행성을 탭하면 위성이 보여요';
    if (lv.id === 'stars') extra += catalog ? ` · 확인된 외계 행성계 ${catalog.rows.length.toLocaleString('ko-KR')}곳(행성 ${catalog.nPlanets.toLocaleString('ko-KR')}개)이 점으로 찍혀 있어요 — 아무 별이나 탭해 방문 (데이터: Open Exoplanet Catalogue)` : ' · 표시된 별을 탭하면 그 행성계로 날아가요';
    if (lv.id === 'helio') {
      const v1 = world.probes[0];
      extra += ` · 보이저 1호는 지금 약 ${Math.round(v1.au)} AU (빛으로 ${(v1.au * 1.496e11 / 2.998e8 / 3600).toFixed(1)}시간) — 이미 태양권 밖 성간 공간이에요`;
    }
    if (lv.id === 'oort') {
      const v1 = world.probes[0];
      const yrs = Math.round((2000 - v1.au) / 3.58);
      extra += ` · 혜성의 고향. 보이저 1호도 안쪽 경계(약 2천 AU)까지 ${yrs}년, 바깥 끝(약 10만 AU)까지는 약 3만 년이 걸려요`;
    }
    const hud = focus && focus.on ? focus : nearCtx;
    if (!(focus && focus.on)) {
      // 가까이 다가가 보는 중: 배속 버튼만 보이기
      const want = !!nearCtx;
      if (hudCache.nearBar !== want) {
        hudCache.nearBar = want;
        ui.focusbar.hidden = !want;
        $('.mu-back').style.display = want ? 'none' : '';
      }
    } else if (hudCache.nearBar) { hudCache.nearBar = false; $('.mu-back').style.display = ''; }
    if (hud && hud.kind === 'star') {
      const sys = hud.sys;
      const sd = simDate();
      const when = sd.toLocaleString('ko-KR', { year: speedIdx === 3 ? 'numeric' : undefined, month: 'numeric', day: 'numeric', hour: speedIdx === 3 ? undefined : '2-digit', minute: speedIdx === 3 ? undefined : '2-digit', hour12: false });
      const dist = sys.distLy < 1000 ? `${sys.distLy}광년` : `약 ${fmtKo(sys.distLy)}광년`;
      setText('step', ui.step, 'SYS');
      setText('name', ui.name, `${sys.name} 행성계`);
      const nEx = sys.planets.filter((q) => q.t0).length;
      const posNote = nEx === sys.planets.length ? '행성 위치는 통과 관측 기반 실제 위치' : nEx ? `${nEx}개 행성은 실제 위치, 나머지는 근사` : '궤도 위 위치는 근사';
      setText('desc', ui.desc, `${dist} · ${sys.star.type}. ${sys.desc} (궤도 거리·주기는 실제, ${posNote}) · T ${when} (${SPEEDS[speedIdx][1]}) · 행성을 탭하면 정보가 나와요`);
    } else if (hud) {
      const info = PLANET_INFO[hud.name];
      const ms = MOONS[hud.name];
      const exactNote = hud.name === '목성' ? '' : ms ? ' (위성 거리·주기는 실제, 위치는 근사)' : '';
      const sd = simDate();
      const when = sd.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
      setText('step', ui.step, 'ORB');
      setText('name', ui.name, ms ? `${hud.name}과 위성들` : hud.name);
      setText('desc', ui.desc, `${info.moons}${exactNote} · T ${when} (${SPEEDS[speedIdx][1]})${ms ? ' · 위성을 탭하면 정보가 나와요' : ''}`);
    } else if (awayIdx(idx)) {
      // 다른 별 근처: 태양 기준 설명(프록시마까지 4.24광년, 태양계…) 대신 지금 있는 곳 이야기
      const dSun = awayFromSun(), here = hereName();
      setText('step', ui.step, `${String(idx + 1).padStart(2, '0')}/${LEVELS.length}`);
      setText('name', ui.name, here ? `${here} 근처` : '성간 공간');
      const empty = targetS <= AWAY_MIN_S + 0.05 ? ' 행성 자료가 없는 곳이라 이 정도까지만 확대돼요.' : '';
      const cat = idx === 5 && catalog ? ' 외계 행성이 확인된 별은 점으로 찍혀 있어요 — 탭하면 그 행성계로 가요.' : '';
      setText('desc', ui.desc, `태양에서 ${fmtLy(dSun / LY)} 떨어진 곳 — 여기 보이는 건 태양계가 아니라 ${here || '이 근처 별'} 주변이에요.${empty}${cat} ⌂ 버튼을 누르면 지구로 돌아가요.`);
    } else {
      setText('step', ui.step, `${String(idx + 1).padStart(2, '0')}/${LEVELS.length}`);
      setText('name', ui.name, lv.name);
      setText('desc', ui.desc, idx === 0 ? lv.desc + locLine : lv.desc + extra);
    }
    const span = Math.pow(10, s);
    // 12단계 사다리: 지금 단계 · 발견한 단계 · 연속 위치 표시
    const ladderKey = idx + ':' + [...found].join(',');
    if (hudCache.ladder !== ladderKey) {
      hudCache.ladder = ladderKey;
      ui.ladder.querySelectorAll('.mu-lv').forEach((b, i) => { b.classList.toggle('cur', i === idx); b.classList.toggle('found', found.has(LEVELS[i].id)); });
    }
    let frac = 0;
    for (let i = 0; i < LEVELS.length; i++) {
      const a = i === 0 ? S_MIN : LEVELS[i].at, b = i + 1 < LEVELS.length ? LEVELS[i + 1].at : S_MAX;
      if (s >= a && (s < b || i === LEVELS.length - 1)) { frac = i + Math.min(1, Math.max(0, (s - a) / (b - a))); break; }
    }
    const lvW = ui.ladder.clientWidth;
    if (lvW) ui.lvMark.style.left = `${(frac / LEVELS.length) * lvW}px`;
    const away = !hud && awayIdx(idx) ? hereName() || '성간 공간' : '';
    const lvName = hud && hud.kind === 'star' ? `${hud.sys.name} 행성계` : hud ? hud.name : away ? `${String(idx + 1).padStart(2, '0')} ${away}${away === '성간 공간' ? '' : ' 근처'}` : `${String(idx + 1).padStart(2, '0')} ${LEVELS[idx].name}`;
    setText('lv', ui.lvText, `<b>${lvName}</b> · 폭 <b>${fmtLength(span)}</b> · 빛으로 ${fmtLightTime(span)} · 발견 ${found.size}/${LEVELS.length}`, true);
    setText('where', ui.where, whereLine(), true);
    updateScaleBar();
    watchTools();
  }

  // ── 도시 라벨 (확대할수록 더 많이) ──
  // [이름, 위도, 경도, 단계] 단계 1: 세계 주요 도시, 2: 국내·지역 도시
  const CITIES = [
    ['서울', 37.57, 126.98, 1], ['부산', 35.18, 129.08, 1], ['도쿄', 35.68, 139.69, 1], ['오사카', 34.69, 135.5, 1],
    ['베이징', 39.9, 116.4, 1], ['상하이', 31.23, 121.47, 1], ['홍콩', 22.32, 114.17, 1], ['타이베이', 25.03, 121.57, 1],
    ['마닐라', 14.6, 120.98, 1], ['싱가포르', 1.35, 103.82, 1], ['방콕', 13.76, 100.5, 1], ['하노이', 21.03, 105.85, 1],
    ['뭄바이', 19.08, 72.88, 1], ['델리', 28.61, 77.21, 1], ['두바이', 25.2, 55.27, 1], ['모스크바', 55.76, 37.62, 1],
    ['이스탄불', 41.01, 28.98, 1], ['카이로', 30.04, 31.24, 1], ['라고스', 6.52, 3.38, 1], ['나이로비', -1.29, 36.82, 1],
    ['요하네스버그', -26.2, 28.05, 1], ['런던', 51.51, -0.13, 1], ['파리', 48.86, 2.35, 1], ['베를린', 52.52, 13.4, 1],
    ['로마', 41.9, 12.5, 1], ['마드리드', 40.42, -3.7, 1], ['뉴욕', 40.71, -74.0, 1], ['시카고', 41.88, -87.63, 1],
    ['로스앤젤레스', 34.05, -118.24, 1], ['샌프란시스코', 37.77, -122.42, 1], ['밴쿠버', 49.28, -123.12, 1],
    ['멕시코시티', 19.43, -99.13, 1], ['상파울루', -23.55, -46.63, 1], ['부에노스아이레스', -34.6, -58.38, 1],
    ['리마', -12.05, -77.04, 1], ['시드니', -33.87, 151.21, 1], ['멜버른', -37.81, 144.96, 1], ['오클랜드', -36.85, 174.76, 1],
    ['자카르타', -6.21, 106.85, 1], ['블라디보스토크', 43.12, 131.89, 1], ['평양', 39.04, 125.76, 1],
    ['인천', 37.46, 126.71, 2], ['수원', 37.26, 127.03, 2], ['춘천', 37.88, 127.73, 2], ['강릉', 37.75, 128.88, 2],
    ['대전', 36.35, 127.38, 2], ['청주', 36.64, 127.49, 2], ['전주', 35.82, 127.15, 2], ['광주', 35.16, 126.85, 2],
    ['대구', 35.87, 128.6, 2], ['울산', 35.54, 129.31, 2], ['포항', 36.02, 129.34, 2], ['창원', 35.23, 128.68, 2],
    ['목포', 34.81, 126.39, 2], ['여수', 34.76, 127.66, 2], ['제주', 33.5, 126.53, 2], ['서귀포', 33.25, 126.56, 2],
    ['울릉도', 37.48, 130.9, 2], ['독도', 37.24, 131.87, 2], ['후쿠오카', 33.59, 130.4, 2], ['나고야', 35.18, 136.91, 2],
    ['삿포로', 43.06, 141.35, 2], ['다롄', 38.91, 121.6, 2], ['칭다오', 36.07, 120.38, 2], ['선양', 41.8, 123.43, 2],
  ];
  function drawCities(X, Y, R) {
    const t1 = smooth(320, 520, R), t2 = smooth(2600, 4200, R);
    if (t1 < 0.02) return;
    const pin = earth.project(myLoc.lat, myLoc.lon, X, Y, R);
    ctx.font = '600 11px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
    ctx.textAlign = 'left';
    for (const [name, la, lo, tier] of CITIES) {
      const a = tier === 1 ? t1 : t2;
      if (a < 0.02) continue;
      const p = earth.project(la, lo, X, Y, R);
      if (p.z < 0.12 || p.x < -40 || p.x > W + 40 || p.y < -20 || p.y > H + 20) continue;
      if (Math.hypot(p.x - pin.x, p.y - pin.y) < 34) continue; // 내 위치 핀과 겹치면 생략
      const al = a * smooth(0.12, 0.3, p.z);
      ctx.globalAlpha = al;
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.strokeText(name, p.x + 5, p.y + 4);
      ctx.fillStyle = 'rgba(235,240,255,.95)';
      ctx.fillText(name, p.x + 5, p.y + 4);
    }
    ctx.globalAlpha = 1;
  }

  // 외계 행성계 카탈로그 점 찍기 (+ 탭 대상 등록)
  function drawCatalog(alpha, tappable, tint) {
    const mppNow = Math.pow(10, s) / Math.min(W, H);
    const [cx0, cy0] = getCam(s);
    const hw = W / 2, hh = H / 2;
    ctx.globalAlpha = alpha;
    for (const [col, idx] of catalog.groups) {
      ctx.fillStyle = tint ? `rgba(${tint},0.85)` : col;
      for (const i of idx) {
        const X = hw + (catalog.x[i] - cx0) / mppNow, Y = hh - (catalog.y[i] - cy0) / mppNow;
        if (X < -2 || X > W + 2 || Y < -2 || Y > H + 2) continue;
        ctx.fillRect(X - 0.9, Y - 0.9, 1.8, 1.8);
        if (tappable) lastPlanetScreen.push({ cat: i, x: X, y: Y, wx: catalog.x[i], wy: catalog.y[i] });
      }
    }
  }

  // ───────────── 소행성 · 혜성 · 성간 천체 ─────────────
  let small = null, smallReq = false, smallA = 0, smallKey = '', smallSel = null;
  const smallCv = document.createElement('canvas'), smallCtx = smallCv.getContext('2d');
  let smallImg = null, smallBuf = null;
  const CLASS_U32 = CLASS_COL.map((c) => { const m = c.match(/[\d.]+/g).map(Number); return ((255 << 24) | (m[2] << 16) | (m[1] << 8) | m[0]) >>> 0; });
  function drawSmall(a, camX, camY, mpp, time) {
    smallA = a;
    if (a < 0.02) return;
    if (!smallReq) { smallReq = true; loadSmallBodies().then((d) => { if (!destroyed) small = d; }).catch(() => { smallReq = false; }); }
    if (!small) return;
    const k = AU / mpp, ox = W / 2 - (camX - SUN[0]) / mpp, oy = H / 2 + (camY - SUN[1]) / mpp;
    const Wc = Math.max(1, Math.round(W * dpr)), Hc = Math.max(1, Math.round(H * dpr));
    const key = `${Wc}|${Hc}|${ox}|${oy}|${k}`;
    if (key !== smallKey) {
      smallKey = key;
      if (smallCv.width !== Wc || smallCv.height !== Hc) { smallCv.width = Wc; smallCv.height = Hc; smallImg = null; }
      if (!smallImg) { smallImg = smallCtx.createImageData(Wc, Hc); smallBuf = new Uint32Array(smallImg.data.buffer); }
      smallBuf.fill(0);
      const { x, y, cls } = small, kd = k * dpr, oxd = ox * dpr, oyd = oy * dpr, big = dpr >= 1.5;
      for (let i = 0; i < small.N; i++) {
        const X = (oxd + x[i] * kd) | 0, Y = (oyd - y[i] * kd) | 0;
        if (X < 0 || Y < 0 || X >= Wc - 1 || Y >= Hc - 1) continue;
        const j = Y * Wc + X, c = CLASS_U32[cls[i]];
        smallBuf[j] = c; if (big) { smallBuf[j + 1] = c; smallBuf[j + Wc] = c; smallBuf[j + Wc + 1] = c; }
      }
      smallCtx.putImageData(smallImg, 0, 0);
    }
    ctx.globalAlpha = a * 0.9;
    ctx.drawImage(smallCv, 0, 0, W, H);
    // 근지구 소행성(위험 천체는 더 밝게)
    for (const n of small.neos) {
      const X = ox + n.x * k, Y = oy - n.y * k;
      if (X < -3 || X > W + 3 || Y < -3 || Y > H + 3) continue;
      ctx.globalAlpha = a; ctx.fillStyle = n.pha ? '#ff4d5e' : '#ff9a7a';
      ctx.fillRect(X - 1.2, Y - 1.2, 2.4, 2.4);
    }
    // 선택한 천체 궤도
    if (smallSel && smallSel.line) {
      ctx.globalAlpha = a * 0.8; ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 1;
      ctx.beginPath(); smallSel.line.forEach(([px, py], i) => (i ? ctx.lineTo(ox + px * k, oy - py * k) : ctx.moveTo(ox + px * k, oy - py * k))); ctx.stroke();
    }
    // 혜성 · 성간 천체: 궤도선 + 현재 위치
    for (const c of small.comets) {
      const col = c.kind === 'iso' ? '255,110,255' : '120,230,255';
      ctx.globalAlpha = a * 0.45; ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 1; ctx.setLineDash(c.kind === 'iso' ? [5, 4] : []);
      ctx.beginPath(); c.line.forEach(([px, py], i) => (i ? ctx.lineTo(ox + px * k, oy - py * k) : ctx.moveTo(ox + px * k, oy - py * k))); ctx.stroke(); ctx.setLineDash([]);
      const X = ox + c.x * k, Y = oy - c.y * k;
      if (X < -40 || X > W + 40 || Y < -20 || Y > H + 20) continue;
      ctx.globalAlpha = a; ctx.fillStyle = `rgb(${col})`;
      ctx.beginPath(); ctx.arc(X, Y, 2.6, 0, Math.PI * 2); ctx.fill();
      // 꼬리: 태양 반대쪽 (가까울수록 길게)
      if (c.r < 6) { const ux = c.x / c.r, uy = c.y / c.r, L = 26 / Math.max(0.6, c.r); ctx.globalAlpha = a * 0.6; ctx.strokeStyle = `rgb(${col})`; ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X + ux * L, Y - uy * L); ctx.stroke(); }
      ctx.globalAlpha = a; ctx.font = '600 10.5px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace'; ctx.textAlign = 'left';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(c.name, X + 6, Y - 5); ctx.fillStyle = `rgb(${col})`; ctx.fillText(c.name, X + 6, Y - 5);
      if (a > 0.3) lastPlanetScreen.push({ comet: c, hoverOnly: true, x: X, y: Y });
    }
    if (a > 0.3) {
      const txt = `소행성 ${small.N.toLocaleString('ko-KR')} · 근지구 ${small.neos.length.toLocaleString('ko-KR')} · 혜성·성간 천체 ${small.comets.length}`;
      ctx.globalAlpha = a * 0.8; ctx.font = '600 10.5px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(txt, W / 2, H - 170); ctx.fillStyle = '#d8c8a8'; ctx.fillText(txt, W / 2, H - 170);
    }
  }
  let smallPickC = { t: 0, px: -1, py: -1, hit: null };
  function pickSmall(px, py, r) {
    if (!small || smallA < 0.3) return null;
    const now = performance.now();
    if (smallPickC.px === px && smallPickC.py === py && now - smallPickC.t < 250) return smallPickC.hit;
    const [camX, camY] = getCam(s), mpp = mppAt(s), k = AU / mpp;
    const ox = W / 2 - (camX - SUN[0]) / mpp, oy = H / 2 + (camY - SUN[1]) / mpp;
    let best = null, bd = r * r;
    for (const n of small.neos) { const dx = ox + n.x * k - px, dy = oy - n.y * k - py, d2 = dx * dx + dy * dy; if (d2 < bd) { bd = d2; best = { neo: n }; } }
    const { x, y } = small;
    for (let i = 0; i < small.N; i++) {
      const dx = ox + x[i] * k - px; if (dx > r || dx < -r) continue;
      const dy = oy - y[i] * k - py, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = { ast: i }; }
    }
    let hit = null;
    if (best) {
      const bx = best.neo ? best.neo.x : x[best.ast], by = best.neo ? best.neo.y : y[best.ast];
      hit = { small: best, hoverOnly: true, x: ox + bx * k, y: oy - by * k };
    }
    smallPickC = { t: now, px, py, hit };
    return hit;
  }
  function smallInfo(b) {
    const fmtD = (km) => (km >= 1 ? `${km < 10 ? km.toFixed(1) : Math.round(km)}km` : `${Math.round(km * 1000)}m`);
    if (b.neo) {
      const n = b.neo;
      const per = Math.pow(n.a, 1.5);
      const next = (small.cad || []).find((c) => c.des === n.pdes && c.jd > jdNow());
      const cls = { APO: '아폴로형', ATE: '아텐형', AMO: '아모르형', IEO: '아티라형' }[n.klass] || '';
      smallSel = { line: orbitLine(n.el ? { ...n.el, q: n.a * (1 - n.e) } : n, 200) };
      return [n.name === n.pdes ? n.pdes : `${n.name} (${n.pdes})`, `근지구 소행성 · ${cls}${n.pha ? ' · 잠재적 위험 천체' : ''} · 지름 약 ${fmtD(n.diam || diamKm(n.H))}`,
        `궤도 ${n.a.toFixed(2)} AU · 공전 ${per.toFixed(2)}년${n.moidLd ? ` · 지구 궤도와 최소 ${n.moidLd.toFixed(1)}달거리` : ''}${next ? ` · 다음 근접 ${next.cd.slice(0, 11)} (${(next.dist * 389).toFixed(1)}달거리)` : ''}`];
    }
    const i = b.ast, a = small.a[i], e = small.e[i], Hm = small.H[i] / 10, cls = classifyIdx(i);
    smallSel = null;
    return [small.names[i] || `소행성 #${i + 1}`, `${CLASS_KO[cls]} · 지름 약 ${fmtD(diamKm(Hm))} · 궤도 ${a.toFixed(2)} AU`, `공전 ${Math.pow(a, 1.5).toFixed(1)}년 · 이심률 ${e.toFixed(2)} · 위치: 행성 중력 반영해 2026년 11월로 갱신`];
  }
  const classifyIdx = (i) => small.cls[i];

  // ───────────── 인공위성 ─────────────
  let satSys = null, satA = 0, satSX = new Float32Array(0), satSY = new Float32Array(0), satVis = new Uint8Array(0);
  let satKinds = null, satKindsN = -1, issPath = null, issPathAt = 0, issPasses = null, issPassAt = 0;
  const SAT_STYLE = { station: ['#3dff8f', 2.6], active: ['rgba(235,240,255,0.95)', 1.6], starlink: ['rgba(130,205,255,0.85)', 1.3], debris: ['rgba(255,140,90,0.9)', 1.4] };
  const SAT_KO = { station: '우주정거장', active: '인공위성', starlink: '스타링크 위성', debris: '우주쓰레기(파편)' };
  function drawSats(X, Y, R, a, time) {
    if (!satSys) satSys = createSatellites();
    const S = satSys, n = S.count;
    if (!n) return;
    S.step(5);
    if (satKindsN !== n) { // 종류별 인덱스
      satKinds = { station: [], starlink: [], active: [], debris: [] };
      S.sats.forEach((q, i) => satKinds[q.kind].push(i));
      satKindsN = n;
      satSX = new Float32Array(n); satSY = new Float32Array(n); satVis = new Uint8Array(n);
    }
    const v = earth.getView(), la = v.lat * DEG, lo = v.lon * DEG;
    const C = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], E = [-Math.sin(lo), Math.cos(lo), 0], Nn = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
    const P = S.pos, ok = S.ok;
    const tilted = !!earth.tilting;
    const c0 = tilted ? earth.projectP(0, 0, 0, X, Y, R) : { x: X, y: Y };
    const pr = tilted ? (x, y, z) => { const q = earth.projectP(x, y, z, X, Y, R); return [q.x, q.y, q.z]; }
      : (x, y, z) => [X + (x * E[0] + y * E[1] + z * E[2]) * R, Y - (x * Nn[0] + y * Nn[1] + z * Nn[2]) * R, x * C[0] + y * C[1] + z * C[2]];
    // ISS 궤도선
    const iss = S.sats.findIndex((q) => /^ISS/.test(q.name));
    if (iss >= 0 && ok[iss]) {
      if (!issPath || performance.now() - issPathAt > 15000) { issPath = S.orbitPath(iss); issPathAt = performance.now(); }
      ctx.globalAlpha = a * 0.55; ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); let pen = false;
      for (const [x, y, z] of issPath) { const q = pr(x, y, z); const hidden = q[2] < 0 && (q[0] - X) ** 2 + (q[1] - Y) ** 2 < R * R; if (hidden) { pen = false; continue; } if (!pen) { ctx.moveTo(q[0], q[1]); pen = true; } else ctx.lineTo(q[0], q[1]); }
      ctx.stroke(); ctx.setLineDash([]);
    }
    for (const kind of ['debris', 'active', 'starlink', 'station']) {
      const [col, sz] = SAT_STYLE[kind];
      ctx.globalAlpha = a; ctx.fillStyle = col;
      const h = sz / 2;
      for (const i of satKinds[kind]) {
        satVis[i] = 0;
        if (!ok[i]) continue;
        const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
        let sx2, sy2, zz;
        if (tilted) {
          const q = earth.projectP(x, y, z, X, Y, R); sx2 = q.x; sy2 = q.y;
          // 지구 뒤쪽이면서 화면에서 지구 원판 안에 들면 가려짐
          if (x * C[0] + y * C[1] + z * C[2] < 0 && (sx2 - c0.x) ** 2 + (sy2 - c0.y) ** 2 < R * R) continue;
        }
        else { sx2 = X + (x * E[0] + y * E[1] + z * E[2]) * R; sy2 = Y - (x * Nn[0] + y * Nn[1] + z * Nn[2]) * R; zz = x * C[0] + y * C[1] + z * C[2]; }
        if (sx2 < -4 || sx2 > W + 4 || sy2 < -4 || sy2 > H + 4) continue;
        if (!tilted && zz < 0 && (sx2 - X) ** 2 + (sy2 - Y) ** 2 < R * R) continue; // 지구 뒤
        ctx.fillRect(sx2 - h, sy2 - h, sz, sz);
        satSX[i] = sx2; satSY[i] = sy2; satVis[i] = 1;
      }
    }
    // 정거장 라벨
    for (const i of satKinds.station) {
      if (!satVis[i]) continue;
      const nm = S.sats[i].name;
      const lab = /^ISS/.test(nm) ? 'ISS 국제우주정거장' : /CSS|TIANHE/.test(nm) ? '톈궁 우주정거장' : null;
      if (!lab) continue;
      ctx.globalAlpha = a; ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 1.2;
      const r2 = 5 + Math.sin(time * 4) * 1.2;
      ctx.beginPath(); ctx.arc(satSX[i], satSY[i], r2, 0, Math.PI * 2); ctx.stroke();
      ctx.font = '700 11px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace'; ctx.textAlign = 'left';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(lab, satSX[i] + 9, satSY[i] - 6);
      ctx.fillStyle = '#a6ffcb'; ctx.fillText(lab, satSX[i] + 9, satSY[i] - 6);
    }
    // 범례
    if (a > 0.3 && S.ready) {
      const c = S.counts;
      const txt = `실시간 · 위성 ${(c.active + c.station).toLocaleString('ko-KR')} · 스타링크 ${c.starlink.toLocaleString('ko-KR')} · 우주쓰레기 ${c.debris.toLocaleString('ko-KR')} (CelesTrak)`;
      ctx.globalAlpha = a * 0.85; ctx.font = '600 10.5px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; const ly = Math.min(H - 170, Y + R * 1.08 + 18);
      ctx.strokeText(txt, W / 2, ly); ctx.fillStyle = '#a6ffcb'; ctx.fillText(txt, W / 2, ly);
    }
  }
  function pickSat(px, py, r) {
    if (!satSys || satA < 0.3) return null;
    let best = -1, bd = r * r;
    for (let i = 0; i < satVis.length; i++) {
      if (!satVis[i]) continue;
      const dx = satSX[i] - px, dy = satSY[i] - py, d2 = dx * dx + dy * dy;
      if (d2 < bd || (satSys.sats[i].kind === 'station' && d2 < bd * 2.5)) { bd = d2; best = i; }
    }
    return best < 0 ? null : { sat: best, hoverOnly: true, x: satSX[best], y: satSY[best] };
  }
  function satInfo(i) {
    const S = satSys, q = S.sats[i];
    const l2 = `${SAT_KO[q.kind]} · 고도 ${fmtKo(Math.round(S.alt[i]))}km · 초속 ${S.vel[i].toFixed(2)}km`;
    let l3 = q.kind === 'debris' ? S.debrisKo(q.group) : `NORAD ${q.id}${q.year ? ` · ${q.year}년 발사` : ''}`;
    if (/^ISS/.test(q.name)) {
      if (!issPasses || Date.now() - issPassAt > 10 * 60000) { issPasses = S.passes(i, myLoc.lat, myLoc.lon, (d) => solarElevation(myLoc.lat, myLoc.lon, d)); issPassAt = Date.now(); }
      const p = issPasses[0];
      const f = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
      l3 = p ? `${myLoc.label}에서 맨눈으로: ${f(p.start)} · 최고 ${Math.round(p.maxEl)}° · ${azKo(p.azStart)}→${azKo(p.azEnd)} (약 ${Math.max(1, Math.round((p.end - p.start) / 60000))}분)` : `${myLoc.label}에서 48시간 안에 맨눈으로 보이는 통과 없음`;
    }
    return [q.name, l2, l3];
  }

  // ───────────── 렌더링 ─────────────
  function render(time) {
    ctx = baseCtx;
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, overlay.width, overlay.height);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#03040a';
    ctx.fillRect(0, 0, W, H);

    const mpp = Math.pow(10, s) / Math.min(W, H);
    const [camX, camY] = getCam(s);
    lastPlanetScreen.length = 0;
    lastMoonScreen.length = 0;
    const cx = W / 2, cy = H / 2;
    const sx = (x) => cx + (x - camX) / mpp;
    const sy = (y) => cy - (y - camY) / mpp;
    const onScreen = (x, y, m = 40) => x > -m && x < W + m && y > -m && y < H + m;

    const label = (text, x, y, a, { dy = -12, color = '#e8ecff', size = 12, align = 'center' } = {}) => {
      if (a < 0.05) return;
      const X = sx(x), Y = sy(y);
      if (!onScreen(X, Y, 80)) return;
      ctx.globalAlpha = a;
      ctx.font = `600 ${size}px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace`;
      ctx.textAlign = align;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
      ctx.strokeText(text, X, Y + dy);
      // 기본 라벨은 야광 초록, 지정 색 라벨도 은은한 발광
      ctx.fillStyle = color === '#e8ecff' ? '#a6ffcb' : color;
      ctx.shadowColor = color === '#e8ecff' ? 'rgba(61,255,143,.8)' : color; ctx.shadowBlur = 5;
      ctx.fillText(text, X, Y + dy);
      ctx.shadowBlur = 0;
    };
    const circle = (x, y, rWorld, a, stroke, dash = null, lw = 1) => {
      const R = rWorld / mpp;
      if (a < 0.02 || R < 2 || R > 2e5) return;
      ctx.globalAlpha = a;
      ctx.strokeStyle = stroke; ctx.lineWidth = lw;
      ctx.setLineDash(dash || []);
      ctx.beginPath(); ctx.arc(sx(x), sy(y), R, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    };
    const glow = (x, y, rPx, a, rgb) => {
      if (a < 0.02 || rPx < 0.5) return;
      const X = sx(x), Y = sy(y);
      if (!onScreen(X, Y, rPx)) return;
      const g = ctx.createRadialGradient(X, Y, 0, X, Y, rPx);
      g.addColorStop(0, `rgba(${rgb},1)`);
      g.addColorStop(0.25, `rgba(${rgb},0.45)`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.globalAlpha = a; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(X, Y, rPx, 0, Math.PI * 2); ctx.fill();
    };
    const drawCloud = (cloud, a, size = 1.5) => {
      if (a < 0.02) return;
      ctx.globalAlpha = a;
      for (const [color, pts] of cloud.groups) {
        ctx.fillStyle = color;
        for (let i = 0; i < pts.length; i += 2) {
          const X = cx + (pts[i] - camX) / mpp, Y = cy - (pts[i + 1] - camY) / mpp;
          if (X < -2 || X > W + 2 || Y < -2 || Y > H + 2) continue;
          ctx.fillRect(X, Y, size, size);
        }
      }
    };

    // 라벨 겹침 방지 배치
    const placedLabels = [];
    const tryLabel = (text, X, Y, a, color, size = 10, dy = -9) => {
      const w = text.length * size * 0.75 + 6, h = size + 4;
      const bx = X - w / 2, by = Y + dy - h;
      if (placedLabels.some((q) => bx < q.x + q.w && bx + w > q.x && by < q.y + q.h && by + h > q.y)) return false;
      placedLabels.push({ x: bx, y: by, w, h });
      ctx.globalAlpha = a;
      ctx.font = `600 ${size}px "SF Mono",Menlo,Consolas,"Apple SD Gothic Neo","Noto Sans KR",monospace`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)'; ctx.strokeText(text, X, Y + dy);
      ctx.fillStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 4; ctx.fillText(text, X, Y + dy); ctx.shadowBlur = 0;
      return true;
    };
    const DSO_COL = { neb: '255,122,182', pn: '122,240,255', snr: '255,176,90', oc: '191,227,255', gc: '255,224,138', bh: '199,140,255', psr: '90,255,255', mag: '255,110,255', ns: '160,255,255', bd: '200,140,100', star: '255,154,106', cloud: '230,230,240', planet: '120,255,200' };
    const dsoIcon = (d, X, Y, a) => {
      const c = DSO_COL[d.kind];
      ctx.globalAlpha = a; ctx.strokeStyle = `rgba(${c},0.95)`; ctx.fillStyle = `rgba(${c},0.95)`; ctx.lineWidth = 1.2;
      const ring = (r, dash) => { ctx.setLineDash(dash || []); ctx.beginPath(); ctx.arc(X, Y, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); };
      switch (d.kind) {
        case 'neb': case 'cloud': {
          const g = ctx.createRadialGradient(X, Y, 0, X, Y, 9);
          g.addColorStop(0, `rgba(${c},0.8)`); g.addColorStop(1, `rgba(${c},0)`);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, 9, 0, Math.PI * 2); ctx.fill();
          if (d.kind === 'neb') ring(6, [2, 2]);
          break;
        }
        case 'pn': ring(4); ctx.fillRect(X - 0.7, Y - 0.7, 1.4, 1.4); break;
        case 'snr': ring(5.5, [3, 2]); break;
        case 'oc': for (let k = 0; k < 5; k++) { const an = k * 1.2566 + 0.3; ctx.fillRect(X + Math.cos(an) * 4 - 0.8, Y + Math.sin(an) * 4 - 0.8, 1.6, 1.6); } break;
        case 'gc': { const g = ctx.createRadialGradient(X, Y, 0, X, Y, 6); g.addColorStop(0, `rgba(${c},1)`); g.addColorStop(1, `rgba(${c},0)`); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, 6, 0, Math.PI * 2); ctx.fill(); break; }
        case 'bh': ctx.lineWidth = 2; ring(5); ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(X, Y, 3.4, 0, Math.PI * 2); ctx.fill(); break;
        case 'psr': case 'mag': case 'ns': {
          ctx.fillRect(X - 1.3, Y - 1.3, 2.6, 2.6);
          if (d.kind !== 'ns') { const an = time * (d.kind === 'psr' ? 4 : 1.5); ctx.beginPath(); ctx.moveTo(X - Math.cos(an) * 8, Y - Math.sin(an) * 8); ctx.lineTo(X + Math.cos(an) * 8, Y + Math.sin(an) * 8); ctx.stroke(); }
          break;
        }
        case 'planet': ring(3.5); ctx.beginPath(); ctx.ellipse(X, Y, 6.5, 2, -0.4, 0, Math.PI * 2); ctx.stroke(); break;
        default: ctx.fillRect(X - 1.5, Y - 1.5, 3, 3); ctx.beginPath(); ctx.moveTo(X - 6, Y); ctx.lineTo(X + 6, Y); ctx.moveTo(X, Y - 6); ctx.lineTo(X, Y + 6); ctx.stroke();
      }
    };
    // 실제 별 + 성운·성단·블랙홀
    function drawSky() {
      if (!sky) return;
      const fk = focus ? 1 - focus.blend : 1;
      const aS = band(s, 16.2, 21.0) * fk;
      if (s > 15.8) requestDeep();
      drawDeep(aS * 0.9, camX, camY, mpp);
      if (aS > 0.02) {
        for (const b of sky.buckets) {
          ctx.globalAlpha = aS * (b.size >= 2.1 ? 1 : 0.8);
          ctx.fillStyle = `rgb(${b.rgb})`;
          const h = b.size / 2;
          for (const i of b.idx) {
            const X = cx + (sky.x[i] - camX) / mpp, Y = cy - (sky.y[i] - camY) / mpp;
            if (X < -4 || X > W + 4 || Y < -4 || Y > H + 4) continue;
            ctx.fillRect(X - h, Y - h, b.size, b.size);
            if (aS > 0.3) lastPlanetScreen.push({ sky: i, hoverOnly: true, x: X, y: Y, wx: sky.x[i], wy: sky.y[i] });
          }
        }
        // 고정 라벨(여기 · 추천 행성계) 자리는 비워 둠
        const keep = (wx, wy, w, dy) => { const X = sx(wx), Y = sy(wy); placedLabels.push({ x: X - w / 2, y: Y + dy - 14, w, h: 16 }); };
        keep(0, 0, 70, 22); keep(0, 0, 40, -6);
        for (const { sys, pos } of world.systems) keep(pos[0], pos[1], sys.name.length * 11 + 60, -13);
        // 밝은 별 반짝임 + 이름(겹치지 않게, 밝은 순)
        let nLab = 0;
        for (let i = 0; i < sky.rows.length && nLab < 26; i++) {
          const r = sky.rows[i];
          if (!r[0] || r[5] > 3.0) continue;
          const X = cx + (sky.x[i] - camX) / mpp, Y = cy - (sky.y[i] - camY) / mpp;
          if (!onScreen(X, Y, 0)) continue;
          if (r[5] < 1.6) glow(sky.x[i], sky.y[i], 6, aS * 0.8, '255,245,230');
          if (tryLabel(r[0].replace(/ \(.*\)$/, ''), X, Y, aS * 0.9, '#a6ffcb')) nLab++;
        }
      }
      const aD = band(s, 17.4, 22.4) * fk;
      if (aD > 0.02) {
        for (const d of sky.dso) {
          const X = sx(d.pos[0]), Y = sy(d.pos[1]);
          if (!onScreen(X, Y, 10)) continue;
          dsoIcon(d, X, Y, aD);
          if (aD > 0.3) lastPlanetScreen.push({ dso: d, hoverOnly: true, x: X, y: Y, wx: d.pos[0], wy: d.pos[1] });
        }
        for (const d of sky.dso) {
          const X = sx(d.pos[0]), Y = sy(d.pos[1]);
          if (onScreen(X, Y, 0)) tryLabel(d.name.replace(/ \(.*\)$/, ''), X, Y, aD * 0.85, `rgb(${DSO_COL[d.kind]})`, 10, -11);
        }
      }
    }
    // 은하군·은하단·거대 구조·가장 먼 천체 — 각자 어울리는 배율에서만 보임
    function drawDeepSpace() {
      const aAll = band(s, 22.6, 28);
      if (aAll < 0.02) return;
      const span = Math.max(W, H);
      for (const d of world.deepSpace) {
        const R = (d.mly * MLY) / mpp;
        const a = aAll * smooth(14, 40, R) * (1 - smooth(span * 1.2, span * 3, R));
        if (a < 0.03) continue;
        const X = sx(d.pos[0]), Y = sy(d.pos[1]);
        if (!onScreen(X, Y, 60)) continue;
        const col = { bh: '199,140,255', grp: '200,215,255', cl: '255,230,200', sc: '255,209,102', wall: '183,168,255', void: '120,140,200', far: '255,106,90', gal: '255,190,240' }[d.kind];
        ctx.globalAlpha = a; ctx.strokeStyle = `rgba(${col},0.9)`; ctx.lineWidth = 1.2;
        if (d.kind === 'void') {
          const rv = (d.name.startsWith('목동') ? 165 : 60) * MLY / mpp;
          ctx.setLineDash([4, 5]); ctx.beginPath(); ctx.arc(X, Y, Math.max(8, rv), 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        } else if (d.kind === 'wall') {
          const len = ({ 'CfA2 장성': 500, '슬론 장성': 1370, '거대 호 (Giant Arc)': 3300, '빅 링 (Big Ring)': 1300, '헤라클레스-북쪽왕관자리 장성': 10000 }[d.name] || 1000) * MLY / mpp;
          ctx.setLineDash([3, 4]); ctx.beginPath();
          if (d.name.startsWith('빅 링')) ctx.arc(X, Y, Math.max(6, len / 2), 0, Math.PI * 2);
          else ctx.ellipse(X, Y, Math.max(8, len / 2), Math.max(3, len / 12), 0.6, 0, Math.PI * 2);
          ctx.stroke(); ctx.setLineDash([]);
        } else {
          glow(d.pos[0], d.pos[1], d.kind === 'cl' || d.kind === 'sc' ? 12 : 7, a, col);
          if (d.kind === 'bh') { ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(X, Y, 3.2, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(X, Y, 5.5, 0, Math.PI * 2); ctx.stroke(); }
          if (d.kind === 'far') { ctx.beginPath(); ctx.moveTo(X - 9, Y); ctx.lineTo(X - 4, Y); ctx.moveTo(X + 4, Y); ctx.lineTo(X + 9, Y); ctx.moveTo(X, Y - 9); ctx.lineTo(X, Y - 4); ctx.moveTo(X, Y + 4); ctx.lineTo(X, Y + 9); ctx.stroke(); }
          if (d.kind === 'sc') { ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.arc(X, Y, 16, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
        }
        if (a > 0.3) lastPlanetScreen.push({ deep: d, hoverOnly: true, x: X, y: Y, wx: d.pos[0], wy: d.pos[1] });
        tryLabel(d.name.replace(/ \(.*\)$/, ''), X, Y, a * 0.9, `rgb(${col})`, 10, -13);
      }
    }

    // ── 관측 가능한 우주의 끝 (우주 배경 복사) ──
    const aObs = band(s, 26.0, 99);
    if (aObs > 0.02) {
      const R = R_OBS / mpp, X = sx(0), Y = sy(0);
      const g = ctx.createRadialGradient(X, Y, R * 0.94, X, Y, R * 1.08);
      g.addColorStop(0, 'rgba(255,140,70,0)');
      g.addColorStop(0.45, 'rgba(255,130,60,0.55)');
      g.addColorStop(0.7, 'rgba(160,40,30,0.45)');
      g.addColorStop(1, 'rgba(12,4,6,0.95)');
      ctx.globalAlpha = aObs; ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      label('관측 가능한 우주의 끝 · 우주 배경 복사', 0, R_OBS * 1.02, aObs, { dy: -6, color: '#ffb38a', size: 12 });
    }

    // ── 코스믹 웹 ──
    const aWeb = band(s, 25.0, 99);
    if (aWeb > 0.02) { // 필라멘트 구조(통계적 재현) — 선으로만
      ctx.globalAlpha = aWeb * 0.22; ctx.strokeStyle = '#8f7bff'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [a, b] of world.webEdges) { ctx.moveTo(sx(a[0]), sy(a[1])); ctx.lineTo(sx(b[0]), sy(b[1])); }
      ctx.stroke();
      label('코스믹 웹 필라멘트 (모양은 통계적 재현)', 0, -R_OBS * 0.55, aWeb * 0.7 * (1 - smooth(26.8, 27.1, s)), { color: '#b7a8ff', size: 10 });
    }
    drawDeepSpace(time);

    // ── 라니아케아 ──
    const aLani = band(s, 24.0, 26.4);
    if (aLani > 0.02) {
      ctx.globalAlpha = aLani * 0.35; ctx.strokeStyle = '#6fd3ff'; ctx.lineWidth = 1;
      for (const line of world.flows) {
        ctx.beginPath();
        for (let i = 0; i < line.length; i += 2) {
          const X = sx(line[i]), Y = sy(line[i + 1]);
          i === 0 ? ctx.moveTo(X, Y) : ctx.lineTo(X, Y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = aLani * 0.6; ctx.strokeStyle = '#ffd166'; ctx.setLineDash([6, 6]); ctx.beginPath();
      world.laniBoundary.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(sx(x), sy(y)) : ctx.lineTo(sx(x), sy(y))));
      ctx.stroke(); ctx.setLineDash([]);
      glow(GA[0], GA[1], 18, aLani * 0.8, '150,210,255');
      label('거대 인력체 (Great Attractor)', GA[0], GA[1], aLani * smooth(24.8, 25.0, s) * (1 - smooth(25.6, 25.9, s)), { dy: -16, color: '#9fdcff' });
      label('라니아케아 초은하단', LANI[0], LANI[1] + 285 * MLY, aLani * (1 - smooth(25.6, 25.9, s)), { color: '#ffd166', size: 13 });
    }

    // ── 처녀자리 초은하단 ──
    const aVir = band(s, 23.0, 25.6);
    if (aVir > 0.02) {
      glow(VIRGO[0], VIRGO[1], 22, aVir * 0.7, '255,230,200');
      label('처녀자리 은하단', VIRGO[0], VIRGO[1], aVir * (1 - smooth(24.5, 24.9, s)), { dy: -20 });
      label('국부은하군', 0, 0, aVir * smooth(23.8, 24.1, s) * (1 - smooth(24.4, 24.8, s)), { dy: 46, color: '#b7bfdc', size: 11 });
    }

    // ── 국부은하군 ──
    const aLG = band(s, 21.4, 24.6);
    if (aLG > 0.02) {
      for (const d of world.lgDwarfs) {
        const X = sx(d.pos[0]), Y = sy(d.pos[1]);
        if (!onScreen(X, Y, 10)) continue;
        glow(d.pos[0], d.pos[1], 4, aLG * 0.9, '200,215,255');
        if (aLG > 0.3) lastPlanetScreen.push({ gal: d, hoverOnly: true, x: X, y: Y, wx: d.pos[0], wy: d.pos[1] });
      }
      for (const g of world.lgGalaxies) {
        const rPx = g.r / mpp;
        const X = sx(g.pos[0]), Y = sy(g.pos[1]);
        if (!onScreen(X, Y, rPx * 2 + 20)) continue;
        const isMW = g.name === '우리은하';
        const a = aLG * (isMW ? smooth(21.8, 22.6, s) : 1);
        if (a > 0.3) lastPlanetScreen.push({ lgal: g, hoverOnly: true, x: X, y: Y, wx: g.pos[0], wy: g.pos[1] });
        if (rPx > 1) {
          ctx.save();
          ctx.translate(X, Y); ctx.rotate(g.rot); ctx.scale(1, g.ar);
          const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, rPx * 1.2);
          gr.addColorStop(0, `rgba(${g.color},0.95)`);
          gr.addColorStop(0.3, `rgba(${g.color},0.35)`);
          gr.addColorStop(1, `rgba(${g.color},0)`);
          ctx.globalAlpha = a; ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(0, 0, rPx * 1.2, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        } else {
          glow(g.pos[0], g.pos[1], 5, a, g.color);
        }
        const showLabel = !g.small || rPx > 2;
        if (showLabel) label(g.name, g.pos[0], g.pos[1], aLG * (1 - smooth(23.4, 23.9, s)), { dy: -Math.max(16, rPx * g.ar + 10), size: 12 });
      }
    }

    // ── 우리은하 ──
    const aMW = band(s, 19.2, 23.0);
    if (aMW > 0.02) {
      glow(GC[0], GC[1], (55000 * LY) / mpp, aMW * 0.35, '200,190,255');
      drawCloud(world.galaxy, aMW * 0.55, 1.1);
      if (catalog) {
        const aC = aMW * (1 - smooth(21.6, 22.2, s)) * (focus ? 1 - focus.blend : 1);
        drawCatalog(aC, aC > 0.15, '120,255,210');
        label(`외계 행성계 ${catalog.rows.length.toLocaleString('ko-KR')}곳 — 지금까지 찾은 범위`, SUN[0], SUN[1] - 9000 * LY, aC * smooth(20.0, 20.5, s), { color: '#7ee0c3', size: 11 });
      }
      glow(GC[0], GC[1], (6000 * LY) / mpp, aMW * 0.7, '255,220,160');
      label('은하 중심 (궁수자리 A*)', GC[0], GC[1], aMW * (1 - smooth(21.8, 22.3, s)), { dy: -14, color: '#ffe0a8', size: 11 });
      glow(SUN[0], SUN[1], 4, aMW * smooth(20.4, 20.8, s), '255,240,200');
      label('태양 · 오리온 팔', SUN[0], SUN[1], aMW * smooth(20.4, 20.8, s) * (1 - smooth(21.8, 22.3, s)), { dy: -9, color: '#ffe8a8', size: 10 });
      label('우리은하', GC[0], GC[1] + 60000 * LY, aMW * (1 - smooth(21.8, 22.3, s)), { dy: 0, size: 14 });
      drawSunOrbit(aMW * smooth(20.3, 20.9, s) * (1 - smooth(22.0, 22.6, s)), sx, sy, mpp, label);
    }

    // ── 이웃 별들 ──
    const aStars = band(s, 16.2, 20.2);
    drawSky(time);
    if (aStars > 0.02) {
      // 외계 행성계 (탭하면 이동)
      const aSys = aStars * (focus ? 1 - focus.blend : 1);
      if (catalog && aSys > 0.02) drawCatalog(aSys, aSys > 0.15);
      const placed = []; // 라벨 겹침 방지(위로 쌓기)
      for (const { sys, pos } of world.systems) {
        const X = sx(pos[0]), Y = sy(pos[1]);
        if (!onScreen(X, Y, 20) || aSys < 0.02) continue;
        glow(pos[0], pos[1], 9, aSys, sys.star.color);
        const pulse = 7 + 2 * Math.sin(time * 2.4 + sys.distLy);
        ctx.globalAlpha = aSys * 0.8; ctx.strokeStyle = '#7ee0c3'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(X, Y, pulse, 0, Math.PI * 2); ctx.stroke();
        let dy = -13;
        while (placed.some((q) => Math.abs(q.x - X) < 110 && Math.abs(q.y - (Y + dy)) < 14)) dy -= 14;
        placed.push({ x: X, y: Y + dy });
        if (dy < -13) { // 쌓인 라벨은 가는 선으로 별과 연결
          ctx.globalAlpha = aSys * 0.5; ctx.strokeStyle = '#7ee0c3'; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.moveTo(X, Y - 8); ctx.lineTo(X, Y + dy + 4); ctx.stroke();
        }
        label(`◆ ${sys.name} 행성계`, pos[0], pos[1], aSys, { dy, color: '#9ff0d6', size: 11 });
        if (aSys > 0.3) lastPlanetScreen.push({ name: sys.name, sys: sys.id, x: X, y: Y, wx: pos[0], wy: pos[1] });
      }
    }

    // ── 오르트 구름 ──
    const aOort = band(s, 14.6, 18.2) * (focus ? 1 - focus.blend : 1);
    if (aOort > 0.02) {
      ctx.globalAlpha = aOort * 0.13 * smooth(14.9, 15.4, s); ctx.strokeStyle = '#9fc8ff'; ctx.lineWidth = 1;
      for (const pts of world.comets) {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
        ctx.stroke();
      }
      drawCloud(world.oort, aOort, 1.6);
      const aL = aOort * smooth(15.4, 15.9, s);
      circle(SUN[0], SUN[1], 2000 * AU, aL * 0.5, '#9fc8ff', [3, 5]);
      circle(SUN[0], SUN[1], 20000 * AU, aL * 0.45, '#9fc8ff', [3, 5]);
      circle(SUN[0], SUN[1], 100000 * AU, aL * 0.4, '#9fc8ff', [3, 5]);
      circle(SUN[0], SUN[1], 125000 * AU, aL * 0.5, '#ffd166', [2, 6]);
      label('내부 오르트 구름(힐스 구름) · 2천~2만 AU', SUN[0], SUN[1] + 2000 * AU, aL * (1 - smooth(15.9, 16.2, s)), { dy: -6, color: '#aad2ff', size: 11 });
      label('외부 오르트 구름 · 2만~10만 AU (약 1.6광년)', SUN[0], SUN[1] + 20000 * AU, aL * smooth(16.1, 16.4, s) * (1 - smooth(17.1, 17.4, s)), { dy: -6, color: '#aad2ff', size: 11 });
      label('태양 중력이 이기는 경계 · 약 2광년', SUN[0], SUN[1] - 125000 * AU, aL * smooth(16.6, 16.9, s) * (1 - smooth(17.1, 17.4, s)), { dy: 14, color: '#ffd166', size: 11 });
      label('장주기 혜성 궤도', world.comets[0][100][0], world.comets[0][100][1], aL * 0.8 * (1 - smooth(16.8, 17.2, s)), { dy: -6, color: '#9fc8ff', size: 10 });
    }
    // ── 소행성대 · 카이퍼 벨트 · 왜행성 · 탐사선 ──
    const aAst = band(s, 10.6, 13.2) * (focus ? 1 - focus.blend : 1);
    if (aAst > 0.02) {
      drawSmall(Math.max(aAst, band(s, 12.4, 15.6) * (focus ? 1 - focus.blend : 1)), camX, camY, mpp, time);
      label('소행성대 · 2.1~3.3 AU', SUN[0], SUN[1] - 3.3 * AU, aAst * smooth(11.4, 11.7, s), { dy: -6, color: '#d8c8a8', size: 10 });
    }
    const aKui = band(s, 12.4, 15.6) * (focus ? 1 - focus.blend : 1);
    if (aKui > 0.02) {
      if (aAst <= 0.02) drawSmall(aKui, camX, camY, mpp, time);
      label('카이퍼 벨트 · 30~50 AU', SUN[0], SUN[1] - 50 * AU, aKui * smooth(13.0, 13.3, s) * (1 - smooth(14.8, 15.2, s)), { dy: -6, color: '#aac4ff', size: 11 });
      // 명왕성 (실제 위치·궤도)
      ctx.globalAlpha = aKui * 0.35; ctx.strokeStyle = '#c6b3a0'; ctx.lineWidth = 1;
      ctx.beginPath(); world.pluto.path.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
      glow(world.pluto.pos[0], world.pluto.pos[1], 5, aKui, '230,210,190');
      label(`명왕성 · ${world.pluto.r.toFixed(1)} AU`, world.pluto.pos[0], world.pluto.pos[1], aKui * (1 - smooth(14.0, 14.3, s)), { dy: -9, color: '#e8d8c8', size: 10 });
      for (const d of world.dwarfPlanets) {
        glow(d.pos[0], d.pos[1], 4, aKui, '220,220,235');
        label(`${d.name} · ${Math.round(d.au)} AU`, d.pos[0], d.pos[1], aKui * smooth(13.2, 13.5, s) * (1 - smooth(14.0, 14.3, s)), { dy: -8, color: '#d8dcef', size: 10 });
      }
    }
    const aPrb = band(s, 12.6, 16.2) * (focus ? 1 - focus.blend : 1);
    if (aPrb > 0.02) {
      for (const pr of world.probes) {
        const X = sx(pr.pos[0]), Y = sy(pr.pos[1]);
        if (!onScreen(X, Y, 40)) continue;
        // 태양에서 탐사선까지 지나온 길
        ctx.globalAlpha = aPrb * 0.25; ctx.strokeStyle = pr.alive ? '#ffd166' : '#aaa'; ctx.setLineDash([2, 4]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(sx(SUN[0]), sy(SUN[1])); ctx.lineTo(X, Y); ctx.stroke(); ctx.setLineDash([]);
        ctx.globalAlpha = aPrb; ctx.fillStyle = pr.alive ? '#ffd166' : '#bbbbbb';
        ctx.beginPath(); ctx.moveTo(X, Y - 4); ctx.lineTo(X + 4, Y); ctx.lineTo(X, Y + 4); ctx.lineTo(X - 4, Y); ctx.closePath(); ctx.fill();
        label(`▲ ${pr.name} · ${Math.round(pr.au)} AU${pr.alive ? '' : ' (교신 종료)'}`, pr.pos[0], pr.pos[1], aPrb * smooth(13.6, 13.9, s) * (1 - smooth(14.1, 14.4, s)), { dy: -9, color: pr.alive ? '#ffe08a' : '#c8c8c8', size: 10 });
        if (aPrb > 0.3) lastPlanetScreen.push({ name: pr.name, probe: pr, x: X, y: Y, wx: pr.pos[0], wy: pr.pos[1] });
      }
    }
    const aHelio = band(s, 12.8, 16.4) * (focus ? 1 - focus.blend : 1);
    circle(SUN[0], SUN[1], 120 * AU, aHelio * 0.7, '#7fd1ff', [4, 5], 1.2);
    label('태양권계면', SUN[0], SUN[1] + 120 * AU, aHelio * smooth(13.6, 14.0, s) * (1 - smooth(15.2, 15.6, s)), { dy: -6, color: '#7fd1ff', size: 11 });

    // ── 태양계 ──
    const aSol = band(s, 10.3, 15.6) * (focus ? 1 - focus.blend : 1); // 행성 포커스 중엔 숨김
    if (aSol > 0.02) {
      // 실제 궤도(타원) — 지구 궤도는 조금 더 밝게
      for (const p of world.planets) {
        const op = p.orbit / mpp;
        if (op < 3 || op > 2e5) continue;
        ctx.globalAlpha = aSol * (p.name === '지구' ? 0.55 : 0.3);
        ctx.strokeStyle = p.name === '지구' ? '#7fb6ff' : '#8fa2d8'; ctx.lineWidth = 1;
        ctx.beginPath();
        p.orbitPath.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
        ctx.stroke();
      }
      const sunR = 6.96e8 / mpp;
      glow(SUN[0], SUN[1], Math.max(sunR * 4, 14), aSol, '255,200,90');
      if (sunR > 1) {
        ctx.globalAlpha = aSol; ctx.fillStyle = '#ffe08a';
        ctx.beginPath(); ctx.arc(sx(SUN[0]), sy(SUN[1]), sunR, 0, Math.PI * 2); ctx.fill();
      }
      label('태양', SUN[0], SUN[1], aSol * (1 - smooth(13.6, 14.0, s)), { dy: -Math.max(16, sunR + 8), color: '#ffe08a' });
      for (const p of world.planets) {
        if (p.name === '지구') continue;
        const orbitPx = p.orbit / mpp;
        if (orbitPx < 6) continue;
        const rPx = Math.max(2, p.r / mpp);
        if (aSol > 0.25) lastPlanetScreen.push({ name: p.name, x: sx(p.pos[0]), y: sy(p.pos[1]), wx: p.pos[0], wy: p.pos[1] });
        ctx.globalAlpha = aSol; ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(sx(p.pos[0]), sy(p.pos[1]), rPx, 0, Math.PI * 2); ctx.fill();
        if (orbitPx > 28) {
          const d = PERIOD_DAYS[p.name];
          const per = d < 1000 ? `${Math.round(d)}일` : `${(d / 365.25).toFixed(1)}년`;
          label(orbitPx > 70 ? `${p.name} · 공전 ${per}` : p.name, p.pos[0], p.pos[1], aSol, { dy: -Math.max(9, rPx + 6), size: 11, color: '#cfd6f5' });
        }
      }
    }

    // ── 행성계 상세: 탭해서 들어갔을 때(포커스) + 가까이 다가갔을 때(자동) ──
    const drawStarSystem = (sys, pos, fa, toEarth, starTarget) => {
      const X = sx(pos[0]), Y = sy(pos[1]);
      const AUpx = 1.495978707e11 / mpp;
      // 생명 가능 지대
      const h0 = sys.hz[0] * AUpx, h1 = sys.hz[1] * AUpx;
      if (h1 > 3) {
        ctx.globalAlpha = fa * 0.16; ctx.fillStyle = '#4fd1a5';
        ctx.beginPath(); ctx.arc(X, Y, h1, 0, Math.PI * 2); ctx.arc(X, Y, h0, 0, Math.PI * 2, true); ctx.fill();
        if (h1 > 40) label('생명 가능 지대', pos[0], pos[1] - ((sys.hz[0] + sys.hz[1]) / 2) * 1.495978707e11, fa * 0.9, { dy: 4, color: '#7ee0c3', size: 10 });
      }
      // 비교용: 우리 태양계 궤도
      const cr = sys.compare.au * AUpx;
      if (cr > 6 && cr < 4 * Math.max(W, H)) {
        ctx.globalAlpha = fa * 0.5; ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 1; ctx.setLineDash([4, 5]);
        ctx.beginPath(); ctx.arc(X, Y, cr, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        const ly = Y + cr * 0.71, lx = X - cr * 0.71;
        if (lx > 4 && ly < H - 160) {
          ctx.globalAlpha = fa * 0.85; ctx.font = '600 10px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
          ctx.textAlign = 'right'; ctx.fillStyle = '#ffd166'; ctx.fillText(sys.compare.label, lx - 4, ly + 12);
        }
      }
      const planets = exoStates(sys, simDate(), toEarth);
      for (const p of planets) {
        const orr = p.au * AUpx;
        if (orr < 3 || orr > 3e5) continue;
        // 타원 궤도: 별이 초점, 근점 방향 periDir (위치를 모르는 행성은 점선)
        ctx.globalAlpha = fa * 0.3; ctx.strokeStyle = '#9fb0e0'; ctx.lineWidth = 1;
        ctx.setLineDash(p.exact ? [] : [4, 4]);
        const bb = orr * Math.sqrt(1 - p.ecc * p.ecc), cxo = X - orr * p.ecc * Math.cos(p.periDir), cyo = Y + orr * p.ecc * Math.sin(p.periDir);
        ctx.beginPath(); ctx.ellipse(cxo, cyo, orr, bb, -p.periDir, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
      // 별
      const starR = Math.max(8, (sys.star.radiusSun * 6.957e8) / mpp);
      glow(pos[0], pos[1], starR * 3.5, fa, sys.star.color);
      ctx.globalAlpha = fa; ctx.fillStyle = `rgb(${sys.star.color})`;
      ctx.beginPath(); ctx.arc(X, Y, starR, 0, Math.PI * 2); ctx.fill();
      label(sys.name, pos[0], pos[1], fa, { dy: -starR - 12, size: 13, color: '#fff2c8' });
      if (starTarget) lastPlanetScreen.push({ ...starTarget, x: X, y: Y, wx: pos[0], wy: pos[1] });
      // 행성
      ctx.font = '600 11px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
      ctx.textAlign = 'left';
      for (const p of planets) {
        const orr = p.rAU * AUpx;
        if (orr < starR + 2) continue;
        const mx = X + orr * Math.cos(p.angle), my = Y - orr * Math.sin(p.angle);
        if (mx < -30 || mx > W + 30 || my < -30 || my > H + 30) continue;
        const pr = Math.max(p.re > 4 ? 4.5 : 3, (p.radiusKm * 1000) / mpp);
        const ux = -Math.cos(p.angle), uy = Math.sin(p.angle); // 별 쪽
        ctx.globalAlpha = fa;
        const g2 = ctx.createRadialGradient(mx + ux * pr * 0.45, my + uy * pr * 0.45, 0, mx, my, pr);
        g2.addColorStop(0, '#ffffff'); g2.addColorStop(0.3, p.color); g2.addColorStop(1, 'rgba(14,14,26,1)');
        ctx.fillStyle = g2;
        ctx.beginPath(); ctx.arc(mx, my, pr, 0, Math.PI * 2); ctx.fill();
        lastMoonScreen.push({ ...p, kind: 'exo', parent: sys.name, starT: sys.star.tempK, starR: sys.star.radiusSun, x: mx, y: my });
        if (orr > 16) {
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
          const lt = p.exact ? p.short : `${p.short} · 추정`;
          ctx.strokeText(lt, mx + pr + 4, my + 4);
          ctx.fillStyle = p.color === '#6fc3a8' ? '#9ff0d6' : '#dfe6ff';
          ctx.fillText(lt, mx + pr + 4, my + 4);
        }
      }
    };
    const drawPlanetSystem = (name, pos, fa) => {
      const pl = world.planets.find((q) => q.name === name);
      const X = sx(pos[0]), Y = sy(pos[1]);
      const pr = Math.max(7, (PLANET_INFO[name].radiusKm * 1000) / mpp);
      // 태양 방향(화면)
      const sd0 = [SUN[0] - pos[0], SUN[1] - pos[1]];
      const sl = Math.hypot(...sd0) || 1;
      const ux = sd0[0] / sl, uy = -sd0[1] / sl;
      const moons = moonStates(name, simDate());
      // 위성 궤도
      for (const m of moons) {
        const orr = (m.distKm * 1000) / mpp;
        if (orr < pr + 2 || orr > 3e5) continue;
        ctx.globalAlpha = fa * 0.28; ctx.strokeStyle = '#8fa2d8'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(X, Y, orr, 0, Math.PI * 2); ctx.stroke();
      }
      // 토성 고리(뒤쪽 절반)
      const ring = PLANET_INFO[name].rings;
      const drawRing = (a0, a1) => {
        ctx.globalAlpha = fa * 0.75;
        for (const [k, col, w] of [[1.55, 'rgba(210,190,150,0.8)', 0.35], [1.95, 'rgba(230,215,180,0.9)', 0.4], [2.2, 'rgba(190,175,140,0.6)', 0.12]]) {
          ctx.strokeStyle = col; ctx.lineWidth = pr * w;
          ctx.beginPath(); ctx.ellipse(X, Y, pr * k, pr * k * 0.42, -0.35, a0, a1); ctx.stroke();
        }
      };
      if (ring) drawRing(Math.PI, Math.PI * 2);
      // 행성 본체(태양 쪽이 밝게)
      ctx.globalAlpha = fa;
      const g = ctx.createRadialGradient(X + ux * pr * 0.45, Y + uy * pr * 0.45, pr * 0.1, X, Y, pr);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.18, pl.color); g.addColorStop(1, 'rgba(10,12,24,1)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(X, Y, pr, 0, Math.PI * 2); ctx.fill();
      if (name === '목성' && pr > 10) {
        ctx.save(); ctx.beginPath(); ctx.arc(X, Y, pr, 0, Math.PI * 2); ctx.clip();
        ctx.globalAlpha = fa * 0.35; ctx.fillStyle = '#8a5a3a';
        for (const [yy, hh] of [[-0.45, 0.1], [-0.18, 0.12], [0.12, 0.1], [0.38, 0.08]]) ctx.fillRect(X - pr, Y + yy * pr, pr * 2, hh * pr);
        ctx.restore();
      }
      if (ring) drawRing(0, Math.PI);
      label(pl.name, pos[0], pos[1], fa, { dy: -(ring ? pr * 1.2 : pr) - 10, size: 13, color: '#ffe8b0' });
      if (fa > 0.3) lastPlanetScreen.push({ name, x: X, y: Y, wx: pos[0], wy: pos[1] });
      // 위성
      ctx.font = '600 11px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
      ctx.textAlign = 'left';
      for (const m of moons) {
        const orr = (m.distKm * 1000) / mpp;
        if (orr < pr + 2) continue;
        const mx = X + orr * Math.cos(m.angle), my = Y - orr * Math.sin(m.angle);
        if (mx < -30 || mx > W + 30 || my < -30 || my > H + 30) continue;
        const mr = Math.max(2.4, (m.radiusKm * 1000) / mpp);
        ctx.globalAlpha = fa;
        const mg = ctx.createRadialGradient(mx + ux * mr * 0.4, my + uy * mr * 0.4, 0, mx, my, mr);
        mg.addColorStop(0, '#ffffff'); mg.addColorStop(0.3, m.color); mg.addColorStop(1, 'rgba(20,20,30,1)');
        ctx.fillStyle = mg;
        ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
        lastMoonScreen.push({ ...m, kind: 'moon', parent: name, x: mx, y: my });
        if (orr > 22) {
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
          ctx.strokeText(m.name, mx + mr + 4, my + 4);
          ctx.fillStyle = m.exact ? '#ffe08a' : '#dfe6ff';
          ctx.fillText(m.name, mx + mr + 4, my + 4);
        }
      }
    };
    if (focus && focus.kind === 'star' && focus.blend > 0.02) drawStarSystem(focus.sys, focus.pos, focus.blend, focus.toEarth, null);
    if (focus && focus.kind !== 'star' && focus.blend > 0.02) drawPlanetSystem(focus.name, focus.pos, focus.blend);
    {
      const autoA = 1 - (focus ? focus.blend : 0);
      let nearBest = null;
      const centerR = Math.min(W, H) * 0.35;
      // 행성에 다가가면: 행성 본체·고리·위성
      const aPl = (1 - smooth(10.4, 11.3, s)) * autoA;
      if (aPl > 0.02) {
        for (const p of world.planets) {
          if (p.name === '지구') continue;
          if (!onScreen(sx(p.pos[0]), sy(p.pos[1]), 250)) continue;
          drawPlanetSystem(p.name, p.pos, aPl);
          const d = Math.hypot(sx(p.pos[0]) - W / 2, sy(p.pos[1]) - H / 2);
          if (aPl > 0.5 && d < centerR && (!nearBest || d < nearBest.d)) nearBest = { kind: 'planet', name: p.name, d };
        }
      }
      // (행성 근처 판정은 아래 별 판정 뒤에 확정)
      // 별에 다가가면: 그 별의 행성계 (화면 근처 최대 6곳)
      const aEx = (1 - smooth(15.5, 16.6, s)) * autoA;
      if (aEx > 0.02) {
        const cand = [];
        const near = (wx, wy) => { const X = sx(wx), Y = sy(wy); return onScreen(X, Y, 300) ? Math.hypot(X - W / 2, Y - H / 2) : -1; };
        for (const ws of world.systems) { const d = near(ws.pos[0], ws.pos[1]); if (d >= 0) cand.push({ d, sys: ws.sys, pos: ws.pos, target: { sys: ws.sys.id } }); }
        if (catalog) {
          for (let i = 0; i < catalog.rows.length; i++) {
            const d = near(catalog.x[i], catalog.y[i]);
            if (d < 0 || catalog.featuredNames.has(catalog.rows[i][0])) continue;
            cand.push({ d, i, pos: [catalog.x[i], catalog.y[i]], target: { cat: i } });
          }
        }
        cand.sort((a, b) => a.d - b.d);
        for (const cd of cand.slice(0, 6)) {
          let sys = cd.sys;
          if (!sys) { sys = sysCache.get(cd.i); if (!sys) { sys = catalogToSystem(catalog.rows[cd.i]); sysCache.set(cd.i, sys); } }
          drawStarSystem(sys, cd.pos, aEx, Math.atan2(SUN[1] - cd.pos[1], SUN[0] - cd.pos[0]), cd.target);
          if (aEx > 0.5 && cd.d < centerR && (!nearBest || cd.d < nearBest.d)) nearBest = { kind: 'star', sys, d: cd.d };
        }
      }
      nearCtx = nearBest;
    }

    // ── 달 ──
    const aMoon = band(s, 6.0, 11.0);
    if (aMoon > 0.02 && !earth.gl) {
      circle(0, 0, 3.844e8, aMoon * 0.35, '#8fa2d8');
      const mr = Math.max(1.5, 1.737e6 / mpp);
      ctx.globalAlpha = aMoon; ctx.fillStyle = '#c9c9c9';
      ctx.beginPath(); ctx.arc(sx(MOON[0]), sy(MOON[1]), mr, 0, Math.PI * 2); ctx.fill();
      label('달', MOON[0], MOON[1], aMoon * smooth(8.4, 8.8, s), { dy: -Math.max(10, mr + 6), size: 11 });
    }

    // ── 지구 ──
    const er = 6.371e6 / mpp;
    const moonVisible = earth.gl && aMoon > 0.02;
    if (er >= 0.6 || moonVisible) {
      const X = sx(0), Y = sy(0);
      if (onScreen(X, Y, er * 1.2) || moonVisible) {
        ctx.globalAlpha = 1;
        if (earth.gl) {
          // 3D: 대기광은 바닥 레이어에, 지구·달은 WebGL 레이어에, 라벨은 오버레이에
          earth.draw(baseCtx, X, Y, er, time, dpr, W, H, false, { moonAlpha: aMoon * 0.35 });
          ctx = octx;
          if (er < 1.5) { ctx.globalAlpha = 1; ctx.fillStyle = '#5fa8ff'; ctx.beginPath(); ctx.arc(X, Y, 1.2, 0, Math.PI * 2); ctx.fill(); }
          if (aMoon > 0.02) {
            const m = earth.moonScreen(X, Y, er);
            if (aMoon > 0.3 && !(m.z < 0 && (m.x - X) ** 2 + (m.y - Y) ** 2 < er * er)) lastPlanetScreen.push({ earthMoon: true, hoverOnly: true, x: m.x, y: m.y });
            if (m.r < 1.5) { ctx.globalAlpha = aMoon; ctx.fillStyle = '#c9c9c9'; ctx.beginPath(); ctx.arc(m.x, m.y, 1.5, 0, Math.PI * 2); ctx.fill(); }
            const la = aMoon * smooth(8.4, 8.8, s);
            if (la > 0.05 && m.x > -60 && m.x < W + 60 && m.y > -30 && m.y < H + 30) {
              ctx.globalAlpha = la;
              ctx.font = '600 11px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
              ctx.textAlign = 'center';
              ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)';
              const ty = m.y - Math.max(10, m.r + 6);
              ctx.strokeText('달', m.x, ty); ctx.fillStyle = '#e8ecff'; ctx.fillText('달', m.x, ty);
            }
          }
        }
        // 지구 근접 소행성 궤적 (지구 주변~달 바깥 단계)
        if (earth.gl && s > 6.3 && s < 11.2) { loadNeo(); drawNeo(octx, earth, X, Y, er, W, H, Date.now(), neoSel); }
        if (er > 5) {
          if (!earth.gl) earth.draw(ctx, X, Y, er, time, dpr, W, H, Math.abs(targetS - s) > 0.003 || zoomVel !== 0);
          ctx = octx;
          drawCities(X, Y, er);
          // 땅밑: 지하철역과 깊이 (화면 폭 20km 이하)
          const vKm = Math.pow(10, s) / 1000;
          if (earth.gl && vKm < 20) { loadDepth(); drawStations(ctx, earth, X, Y, er, W, H, vKm, 1 - smooth(10, 20, vKm)); }
          // 📍 내 위치 핀
          const p = earth.project(myLoc.lat, myLoc.lon, X, Y, er);
          const pa = smooth(-0.02, 0.18, p.z);
          if (pa > 0.02 && er > 14) {
            const pulse = 1 + 0.5 * ((time * 1.2) % 1);
            ctx.globalAlpha = pa * (1.5 - pulse);
            ctx.strokeStyle = '#ff5d73'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(p.x, p.y, 7 * pulse, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = pa;
            ctx.fillStyle = '#ff5d73';
            ctx.beginPath(); ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.stroke();
            if (er > 40) {
              // 핀에서 위로 짧은 선 + 라벨
              const lx = p.x, ly = p.y - 26;
              ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1;
              ctx.beginPath(); ctx.moveTo(p.x, p.y - 4); ctx.lineTo(lx, ly + 6); ctx.stroke();
              const txt = `◉ ${myLoc.label}`;
              ctx.font = '700 13px -apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif';
              ctx.textAlign = 'center';
              ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.8)';
              ctx.strokeText(txt, lx, ly);
              ctx.fillStyle = '#fff'; ctx.fillText(txt, lx, ly);
            }
          }
        } else if (!earth.gl) {
          ctx.fillStyle = '#5fa8ff';
          ctx.beginPath(); ctx.arc(X, Y, Math.max(er, 1), 0, Math.PI * 2); ctx.fill();
        }
        // ── 인공위성 · 우주쓰레기 (실시간) ──
        const aSat = smooth(5.3, 5.9, s) * (1 - smooth(8.7, 9.3, s)) * (focus ? 1 - focus.blend : 1);
        satA = aSat;
        if (aSat > 0.02 && er > 2) drawSats(X, Y, er, aSat, time);
      }
    }
    earth.endFrame?.();
    ctx = octx; // 이후(여기 마커)는 지구 위에

    // ── "여기" 마커 ──
    const aHere = smooth(8.0, 8.8, s);
    if (aHere > 0.02) {
      const X = sx(0), Y = sy(0);
      if (onScreen(X, Y, 20)) {
        const pulse = 9 + 3 * Math.sin(time * 3);
        ctx.globalAlpha = aHere;
        ctx.strokeStyle = '#3dff8f'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(X, Y, pulse, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = aHere * 0.35;
        ctx.beginPath(); ctx.arc(X, Y, pulse + 7, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = aHere; ctx.fillStyle = '#3dff8f';
        ctx.beginPath(); ctx.arc(X, Y, 2.2, 0, Math.PI * 2); ctx.fill();
        const txt = s > 26.6 ? '여기 = 관측 가능한 우주의 중심' : '여기';
        label(txt, 0, 0, aHere, { dy: 30, color: '#3dff8f', size: 12 });
      }
    }
    drawArrival(time);
    drawParked();
    drawHover(time);
    ctx.globalAlpha = 1;
  }

  // ───────────── 루프 ─────────────
  function frame(now) {
    if (flView) { raf = 0; return; } // 3D 우주선이 메인으로 떠 있는 동안 2D 지도는 쉼
    // 움직임이 없고 2.5초간 손대지 않았으면 초당 약 15장만 그림
    const moving = pointers.size > 0 || zoomVel || Math.abs(targetS - s) > 1e-3 || (Math.abs(spin.vx) + Math.abs(spin.vy)) > 1e-5
      || (Math.abs(panVel[0]) + Math.abs(panVel[1])) > 0 || (focus && Math.abs((focus.on ? 1 : 0) - focus.blend) > 0.01) || !!warping || !!anchor;
    const idle = !moving && now - lastInput > 2500;
    if (idle && now - lastDraw < 66) { raf = requestAnimationFrame(frame); return; }
    if (!idle && lastDraw) {
      // 움직이는 동안 프레임 간격으로 폰 성능 판단 → 해상도 조절
      perf.n++; perf.sum += now - lastDraw;
      if (now - perf.t0 > 2000) {
        const avg = perf.sum / Math.max(1, perf.n);
        const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
        // 내린 뒤 1분은 다시 올리지 않음(오르락내리락하며 화면이 출렁이지 않게)
        if (avg > 34 && dprCap > 1) { dprCap = Math.max(1, Math.min(dprCap, maxDpr) - 0.5); resize(); perf.good = 0; perf.lowered = now; }
        else if (avg < 13 && dprCap < maxDpr && now - perf.lowered > 60000) { if (++perf.good >= 4) { dprCap = Math.min(maxDpr, dprCap + 0.5); resize(); perf.good = 0; } }
        else perf.good = 0;
        perf.t0 = now; perf.n = 0; perf.sum = 0;
      }
    } else { perf.t0 = now; perf.n = 0; perf.sum = 0; }
    lastDraw = now;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (zoomVel) setTarget(targetS + zoomVel * dt);
    if (pointers.size === 0 && (Math.abs(spin.vx) + Math.abs(spin.vy)) > 1e-5 && canSpin()) {
      earth.rotateBy(spin.vx, spin.vy);
      spin.vx *= 0.93; spin.vy *= 0.93;
    }
    s += (targetS - s) * Math.min(1, dt * 7);
    applyAnchor();
    if (pointers.size === 0 && !anchor && (Math.abs(panVel[0]) + Math.abs(panVel[1])) > 0) {
      pan = [pan[0] + panVel[0], pan[1] + panVel[1]];
      panVel = [panVel[0] * 0.9, panVel[1] * 0.9];
      if (Math.hypot(...panVel) < mppAt(s) * 0.05) panVel = [0, 0];
    }
    // 지구 근처로 들어오면(가리킨 확대가 아닐 때) 이동한 것을 서서히 되돌려 지구를 화면 중앙에
    if (!anchor && pointers.size === 0 && targetS < 9.3 && !focus && (pan[0] || pan[1]) && !farFromSun()) {
      const k = Math.min(1, dt * 3);
      pan = [pan[0] * (1 - k), pan[1] * (1 - k)];
      if (Math.hypot(...pan) < mppAt(s) * 0.5) pan = [0, 0];
    }
    if (focus) {
      focus.blend += ((focus.on ? 1 : 0) - focus.blend) * Math.min(1, dt * 3);
      if (focus.on && targetS > focus.sView + 2.6) exitFocus(); // 충분히 멀어지면 자동 해제
      if (!focus.on && focus.blend < 0.02) focus = null;
    }
    if (Math.abs(targetS - s) < 1e-4) s = targetS;
    checkDiscoveries();
    render(now / 1000);
    updateHud();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function destroy() {
    destroyed = true;
    if (g3 && g3 !== 'loading') g3.destroy();
    if (bhView && bhView !== 'loading') bhView.destroy();
    if (mvView && mvView !== 'loading') mvView.destroy();
    if (flView && flView !== 'loading') flView.destroy();
    if (skyView && skyView !== 'loading') skyView.destroy();
    if (tripView && tripView !== 'loading') tripView.destroy();
    warping?.cancel();
    sound.destroy();
    cancelAnimationFrame(raf);
    clearTimeout(toastTimer);
    ro.disconnect();
    window.removeEventListener('keydown', onKey);
    earth.destroy?.();
    root.remove();
  }

  return {
    destroy,
    /** 테스트/디버그용: 특정 배율로 이동 */
    zoomTo: (v) => setTarget(v),
    /** 테스트/디버그용: 행성 포커스 */
    focusPlanet: (name) => enterFocus(name),
    focusSystem: (id) => enterSystem(id),
    sys3d: (p) => openSys3D(p),
    find: (q) => { findIdx = buildFindIndex(); return findSearch(q).map((e) => e.label + ' | ' + e.sub); },
    closeup: (fn, o) => openCloseup(fn, o),
    get scale() { return s; },
    get camInfo() { return { s, targetS, cam: getCam(s), pan, LY }; },
    get gaiaInfo() { return { on: gaiaOn, loaded: gaia.loadedCount, loading: gaia.loading, ready: gaia.ready, failed: gaia.failed, layers: starLayers.length }; },
  };
}
