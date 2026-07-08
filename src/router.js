// HTTP 라우팅: /api/* JSON 엔드포인트 + 정적 자산. 서버 엔트리와 테스트가 공유한다.
'use strict';

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const { loadRecords, isSupportedFile } = require('./lib/loader');
const { detectSchema, collectFields } = require('./lib/schema');
const { collectFilterable, applyQuery } = require('./lib/filters');
const { computeFieldStats, computeDerivedTags } = require('./lib/field-stats');
const {
  computeQaStats,
  computeStructuralDuplicateRate,
  computeDomainAbstentionBreakdown,
  computeAdversarialNumericApprox,
} = require('./lib/qa-stats');
const { recordSnapshot, loadHistory } = require('./lib/history');
const { serveAsset, MIME } = require('./lib/assets');

const MAX_PAGE_SIZE = 500;

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': MIME['.json'], 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

// file 파라미터를 검증하고 레코드를 로드한다. 실패 시 응답까지 처리하고 null을 돌려준다.
function resolveRecords(res, query, defaultFile) {
  const filePath = query.get('file') || defaultFile;
  if (!filePath) {
    sendJson(res, 400, { error: 'file 파라미터가 필요합니다.' });
    return null;
  }
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
    sendJson(res, 400, { error: `파일을 찾을 수 없습니다: ${absPath}` });
    return null;
  }
  try {
    return { absPath, records: loadRecords(absPath) };
  } catch (e) {
    sendJson(res, 400, { error: `파일 읽기 실패: ${e.message}` });
    return null;
  }
}

function parseRecordQuery(query) {
  const filters = {};
  for (const [k, v] of query.entries()) {
    if (k.startsWith('filter_') && v) filters[k.slice('filter_'.length)] = v;
  }
  return {
    q: query.get('q') || '',
    filters,
    sort: query.get('sort') || '',
    order: query.get('order') === 'desc' ? 'desc' : 'asc',
  };
}

function handleApiMeta(res, query, defaultFile) {
  const loaded = resolveRecords(res, query, defaultFile);
  if (!loaded) return;
  const { absPath, records } = loaded;
  const fields = collectFields(records);
  sendJson(res, 200, {
    file: absPath,
    total: records.length,
    fields,
    schema: detectSchema(records),
    filterableFields: collectFilterable(records, fields),
    parseErrors: records.filter((r) => r && r.__parse_error__).length,
  });
}

function handleApiStats(res, query, defaultFile, historyFile) {
  const loaded = resolveRecords(res, query, defaultFile);
  if (!loaded) return;
  const { absPath, records } = loaded;

  const schema = detectSchema(records);
  const fields = collectFields(records);
  const { categorical, textStats } = computeFieldStats(records, fields);
  const derivedTags = computeDerivedTags(records, fields);
  const parseErrors = records.filter((r) => r && r.__parse_error__).length;

  const result = { file: absPath, total: records.length, schema, parseErrors, categorical, textStats, derivedTags };
  if (schema === 'qa') {
    result.qaStats = computeQaStats(records);
    result.structuralDuplicate = computeStructuralDuplicateRate(records);
    result.domainAbstention = computeDomainAbstentionBreakdown(records);
    result.adversarialNumericApprox = computeAdversarialNumericApprox(records);

    // 파일 버전(mtime) 단위 품질 지표 스냅샷을 적재하고 최근 이력을 응답에 싣는다.
    // 이력은 추이 표시용 보조 데이터이므로 적재 실패가 통계 응답을 막지 않되, 오류는 명시적으로 남긴다.
    try {
      const stat = fs.statSync(absPath);
      recordSnapshot(historyFile, {
        ts: new Date().toISOString(),
        file: absPath,
        mtimeMs: stat.mtimeMs,
        total: records.length,
        telegraphRate: result.qaStats.telegraphRate,
        chiSquare: result.qaStats.chiSquare,
        abstentionRate: result.qaStats.abstentionRate,
        calculationRatio: result.qaStats.calculationRatio,
        structuralDupRate:
          result.structuralDuplicate && !result.structuralDuplicate.skipped ? result.structuralDuplicate.rate : null,
      });
      result.history = loadHistory(historyFile, absPath);
    } catch (e) {
      console.error(`통계 이력 기록 실패(${historyFile}): ${e.message}`);
      result.historyError = e.message;
    }
  }
  sendJson(res, 200, result);
}

