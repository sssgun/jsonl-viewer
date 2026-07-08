'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { loadHistory, recordSnapshot } = require('../src/lib/history');

function tmpHistoryFile(tag) {
  return path.join(os.tmpdir(), `jsonl-viewer-hist-${process.pid}-${tag}.jsonl`);
}

test('recordSnapshot: 새 파일 버전은 적재하고 같은 mtime은 중복 적재하지 않는다', () => {
  const hf = tmpHistoryFile('dedup');
  fs.rmSync(hf, { force: true });
  const base = { file: '/a.jsonl', total: 10, telegraphRate: 0.2 };

  assert.strictEqual(recordSnapshot(hf, { ...base, ts: 't1', mtimeMs: 100 }), true);
  assert.strictEqual(recordSnapshot(hf, { ...base, ts: 't2', mtimeMs: 100 }), false); // 같은 버전
  assert.strictEqual(recordSnapshot(hf, { ...base, ts: 't3', mtimeMs: 200 }), true); // 새 버전

  const hist = loadHistory(hf, '/a.jsonl');
  assert.strictEqual(hist.length, 2);
  assert.deepStrictEqual(hist.map((h) => h.mtimeMs), [100, 200]);
  fs.rmSync(hf, { force: true });
});

test('loadHistory: 다른 파일 항목은 걸러내고 손상 라인은 건너뛴다', () => {
  const hf = tmpHistoryFile('filter');
  fs.writeFileSync(
    hf,
    [
      JSON.stringify({ file: '/a.jsonl', mtimeMs: 1, telegraphRate: 0.1 }),
      'corrupted line {',
      JSON.stringify({ file: '/b.jsonl', mtimeMs: 2, telegraphRate: 0.9 }),
      JSON.stringify({ file: '/a.jsonl', mtimeMs: 3, telegraphRate: 0.2 }),
    ].join('\n') + '\n'
  );
  const hist = loadHistory(hf, '/a.jsonl');
  assert.strictEqual(hist.length, 2);
  assert.ok(hist.every((h) => h.file === '/a.jsonl'));
  fs.rmSync(hf, { force: true });
});

test('recordSnapshot: historyFile이 null이면 no-op', () => {
  assert.strictEqual(recordSnapshot(null, { file: '/x', mtimeMs: 1 }), false);
  assert.deepStrictEqual(loadHistory(null, '/x'), []);
});
