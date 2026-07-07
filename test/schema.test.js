'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { detectSchema, getPath, collectFields, normalizeChoices } = require('../src/lib/schema');

test('detectSchema: choices+answer가 있으면 qa, 아니면 generic', () => {
  const qa = [{ choices: { A: '1' }, answer: 'A' }, { choices: { A: '1' }, answer: 'A' }];
  const generic = [{ id: 1 }, { id: 2 }];
  assert.strictEqual(detectSchema(qa), 'qa');
  assert.strictEqual(detectSchema(generic), 'generic');
  assert.strictEqual(detectSchema([]), 'generic');
});

test('getPath: 점 경로로 중첩 값을 조회한다', () => {
  const r = { metadata: { domain: 'welding' }, id: 1 };
  assert.strictEqual(getPath(r, 'metadata.domain'), 'welding');
  assert.strictEqual(getPath(r, 'id'), 1);
  assert.strictEqual(getPath(r, 'metadata.missing'), undefined);
  assert.strictEqual(getPath(r, 'nope.deep'), undefined);
});

test('collectFields: 최상위 + 중첩 필드를 수집한다', () => {
  const records = [{ id: 1, metadata: { domain: 'a', difficulty: 'x' } }, { extra: true }];
  const fields = collectFields(records);
  assert.ok(fields.includes('id'));
  assert.ok(fields.includes('metadata'));
  assert.ok(fields.includes('metadata.domain'));
  assert.ok(fields.includes('metadata.difficulty'));
  assert.ok(fields.includes('extra'));
});

test('normalizeChoices: 딕셔너리/배열 양쪽을 공통 딕셔너리로 정규화한다', () => {
  assert.deepStrictEqual(normalizeChoices({ A: 'x' }), { A: 'x' });
  assert.deepStrictEqual(normalizeChoices([{ label: 'A', text: 'x' }, { label: 'B', value: 'y' }]), { A: 'x', B: 'y' });
  assert.strictEqual(normalizeChoices(null), null);
  assert.strictEqual(normalizeChoices('str'), null);
});
