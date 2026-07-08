#!/usr/bin/env node
// JSONL 뷰어 로컬 서버 엔트리. Node 표준 라이브러리 + 로컬 node_modules(monaco-editor/chart.js)만 사용.
// 사용법: node src/server.js [파일.jsonl] [--port 8899] [--dir 찾아보기기본경로] [--history 이력파일]
'use strict';

const http = require('http');
const os = require('os');
const path = require('path');

const { createRequestHandler } = require('./router');

function parseArgs(argv) {
  let defaultFile = null;
  let port = 8899;
  let browseDir = null;
  let historyFile = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--port') port = parseInt(argv[++i], 10);
    else if (argv[i] === '--dir') browseDir = path.resolve(argv[++i]);
    else if (argv[i] === '--history') historyFile = path.resolve(argv[++i]);
    else if (!defaultFile) defaultFile = path.resolve(argv[i]);
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`--port 값이 올바르지 않습니다: ${port}`);
  }
  // 찾아보기 기본 경로: --dir > 대상 파일의 디렉토리 > 현재 작업 디렉토리.
  // 저장소 밖 어디에 복사돼 실행되든 동작하도록 실행 시점 정보만 사용한다.
  if (!browseDir) browseDir = defaultFile ? path.dirname(defaultFile) : process.cwd();
  // 통계 실행 이력: 저장소 이동/단일 파일 배포와 무관하게 유지되도록 홈 디렉토리를 기본값으로 쓴다.
  if (!historyFile) historyFile = path.join(os.homedir(), '.jsonl-viewer', 'stats-history.jsonl');
  return { defaultFile, port, browseDir, historyFile };
}

function main() {
  const { defaultFile, port, browseDir, historyFile } = parseArgs(process.argv.slice(2));
  const server = http.createServer(createRequestHandler({ defaultFile, browseDir, port, historyFile }));
  server.listen(port, '127.0.0.1', () => {
    const q = defaultFile ? `?file=${encodeURIComponent(defaultFile)}` : '';
    console.log(`JSONL 뷰어 실행 중: http://localhost:${port}/${q}`);
    console.log(`파일 찾아보기 기본 경로: ${browseDir}`);
    console.log('웹페이지의 파일 입력창 또는 "찾아보기" 버튼으로 재시작 없이 다른 jsonl 파일을 열 수 있습니다.');
  });
  return server;
}

if (require.main === module) main();

module.exports = { main, parseArgs };
