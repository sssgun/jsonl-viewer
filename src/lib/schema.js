// 레코드 스키마 관련 공용 유틸: QA 스키마 감지, 중첩 필드 경로 조회, 필드 후보 수집, 선택지 정규화.
'use strict';

const FIELD_MAX_DEPTH = 2;
const FIELD_LIMIT = 300;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function detectSchema(records) {
  const sample = records.slice(0, Math.min(50, records.length));
  if (sample.length === 0) return 'generic';
  const qaLike = sample.filter(
    (r) => r && typeof r === 'object' && r.choices && typeof r.choices === 'object' && typeof r.answer !== 'undefined'
  ).length;
  return qaLike / sample.length >= 0.9 ? 'qa' : 'generic';
}

// 점(.) 경로로 중첩 필드 조회. record.metadata.domain 형태의 스키마를 일반적으로 지원하기 위함.
function getPath(record, dottedKey) {
  return dottedKey.split('.').reduce((acc, k) => (isPlainObject(acc) ? acc[k] : undefined), record);
}

// 최상위 필드부터 FIELD_MAX_DEPTH 단계까지의 중첩 객체 필드를 후보로 수집한다.
// 스키마가 제각각인 파일에서도 필터/정렬/통계 대상 필드가 자동 노출되도록 하되,
// 필드 폭주(자유형 스키마)를 막기 위해 FIELD_LIMIT 개에서 자른다.
function collectFields(records) {
  const fieldSet = new Set();
  const walk = (obj, prefix, depth) => {
    if (fieldSet.size >= FIELD_LIMIT) return;
    for (const [k, v] of Object.entries(obj)) {
      const key = prefix ? `${prefix}.${k}` : k;
      fieldSet.add(key);
      if (fieldSet.size >= FIELD_LIMIT) return;
      if (depth < FIELD_MAX_DEPTH && isPlainObject(v)) walk(v, key, depth + 1);
    }
  };
  for (const r of records) {
    if (!isPlainObject(r)) continue;
    walk(r, '', 1);
    if (fieldSet.size >= FIELD_LIMIT) break;
  }
  return Array.from(fieldSet);
}

// choices가 {A: "text"} 딕셔너리 또는 [{label, text}] 배열 어느 쪽이든 공통 딕셔너리로 정규화한다.
function normalizeChoices(choices) {
  if (!choices) return null;
  if (Array.isArray(choices)) {
    const dict = {};
    choices.forEach((c) => {
      if (isPlainObject(c) && c.label !== undefined) dict[c.label] = c.text !== undefined ? c.text : c.value;
    });
    return dict;
  }
  if (isPlainObject(choices)) return choices;
  return null;
}

module.exports = { isPlainObject, detectSchema, getPath, collectFields, normalizeChoices, FIELD_LIMIT };
