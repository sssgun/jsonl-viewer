'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const { loadRecords } = require('../src/lib/loader');
const { computeQaStats, computeStructuralDuplicateRate, computeAdversarialNumericApprox } = require('../src/lib/qa-stats');

const QA_FILE = path.join(__dirname, 'fixtures', 'sample_qa.jsonl');

test('computeQaStats: answer 분포와 기권 제외 telegraph 판정', () => {
  const stats = computeQaStats(loadRecords(QA_FILE));
  assert.deepStrictEqual(stats.answerDistribution, { A: 2, B: 1, C: 1, E: 1 });
  // qa_003은 answer==abstention_option이라 telegraph 분모에서 제외된다.
  assert.strictEqual(stats.telegraphEligible, 4);
  // qa_001의 정답 B가 유일 최장 보기.
  assert.strictEqual(stats.telegraphCount, 1);
  assert.strictEqual(stats.abstentionEligible, 5);
  assert.strictEqual(stats.abstentionCount, 1);
  assert.strictEqual(stats.invalidAnswerCount, 0);
  assert.strictEqual(stats.calculationCount, 2);
  assert.deepStrictEqual(stats.numChoicesDistribution, { 5: 5 });
});

test('computeQaStats: 잘못된 정답 라벨과 네이밍 위반을 감지한다', () => {
  const records = [
    { question: 'q', choices: { A: 'a', B: 'b' }, answer: '1번', category: '용접' },
  ];
  const stats = computeQaStats(records);
  assert.strictEqual(stats.invalidAnswerCount, 1);
  assert.deepStrictEqual(stats.invalidAnswerSamples, ['1번']);
  assert.deepStrictEqual(stats.namingViolations.category, ['용접']);
});

test('computeStructuralDuplicateRate: 수치만 다른 문항 쌍을 중복으로 판정한다', () => {
  const base = '어떤 금속 시편에 하중 F = 100 N 을 가했을 때 변형률이 0.002 라면 탄성계수는 얼마인가?';
  const variant = '어떤 금속 시편에 하중 F = 250 N 을 가했을 때 변형률이 0.004 라면 탄성계수는 얼마인가?';
  const other = '용접부 비파괴 검사 방법 중 표면 결함 검출에 가장 적합한 것은 무엇인지 고르시오.';
  const result = computeStructuralDuplicateRate([
    { question: base },
    { question: variant },
    { question: other },
  ]);
  assert.strictEqual(result.skipped, false);
  assert.strictEqual(result.duplicateCount, 2);
});

test('computeAdversarialNumericApprox: 비기권 선택지 전원이 숫자 포함인 문항 비율', () => {
  const records = [
    { choices: { A: '10 MPa', B: '20 MPa', C: '판단 불가' }, abstention_option: 'C' },
    { choices: { A: '텍스트', B: '30 MPa' } },
  ];
  const result = computeAdversarialNumericApprox(records);
  assert.strictEqual(result.eligible, 2);
  assert.strictEqual(result.count, 1);
});
