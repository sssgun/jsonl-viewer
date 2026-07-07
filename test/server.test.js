'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');

const { createRequestHandler } = require('../src/router');

const FIXTURES = path.join(__dirname, 'fixtures');
const QA_FILE = path.join(FIXTURES, 'sample_qa.jsonl');

let server;
let baseUrl;

test.before(async () => {
  server = http.createServer(createRequestHandler({ defaultFile: QA_FILE, browseDir: FIXTURES }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => new Promise((resolve) => server.close(resolve)));

async function getJson(pathname) {
  const res = await fetch(baseUrl + pathname);
  return { status: res.status, body: await res.json() };
}

test('GET /api/meta: 총건수/스키마/필드/필터 후보를 반환한다', async () => {
  const { status, body } = await getJson('/api/meta');
  assert.strictEqual(status, 200);
  assert.strictEqual(body.total, 5);
  assert.strictEqual(body.schema, 'qa');
  assert.ok(body.fields.includes('metadata.domain'));
  assert.ok(body.filterableFields['category']);
});

test('GET /api/meta: 없는 파일이면 400', async () => {
  const { status, body } = await getJson('/api/meta?file=/no/such/file.jsonl');
  assert.strictEqual(status, 400);
  assert.ok(body.error);
});

test('GET /api/records: 페이지네이션과 __index__ 부여', async () => {
  const { body } = await getJson('/api/records?page=2&pageSize=2');
  assert.strictEqual(body.totalPages, 3);
  assert.strictEqual(body.records.length, 2);
  assert.strictEqual(body.records[0].__index__, 2);
});

test('GET /api/records: 필드 지정 검색(q=field:value)', async () => {
  const { body } = await getJson('/api/records?q=' + encodeURIComponent('metadata.domain:welding'));
  assert.strictEqual(body.total, 2);
  assert.ok(body.records.every((r) => r.metadata.domain === 'welding'));
});

test('GET /api/records: 정렬(sort/order)', async () => {
  const { body } = await getJson('/api/records?sort=item_id&order=desc');
  assert.strictEqual(body.records[0].item_id, 'qa_005');
  assert.strictEqual(body.sort, 'item_id');
  assert.strictEqual(body.order, 'desc');
});

test('GET /api/records: 드롭다운 필터(filter_*)', async () => {
  const { body } = await getJson('/api/records?filter_category=welding');
  assert.strictEqual(body.total, 2);
});

test('GET /api/stats: QA 게이트 통계를 포함한다', async () => {
  const { body } = await getJson('/api/stats');
  assert.strictEqual(body.schema, 'qa');
  assert.ok(body.qaStats);
  assert.strictEqual(body.qaStats.telegraphEligible, 4);
  assert.ok(body.structuralDuplicate);
  assert.ok(body.derivedTags.document_id); // cert_/KS/교재 자동분류
});

test('GET /api/browse: 디렉토리 목록에 지원 파일이 나온다', async () => {
  const { body } = await getJson('/api/browse?dir=' + encodeURIComponent(FIXTURES));
  const names = body.entries.map((e) => e.name);
  assert.ok(names.includes('sample_qa.jsonl'));
  assert.ok(names.includes('sample_array.json'));
});

test('GET /api/export: 필터 적용된 JSONL을 다운로드한다', async () => {
  const res = await fetch(baseUrl + '/api/export?filter_category=welding');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-disposition'), /attachment/);
  const text = await res.text();
  const lines = text.trim().split('\n');
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(JSON.parse(lines[0]).category, 'welding');
});

test('GET /: index.html을 서빙한다', async () => {
  const res = await fetch(baseUrl + '/');
  assert.strictEqual(res.status, 200);
  const text = await res.text();
  assert.match(text, /JSONL 뷰어/);
});

test('GET /unknown: 404', async () => {
  const res = await fetch(baseUrl + '/no-such-path');
  assert.strictEqual(res.status, 404);
});
