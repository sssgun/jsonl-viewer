// 통계 실행 이력: QA 품질 지표 스냅샷을 파일 버전(mtimeMs) 단위로 JSONL에 적재/조회한다.
// /api/stats가 분석할 때마다 기록하되 같은 파일 버전은 중복 적재하지 않으므로,
// 데이터셋이 재생성될 때마다 점이 하나씩 늘어나 스파크라인이 실측 추이를 그리게 된다.
'use strict';

const fs = require('fs');
const path = require('path');

const HISTORY_LIMIT = 20; // 응답에 싣는 파일당 최근 스냅샷 수

function loadHistory(historyFile, file) {
  if (!historyFile || !fs.existsSync(historyFile)) return [];
  const lines = fs.readFileSync(historyFile, 'utf-8').split('\n');
  const out = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const entry = JSON.parse(trimmed);
      if (entry.file === file) out.push(entry);
    } catch (e) {
      // 이력 파일의 손상 라인은 추이 표시용 보조 데이터이므로 건너뛴다(본 기능에는 영향 없음).
    }
  }
  return out.slice(-HISTORY_LIMIT);
}

// 같은 파일 버전(mtimeMs)이 이미 기록돼 있으면 적재하지 않는다. 기록 여부를 반환한다.
function recordSnapshot(historyFile, entry) {
  if (!historyFile) return false;
  const existing = loadHistory(historyFile, entry.file);
  if (existing.some((e) => e.mtimeMs === entry.mtimeMs)) return false;
  fs.mkdirSync(path.dirname(historyFile), { recursive: true });
  fs.appendFileSync(historyFile, JSON.stringify(entry) + '\n');
  return true;
}

module.exports = { loadHistory, recordSnapshot, HISTORY_LIMIT };
