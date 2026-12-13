// 멀티버스 — 실제 물리 가설을 "문"으로 삼아 다른 우주를 둘러보는 3D 화면.
// 상수·결과 계산은 multiverse-model.js(테스트 있음), 여기는 그리기·조작만.
import * as THREE from 'three'
import { makeShell, glowTexture } from './closeup.js'
import { EVIDENCE, GATES, OUR, fmtX, fmtYears, makeUniverse } from './multiverse-model.js'

const STORE = 'momentum.multiverse.v1'
const load = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}') } catch { return {} } }
const save = (s) => { try { localStorage.setItem(STORE, JSON.stringify(s)) } catch { /* 무시 */ } }
const newSeed = () => (Math.random() * 2 ** 32) >>> 0

const CSS = `
.mv-badges{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 2px}
.mv-badge{font-size:10.5px;padding:2px 6px;border:1px solid rgba(61,255,143,.45);color:#3dff8f;border-radius:3px}
.mv-badge.hypo,.mv-badge.unseen{border-color:rgba(255,206,110,.5);color:#ffce6e}
.mv-n{font-size:11px;line-height:1.5}
.mv-n.ok{color:#9dffc4}.mv-n.warn{color:#ffce6e}.mv-n.bad{color:#ff8a8a}
.mv-trip{margin-top:6px;font-size:11.5px;line-height:1.55;color:#c8d0c8}
.mv-map{position:absolute;right:12px;top:52px;width:min(320px,80vw);max-height:60vh;overflow:auto;z-index:5;padding:10px 12px}
.mv-map h4{margin:0 0 6px;font-size:12px;color:#3dff8f}
.mv-map button{display:block;width:100%;text-align:left;margin:2px 0;font-size:11.5px}
.mv-warp{position:absolute;inset:0;pointer-events:none;z-index:4;opacity:0;transition:opacity .5s;background:radial-gradient(circle at center,rgba(255,255,255,.9),rgba(120,180,255,.25) 30%,rgba(0,0,0,0) 70%)}
.mv-warp.on{opacity:1}
.mv .cu-info{pointer-events:auto;max-height:46vh;overflow:auto}
.mv-sum{margin-top:4px;font-size:11px;line-height:1.5;color:#c8d0c8}
.mv-more{margin-top:5px;border:1px solid var(--g2);background:rgba(1,22,11,.6);color:var(--g);font:inherit;font-size:10.5px;padding:2px 8px;cursor:pointer}
.mv .cu-info ul{display:none}.mv .cu-info.open ul{display:block}
.mv-gates{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(64px + env(safe-area-inset-bottom));width:min(340px,92vw);z-index:5;padding:8px 10px}
.mv-gates button{display:block;width:100%;text-align:left;margin:3px 0;padding:6px 8px;font-size:12px}
.mv-gates button small{display:block;color:var(--gd);font-weight:400;font-size:10.5px;margin-top:1px}
.mv-gates button.on{background:rgba(61,255,143,.22)}
`

/**
 * @param {HTMLElement} host
 * @param {{ gate?: keyof GATES, onClose?: () => void, sound?: any }} opts
 */