function handleApiRecords(res, query, defaultFile) {
  const loaded = resolveRecords(res, query, defaultFile);
  if (!loaded) return;
  const { records } = loaded;

  const page = Math.max(1, parseInt(query.get('page') || '1', 10));
  const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, parseInt(query.get('pageSize') || '20', 10)));
  const recordQuery = parseRecordQuery(query);

  const filtered = applyQuery(records, recordQuery);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const clampedPage = Math.min(page, totalPages);
  const start = (clampedPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize).map((r, i) =>
    r !== null && typeof r === 'object' && !Array.isArray(r)
      ? { __index__: start + i, ...r }
      : { __index__: start + i, __value__: r }
  );

  sendJson(res, 200, {
    page: clampedPage,
    pageSize,
    total,
    totalPages,
    sort: recordQuery.sort || null,
    order: recordQuery.order,
    records: slice,
  });
}

// 현재 검색/필터/정렬이 적용된 결과 전체를 JSONL 파일로 다운로드한다.
function handleApiExport(res, query, defaultFile) {
  const loaded = resolveRecords(res, query, defaultFile);
  if (!loaded) return;
  const { absPath, records } = loaded;

  const filtered = applyQuery(records, parseRecordQuery(query));
  const lines = filtered.map((r) => JSON.stringify(r)).join('\n') + (filtered.length ? '\n' : '');

  const baseName = path.basename(absPath).replace(/(\.jsonl|\.ndjson|\.json)(\.gz)?$/i, '');
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(baseName + '_filtered.jsonl')}`,
    'Content-Length': Buffer.byteLength(lines),
  });
  res.end(lines);
}

function handleApiBrowse(res, query, defaultBrowseDir) {
  const dir = path.resolve(query.get('dir') || defaultBrowseDir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    return sendJson(res, 400, { error: `디렉토리를 찾을 수 없습니다: ${dir}` });
  }
  let dirents;
  try {
    dirents = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return sendJson(res, 400, { error: `디렉토리 읽기 실패: ${e.message}` });
  }
  const entries = dirents
    .filter((d) => !d.name.startsWith('.'))
    .map((d) => {
      const fullPath = path.join(dir, d.name);
      const isDir = d.isDirectory();
      const isData = !isDir && isSupportedFile(d.name);
      let size = null;
      if (!isDir) {
        try { size = fs.statSync(fullPath).size; } catch (e) { size = null; }
      }
      return { name: d.name, path: fullPath, type: isDir ? 'dir' : 'file', isJsonl: isData, size };
    })
    .filter((e) => e.type === 'dir' || e.isJsonl)
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));

  const parent = path.dirname(dir) !== dir ? path.dirname(dir) : null;
  sendJson(res, 200, { dir, parent, entries });
}

// options: { defaultFile, browseDir, port, historyFile } — port는 URL 파싱용 base에만 쓰인다.
// historyFile이 없으면(null) 이력 적재를 생략한다.
function createRequestHandler(options) {
  const { defaultFile = null, browseDir = process.cwd(), port = 0, historyFile = null } = options || {};
  return (req, res) => {
    const url = new URL(req.url, `http://localhost:${port || 80}`);
    const pathname = decodeURIComponent(url.pathname);
    const query = url.searchParams;

    if (pathname === '/api/meta') return handleApiMeta(res, query, defaultFile);
    if (pathname === '/api/records') return handleApiRecords(res, query, defaultFile);
    if (pathname === '/api/stats') return handleApiStats(res, query, defaultFile, historyFile);
    if (pathname === '/api/export') return handleApiExport(res, query, defaultFile);
    if (pathname === '/api/browse') return handleApiBrowse(res, query, browseDir);

    if (serveAsset(res, pathname)) return;

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  };
}

module.exports = { createRequestHandler, sendJson };
