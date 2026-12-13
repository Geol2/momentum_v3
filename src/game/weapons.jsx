// 달빛 원정 — 자동 무기들(레벨업 때 하나씩 골라 얻고, 같은 무기를 또 고르면 강해짐)
// 매직완드는 Game3D.jsx(MagicWand)에 있고, 여기는 망치·도끼·회전검·번개.
// 적 상태(bus.enemies)의 hp를 깎기만 하고, 죽음 처리(점수·경험치·부활)는 각 적의 useFrame이 한 곳에서 해요.
import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export const MAX_WEAPON_LV = 5
const BOSS_PAD = 1.8 // 보스는 덩치가 커서 판정 반지름에 더함

// ── 무기 수치(레벨 1~5) ──
export const hammerR = (lv) => 4 + lv * 0.7
export const hammerCd = (lv) => +(2.9 - lv * 0.3).toFixed(1)
export const axeDirs = (lv) => (lv >= 5 ? 16 : 8)
export const axeCd = (lv) => +(2.5 - lv * 0.2).toFixed(1)
export const axeRange = (lv) => 9 + lv * 1.6
export const bladeCount = (lv) => lv + 1
export const boltCount = (lv) => lv
export const boltCd = (lv) => +(3.3 - lv * 0.35).toFixed(1)

export const WEAPONS = {
  wand: { name: '매직완드', color: '#8cc4ff', desc: (lv) => `가까운 적에게 유도 미사일 ${Math.min(lv, 5)}발` },
  hammer: { name: '망치', color: '#ffc27a', desc: (lv) => `${hammerCd(lv)}초마다 내 주변 ${hammerR(lv).toFixed(1)}m 충격파 · 밀쳐내기` },
  axe: { name: '도끼', color: '#ff9a8a', desc: (lv) => `${axeCd(lv)}초마다 ${axeDirs(lv)}갈래로 도끼 · 관통 ${axeRange(lv).toFixed(0)}m` },
  blades: { name: '회전검', color: '#9ff0dd', desc: (lv) => `검 ${bladeCount(lv)}자루가 내 주위를 돌며 베기` },
  bolt: { name: '번개', color: '#e6d2ff', desc: (lv) => `${boltCd(lv)}초마다 적 ${boltCount(lv)}마리에 벼락` },
}
export const weaponLv = (bus, k) => (k === 'wand' ? bus.wandLevel : bus.weapons[k] || 0)

// 레벨업 선택지 3개: 아직 최고 레벨이 아닌 무기(새 무기 포함) 중에서, 모자라면 능력치로
const STATS = [
  { key: 'heal', name: '달빛 회복', desc: '체력 50% 회복' },
  { key: 'atk', name: '날 세우기', desc: '공격력 +15%' },
  { key: 'hp', name: '단단한 몸', desc: '최대 체력 +30' },
]
export function rollChoices(bus) {
  const pool = Object.keys(WEAPONS).filter((k) => weaponLv(bus, k) < MAX_WEAPON_LV)
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]] }
  const out = pool.slice(0, 3).map((k) => ({ type: 'weapon', key: k, lv: weaponLv(bus, k) }))
  const st = STATS.slice().sort(() => Math.random() - 0.5)
  while (out.length < 3) out.push({ type: 'stat', ...st[out.length] })
  return out
}
export function applyChoice(bus, c) {
  if (c.type === 'weapon') { if (c.key === 'wand') bus.wandLevel += 1; else bus.weapons[c.key] = (bus.weapons[c.key] || 0) + 1 }
  else if (c.key === 'heal') bus.hp = Math.min(bus.maxHp, bus.hp + bus.maxHp * 0.5)
  else if (c.key === 'atk') bus.atk = Math.round(bus.atk * 1.15)
  else if (c.key === 'hp') { bus.maxHp += 30; bus.hp += 30 }
}

