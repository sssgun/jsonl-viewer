# jsonl-viewer

로컬 JSONL/NDJSON/JSON 데이터셋을 웹 브라우저에서 탐색하는 경량 뷰어.
Node.js 표준 라이브러리만으로 동작하는 로컬 서버(127.0.0.1 전용)와 정적 프론트엔드로 구성된다.

QA 벤치마크 데이터셋(question/choices/answer 스키마)을 열면 SOP v2.0 참고 기준의
품질 게이트 통계(Telegraphing, 카이제곱, 기권 비율, 구조적 템플릿 중복률 등)를 자동 표시한다.

## 주요 기능

- **다양한 입력 포맷**: `.jsonl` / `.ndjson` / `.json`(배열·단일 객체) 및 각 포맷의 `.gz` 압축본
- **탐색**: 페이지네이션(←/→ 단축키), 카드/테이블 뷰 전환, Raw JSON 모달(Monaco 에디터) + 복사
- **검색/필터**: 전체 텍스트 검색, `필드:값` 지정 검색(예: `metadata.domain:welding`), 저카디널리티 필드 자동 드롭다운 필터, 활성 조건 칩(개별/전체 해제)
- **정렬**: 임의 필드(중첩 포함) 오름/내림차순, 숫자/문자 자동 판별
- **내보내기**: 현재 검색/필터/정렬 결과를 JSONL 파일로 다운로드
- **통계**: QA 품질 게이트 카드, 카테고리 분포, 출처 유형 자동 분류, 텍스트 길이 통계, answer/abstention 비교 차트, 데이터셋 버전별 품질 지표 실측 추이 스파크라인(실행 이력 자동 적재)
- **UI**: 라이트/다크 테마(OS 자동 + 수동 전환), 파싱 오류 라인 경고 카드(원문/라인번호 보존), 최근 파일 칩
- **오류 내성**: JSON 파싱 실패 라인을 건너뛰지 않고 경고 레코드로 보존

## 요구사항

- Node.js 18 이상
- 개발용 실행 시에만 `npm install` 필요(Monaco/Chart.js). 단일 파일 배포판은 의존성 불필요.

## 빠른 시작

```bash
npm install                     # 최초 1회 (Monaco/Chart.js)
node src/server.js data.jsonl   # http://localhost:8899/
# 또는
npm start -- data.jsonl --port 9000 --dir /data/root
```

### 데몬으로 실행

```bash
./scripts/start.sh /절대/경로/파일.jsonl   # 시작 (PID/PORT를 run/state.json에 기록)
./scripts/restart.sh                      # 코드 수정 후 재기동
./scripts/stop.sh                         # 종료
```

### 단일 파일 배포판

```bash
npm run build                   # dist/jsonl-viewer.js 생성
node dist/jsonl-viewer.js data.jsonl
```

파일 1개만 복사하면 `npm install` 없이 어디서든 실행된다(Monaco 대신 경량 JSON 하이라이터 사용).

## 프로젝트 구조

```
src/
  server.js        서버 엔트리(인자 파싱, listen)
  router.js        /api/* 라우팅 + 정적 자산
  lib/
    loader.js      JSONL/NDJSON/JSON(.gz) 로딩 + mtime 캐시
    schema.js      스키마 감지, 중첩 필드 수집, 선택지 정규화
    filters.js     검색(field:value)/필터/정렬
    field-stats.js 범주형/텍스트 통계, 출처 자동 태깅
    qa-stats.js    QA 품질 게이트(SOP v2.0 참고 기준)
    history.js     품질 지표 실행 이력 적재/조회(스파크라인 추이)
    assets.js      정적/vendor 서빙(임베디드 배포판 지원)
  public/          프론트엔드(index.html, app.js, style.css)
scripts/           데몬 스크립트, 단일 파일 빌드
test/              node:test 단위/통합 테스트 (+fixtures)
docs/              상세 매뉴얼
```

## 테스트

```bash
npm test           # node --test (단위 + API 통합, 33 tests)
```

## API

- `GET /api/meta?file=` — 총건수, 스키마, 필드 목록, 필터 후보
- `GET /api/records?file=&page=&pageSize=&q=&sort=&order=&filter_<field>=` — 페이지 단위 레코드
- `GET /api/stats?file=` — 분포/품질 게이트 통계 + 실행 이력(`history`) 적재·반환
- `GET /api/export?file=&q=&sort=&order=&filter_<field>=` — 필터 결과 JSONL 다운로드
- `GET /api/browse?dir=` — 디렉토리 탐색(지원 확장자만)

상세 사용법은 [docs/MANUAL.md](docs/MANUAL.md) 참조.

## License

[MIT](LICENSE)
