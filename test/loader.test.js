'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const { loadRecords, isSupportedFile } = require('../src/lib/loader');

const FIXTURES = path.join(__dirname, 'fixtures');

test('JSONL 파일을 레코드 배열로 로드한다', () => {
  const records = loadRecords(path.join(FIXTURES, 'sample_qa.jsonl'));
  assert.strictEqual(records.length, 5);
  assert.strictEqual(records[0].item_id, 'qa_001');
});

test('파싱 실패 라인은 라인 번호와 원문을 보존한다', () => {
  const records = loadRecords(path.join(FIXTURES, 'sample_generic.jsonl'));
  assert.strictEqual(records.length, 4);
  const broken = records.find((r) => r.__parse_error__);
  assert.ok(broken);
  assert.strictEqual(broken.__line_number__, 3);
  assert.strictEqual(broken.__raw_line__, 'not a json line');
});

test('JSON 배열 파일은 원소들을 레코드로 로드한다', () => {
  const records = loadRecords(path.join(FIXTURES, 'sample_array.json'));
  assert.strictEqual(records.length, 2);
  assert.strictEqual(records[0].name, 'arr-1');
});

test('단일 JSON 객체 파일은 1건 레코드로 로드한다', () => {
  const tmp = path.join(os.tmpdir(), `jsonl-viewer-test-single-${process.pid}.json`);
  fs.writeFileSync(tmp, JSON.stringify({ id: 99, name: 'single' }));
  const records = loadRecords(tmp);
  assert.strictEqual(records.length, 1);
  assert.strictEqual(records[0].id, 99);
});

test('.jsonl.gz 파일을 압축 해제해 로드한다', () => {
  const src = fs.readFileSync(path.join(FIXTURES, 'sample_qa.jsonl'));
  const tmp = path.join(os.tmpdir(), `jsonl-viewer-test-${process.pid}.jsonl.gz`);
  fs.writeFileSync(tmp, zlib.gzipSync(src));
  const records = loadRecords(tmp);
  assert.strictEqual(records.length, 5);
  assert.strictEqual(records[4].item_id, 'qa_005');
});

test('같은 파일 재요청 시 캐시된 배열을 반환한다', () => {
  const p = path.join(FIXTURES, 'sample_qa.jsonl');
  assert.strictEqual(loadRecords(p), loadRecords(p));
});

test('isSupportedFile: 지원 확장자를 판별한다', () => {
  assert.ok(isSupportedFile('a.jsonl'));
  assert.ok(isSupportedFile('a.ndjson'));
  assert.ok(isSupportedFile('a.json'));
  assert.ok(isSupportedFile('a.jsonl.gz'));
  assert.ok(!isSupportedFile('a.txt'));
  assert.ok(!isSupportedFile('a.csv.gz'));
});