function hurt(s, dmg, fromX, fromZ, knock) {
  s.hp -= dmg; s.hurtT = 1
  if (knock && !s.isBoss) {
    const dx = s.x - fromX, dz = s.z - fromZ, d = Math.hypot(dx, dz) || 1
    s.x += (dx / d) * knock; s.z += (dz / d) * knock
  }
}

// ── 망치: 내 주변 충격파(광역) ──
function Hammer({ bus }) {
  const ring = useRef(), disc = useRef(), head = useRef()
  const st = useRef({ cd: 1.2, t: 9 })
  useFrame((_, dtRaw) => {
    if (bus.paused) return
    const dt = Math.min(dtRaw, 0.05), lv = bus.weapons.hammer || 0, S = st.current
    const p = bus.playerPos, R = hammerR(Math.max(1, lv))
    if (lv > 0 && !bus.dead) {
      S.cd -= dt
      if (S.cd <= 0) {
        S.cd = hammerCd(lv); S.t = 0
        const dmg = Math.round(bus.atk * (1 + lv * 0.25))
        for (const s of bus.enemies) {
          if (!s.alive) continue
          if (Math.hypot(s.x - p.x, s.z - p.z) < R + (s.isBoss ? BOSS_PAD : 0.5)) hurt(s, dmg, p.x, p.z, 2.2)
        }
        bus.shake = Math.max(bus.shake, 0.14)
      }
    }
    // 연출: 머리 위에서 망치가 내려찍고 → 바닥에 퍼지는 고리
    S.t += dt
    const k = S.t / 0.42, on = k < 1
    if (ring.current) {
      ring.current.visible = on; disc.current.visible = on
      if (on) {
        const e = 1 - (1 - k) * (1 - k)
        ring.current.position.set(p.x, 0.06, p.z); ring.current.scale.setScalar(0.3 + e * R)
        ring.current.material.opacity = 0.85 * (1 - k)
        disc.current.position.set(p.x, 0.05, p.z); disc.current.scale.setScalar(R * e)
        disc.current.material.opacity = 0.22 * (1 - k)
      }
    }
    if (head.current) {
      const hk = S.t / 0.18, show = hk < 1.6
      head.current.visible = show
      if (show) head.current.position.set(p.x, 3.4 - Math.min(1, hk) * 2.6, p.z)
    }
  })
  return (
    <group>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.9, 1, 64]} />
        <meshBasicMaterial color="#ffd59a" transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh ref={disc} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <circleGeometry args={[1, 48]} />
        <meshBasicMaterial color="#ffb86b" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <group ref={head} visible={false}>
        <mesh><boxGeometry args={[1.1, 0.55, 0.55]} /><meshStandardMaterial color="#c9ced9" metalness={0.6} roughness={0.35} /></mesh>
        <mesh position={[0, 0.6, 0]}><cylinderGeometry args={[0.07, 0.07, 1.0, 8]} /><meshStandardMaterial color="#7a5a3a" /></mesh>
      </group>
    </group>
  )
}

