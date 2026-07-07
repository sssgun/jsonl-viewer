#!/usr/bin/env bash
# run/state.json에 기록된 PID/PORT를 읽어 해당 JSONL 뷰어 프로세스를 종료한다.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
STATE_FILE="$ROOT/run/state.json"

if [[ ! -f "$STATE_FILE" ]]; then
  echo "실행 기록이 없습니다 ($STATE_FILE 없음). 이미 중지된 상태로 간주합니다."
  exit 0
fi

PID=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('$STATE_FILE')).pid)}catch(e){}")
PORT=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('$STATE_FILE')).port)}catch(e){}")

if [[ -z "${PID:-}" ]]; then
  echo "state.json에서 PID를 읽지 못했습니다. 기록을 삭제합니다."
  rm -f "$STATE_FILE"
  exit 0
fi

if kill -0 "$PID" 2>/dev/null; then
  kill "$PID" 2>/dev/null || true
  for _ in 1 2 3 4 5; do
    kill -0 "$PID" 2>/dev/null || break
    sleep 0.2
  done
  if kill -0 "$PID" 2>/dev/null; then
    kill -9 "$PID" 2>/dev/null || true
  fi
  echo "JSONL 뷰어 종료됨: PID $PID (PORT ${PORT:-?})"
else
  echo "PID $PID 프로세스가 이미 종료되어 있습니다."
fi

rm -f "$STATE_FILE"
