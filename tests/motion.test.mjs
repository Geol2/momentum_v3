import test from 'node:test'
import assert from 'node:assert/strict'
import { activityOf, compass, createTripTracker, distanceM } from '../src/g2/motion.js'

// 위도 0.0001도 ≈ 11.1m
const at = (i, lat0 = 37.5, step = 0.0001) => ({ latitude: lat0 + i * step, longitude: 127.0 })

test('두 위치 거리(하버사인)', () => {
  const d = distanceM(at(0), at(10))
  assert.ok(Math.abs(d - 111.2) < 1, `${d}`)
})

test('방위·움직임 이름', () => {
  assert.equal(compass(0), '북')
  assert.equal(compass(44), '북동')
  assert.equal(compass(180), '남')
  assert.equal(compass(-1), '')
  assert.equal(activityOf(0.3), '멈춤')
  assert.equal(activityOf(4.8), '걷는 중')
  assert.equal(activityOf(60), '차로 이동')
})

test('GPS 속도가 없으면 위치 변화로 계산해 걷는 속도가 나오고 거리가 쌓인다', () => {
  const t = createTripTracker({ smooth: 1 })
  let s
  // 10초마다 약 13.3m → 1.33m/s ≈ 4.8km/h
  for (let i = 0; i <= 30; i++) s = t.push({ ...at(i, 37.5, 0.00012), accuracy: 5 }, i * 10000)
  assert.ok(s.speedKmh > 4.3 && s.speedKmh < 5.3, `${s.speedKmh}`)
  assert.equal(s.activity, '걷는 중')
  assert.ok(s.distanceKm > 0.38 && s.distanceKm < 0.42, `${s.distanceKm}`)
  assert.equal(s.elapsedMs, 300000)
})

test('GPS가 주는 speed(m/s)를 우선 쓰고, 정확도 나쁜 위치는 버린다', () => {
  const t = createTripTracker({ smooth: 1 })
  t.push({ ...at(0), speed: 16.7, accuracy: 8 }, 0)
  const s = t.push({ ...at(1), speed: 16.7, accuracy: 8 }, 1000)
  assert.ok(Math.abs(s.speedKmh - 60.1) < 0.2, `${s.speedKmh}`)
  const bad = t.push({ ...at(50), speed: 100, accuracy: 300 }, 2000)
  assert.ok(Math.abs(bad.speedKmh - 60.1) < 0.2)
})

test('가만히 있을 때 GPS 흔들림(정확도 안쪽)은 거리에 안 더한다', () => {
  const t = createTripTracker()
  let s
  for (let i = 0; i < 20; i++) s = t.push({ latitude: 37.5 + (i % 2) * 0.00003, longitude: 127, speed: 0, accuracy: 10 }, i * 1000)
  assert.equal(s.distanceKm, 0)
  assert.equal(s.speedKmh, 0)
  assert.equal(s.activity, '멈춤')
})