// ── 도끼: 사방(8갈래, 5레벨은 16갈래)으로 회전하며 날아가 관통 ──
const AXE_N = 48, AXE_SPEED = 14
function Axes({ bus }) {
  const meshes = useRef([])
  const axes = useRef(Array.from({ length: AXE_N }, () => ({ on: false, x: 0, z: 0, vx: 0, vz: 0, life: 0, hit: new Set() })))
  const cd = useRef(0.8), wave = useRef(0)
  useFrame((_, dtRaw) => {
    if (bus.paused) return
    const dt = Math.min(dtRaw, 0.05), lv = bus.weapons.axe || 0, p = bus.playerPos
    if (lv > 0 && !bus.dead) {
      cd.current -= dt
      if (cd.current <= 0) {
        cd.current = axeCd(lv)
        const n = axeDirs(lv), off = (wave.current++ % 2) * (Math.PI / n) // 번갈아 틈을 메꿈
        for (let i = 0; i < n; i++) {
          const a = axes.current.find((q) => !q.on); if (!a) break
          const ang = off + (i / n) * Math.PI * 2
          a.on = true; a.x = p.x; a.z = p.z; a.vx = Math.cos(ang) * AXE_SPEED; a.vz = Math.sin(ang) * AXE_SPEED
          a.life = axeRange(lv) / AXE_SPEED; a.hit.clear()
        }
      }
    }
    const dmg = Math.round(bus.atk * (0.75 + lv * 0.15))
    for (let i = 0; i < AXE_N; i++) {
      const a = axes.current[i], m = meshes.current[i]
      if (!a.on) { if (m) m.visible = false; continue }
      a.x += a.vx * dt; a.z += a.vz * dt; a.life -= dt
      if (a.life <= 0) { a.on = false; if (m) m.visible = false; continue }
      for (const s of bus.enemies) {
        if (!s.alive || a.hit.has(s)) continue
        if (Math.hypot(s.x - a.x, s.z - a.z) < 1.0 + (s.isBoss ? BOSS_PAD : 0)) { a.hit.add(s); hurt(s, dmg, a.x - a.vx, a.z - a.vz, 0.6) }
      }
      if (m) { m.visible = true; m.position.set(a.x, 1.0, a.z); m.rotation.y += dt * 16 }
    }
  })
  return (
    <group>
      {Array.from({ length: AXE_N }).map((_, i) => (
        <group key={i} ref={(el) => (meshes.current[i] = el)} visible={false}>
          <mesh position={[0, 0, 0]}><boxGeometry args={[0.9, 0.07, 0.09]} /><meshStandardMaterial color="#7a5a3a" /></mesh>
          <mesh position={[0.38, 0, 0]} rotation={[0, 0, 0]}><cylinderGeometry args={[0.32, 0.32, 0.06, 12, 1, false, 0, Math.PI]} /><meshStandardMaterial color="#e3e7f0" metalness={0.5} roughness={0.3} emissive="#ff7a6a" emissiveIntensity={0.35} /></mesh>
        </group>
      ))}
    </group>
  )
}

