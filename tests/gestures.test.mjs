import test from 'node:test'
import assert from 'node:assert/strict'
import { createGestureFilter } from '../src/g2/gestures.js'

function setup(opts = {}) {
  let t = 0
  const timers = []
  const out = []
  const f = createGestureFilter((g) => out.push(g), {
    now: () => t,
    timer: { set: (fn, ms) => { const h = { fn, at: t + ms }; timers.push(h); return h }, clear: (h) => { h.fn = null } },
    ...opts,
  })
  const advance = (ms) => {
    t += ms
    for (const h of timers) if (h.fn && h.at <= t) { const fn = h.fn; h.fn = null; fn() }
  }
  return { f, out, advance }
}

test('누르기는 잠깐 기다렸다 나가고, 그사이 두 번 누르기가 오면 누르기는 버린다', () => {
  const { f, out, advance } = setup()
  f.input('tap'); advance(100)
  f.input('double'); advance(500)
  assert.deepEqual(out, ['double'])
  f.input('tap'); advance(300)
  assert.deepEqual(out, ['double', 'tap'])
})

test('같은 방향 쓸기가 몰려 오면 한 번만', () => {
  const { f, out, advance } = setup()
  f.input('down'); advance(80); f.input('down'); advance(80); f.input('down')
  advance(400); f.input('down')
  f.input('up')
  assert.deepEqual(out, ['down', 'down', 'up'])
})

test('화면이 바뀐 직후의 입력은 무시', () => {
  const { f, out, advance } = setup()
  f.screenChanged()
  f.input('down'); advance(300)
  f.input('down')
  assert.deepEqual(out, ['down'])
})
