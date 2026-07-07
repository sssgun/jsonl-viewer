// 필드 단위 일반 통계: 범주형 분포, 자유 텍스트 길이 통계, 출처 유형 자동 태깅.
'use strict';

const { isPlainObject, getPath } = require('./schema');

const STATS_CATEGORICAL_LIMIT = 40;

function round(n, digits) {
  const m = 10 ** digits;
  return Math.round(n * m) / m;
}

// 최상위 + 중첩 필드 전체를 대상으로 범주형 분포(카디널리티 낮음) 또는
// 자유 텍스트 길이 통계(카디널리티 높은 문자열)를 계산한다. object/array 값을 가진 필드는 제외한다.
function computeFieldStats(records, fields) {
  const categorical = {};
  const textStats = {};

  for (const f of fields) {
    const values = [];
    let hasNonScalar = false;
    for (const r of records) {
      if (!isPlainObject(r)) continue;
      const v = getPath(r, f);
      if (v === undefined || v === null) continue;
      if (typeof v === 'object') { hasNonScalar = true; break; }
      values.push(v);
    }
    if (hasNonScalar || values.length === 0) continue;

    const counts = new Map();
    for (const v of values) {
      const key = String(v);
      counts.set(key, (counts.get(key) || 0) + 1);
    }

    if (counts.size <= STATS_CATEGORICAL_LIMIT) {
      categorical[f] = Object.fromEntries([...counts.entries()].sort((a, b) => b[1] - a[1]));
    } else if (values.every((v) => typeof v === 'string')) {
      const lens = values.map((v) => v.length);
      textStats[f] = {
        count: values.length,
        distinctCount: counts.size,
        duplicateCount: values.length - counts.size,
        avgLen: round(lens.reduce((a, b) => a + b, 0) / lens.length, 1),
        minLen: Math.min(...lens),
        maxLen: Math.max(...lens),
      };
    }
  }
  return { categorical, textStats };
}

// 출처/문헌 계열 필드(document_id, source, source_group 등)에서 공통 키워드로
// 상위 유형(자격증/KS규격/교재/문제은행)을 자동 태깅한다. 필드명이 스키마마다 달라도
// 패턴 매칭으로 일반화되도록 필드명 자체가 아닌 값 문자열의 키워드를 기준으로 분류한다.
const SOURCE_TAG_FIELD_PATTERN = /(^|\.)(document_id|source|source_group|book|reference|title|origin)$/i;
const SOURCE_TAG_RULES = [
  { label: '자격증/인증시험', test: (v) => /^cert[_-]|기능장|산업기사|자격증|검정시험|필기시험|실기시험/.test(v) },
  { label: 'KS 규격/표준', test: (v) => /^KS[A-Z]{0,4}\d|^KS\d/.test(v) },
  { label: '교재/서적', test: (v) => /통합본|개론|교재|핸드북|handbook|edition|기초|합본/i.test(v) },
  { label: '객관식 문제은행', test: (v) => /^objective[_-]/i.test(v) },
];

function classifySourceTag(value) {
  const v = String(value);
  for (const rule of SOURCE_TAG_RULES) {
    if (rule.test(v)) return rule.label;
  }
  return '기타';
}

// cert_기능장_자동차정비기능장_2015_r57 처럼 '_'로 구조화된 값은 연도/개정번호처럼
// 건별로만 달라지는 토큰을 빼면 같은 자격증을 가리키는 값끼리 나머지 토큰을 공유한다.
// 이 공통 토큰만 골라 세부 항목명으로 쓰고, 공유되는 토큰이 없는(=사례가 하나뿐인) 값은
// 뭉뚱그린 '자격증/인증시험' 라벨로 되돌린다.
const CERT_PREFIX_PATTERN = /^cert[_-]/i;
const INSTANCE_UNIQUE_TOKEN_PATTERN = /^(cert|q?\d+|r\d+|20\d{2})$/i;

function refineCertLabels(values) {
  const tokenLists = values.map((v) =>
    String(v)
      .split('_')
      .filter((t) => t && !INSTANCE_UNIQUE_TOKEN_PATTERN.test(t))
  );
  const freq = {};
  for (const tokens of tokenLists) {
    for (const t of new Set(tokens)) freq[t] = (freq[t] || 0) + 1;
  }
  return tokenLists.map((tokens) => {
    const common = tokens.filter((t) => freq[t] >= 2);
    return common.length ? `자격증: ${common.join(' ')}` : '자격증/인증시험';
  });
}

// 출처 계열 필드마다 자동분류 분포를 계산한다. 분류가 하나로만 몰리면
// 키워드가 무의미하다는 뜻이므로 결과에서 제외한다.
function computeDerivedTags(records, fields) {
  const out = {};
  const candidateFields = fields.filter((f) => SOURCE_TAG_FIELD_PATTERN.test(f));
  for (const f of candidateFields) {
    const rawValues = [];
    for (const r of records) {
      if (!isPlainObject(r)) continue;
      const v = getPath(r, f);
      if (v === undefined || v === null || typeof v === 'object') continue;
      rawValues.push(String(v));
    }
    if (rawValues.length === 0) continue;

    const certValues = rawValues.filter((v) => CERT_PREFIX_PATTERN.test(v));
    const certLabels = refineCertLabels(certValues);

    const counts = {};
    let certCursor = 0;
    for (const v of rawValues) {
      const tag = CERT_PREFIX_PATTERN.test(v) ? certLabels[certCursor++] : classifySourceTag(v);
      counts[tag] = (counts[tag] || 0) + 1;
    }

    if (Object.keys(counts).length > 1) {
      out[f] = counts;
    }
  }
  return out;
}

module.exports = { computeFieldStats, computeDerivedTags, classifySourceTag, round, STATS_CATEGORICAL_LIMIT };
