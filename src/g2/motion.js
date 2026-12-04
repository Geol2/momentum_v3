// 이동 속도·거리 계산(휴대폰 GPS 위치 → 안경 화면). 순수 함수라 테스트할 수 있어요.
//  - 속도: GPS가 주는 speed(m/s)를 쓰고, 없으면 앞 위치와의 거리/시간으로 계산. 튀지 않게 부드럽게.
//  - 거리: 정확도보다 작은 흔들림(가만히 있어도 GPS는 몇 m씩 움직임)은 더하지 않아요.
//  - 정확도가 나쁜 위치(기본 50m 넘게)는 버려요.

const R = 6371000
const rad = (d) => (d * Math.PI) / 180

export function distanceM(a, b) {
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서']
export function compass(deg) {
  if (deg == null || !Number.isFinite(deg) || deg < 0) return ''
  return DIRS[Math.round((deg % 360) / 45) % 8]
}

/** km/h → 걷기·뛰기·자전거·차 */
export function activityOf(kmh) {
  if (kmh < 1) return '멈춤'
  if (kmh < 7) return '걷는 중'
  if (kmh < 13) return '뛰는 중'
  if (kmh < 30) return '자전거·느린 차'
  return '차로 이동'
}

export function createTripTracker({ maxAccuracy = 50, smooth = 0.35 } = {}) {
  let last = null // 마지막으로 거리에 반영한 위치
  let prev = null // 바로 앞 위치(속도 계산용)
  let startAt = null
  let distance = 0
  let speed = 0 // km/h(부드럽게)
  let maxSpeed = 0
  let movingMs = 0
  let heading = null

  return {
    /** 위치 하나 넣기 → 지금 상태 */
    push(loc, now = loc?.timestamp || Date.now()) {
      if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return this.snapshot(now)
      const acc = Number.isFinite(loc.accuracy) ? loc.accuracy : 0
      if (acc > maxAccuracy) return this.snapshot(now)
      if (startAt == null) startAt = now

      let raw = Number.isFinite(loc.speed) && loc.speed >= 0 ? loc.speed * 3.6 : null
      if (prev) {
        const dt = (now - prev.t) / 1000
        const d = distanceM(prev, loc)
        if (raw == null && dt > 0) raw = (d / dt) * 3.6
        if (speed >= 1 && dt > 0 && dt < 30) movingMs += dt * 1000
      }
      // 첫 위치는 그대로, 그다음부터는 새 값 쪽으로 조금씩(튀는 값 줄이기). 200km/h 넘는 값은 GPS 오류로 봄
      if (raw != null && raw < 200) speed = prev ? Math.max(0, speed + (raw - speed) * smooth) : raw
      if (speed < 0.5) speed = 0
      maxSpeed = Math.max(maxSpeed, speed)
      if (Number.isFinite(loc.heading) && loc.heading >= 0 && speed >= 1) heading = loc.heading

      // 거리: 마지막 반영 위치에서 정확도(최소 5m)보다 멀어졌을 때만
      if (!last) last = loc
      else {
        const d = distanceM(last, loc)
        if (d > Math.max(acc, 5)) { distance += d; last = loc }
      }
      prev = { latitude: loc.latitude, longitude: loc.longitude, t: now }
      return this.snapshot(now)
    },
    snapshot(now = Date.now()) {
      const elapsedMs = startAt == null ? 0 : Math.max(0, now - startAt)
      const avg = movingMs > 0 ? (distance / 1000) / (movingMs / 3600000) : 0
      return {
        speedKmh: Math.round(speed * 10) / 10,
        maxKmh: Math.round(maxSpeed * 10) / 10,
        avgKmh: Math.round(avg * 10) / 10,
        distanceKm: Math.round(distance) / 1000,
        elapsedMs,
        heading: compass(heading),
        activity: activityOf(speed),
        hasFix: startAt != null,
      }
    },
    reset() { last = null; prev = null; startAt = null; distance = 0; speed = 0; maxSpeed = 0; movingMs = 0; heading = null },
  }
}
