#!/usr/bin/env bash
# JSONL 뷰어를 백그라운드 데몬으로 실행하고 PID/PORT를 run/state.json에 기록한다.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
RUN_DIR="$ROOT/run"
STATE_FILE="$RUN_DIR/state.json"
LOG_FILE="$RUN_DIR/viewer.log"
DEFAULT_PORT=8899

mkdir -p "$RUN_DIR"

PORT="$DEFAULT_PORT"
FILE_ARG=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    *) FILE_ARG="$1"; shift ;;
  esac
done

if [[ -f "$STATE_FILE" ]]; then
  OLD_PID=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('$STATE_FILE')).pid)}catch(e){}")
  if [[ -n "${OLD_PID:-}" ]] && kill -0 "$OLD_PID" 2>/dev/null; then
    echo "이미 실행 중인 JSONL 뷰어(PID $OLD_PID)가 있습니다. restart.sh를 사용하세요."
    exit 1
  fi
fi

cd "$ROOT"
if [[ -n "$FILE_ARG" ]]; then
  nohup node src/server.js "$FILE_ARG" --port "$PORT" > "$LOG_FILE" 2>&1 &
else
  nohup node src/server.js --port "$PORT" > "$LOG_FILE" 2>&1 &
fi
NEW_PID=$!
disown

node -e "
require('fs').writeFileSync('$STATE_FILE', JSON.stringify({
  pid: $NEW_PID, port: $PORT, file: '$FILE_ARG', startedAt: new Date().toISOString()
}, null, 2));
"

sleep 0.5
if kill -0 "$NEW_PID" 2>/dev/null; then
  echo "JSONL 뷰어 시작됨: PID $NEW_PID, PORT $PORT -> http://localhost:$PORT/"
  echo "로그: $LOG_FILE"
else
  echo "시작 실패. 로그:"
  cat "$LOG_FILE" || true
  rm -f "$STATE_FILE"
  exit 1
fi