// ── 회전검: 내 주위를 도는 검 ──
const BLADE_MAX = 6
function Blades({ bus }) {
  const meshes = useRef([])
  const ang = useRef(0)
  useFrame((_, dtRaw) => {
    if (bus.paused) return
    const dt = Math.min(dtRaw, 0.05), lv = bus.weapons.blades || 0, p = bus.playerPos
    const n = lv > 0 ? bladeCount(lv) : 0, R = 2.8 + lv * 0.18
    ang.current += dt * (2.8 + lv * 0.25)
    const now = performance.now(), dmg = Math.round(bus.atk * (0.45 + lv * 0.1))
    for (let i = 0; i < BLADE_MAX; i++) {
      const m = meshes.current[i]; if (!m) continue
      if (i >= n || bus.dead) { m.visible = false; continue }
      const a = ang.current + (i / n) * Math.PI * 2, x = p.x + Math.cos(a) * R, z = p.z + Math.sin(a) * R
      m.visible = true; m.position.set(x, 1.0, z); m.rotation.y = -a
      for (const s of bus.enemies) {
        if (!s.alive || (s._bladeT || 0) > now) continue
        if (Math.hypot(s.x - x, s.z - z) < 1.0 + (s.isBoss ? BOSS_PAD : 0)) { s._bladeT = now + 450; hurt(s, dmg, p.x, p.z, 0.8) }
      }
    }
  })
  return (
    <group>
      {Array.from({ length: BLADE_MAX }).map((_, i) => (
        <mesh key={i} ref={(el) => (meshes.current[i] = el)} visible={false}>
          <boxGeometry args={[0.12, 0.06, 1.3]} />
          <meshStandardMaterial color="#e8fff8" emissive="#5fe0c8" emissiveIntensity={1.4} metalness={0.4} roughness={0.25} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

// ── 번개: 범위 안 적 몇 마리에 위에서 벼락 ──
const BOLT_N = 8, BOLT_RANGE = 22
function Bolts({ bus }) {
  const meshes = useRef([]), rings = useRef([])
  const fx = useRef(Array.from({ length: BOLT_N }, () => ({ t: 9, x: 0, z: 0 })))
  const cd = useRef(1.5)
  useFrame((_, dtRaw) => {
    if (bus.paused) return
    const dt = Math.min(dtRaw, 0.05), lv = bus.weapons.bolt || 0, p = bus.playerPos
    if (lv > 0 && !bus.dead) {
      cd.current -= dt
      if (cd.current <= 0) {
        const cand = bus.enemies.filter((s) => s.alive && Math.hypot(s.x - p.x, s.z - p.z) < BOLT_RANGE)
        if (cand.length) {
          cd.current = boltCd(lv)
          const dmg = Math.round(bus.atk * (1.6 + lv * 0.3))
          for (let i = 0; i < boltCount(lv) && cand.length; i++) {
            const s = cand.splice(Math.floor(Math.random() * cand.length), 1)[0]
            hurt(s, dmg, s.x, s.z, 0)
            const f = fx.current.find((q) => q.t > 0.3) || fx.current[i % BOLT_N]
            f.t = 0; f.x = s.x; f.z = s.z
          }
        } else cd.current = 0.4
      }
    }
    for (let i = 0; i < BOLT_N; i++) {
      const f = fx.current[i], m = meshes.current[i], r = rings.current[i]
      f.t += dt
      const on = f.t < 0.3, k = f.t / 0.3
      if (m) { m.visible = on; if (on) { m.position.set(f.x, 6, f.z); m.material.opacity = 1 - k; m.scale.set(1 - k * 0.6, 1, 1 - k * 0.6) } }
      if (r) { r.visible = on; if (on) { r.position.set(f.x, 0.06, f.z); r.scale.setScalar(0.6 + k * 1.6); r.material.opacity = 0.8 * (1 - k) } }
    }
  })
  return (
    <group>
      {Array.from({ length: BOLT_N }).map((_, i) => (
        <group key={i}>
          <mesh ref={(el) => (meshes.current[i] = el)} visible={false}>
            <cylinderGeometry args={[0.12, 0.2, 12, 6]} />
            <meshBasicMaterial color="#f3e8ff" transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
          </mesh>
          <mesh ref={(el) => (rings.current[i] = el)} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
            <ringGeometry args={[0.7, 0.9, 32]} />
            <meshBasicMaterial color="#d9c2ff" transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function Weapons({ bus }) {
  return (<><Hammer bus={bus} /><Axes bus={bus} /><Blades bus={bus} /><Bolts bus={bus} /></>)
}

// ── 무기 아이콘(HUD·레벨업 카드 공통) ──
export const WeaponIcon = {
  wand: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 20 15 9"/><path d="M17 3v3.5M15.3 4.7h3.5M20 8.2v2.3M18.8 9.4h2.4"/></svg>,
  hammer: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="7" y="3.5" width="12" height="6" rx="1.2" transform="rotate(35 13 6.5)"/><path d="M11 10.5 5 20"/></svg>,
  axe: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M5 20 15 7"/><path d="M13 4.5c3.5-.5 6.2 1.4 6.8 4.8-2.5 1.2-5 .7-7-1.3z"/></svg>,
  blades: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 3.5v4M12 16.5v4M3.5 12h4M16.5 12h4"/><path d="M6 6l1.8 1.8M16.2 16.2 18 18M18 6l-1.8 1.8M7.8 16.2 6 18" opacity=".5"/></svg>,
  bolt: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M13.5 2.5 5.5 13.5h6l-1 8 8-11h-6z"/></svg>,
  heal: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M12 20s-7-4.4-7-9.5A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.5C19 15.6 12 20 12 20z"/></svg>,
  atk: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M5 19 16.5 7.5M14 5l5 5M4 16.5 7.5 20"/></svg>,
  hp: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="M12 3 4.5 6v5.5c0 4.5 3.2 7.7 7.5 9.5 4.3-1.8 7.5-5 7.5-9.5V6z"/></svg>,
}
