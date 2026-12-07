import test from 'node:test'
import assert from 'node:assert/strict'
import { GATES, OUR, judge, makeUniverse, fmtYears } from '../src/game/universe/multiverse-model.js'

test('문마다 근거 수준과 설명이 있다', () => {
  for (const [k, g] of Object.entries(GATES)) {
    assert.ok(g.name && g.how && g.trip && g.evidence.length, k)
  }
})

test('같은 시드면 같은 우주, 다른 시드면 다른 모습', () => {
  const a = makeUniverse('bubble', 42), b = makeUniverse('bubble', 42), c = makeUniverse('bubble', 43)
  assert.deepEqual(a, b)
  assert.notDeepEqual(a.consts, c.consts)
})

test('지평선 너머·웜홀은 상수가 우리와 같다', () => {
  assert.deepEqual(makeUniverse('horizon', 7).consts, OUR)
  assert.deepEqual(makeUniverse('wormhole', 7).consts, OUR)
  assert.ok(makeUniverse('horizon', 7).life)
})

test('아기 우주는 부모 상수에서 ±5% 안쪽으로만 바뀐다', () => {
  const parent = { G: 1.2, lambda: 3, alpha: 1.01 }
  for (let s = 1; s < 50; s++) {
    const u = makeUniverse('bh', s, parent, 3)
    for (const k of ['G', 'lambda', 'alpha']) assert.ok(Math.abs(u.consts[k] / parent[k] - 1) <= 0.0500001, `${k} ${u.consts[k]}`)
    assert.equal(u.gen, 3)
  }
})

test('우주 상수가 수백 배면 은하가 없고, 전자기력이 4% 넘게 다르면 생명 화학이 어렵다', () => {
  const empty = judge({ G: 1, lambda: 500, alpha: 1 })
  assert.equal(empty.galaxyFactor, 0)
  assert.equal(empty.life, false)
  const chem = judge({ G: 1, lambda: 1, alpha: 1.1 })
  assert.equal(chem.chemOk, false)
  assert.equal(chem.life, false)
  const ours = judge(OUR)
  assert.ok(ours.life && ours.stars && ours.chemOk)
  assert.equal(fmtYears(ours.sunLifeYr), '100억 년')
})

test('중력이 2배면 태양 같은 별 수명이 1/16(약 6억 년)', () => {
  const j = judge({ G: 2, lambda: 1, alpha: 1 })
  assert.equal(fmtYears(j.sunLifeYr), '6억 년')
  assert.equal(j.life, false)
})

test('거품 우주는 대부분 생명이 어렵다(상수가 크게 흩어짐)', () => {
  let alive = 0
  for (let s = 1; s <= 300; s++) if (makeUniverse('bubble', s).life) alive++
  assert.ok(alive < 30, `${alive}`)
})
