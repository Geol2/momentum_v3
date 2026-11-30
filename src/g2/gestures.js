// 링·안경 터치 입력을 정리해서 "생각한 대로" 들어오게 합니다.
//  1) 두 번 누르기 앞에 한 번 누르기가 먼저 와도 겹쳐 실행되지 않게: 누르기는 잠깐(기본 0.28초)
//     기다렸다가, 그사이 두 번 누르기가 오면 누르기는 버려요.
//  2) 쓸기가 한 번에 여러 번 들어오면(링은 민감해요) 같은 방향은 0.35초에 한 번만.
//  3) 같은 입력이 아주 짧은 간격(0.12초)으로 두 번 오면 하나로.
//  4) 화면이 바뀐 직후(0.25초)의 입력은 무시 — 이전 화면용으로 누른 게 새 화면에서 실행되지 않게.

export function createGestureFilter(emit, opts = {}) {
  const tapDelay = opts.tapDelay ?? 280
  const scrollGap = opts.scrollGap ?? 350
  const dupGap = opts.dupGap ?? 120
  const settle = opts.settle ?? 250
  const now = opts.now ?? (() => Date.now())
  const timer = opts.timer ?? { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) }

  let pendingTap = null
  let last = { name: '', at: -1e9 }
  let lastScroll = { name: '', at: -1e9 }
  let quietUntil = -1e9

  return {
    /** 원래 입력(tap/double/up/down/long) */
    input(name) {
      const t = now()
      if (t < quietUntil) return
      if (name === last.name && t - last.at < dupGap) return
      last = { name, at: t }
      if (name === 'tap') {
        if (pendingTap) return
        pendingTap = timer.set(() => { pendingTap = null; emit('tap') }, tapDelay)
        return
      }
      if (name === 'double') {
        if (pendingTap) { timer.clear(pendingTap); pendingTap = null }
        emit('double')
        return
      }
      if (name === 'up' || name === 'down') {
        if (name === lastScroll.name && t - lastScroll.at < scrollGap) return
        lastScroll = { name, at: t }
      }
      emit(name)
    },
    /** 화면이 바뀌었을 때 불러 주세요(잠깐 입력을 받지 않음) */
    screenChanged() {
      quietUntil = now() + settle
      if (pendingTap) { timer.clear(pendingTap); pendingTap = null }
    },
  }
}
