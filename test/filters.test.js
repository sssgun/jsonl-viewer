'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { parseSearchQuery, matchesSearch, matchesFilters, sortRecords, collectFilterable, applyQuery } = require('../src/lib/filters');

const RECORDS = [
  { id: 3, name: 'gamma', score: 7, meta: { group: 'g1' } },
  { id: 1, name: 'alpha', score: 10, meta: { group: 'g1' } },
  { id: 2, name: 'beta', score: 5, meta: { group: 'g2' } },
  { id: 4, name: 'delta', meta: { group: 'g2' } },
];

test('parseSearchQuery: 필드:값 토큰과 일반 텍스트를 분리한다', () => {
  const parsed = parseSearchQuery('meta.group:g1 alpha');
  assert.deepStrictEqual(parsed.fieldTerms, [{ field: 'meta.group', term: 'g1' }]);
  assert.deepStrictEqual(parsed.textTerms, ['alpha']);
});

test('matchesSearch: 필드 조건과 전체 텍스트 조건을 AND로 적용한다', () => {
  const parsed = parseSearchQuery('meta.group:g1 alpha');
  assert.ok(matchesSearch(RECORDS[1], parsed));
  assert.ok(!matchesSearch(RECORDS[0], parsed)); // group은 g1이지만 'alpha' 미포함
  assert.ok(!matchesSearch(RECORDS[2], parsed));
});

test('matchesFilters: 점 경로 필드의 정확 일치', () => {
  assert.ok(matchesFilters(RECORDS[2], { 'meta.group': 'g2' }));
  assert.ok(!matchesFilters(RECORDS[0], { 'meta.group': 'g2' }));
});

test('sortRecords: 숫자 오름/내림차순, 결측값은 항상 뒤로, 원본 불변', () => {
  const asc = sortRecords(RECORDS, 'score', 'asc');
  assert.deepStrictEqual(asc.map((r) => r.id), [2, 3, 1, 4]);
  const desc = sortRecords(RECORDS, 'score', 'desc');
  assert.deepStrictEqual(desc.map((r) => r.id), [1, 3, 2, 4]);
  assert.strictEqual(RECORDS[0].id, 3); // 원본 순서 유지
});

test('sortRecords: 문자열은 localeCompare 기준', () => {
  const byName = sortRecords(RECORDS, 'name', 'asc');
  assert.deepStrictEqual(byName.map((r) => r.name), ['alpha', 'beta', 'delta', 'gamma']);
});

test('collectFilterable: 카디널리티 2~30의 스칼라 필드만 노출한다', () => {
  const filterable = collectFilterable(RECORDS, ['meta.group', 'name', 'meta']);
  assert.deepStrictEqual(filterable['meta.group'], ['g1', 'g2']);
  assert.ok(filterable.name); // 4개 고유값
  assert.strictEqual(filterable.meta, undefined); // object 값
});

test('applyQuery: 검색+필터+정렬 결합', () => {
  const out = applyQuery(RECORDS, { q: '', filters: { 'meta.group': 'g1' }, sort: 'score', order: 'desc' });
  assert.deepStrictEqual(out.map((r) => r.id), [1, 3]);
});
