// 정적 자산(공개 파일 + vendor 라이브러리) 서빙.
// 두 가지 배포 형태를 모두 지원한다:
// - 개발용 소스: public/와 node_modules에서 파일을 읽는다.
// - 단일 파일 배포판: 빌드 시 global.__JSONL_VIEWER_EMBEDDED__에 주입된 메모리 자산을 서빙한다(Monaco 제외).
'use strict';

const fs = require('fs');
const path = require('path');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
};

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// npm install 위치가 저장소 루트일 수도, 상위 워크스페이스일 수도 있으므로
// __dirname에서 위로 올라가며 필요한 패키지가 실제로 존재하는 node_modules를 찾는다.
function findNodeModules(pkgRelPath) {
  let dir = __dirname;
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(dir, 'node_modules', pkgRelPath);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

function embeddedAssets() {
  return global.__JSONL_VIEWER_EMBEDDED__ || null;
}

function safeJoin(baseDir, relPath) {
  const target = path.normalize(path.join(baseDir, relPath));
  if (!target.startsWith(path.normalize(baseDir))) return null;
  return target;
}

function serveFile(res, absPath) {
  fs.readFile(absPath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found: ' + absPath);
      return;
    }
    const ext = path.extname(absPath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

function serveEmbedded(res, key) {
  const assets = embeddedAssets();
  const body = assets ? assets[key] : undefined;
  if (body === undefined) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found (embedded): ' + key);
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(key)] || 'application/octet-stream' });
  res.end(body);
}

// 정적/vendor 경로를 처리했으면 true, 아니면 false를 돌려준다.
function serveAsset(res, pathname) {
  if (embeddedAssets()) {
    if (pathname === '/' || pathname === '/index.html') return serveEmbedded(res, 'index.html'), true;
    if (pathname === '/app.js') return serveEmbedded(res, 'app.js'), true;
    if (pathname === '/style.css') return serveEmbedded(res, 'style.css'), true;
    if (pathname === '/vendor/chart.js') return serveEmbedded(res, 'chart.js'), true;
    return false;
  }

  if (pathname.startsWith('/vendor/vs/')) {
    const vsDir = findNodeModules(path.join('monaco-editor', 'min', 'vs'));
    if (!vsDir) { res.writeHead(404); res.end('monaco-editor not installed'); return true; }
    const target = safeJoin(vsDir, pathname.slice('/vendor/vs/'.length));
    if (!target) { res.writeHead(400); res.end('bad path'); return true; }
    serveFile(res, target);
    return true;
  }
  if (pathname === '/vendor/chart.js') {
    const chartFile = findNodeModules(path.join('chart.js', 'dist', 'chart.umd.min.js'));
    if (!chartFile) { res.writeHead(404); res.end('chart.js not installed'); return true; }
    serveFile(res, chartFile);
    return true;
  }

  if (pathname === '/') { serveFile(res, path.join(PUBLIC_DIR, 'index.html')); return true; }
  const publicTarget = safeJoin(PUBLIC_DIR, pathname);
  if (publicTarget && fs.existsSync(publicTarget) && fs.statSync(publicTarget).isFile()) {
    serveFile(res, publicTarget);
    return true;
  }
  return false;
}

module.exports = { serveAsset, safeJoin, MIME, PUBLIC_DIR };