export function openMultiverse(host, { gate = 'horizon', seed = null, onClose, sound } = {}) {
  if (!document.getElementById('mv-style')) { const st = document.createElement('style'); st.id = 'mv-style'; st.textContent = CSS; document.head.appendChild(st) }
  const S = makeShell(host, 'mv', onClose)
  const { scene, st, root } = S
  st.dist = 900; st.minD = 60; st.maxD = 2600; st.pitch = 0.32
  const warp = document.createElement('div'); warp.className = 'mv-warp'; root.appendChild(warp)

  const mem = load()
  mem.visited = mem.visited || []
  let cur = null
  let group = null

  function clear() {
    if (!group) return
    group.traverse((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => { m.map?.dispose(); m.dispose() }) })
    scene.remove(group); group = null
  }

  // 은하 하나 = 점 구름(나선 팔 또는 타원)
  function galaxyPoints(g, heat, r) {
    const N = 900
    const pos = new Float32Array(N * 3), col = new Float32Array(N * 3)
    const hot = new THREE.Color().setHSL(0.6, 0.6, 0.75), cold = new THREE.Color().setHSL(0.07, 0.8, 0.6), core = new THREE.Color(1, 0.93, 0.8)
    for (let i = 0; i < N; i++) {
      let x, y, z
      if (g.arms === 0) {
        const rr = Math.pow(r(), 1.8) * g.size, th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1)
        x = rr * Math.sin(ph) * Math.cos(th); y = rr * Math.cos(ph) * 0.6; z = rr * Math.sin(ph) * Math.sin(th)
      } else {
        const t = Math.pow(r(), 0.7), arm = Math.floor(r() * g.arms)
        const ang = t * g.twist + (arm / g.arms) * Math.PI * 2 + (r() - 0.5) * 0.5
        const rr = t * g.size
        x = Math.cos(ang) * rr + (r() - 0.5) * 3; z = Math.sin(ang) * rr + (r() - 0.5) * 3; y = (r() - 0.5) * 2.5 * (1 - t)
      }
      pos.set([x, y, z], i * 3)
      const d = Math.hypot(x, y, z) / g.size
      const c = core.clone().lerp(heat > 0.5 ? hot : cold, Math.min(1, d * 1.4) * (0.4 + Math.abs(heat - 0.5)))
      col.set([c.r, c.g, c.b], i * 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.6, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, map: glowTexture([255, 255, 255]) }))
    pts.position.set(g.x, g.y, g.z); pts.rotation.set(g.tiltX, 0, g.tiltZ)
    return pts
  }

  function build(u) {
    clear()
    group = new THREE.Group()
    const r = (() => { let a = u.seed ^ 0x9e3779b9; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } })()
    for (const g of u.look.galaxies) group.add(galaxyPoints(g, u.look.heat, r))
    // 흩어진 가스·먼지(은하가 없을수록 진함)
    const N = 2500, pos = new Float32Array(N * 3)
    for (let i = 0; i < N; i++) { const rr = 100 + r() * 900, th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1); pos.set([rr * Math.sin(ph) * Math.cos(th), rr * Math.cos(ph), rr * Math.sin(ph) * Math.sin(th)], i * 3) }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const tint = new THREE.Color().setHSL(u.look.heat > 0.5 ? 0.6 : 0.03, 0.5, 0.5)
    group.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.2, color: tint, transparent: true, opacity: 0.12 + u.look.gas * 0.35, depthWrite: false, blending: THREE.AdditiveBlending })))
    scene.background = new THREE.Color(...u.look.tint)
    scene.add(group)
  }

  function describe(u) {
    const g = GATES[u.gate]
    const c = u.consts
    const same = c.G === OUR.G && c.lambda === OUR.lambda && c.alpha === OUR.alpha
    const head = `${g.name} · 우주 ${u.id}${u.gate === 'bh' ? ` · ${u.gen}세대` : ''}`
    const sub = `${g.who}`
    const items = [
      `<div class="mv-badges">${g.evidence.map((k) => `<span class="mv-badge ${k}">${EVIDENCE[k]}</span>`).join('')}</div>`,
      g.how,
      ...(same ? [] : [`물리 상수(우리 우주=1배): 중력 ${fmtX(c.G)} · 우주 상수 ${fmtX(c.lambda)} · 전자기력 ${fmtX(c.alpha)}`]),
      ...u.notes.map(([k, t]) => `<span class="mv-n ${k}">${t}</span>`),
      `<b>${u.life ? '우리 같은 생명이 살 수 있을지도' : u.stars ? '별은 있지만 우리 같은 생명은 어려워요' : '별조차 거의 없는 우주'}</b> · 은하 ${u.look.galaxies.length}개(이 화면 기준)`,
      ...g.facts,
      `<div class="mv-trip">가는 방법: ${g.trip}</div>`,
      '<span class="mv-n">우주 모습은 상수에서 나온 대략적 추정을 바탕으로 한 상상도예요.</span>',
    ]
    S.info(head, sub, [])
    root.querySelector('.cu-info ul').innerHTML = items.map((t) => `<li>${t}</li>`).join('')
    // 늘 보이는 건 한 줄 요약 + [자세히] — 나머지 설명은 펼쳐야 보임(폰에서 화면을 덮지 않게)
    const box = root.querySelector('.cu-info')
    let sum = box.querySelector('.mv-sum'); if (!sum) { sum = document.createElement('div'); sum.className = 'mv-sum'; box.querySelector('.sub').after(sum) }
    sum.textContent = `${u.life ? '● 생명이 살 수 있을지도' : u.stars ? '○ 별은 있지만 생명은 어려워요' : '○ 별조차 거의 없어요'}${same ? '' : ` · 중력 ${fmtX(c.G)} · 전자기력 ${fmtX(c.alpha)}`}`
    let more = box.querySelector('.mv-more')
    if (!more) {
      more = document.createElement('button'); more.className = 'mv-more'; box.appendChild(more)
      more.onclick = () => { box.classList.toggle('open'); more.textContent = box.classList.contains('open') ? '접기 ▴' : '자세히 ▾' }
      if (window.matchMedia('(min-width: 760px)').matches) box.classList.add('open') // 넓은 화면은 펼친 채로
    }
    more.textContent = box.classList.contains('open') ? '접기 ▴' : '자세히 ▾'
  }

  function go(gateKey, { seed = newSeed(), parent = OUR, gen = 1, record = true } = {}) {
    const u = makeUniverse(gateKey, seed, parent, gen)
    warp.classList.add('on'); sound?.blackhole?.(true)
    setTimeout(() => {
      cur = u; build(u); describe(u); st.dist = 1400; st.goalD = 900
      warp.classList.remove('on'); setTimeout(() => sound?.blackhole?.(false), 600)
      gateBtn.textContent = `문: ${GATES[gateKey].name} ▾`; renderGates()
      babyBtn.hidden = !u.stars // 블랙홀이 있어야 아기 우주로 갈 수 있어요
      if (record) {
        mem.visited = [{ gate: u.gate, seed: u.seed, gen: u.gen, parent, id: u.id, life: u.life, at: Date.now() }, ...mem.visited.filter((v) => v.id !== u.id)].slice(0, 30)
        save(mem); renderMap()
      }
    }, 450)
  }

  // ── 아래 버튼(4개까지): 문 고르기(펼침 목록) · 다른 우주 · 블랙홀 속으로(별이 있을 때) · 지도 ──
  const gateBox = document.createElement('div'); gateBox.className = 'mv-gates mu-frame'; gateBox.hidden = true; root.appendChild(gateBox)
  const gateBtn = S.button('문 ▾', () => { gateBox.hidden = !gateBox.hidden; mapBox.hidden = true; mapBtn.classList.remove('on'); gateBtn.classList.toggle('on', !gateBox.hidden) })
  function renderGates() {
    gateBox.innerHTML = Object.entries(GATES).map(([k, g]) => `<button data-g="${k}" class="${cur?.gate === k ? 'on' : ''}">${g.name}<small>${g.who}</small></button>`).join('')
  }
  gateBox.addEventListener('click', (e) => { const b = e.target.closest('button[data-g]'); if (!b) return; gateBox.hidden = true; gateBtn.classList.remove('on'); go(b.dataset.g) })
  S.button('다른 우주 ↻', () => go(cur?.gate || gate, cur?.gate === 'bh' ? { parent: cur.consts, gen: cur.gen } : {}))
  const babyBtn = S.button('블랙홀 속으로', () => go('bh', { parent: cur.consts, gen: (cur.gate === 'bh' ? cur.gen : 0) + 1 }))
  const mapBtn = S.button('지도', () => { mapBox.hidden = !mapBox.hidden; gateBox.hidden = true; gateBtn.classList.remove('on'); mapBtn.classList.toggle('on', !mapBox.hidden) })
  root.querySelector('.cu-note').textContent = '드래그로 돌리기 · 핀치로 다가가기'

  const mapBox = document.createElement('div'); mapBox.className = 'mv-map mu-frame'; mapBox.hidden = true; root.appendChild(mapBox)
  function renderMap() {
    const ok = mem.visited.filter((v) => v.life).length
    mapBox.innerHTML = `<h4>멀티버스 지도 · 다녀온 우주 ${mem.visited.length}곳 (생명 가능 ${ok})</h4>` +
      (mem.visited.length ? '' : '<div class="mv-n">아직 다녀온 우주가 없어요</div>') +
      mem.visited.map((v, i) => `<button data-i="${i}">${v.life ? '● ' : '○ '}${GATES[v.gate]?.name || v.gate} · ${v.id}${v.gate === 'bh' ? ` · ${v.gen}세대` : ''}</button>`).join('')
  }
  mapBox.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]'); if (!b) return
    const v = mem.visited[Number(b.dataset.i)]
    go(v.gate, { seed: v.seed, parent: v.parent || OUR, gen: v.gen || 1, record: false })
  })
  renderMap()

  // 천천히 돌기
  S.loop((dt) => {
    if (group) group.rotation.y += dt * 0.02
    S.updateCamera(dt)
  })
  go(GATES[gate] ? gate : 'horizon', { parent: OUR, gen: 1, ...(seed != null ? { seed: seed >>> 0 } : {}) }) // 우주선·3D 은하에서 고른 거품이면 그 우주로
  return { destroy: S.destroy, go }
}

export { fmtYears }
