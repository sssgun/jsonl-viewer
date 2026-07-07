// 검색(전체/필드 지정)·필터·정렬 로직. /api/records와 /api/export가 공유한다.
'use strict';

const { getPath } = require('./schema');

const FILTER_CARDINALITY_LIMIT = 30;

// 값 종류가 2~FILTER_CARDINALITY_LIMIT개인 스칼라 필드만 드롭다운 필터 후보로 노출한다.
function collectFilterable(records, fields) {
  const out = {};
  for (const f of fields) {
    const values = new Set();
    let stringable = true;
    for (const r of records) {
      const v = r ? getPath(r, f) : undefined;
      if (v === undefined || v === null) continue;
      if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
        stringable = false;
        break;
      }
      values.add(String(v));
      if (values.size > FILTER_CARDINALITY_LIMIT) break;
    }
    if (stringable && values.size > 1 && values.size <= FILTER_CARDINALITY_LIMIT) {
      out[f] = Array.from(values).sort();
    }
  }
  return out;
}

// 검색어를 파싱한다. `field:value` 토큰은 해당 필드 부분일치 조건으로,
// 나머지 토큰은 레코드 전체(JSON 문자열화) 부분일치 조건으로 해석한다.
// 예: `metadata.domain:welding 용접` -> domain 필드에 welding 포함 + 전체에서 '용접' 포함.
const FIELD_TOKEN_PATTERN = /^([A-Za-z0-9_.]+):(.+)$/;

function parseSearchQuery(q) {
  const fieldTerms = [];
  const textTerms = [];
  for (const token of String(q || '').trim().split(/\s+/)) {
    if (!token) continue;
    const m = token.match(FIELD_TOKEN_PATTERN);
    if (m) fieldTerms.push({ field: m[1], term: m[2].toLowerCase() });
    else textTerms.push(token.toLowerCase());
  }
  return { fieldTerms, textTerms };
}

function matchesSearch(record, parsed) {
  if (parsed.fieldTerms.length === 0 && parsed.textTerms.length === 0) return true;
  for (const { field, term } of parsed.fieldTerms) {
    const v = getPath(record, field);
    if (v === undefined || v === null) return false;
    const str = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (!str.toLowerCase().includes(term)) return false;
  }
  if (parsed.textTerms.length > 0) {
    let whole;
    try {
      whole = JSON.stringify(record).toLowerCase();
    } catch (e) {
      return false;
    }
    for (const term of parsed.textTerms) {
      if (!whole.includes(term)) return false;
    }
  }
  return true;
}

function matchesFilters(record, filters) {
  for (const [k, v] of Object.entries(filters)) {
    if (String(getPath(record, k)) !== v) return false;
  }
  return true;
}

// 원본 배열을 변형하지 않고 정렬된 사본을 돌려준다.
// 값이 없는 레코드는 방향과 무관하게 항상 뒤로 보내고, 숫자끼리는 수치 비교한다.
function sortRecords(records, sortField, order) {
  if (!sortField) return records;
  const dir = order === 'desc' ? -1 : 1;
  const decorated = records.map((r, i) => ({ r, i, v: r ? getPath(r, sortField) : undefined }));
  decorated.sort((a, b) => {
    const av = a.v;
    const bv = b.v;
    const aMissing = av === undefined || av === null;
    const bMissing = bv === undefined || bv === null;
    if (aMissing && bMissing) return a.i - b.i;
    if (aMissing) return 1;
    if (bMissing) return -1;
    let cmp;
    if (typeof av === 'number' && typeof bv === 'number') {
      cmp = av - bv;
    } else {
      const an = Number(av);
      const bn = Number(bv);
      if (!Number.isNaN(an) && !Number.isNaN(bn) && String(av).trim() !== '' && String(bv).trim() !== '') {
        cmp = an - bn;
      } else {
        cmp = String(av).localeCompare(String(bv));
      }
    }
    return cmp !== 0 ? dir * cmp : a.i - b.i;
  });
  return decorated.map((d) => d.r);
}

// 검색어(q)/드롭다운 필터/정렬을 한 번에 적용한 사본을 돌려준다.
function applyQuery(records, { q, filters, sort, order }) {
  const parsed = parseSearchQuery(q);
  let out = records;
  if (parsed.fieldTerms.length || parsed.textTerms.length || Object.keys(filters || {}).length) {
    out = records.filter((r) => matchesSearch(r, parsed) && matchesFilters(r, filters || {}));
  }
  return sortRecords(out, sort, order);
}

module.exports = {
  collectFilterable,
  parseSearchQuery,
  matchesSearch,
  matchesFilters,
  sortRecords,
  applyQuery,
  FILTER_CARDINALITY_LIMIT,
};
