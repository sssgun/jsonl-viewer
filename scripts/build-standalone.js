#!/usr/bin/env node
// src/*(개발용, node_modules/공개 폴더에서 파일을 읽음)를 번들링해
// dist/jsonl-viewer.js(배포용, npm install/디렉토리 구조 없이 `node`만 있으면 실행) 1개 파일로 만든다.
// 소스(src/**)를 고쳤으면 이 스크립트를 다시 실행해 dist를 재생성한다. dist는 직접 편집하지 않는다.
//
// 방식: 서버 모듈들을 미니 CommonJS 로더(__register/__require)로 감싸 이어붙이고,
// 프론트 자산(index.html/app.js/style.css)과 chart.js UMD는 JSON 문자열로 임베드해
// global.__JSONL_VIEWER_EMBEDDED__로 주입한다(src/lib/assets.js가 이 전역을 감지).
// Monaco(73MB)는 담지 않는다 — app.js가 자동으로 경량 하이라이터로 대체한다.
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT_FILE = path.join(ROOT, 'dist', 'jsonl-viewer.js');

// 번들에 포함할 서버 모듈(의존 순서와 무관 — 로더가 지연 로딩한다).
const MODULE_IDS = ['lib/schema', 'lib/loader', 'lib/filters', 'lib/field-stats', 'lib/qa-stats', 'lib/history', 'lib/assets', 'router', 'server'];

function readText(...parts) {
  return fs.readFileSync(path.join(...parts), 'utf-8');
}

// npm install 위치가 저장소 루트일 수도, 상위 워크스페이스일 수도 있으므로 위로 올라가며 찾는다.
function findNodeModulesFile(relPath) {
  let dir = ROOT;
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(dir, 'node_modules', relPath);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`[build-standalone] node_modules에서 찾을 수 없습니다: ${relPath} — npm install을 먼저 실행하세요.`);
}

// old가 source 안에 정확히 1회 존재함을 강제한다(무음 부분치환/중복치환 방지, fail-fast).
function replaceOnce(source, old, next, label) {
  const count = source.split(old).length - 1;
  if (count !== 1) {
    throw new Error(
      `[build-standalone] 앵커 불일치(${label}): ${count}회 발견됨(1회 기대). ` +
      '소스 구조가 바뀌었으면 이 스크립트의 해당 앵커 문자열을 함께 갱신하세요.'
    );
  }
  return source.replace(old, next);
}

function stripShebang(code) {
  return code.startsWith('#!') ? code.slice(code.indexOf('\n') + 1) : code;
}

function main() {
  const appJs = readText(SRC, 'public', 'app.js');
  const styleCss = readText(SRC, 'public', 'style.css');
  const chartJs = readText(findNodeModulesFile(path.join('chart.js', 'dist', 'chart.umd.min.js')));

  // 단일 파일 배포판에는 Monaco(/vendor/vs)를 담지 않으므로 로더 스크립트 태그를 뺀다.
  // app.js는 window.require 유무로 자동 감지해 <pre> 기반 경량 하이라이터로 대체 렌더링한다.
  const indexHtml = replaceOnce(
    readText(SRC, 'public', 'index.html'),
    '  <script src="/vendor/vs/loader.js"></script>\n',
    '',
    'index.html Monaco 로더 태그'
  );

  const assets = { 'index.html': indexHtml, 'app.js': appJs, 'style.css': styleCss, 'chart.js': chartJs };
  const assetsLiteral = Object.entries(assets)
    .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
    .join('\n');

  const moduleBlocks = MODULE_IDS.map((id) => {
    const code = stripShebang(readText(SRC, id + '.js'));
    return `__register(${JSON.stringify(id)}, function (module, exports, require, __dirname, __filename) {\n${code}\n});`;
  });

  const out = [
    '#!/usr/bin/env node',
    '// JSONL 뷰어 — 단일 파일 배포판(자동 생성, 직접 수정 금지).',
    '// 원본: src/** + chart.js(UMD)를 scripts/build-standalone.js로 번들링.',
    '// Node 표준 라이브러리만 사용, npm install 불필요. 소스를 고쳤으면 `npm run build`로 재생성하세요.',
    "'use strict';",
    '',
    '// ---- 임베디드 정적 자산 (src/public/* + chart.js UMD) ----',
    'global.__JSONL_VIEWER_EMBEDDED__ = {',
    assetsLiteral,
    '};',
    '',
    '// ---- 미니 CommonJS 로더 ----',
    'const __modules = Object.create(null);',
    'const __cache = Object.create(null);',
    'function __register(id, factory) { __modules[id] = factory; }',
    'function __resolve(fromId, dep) {',
    "  if (!dep.startsWith('.')) return null; // Node 내장 모듈은 실제 require로 위임",
    "  const fromDir = fromId.includes('/') ? fromId.slice(0, fromId.lastIndexOf('/')) : '';",
    '  const out = [];',
    "  for (const part of (fromDir ? fromDir + '/' + dep : dep).split('/')) {",
    "    if (part === '.' || part === '') continue;",
    "    if (part === '..') out.pop();",
    '    else out.push(part);',
    '  }',
    "  return out.join('/');",
    '}',
    'function __require(id) {',
    '  if (__cache[id]) return __cache[id].exports;',
    '  const factory = __modules[id];',
    "  if (!factory) throw new Error('번들 모듈을 찾을 수 없습니다: ' + id);",
    '  const module = { exports: {} };',
    '  __cache[id] = module;',
    '  const localRequire = (dep) => { const rid = __resolve(id, dep); return rid ? __require(rid) : require(dep); };',
    '  factory(module, module.exports, localRequire, __dirname, __filename);',
    '  return module.exports;',
    '}',
    '',
    moduleBlocks.join('\n\n'),
    '',
    "__require('server').main();",
    '',
  ].join('\n');

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, out, 'utf-8');
  fs.chmodSync(OUT_FILE, 0o755);
  console.log(`생성됨: ${OUT_FILE} (${(out.length / 1024 / 1024).toFixed(2)} MB)`);
}

main();
