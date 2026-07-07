// JSONL/NDJSON/JSON(.gz 포함) 파일을 레코드 배열로 로드하고 mtime 기반으로 캐시한다.
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// 전량 메모리 로딩 방식이므로 상한을 두고 초과 시 명시 에러로 중단한다(fail fast).
const MAX_FILE_SIZE = 512 * 1024 * 1024;

const SUPPORTED_EXTENSIONS = ['.jsonl', '.ndjson', '.json'];

const cache = new Map(); // absPath -> { mtimeMs, size, records }

function isSupportedFile(name) {
  const base = name.endsWith('.gz') ? name.slice(0, -3) : name;
  return SUPPORTED_EXTENSIONS.includes(path.extname(base).toLowerCase());
}

// .gz를 벗긴 실제 데이터 확장자('.jsonl' | '.ndjson' | '.json')를 돌려준다.
function dataExtension(absPath) {
  const base = absPath.endsWith('.gz') ? absPath.slice(0, -3) : absPath;
  return path.extname(base).toLowerCase();
}

function parseJsonlText(text) {
  const records = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch (e) {
      records.push({ __parse_error__: true, __raw_line__: line, __line_number__: i + 1 });
    }
  }
  return records;
}

// .json은 배열이면 원소들을 레코드로, 단일 객체면 1건짜리로 취급한다.
// JSON 배열 파일과 JSONL을 오가는 데이터셋을 같은 화면에서 다루기 위한 규칙이다.
function parseJsonText(text) {
  const parsed = JSON.parse(text);
  if (Array.isArray(parsed)) return parsed;
  return [parsed];
}

function loadRecords(absPath) {
  const stat = fs.statSync(absPath);
  if (stat.size > MAX_FILE_SIZE) {
    throw new Error(
      `파일이 너무 큽니다(${(stat.size / 1024 / 1024).toFixed(0)}MB > 상한 ${MAX_FILE_SIZE / 1024 / 1024}MB). ` +
      '분할된 파일로 나눠 열어주세요.'
    );
  }
  const cached = cache.get(absPath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.records;

  let buf = fs.readFileSync(absPath);
  if (absPath.endsWith('.gz')) buf = zlib.gunzipSync(buf);
  const text = buf.toString('utf-8');

  const ext = dataExtension(absPath);
  let records;
  if (ext === '.json') {
    // 단일 JSON 문서로 파싱을 시도하되, 실패하면 라인 단위 JSONL로 재시도한다
    // (.json 확장자로 저장된 JSONL 파일도 실무에서 흔하다).
    try {
      records = parseJsonText(text);
    } catch (e) {
      records = parseJsonlText(text);
    }
  } else {
    records = parseJsonlText(text);
  }

  cache.set(absPath, { mtimeMs: stat.mtimeMs, size: stat.size, records });
  return records;
}

module.exports = { loadRecords, isSupportedFile, MAX_FILE_SIZE, SUPPORTED_EXTENSIONS };
