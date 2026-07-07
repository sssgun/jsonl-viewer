#!/usr/bin/env bash
# run/state.json에 기록된 PID/PORT(및 마지막 파일)를 읽어 기존 프로세스를 강제 종료한 뒤 동일 설정으로 재시작한다.
# --port/파일 인자를 주면 기록된 값 대신 그 값을 사용한다.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DIR/.." && pwd)"
STATE_FILE="$ROOT/run/state.json"

PORT=""
FILE_ARG=""
if [[ -f "$STATE_FILE" ]]; then
  PORT=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('$STATE_FILE')).port)}catch(e){}")
  FILE_ARG=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('$STATE_FILE')).file||'')}catch(e){}")
fi
PORT="${PORT:-8899}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    *) FILE_ARG="$1"; shift ;;
  esac
done

"$DIR/stop.sh"

if [[ -n "$FILE_ARG" ]]; then
  "$DIR/start.sh" --port "$PORT" "$FILE_ARG"
else
  "$DIR/start.sh" --port "$PORT"
fi
