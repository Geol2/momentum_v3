#!/usr/bin/env bash
# 스토어 스크린샷 만들기(리눅스·맥): 실제 안경 화면 그리기 코드 + 공식 시뮬레이터 캡처
#   필요: npm i -g @evenrealities/evenhub-simulator (리눅스는 libwebkit2gtk-4.1, 화면 없으면 xvfb-run)
#   실행: bash evenhub/store/shots/make-shots.sh
set -euo pipefail
cd "$(dirname "$0")/../../.."
OUT=evenhub/store/screenshots
npx vite build --config evenhub/store/shots/vite.config.mjs >/dev/null
( cd /tmp/momentum-shots && python3 -m http.server 5199 >/dev/null 2>&1 & echo $! > /tmp/momentum-shots.pid )
SIM="${SIM:-evenhub-simulator}"
$SIM http://127.0.0.1:5199/index.html --automation-port 9898 --no-glow >/tmp/momentum-sim.log 2>&1 &
SIMPID=$!
trap 'kill $SIMPID $(cat /tmp/momentum-shots.pid) 2>/dev/null || true' EXIT
for _ in $(seq 60); do curl -sf http://127.0.0.1:9898/api/ping >/dev/null && break; sleep 1; done
sleep 4
mkdir -p "$OUT"
names=$(node -e "import('./evenhub/store/shots/scenes.mjs').then(m=>console.log(m.NAMES.join(' ')))")
for n in $names; do
  sleep 2
  dest="$OUT/$n.png"
  # 커버 글자 원본은 스크린샷 폴더가 아니라 여기(커버 합성은 listing.md 참고)
  [ "$n" = cover ] && dest="evenhub/store/shots/cover-capture.png"
  curl -sf http://127.0.0.1:9898/api/screenshot/glasses -o "$dest"
  echo "찍음 $dest"
  curl -sf -X POST http://127.0.0.1:9898/api/input -H 'Content-Type: application/json' -d '{"action":"down"}' >/dev/null
done
