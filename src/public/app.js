(function () {
  'use strict';

  const BADGE_FIELDS = ['domain', 'question_type', 'category', 'sub_category', 'authoring_difficulty', 'difficulty', 'release_origin', 'source', 'dataset_kind'];
  const FALLBACK_CONTAINERS = ['metadata', 'generation_lineage'];
  const HEADER_SKIP_FIELDS = new Set(['__index__', 'question', 'choices', 'answer', 'answer_letter', 'answer_number', 'answer_text']);
  const TABLE_MAX_COLUMNS = 10;

  const state = {
    file: '',
    page: 1,
    pageSize: 20,
    q: '',
    filters: {},
    sort: '',
    order: 'asc',
    layout: 'cards',
    meta: null,
    viewMode: 'records',
  };

  const el = {
    fileInput: document.getElementById('file-input'),
    openBtn: document.getElementById('open-btn'),
    browseBtn: document.getElementById('browse-btn'),
    statsBtn: document.getElementById('stats-btn'),
    themeBtn: document.getElementById('theme-btn'),
    statsView: document.getElementById('stats-view'),
    paginationBar: document.getElementById('pagination-bar'),
    fileMeta: document.getElementById('file-meta'),
    recentRow: document.getElementById('recent-row'),
    recentList: document.getElementById('recent-list'),
    browsePanel: document.getElementById('browse-panel'),
    browseUp: document.getElementById('browse-up'),
    browsePathInput: document.getElementById('browse-path-input'),
    browseGo: document.getElementById('browse-go'),
    browseClose: document.getElementById('browse-close'),
    browseEntries: document.getElementById('browse-entries'),
    searchInput: document.getElementById('search-input'),
    filterContainer: document.getElementById('filter-container'),
    sortSelect: document.getElementById('sort-select'),
    orderBtn: document.getElementById('order-btn'),
    layoutBtn: document.getElementById('layout-btn'),
    exportBtn: document.getElementById('export-btn'),
    chipsRow: document.getElementById('chips-row'),
    chipsList: document.getElementById('chips-list'),
    chipsClear: document.getElementById('chips-clear'),
    pageSizeSelect: document.getElementById('page-size-select'),
    recordList: document.getElementById('record-list'),
    firstPage: document.getElementById('first-page'),
    prevPage: document.getElementById('prev-page'),
    nextPage: document.getElementById('next-page'),
    lastPage: document.getElementById('last-page'),
    pageInput: document.getElementById('page-input'),
    totalPages: document.getElementById('total-pages'),
    rangeStatus: document.getElementById('range-status'),
    errorBanner: document.getElementById('error-banner'),
    modal: document.getElementById('json-modal'),
    modalTitle: document.getElementById('modal-title'),
    modalCopy: document.getElementById('modal-copy'),
    modalClose: document.getElementById('modal-close'),
  };

  // --- 테마 (라이트/다크 수동 전환, 기본은 OS 설정 따름) ---
  const THEME_KEY = 'jsonlViewerTheme';

  function applyTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
    } else {
      delete document.documentElement.dataset.theme;
    }
  }

  function currentTheme() {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  el.themeBtn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
    // 차트 색은 CSS 변수 스냅샷으로 그려지므로 통계 화면이면 다시 그린다.
    if (state.viewMode === 'stats') loadStats();
  });

  // --- recent files (localStorage) ---
  const RECENT_KEY = 'jsonlViewerRecentFiles';
  const RECENT_MAX = 10;

  function getRecent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch (e) { return []; }
  }

  function addRecent(file) {
    const list = getRecent().filter((f) => f !== file);
    list.unshift(file);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
    renderRecent();
  }

  function renderRecent() {
    const list = getRecent();
    el.recentRow.hidden = list.length === 0;
    el.recentList.innerHTML = list
      .map((f) => `<span class="recent-chip" title="${escapeHtml(f)}" data-file="${escapeHtml(f)}">${escapeHtml(f.split('/').pop())}</span>`)
      .join('');
    el.recentList.querySelectorAll('.recent-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        el.fileInput.value = chip.dataset.file;
        openFile(chip.dataset.file);
      });
    });
  }

  // --- file browser ---
  let currentBrowseDir = null;
  let currentBrowseParent = null;

  async function fetchBrowse(dir) {
    const res = await fetch('/api/browse?' + qs({ dir }));
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || '디렉토리 조회 실패');
    return body;
  }

  function formatSize(bytes) {
    if (bytes === null || bytes === undefined) return '';
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function renderBrowse(body) {
    currentBrowseDir = body.dir;
    currentBrowseParent = body.parent;
    el.browsePathInput.value = body.dir;
    el.browseUp.disabled = !body.parent;
    if (body.entries.length === 0) {
      el.browseEntries.innerHTML = '<div class="browse-empty">하위 폴더/데이터 파일(.jsonl/.ndjson/.json)이 없습니다.</div>';
      return;
    }
    el.browseEntries.innerHTML = body.entries
      .map((e) => {
        const icon = e.type === 'dir' ? '📁' : '📄';
        return `<div class="browse-entry" data-path="${escapeHtml(e.path)}" data-type="${e.type}">
          <span class="entry-icon">${icon}</span>
          <span class="entry-name">${escapeHtml(e.name)}</span>
          <span class="entry-size">${formatSize(e.size)}</span>
        </div>`;
      })
      .join('');
    el.browseEntries.querySelectorAll('.browse-entry').forEach((row) => {
      row.addEventListener('click', () => {
        const p = row.dataset.path;
        if (row.dataset.type === 'dir') {
          openBrowse(p);
        } else {
          el.fileInput.value = p;
          openFile(p);
          el.browsePanel.hidden = true;
        }
      });
    });
  }

  async function openBrowse(dir) {
    try {
      const body = await fetchBrowse(dir);
      renderBrowse(body);
      showError(null);
    } catch (e) {
      showError(e.message);
    }
  }

  el.browseBtn.addEventListener('click', () => {
    el.browsePanel.hidden = !el.browsePanel.hidden;
    if (!el.browsePanel.hidden) openBrowse(currentBrowseDir || '');
  });
  el.browseClose.addEventListener('click', () => { el.browsePanel.hidden = true; });
  el.browseUp.addEventListener('click', () => { if (currentBrowseParent) openBrowse(currentBrowseParent); });
  el.browseGo.addEventListener('click', () => openBrowse(el.browsePathInput.value.trim()));
  el.browsePathInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') openBrowse(el.browsePathInput.value.trim()); });

  function showError(msg) {
    if (!msg) { el.errorBanner.hidden = true; return; }
    el.errorBanner.textContent = msg;
    el.errorBanner.hidden = false;
  }

  function qs(params) {
    const usp = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') usp.set(k, v); });
    return usp.toString();
  }

  function recordQueryParams() {
    const params = { file: state.file, q: state.q, sort: state.sort, order: state.sort ? state.order : '' };
    Object.entries(state.filters).forEach(([k, v]) => { params['filter_' + k] = v; });
    return params;
  }

  async function fetchMeta(file) {
    const res = await fetch('/api/meta?' + qs({ file }));
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || '메타데이터 조회 실패');
    return body;
  }

  async function fetchRecords() {
    const params = { ...recordQueryParams(), page: state.page, pageSize: state.pageSize };
    const res = await fetch('/api/records?' + qs(params));
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || '레코드 조회 실패');
    return body;
  }

  async function fetchStats(file) {
    const res = await fetch('/api/stats?' + qs({ file }));
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || '통계 조회 실패');
    return body;
  }

  function buildFilterUI(filterableFields) {
    el.filterContainer.innerHTML = '';
    Object.entries(filterableFields).forEach(([field, values]) => {
      const select = document.createElement('select');
      select.dataset.field = field;
      select.name = 'filter_' + field;
      const optAll = document.createElement('option');
      optAll.value = '';
      optAll.textContent = `${field}: 전체`;
      select.appendChild(optAll);
      values.forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v;
        opt.textContent = v;
        select.appendChild(opt);
      });
      select.addEventListener('change', () => {
        if (select.value) state.filters[field] = select.value;
        else delete state.filters[field];
        state.page = 1;
        refresh();
      });
      el.filterContainer.appendChild(select);
    });
  }

  // --- 정렬 컨트롤 ---
  function buildSortUI(fields) {
    el.sortSelect.innerHTML = '<option value="">없음</option>';
    fields.forEach((f) => {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = f;
      el.sortSelect.appendChild(opt);
    });
    el.sortSelect.value = state.sort;
    updateOrderBtn();
  }

  function updateOrderBtn() {
    el.orderBtn.hidden = !state.sort;
    el.orderBtn.textContent = state.order === 'desc' ? '내림차순 ↓' : '오름차순 ↑';
  }

  el.sortSelect.addEventListener('change', () => {
    state.sort = el.sortSelect.value;
    state.page = 1;
    updateOrderBtn();
    refresh();
  });

  el.orderBtn.addEventListener('click', () => {
    state.order = state.order === 'desc' ? 'asc' : 'desc';
    state.page = 1;
    updateOrderBtn();
    refresh();
  });

  // --- 활성 조건 칩 (검색/필터/정렬을 한눈에 보고 개별 해제) ---
  function renderChips() {
    const chips = [];
    if (state.q) chips.push({ kind: 'q', label: `검색: ${state.q}` });
    Object.entries(state.filters).forEach(([f, v]) => chips.push({ kind: 'filter', field: f, label: `${f} = ${v}` }));
    if (state.sort) chips.push({ kind: 'sort', label: `정렬: ${state.sort} ${state.order === 'desc' ? '↓' : '↑'}` });

    el.chipsRow.hidden = chips.length === 0;
    el.chipsList.innerHTML = chips
      .map((c, i) => `<span class="cond-chip" data-i="${i}">${escapeHtml(c.label)}<button class="cond-chip-x" data-i="${i}" title="이 조건 해제">✕</button></span>`)
      .join('');
    el.chipsList.querySelectorAll('.cond-chip-x').forEach((btn) => {
      btn.addEventListener('click', () => {
        const chip = chips[parseInt(btn.dataset.i, 10)];
        if (chip.kind === 'q') { state.q = ''; el.searchInput.value = ''; }
        else if (chip.kind === 'filter') {
          delete state.filters[chip.field];
          const select = el.filterContainer.querySelector(`select[data-field="${CSS.escape(chip.field)}"]`);
          if (select) select.value = '';
        } else if (chip.kind === 'sort') {
          state.sort = '';
          el.sortSelect.value = '';
          updateOrderBtn();
        }
        state.page = 1;
        refresh();
      });
    });
  }

  el.chipsClear.addEventListener('click', () => {
    state.q = '';
    state.filters = {};
    state.sort = '';
    el.searchInput.value = '';
    el.sortSelect.value = '';
    el.filterContainer.querySelectorAll('select').forEach((s) => { s.value = ''; });
    updateOrderBtn();
    state.page = 1;
    refresh();
  });

  // --- 내보내기 (현재 검색/필터/정렬 결과를 JSONL 다운로드) ---
  el.exportBtn.addEventListener('click', () => {
    if (!state.file) { showError('먼저 파일을 여세요.'); return; }
    const a = document.createElement('a');
    a.href = '/api/export?' + qs(recordQueryParams());
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // 최상위 필드가 없으면 metadata/generation_lineage 같은 한 단계 중첩 컨테이너에서 찾는다.
  function resolveField(record, field) {
    if (record[field] !== undefined && record[field] !== null && record[field] !== '') return record[field];
    for (const container of FALLBACK_CONTAINERS) {
      const nested = record[container];
      if (nested && typeof nested === 'object' && nested[field] !== undefined && nested[field] !== null && nested[field] !== '') {
        return nested[field];
      }
    }
    return undefined;
  }

  function resolveId(record) {
    const v = resolveField(record, 'item_id') ?? resolveField(record, 'id');
    return v !== undefined ? v : `#${record.__index__}`;
  }

  // choices가 {A: "text"} 딕셔너리 또는 [{label, text}] 배열 어느 쪽이든 공통 딕셔너리로 정규화한다.
  function normalizeChoices(choices) {
    if (!choices) return null;
    if (Array.isArray(choices)) {
      const dict = {};
      choices.forEach((c) => {
        if (c && typeof c === 'object' && c.label !== undefined) {
          dict[c.label] = c.text !== undefined ? c.text : c.value;
        }
      });
      return dict;
    }
    if (typeof choices === 'object') return choices;
    return null;
  }

  function renderBadges(record) {
    const badges = [];
    BADGE_FIELDS.forEach((f) => {
      const v = resolveField(record, f);
      if (v !== undefined) {
        badges.push(`<span class="badge">${escapeHtml(f)}: ${escapeHtml(v)}</span>`);
      }
    });
    if (record.telegraph_before === true) badges.push('<span class="badge badge-warn">telegraph_before</span>');
    if (record.telegraph_before === false && 'telegraph_before' in record) badges.push('<span class="badge badge-good">telegraph 없음</span>');
    if (record.position_debias_applied === true) badges.push('<span class="badge badge-good">위치편향 수정됨</span>');
    return badges.join('');
  }

  function renderChoices(record) {
    const choices = normalizeChoices(record.choices);
    if (!choices) return '';
    const answerKey = record.answer;
    const abstentionKey = record.abstention_option;
    const items = Object.keys(choices).map((k) => {
      const classes = ['choice-item'];
      if (k === answerKey) classes.push('is-answer');
      if (k === abstentionKey) classes.push('is-abstention');
      const mark = k === answerKey ? ' ✓' : '';
      return `<li class="${classes.join(' ')}"><span class="choice-key">${escapeHtml(k)}${mark}</span><span>${escapeHtml(choices[k])}</span></li>`;
    });
    return `<ul class="choices-list">${items.join('')}</ul>`;
  }

  function renderMetaDetails(record, skipFields) {
    const entries = Object.entries(record).filter(([k]) => !skipFields.has(k));
    if (entries.length === 0) return '';
    const rows = entries.map(([k, v]) => {
      const display = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(display)}</dd>`;
    });
    return `<details class="meta-details"><summary>메타데이터 더보기 (${entries.length}개 필드)</summary><dl class="meta-kv">${rows.join('')}</dl></details>`;
  }

  // JSON 파싱에 실패한 라인은 원문/라인번호와 함께 경고 카드로 노출한다(무음 누락 방지).
  function renderParseErrorCard(record) {
    const header = `
      <div class="record-card-header">
        <span class="item-id">라인 ${escapeHtml(record.__line_number__)}</span>
        <span class="badge badge-warn">JSON 파싱 오류</span>
        <button class="raw-json-btn" data-idx="${record.__index__}">Raw JSON</button>
      </div>`;
    return `<article class="record-card record-card--error">${header}<pre class="parse-error-raw">${escapeHtml(record.__raw_line__)}</pre></article>`;
  }

  function renderQaCard(record) {
    const idLabel = resolveId(record);
    const header = `
      <div class="record-card-header">
        <span class="item-id">${escapeHtml(idLabel)}</span>
        ${renderBadges(record)}
        <button class="raw-json-btn" data-idx="${record.__index__}">Raw JSON</button>
      </div>`;
    const question = record.question ? `<div class="question-text">${escapeHtml(record.question)}</div>` : '';
    const choices = renderChoices(record);
    const meta = renderMetaDetails(record, HEADER_SKIP_FIELDS);
    return `<article class="record-card">${header}${question}${choices}${meta}</article>`;
  }

  function renderGenericCard(record) {
    const idLabel = resolveId(record);
    const header = `
      <div class="record-card-header">
        <span class="item-id">${escapeHtml(idLabel)}</span>
        <button class="raw-json-btn" data-idx="${record.__index__}">Raw JSON</button>
      </div>`;
    const entries = Object.entries(record).filter(([k]) => k !== '__index__' && k !== 'item_id');
    const rows = entries.map(([k, v]) => {
      const display = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      return `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(display)}</dd>`;
    });
    return `<article class="record-card">${header}<dl class="meta-kv generic-kv">${rows.join('')}</dl></article>`;
  }

  // --- 테이블 뷰: 현재 페이지 레코드의 스칼라 필드를 열로 펼친다 ---
  function collectTableColumns(records) {
    const idKeys = new Set(['item_id', 'id']);
    const counts = new Map();
    for (const r of records) {
      for (const [k, v] of Object.entries(r)) {
        if (k === '__index__' || idKeys.has(k)) continue;
        if (v !== null && typeof v === 'object') continue;
        counts.set(k, (counts.get(k) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TABLE_MAX_COLUMNS)
      .map(([k]) => k);
  }

  function renderTable(records) {
    const columns = collectTableColumns(records);
    const head = ['#', 'id', ...columns].map((c) => `<th>${escapeHtml(c)}</th>`).join('');
    const rows = records
      .map((r) => {
        const cells = columns.map((c) => {
          const v = r[c];
          const display = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
          return `<td title="${escapeHtml(display)}">${escapeHtml(display)}</td>`;
        });
        return `<tr data-idx="${r.__index__}">
          <td class="num">${r.__index__ + 1}</td>
          <td class="table-id">${escapeHtml(resolveId(r))}</td>
          ${cells.join('')}
        </tr>`;
      })
      .join('');
    return `<div class="table-wrap"><table class="record-table">
      <thead><tr>${head}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  el.layoutBtn.addEventListener('click', () => {
    state.layout = state.layout === 'table' ? 'cards' : 'table';
    el.layoutBtn.textContent = state.layout === 'table' ? '카드 보기' : '테이블 보기';
    refresh();
  });

  // --- 통계 뷰 ---
  function isSingleLetterKeySet(keys) {
    return keys.length > 0 && keys.every((k) => /^[A-Z]$/.test(k));
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  // 단순 카운트/분포는 무지개색 순환 대신 단일 accent 색 하나만 사용한다(디자인 원칙 1).
  // color를 지정하면(taxonomy 그룹 등) 해당 색으로 통일하고, 미지정 시 CSS 기본 accent를 따른다.
  function renderBarList(counts, total, color) {
    const keys = Object.keys(counts);
    // 정답 문자(A~F/A~G 등) 분포는 빈도순이 아닌 알파벳순으로 일관되게 표기한다.
    const entries = isSingleLetterKeySet(keys)
      ? keys.sort().map((k) => [k, counts[k]])
      : Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const max = entries.length ? Math.max(...entries.map(([, c]) => c)) : 1;
    return entries
      .map(([label, count]) => {
        const pct = total ? ((count / total) * 100).toFixed(1) : '0.0';
        const width = max ? (count / max) * 100 : 0;
        const style = color ? `width:${width}%;background:${color};` : `width:${width}%;`;
        return `<div class="bar-row">
          <span class="bar-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          <span class="bar-track"><span class="bar-fill" style="${style}"></span></span>
          <span class="bar-count num">${count} (${pct}%)</span>
        </div>`;
      })
      .join('');
  }

  // SOP §3: 도메인별 기권 QA 비중이 동등(예: 20%)한지 참고용으로 확인한다.
  // 목표 20%에서 ±5%p(15~25%) 이내면 균형, 벗어나면 편차로 표기한다(엄격한 PASS/FAIL 게이트는 아니다).
  function renderDomainAbstentionTable(domainAbstention) {
    const rows = Object.entries(domainAbstention)
      .sort((a, b) => b[1].total - a[1].total)
      .map(([domain, v]) => {
        const pct = v.rate !== null ? `${(v.rate * 100).toFixed(1)}%` : '-';
        const balanced = v.rate !== null && v.rate >= 0.15 && v.rate <= 0.25;
        const cls = v.rate === null ? 'gate-na' : balanced ? 'gate-pass' : 'gate-warn';
        const mark = v.rate === null ? '-' : balanced ? '✓ 균형' : '⚠ 편차';
        return `<tr><td>${escapeHtml(domain)}</td><td class="num">${v.abstentionCount}/${v.total}</td><td class="num">${pct}</td><td class="${cls}">${mark}</td></tr>`;
      })
      .join('');
    return `<div class="stats-field-block" style="margin-top:12px">
      <div class="stats-field-title">도메인별 기권 QA 비율 (SOP §3: 도메인 간 균등 배분 권장, 목표 20% ±5%p)</div>
      <table class="gate-table">
        <thead><tr><th>도메인</th><th>기권/전체</th><th>비율</th><th>상태</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  // 임계값 기준선(단일 상한) 또는 허용 구간 밴드(range)를 막대 위에 시각화한다(디자인 원칙 2.4).
  function renderThresholdBar({ value, max, gate, band, status }) {
    const pct = (v) => Math.max(0, Math.min(100, (v / max) * 100));
    const parts = [];
    if (band) {
      const left = pct(band[0]);
      const width = pct(band[1]) - left;
      parts.push(`<div class="threshold-bar-band" style="left:${left}%;width:${width}%"></div>`);
      const markerCls = status === 'warning' ? 'is-warning' : 'is-success';
      parts.push(`<div class="threshold-bar-marker ${markerCls}" style="left:${pct(value)}%"></div>`);
    } else {
      const fillCls = status === 'warning' ? 'is-warning' : status === 'info' ? 'is-info' : 'is-success';
      parts.push(`<div class="threshold-bar-fill ${fillCls}" style="width:${pct(value)}%"></div>`);
    }
    if (gate !== undefined && gate !== null) {
      parts.push(`<div class="threshold-bar-line" style="left:${pct(gate)}%"></div>`);
    }
    return `<div class="threshold-bar">${parts.join('')}</div>`;
  }

  let sparkIdSeq = 0;
  // spark.series는 서버가 적재한 실행 이력에서 뽑은 실측 시계열(number[])이다.
  // 2점 이상이면 스파크라인을 그리고, 그보다 적으면(첫 기록 등) 누적 안내 캡션만 표시한다.
  function renderGateCard({ title, valueText, thresholdText, status, thresholdBar, spark }) {
    const badgeCls = status === 'success' ? 'is-success' : status === 'warning' ? 'is-warning' : status === 'info' ? 'is-info' : 'is-na';
    const badgeText = status === 'success' ? '✓ 충족' : status === 'warning' ? '⚠ 미충족' : status === 'info' ? 'ℹ 참고' : '– 해당없음';
    let sparkHtml = '';
    let sparkData = null;
    if (spark && status !== 'na') {
      const series = spark.series || [];
      if (series.length >= 2) {
        const id = `gate-spark-${sparkIdSeq++}`;
        sparkHtml = `<div class="gate-card-spark"><canvas id="${id}" role="img" aria-label="${escapeHtml(title)} 최근 ${series.length}회 실측 추이"></canvas></div>
          <div class="gate-card-spark-caption">최근 ${series.length}회 실측 추이(데이터셋 버전별)</div>`;
        sparkData = { id, series, colorVar: status === 'warning' ? '--warning-text' : '--success-text' };
      } else {
        sparkHtml = `<div class="gate-card-spark-caption">추이 기록 ${series.length}회 · 데이터셋 재생성 시 누적</div>`;
      }
    }
    const html = `<div class="gate-card gate-card--${status}">
      <div class="gate-card-top">
        <div class="gate-card-title">${escapeHtml(title)}</div>
        <span class="gate-card-badge ${badgeCls}">${badgeText}</span>
      </div>
      <div class="gate-card-value">${escapeHtml(valueText)}</div>
      <div class="gate-card-threshold">${escapeHtml(thresholdText)}</div>
      ${thresholdBar || ''}
      ${sparkHtml}
    </div>`;
    return { html, sparkData };
  }

  function renderQaGateSection(qaStats, total, structuralDuplicate, domainAbstention, adversarialNumericApprox, history) {
    const pctFmt = (v) => `${(v * 100).toFixed(2)}%`;
    const cards = [];
    const sparkData = [];
    let hardPass = 0;
    let hardTotal = 0;
    // 실행 이력(history)에서 특정 지표의 실측 시계열을 뽑는다. scale=100이면 비율→퍼센트로 환산.
    // 결측(null)은 제외하며, 결과를 spark.series로 넘겨 renderGateCard가 2점 이상일 때만 그린다.
    const histSeries = (key, scale) => {
      if (!Array.isArray(history) || history.length === 0) return [];
      return history
        .map((h) => h[key])
        .filter((v) => v !== null && v !== undefined)
        .map((v) => Math.round(v * (scale || 1) * 100) / 100);
    };
    const push = (card) => {
      cards.push(card.html);
      if (card.sparkData) sparkData.push(card.sparkData);
    };
    const countHard = (pass) => { hardTotal++; if (pass) hardPass++; };

    // ① 포맷/스키마 정합성 (SOP §1, 10-1단계)
    const numChoicesEntries = Object.entries(qaStats.numChoicesDistribution || {});
    const uniformChoiceCount = numChoicesEntries.length === 1;
    const choiceCountText = numChoicesEntries.length
      ? numChoicesEntries.map(([k, v]) => `${k}지선다 ${v}건`).join(', ')
      : '해당없음';
    countHard(uniformChoiceCount);
    push(renderGateCard({
      title: '선택지 개수 통일성',
      valueText: choiceCountText,
      thresholdText: '기준: 단일 지선다 수로 통일',
      status: uniformChoiceCount ? 'success' : 'warning',
    }));

    const answerLabelOk = qaStats.invalidAnswerCount === 0;
    countHard(answerLabelOk);
    push(renderGateCard({
      title: '정답 라벨 형식(A~Z 단일 대문자)',
      valueText: answerLabelOk ? '이상 없음' : `이상값 ${qaStats.invalidAnswerCount}건(예: ${qaStats.invalidAnswerSamples.join(', ')})`,
      thresholdText: '기준: 전 문항 A~Z 단일 대문자',
      status: answerLabelOk ? 'success' : 'warning',
    }));

    const namingEntries = Object.entries(qaStats.namingViolations || {});
    const namingOk = namingEntries.length === 0;
    countHard(namingOk);
    push(renderGateCard({
      title: '필드 네이밍 규약(영문 소문자, 한글 금지)',
      valueText: namingOk
        ? '이상 없음'
        : namingEntries.map(([f, vals]) => `${f}: ${vals.slice(0, 3).join(', ')}${vals.length > 3 ? ' 외' : ''}`).join(' / '),
      thresholdText: '기준: category/sub_category/domain 영문 소문자',
      status: namingOk ? 'success' : 'warning',
    }));

    // ② 통계적 편향 및 난이도 (SOP §2)
    const telegraphPass = qaStats.telegraphRate !== null && qaStats.telegraphRate <= qaStats.telegraphGate;
    countHard(telegraphPass);
    push(renderGateCard({
      title: 'Telegraphing Rate(정답=유일 최장 보기, 기권문항 제외)',
      valueText: qaStats.telegraphRate !== null ? pctFmt(qaStats.telegraphRate) : '-',
      thresholdText: `기준: <= ${(qaStats.telegraphGate * 100).toFixed(0)}%`,
      status: qaStats.telegraphRate === null ? 'na' : telegraphPass ? 'success' : 'warning',
      thresholdBar: qaStats.telegraphRate !== null
        ? renderThresholdBar({ value: qaStats.telegraphRate * 100, max: 100, gate: qaStats.telegraphGate * 100, status: telegraphPass ? 'success' : 'warning' })
        : '',
      spark: qaStats.telegraphRate !== null ? { series: histSeries('telegraphRate', 100) } : null,
    }));

    push(renderGateCard({
      title: '정책 시뮬레이션 - Always Pick Longest(Telegraphing과 동일 산식)',
      valueText: qaStats.telegraphRate !== null ? pctFmt(qaStats.telegraphRate) : '-',
      thresholdText: `권장 <= ${(qaStats.alwaysLongestGate * 100).toFixed(0)}%(무작위선 1/7≈14.3%)`,
      status: qaStats.telegraphRate === null ? 'na' : 'info',
      thresholdBar: qaStats.telegraphRate !== null
        ? renderThresholdBar({ value: qaStats.telegraphRate * 100, max: 100, gate: qaStats.alwaysLongestGate * 100, status: 'info' })
        : '',
    }));

    push(renderGateCard({
      title: '정책 시뮬레이션 - Always Pick Shortest',
      valueText: qaStats.alwaysShortestRate !== null ? pctFmt(qaStats.alwaysShortestRate) : '-',
      thresholdText: '참고(무작위선 1/7≈14.3%)',
      status: qaStats.alwaysShortestRate === null ? 'na' : 'info',
      thresholdBar: qaStats.alwaysShortestRate !== null
        ? renderThresholdBar({ value: qaStats.alwaysShortestRate * 100, max: 100, gate: 14.3, status: 'info' })
        : '',
    }));

    const chiPass = qaStats.chiSquare !== null && qaStats.chiSquare <= qaStats.chiSquareGate;
    if (qaStats.chiSquare !== null) countHard(chiPass);
    push(renderGateCard({
      title: '카이제곱(정답 문자 균등분포)',
      valueText: qaStats.chiSquare !== null ? qaStats.chiSquare.toFixed(2) : '-',
      thresholdText: qaStats.chiSquareGate !== null ? `기준: <= ${qaStats.chiSquareGate}(df${qaStats.chiSquareDf}, α=0.05)` : '해당없음(선택지 수 범위 초과)',
      status: qaStats.chiSquare === null ? 'na' : chiPass ? 'success' : 'warning',
      thresholdBar: qaStats.chiSquare !== null
        ? renderThresholdBar({ value: qaStats.chiSquare, max: Math.max(qaStats.chiSquare, qaStats.chiSquareGate) * 1.3, gate: qaStats.chiSquareGate, status: chiPass ? 'success' : 'warning' })
        : '',
      spark: qaStats.chiSquare !== null ? { series: histSeries('chiSquare', 1) } : null,
    }));

    const calcPass = qaStats.calculationRatio !== null && qaStats.calculationRatio <= qaStats.calculationGate;
    if (qaStats.calculationRatio !== null) countHard(calcPass);
    push(renderGateCard({
      title: '계산형 문항 비율(sub_category=calculation)',
      valueText: qaStats.calculationRatio !== null ? pctFmt(qaStats.calculationRatio) : '-',
      thresholdText: `기준: <= ${(qaStats.calculationGate * 100).toFixed(0)}%(5% 내외 권장)`,
      status: qaStats.calculationRatio === null ? 'na' : calcPass ? 'success' : 'warning',
      thresholdBar: qaStats.calculationRatio !== null
        ? renderThresholdBar({ value: qaStats.calculationRatio * 100, max: 100, gate: qaStats.calculationGate * 100, status: calcPass ? 'success' : 'warning' })
        : '',
    }));

    if (structuralDuplicate) {
      if (structuralDuplicate.skipped) {
        push(renderGateCard({
          title: '구조적 템플릿 중복률(문항 뼈대 유사도)',
          valueText: structuralDuplicate.reason,
          thresholdText: `기준: <= ${(structuralDuplicate.gate * 100).toFixed(0)}%`,
          status: 'na',
        }));
      } else {
        const dupPass = structuralDuplicate.rate <= structuralDuplicate.gate;
        countHard(dupPass);
        push(renderGateCard({
          title: '구조적 템플릿 중복률(문항 뼈대 유사도 >=0.70)',
          valueText: pctFmt(structuralDuplicate.rate),
          thresholdText: `기준: <= ${(structuralDuplicate.gate * 100).toFixed(0)}%`,
          status: dupPass ? 'success' : 'warning',
          thresholdBar: renderThresholdBar({ value: structuralDuplicate.rate * 100, max: 100, gate: structuralDuplicate.gate * 100, status: dupPass ? 'success' : 'warning' }),
        }));
      }
    }

    // ③ 기권형 문항 설계 (SOP §3)
    const abstentionPass = qaStats.abstentionRate !== null && qaStats.abstentionRate >= qaStats.abstentionGateMin && qaStats.abstentionRate <= qaStats.abstentionGateMax;
    if (qaStats.abstentionRate !== null) countHard(abstentionPass);
    push(renderGateCard({
      title: '기권 QA 비율(=Always Abstain 시뮬레이션)',
      valueText: qaStats.abstentionRate !== null ? pctFmt(qaStats.abstentionRate) : '-',
      thresholdText: `허용 구간: ${(qaStats.abstentionGateMin * 100).toFixed(0)}~${(qaStats.abstentionGateMax * 100).toFixed(0)}%`,
      status: qaStats.abstentionRate === null ? 'na' : abstentionPass ? 'success' : 'warning',
      thresholdBar: qaStats.abstentionRate !== null
        ? renderThresholdBar({ value: qaStats.abstentionRate * 100, max: 100, band: [qaStats.abstentionGateMin * 100, qaStats.abstentionGateMax * 100], status: abstentionPass ? 'success' : 'warning' })
        : '',
      spark: qaStats.abstentionRate !== null ? { series: histSeries('abstentionRate', 100) } : null,
    }));

    // ④ 변별력 근사 (SOP §5, 참고용)
    if (adversarialNumericApprox) {
      push(renderGateCard({
        title: '적대적 수치 오답 근사치(선택지 전원 숫자 포함, 근사치)',
        valueText: pctFmt(adversarialNumericApprox.rate),
        thresholdText: `참고: >= ${(adversarialNumericApprox.gate * 100).toFixed(0)}%(근사치)`,
        status: 'info',
        thresholdBar: renderThresholdBar({ value: adversarialNumericApprox.rate * 100, max: 100, gate: adversarialNumericApprox.gate * 100, status: 'info' }),
      }));
    }

    const domainBlock = domainAbstention ? renderDomainAbstentionTable(domainAbstention) : '';

    const html = `<div class="stats-section">
      <h3>QA 품질 게이트 (SOP v2.0 참고 기준)</h3>
      <div class="gate-card-grid">${cards.join('')}</div>
      <div class="stats-field-block">
        <div class="stats-field-title">answer 분포 (텔레그래핑 판정 대상 ${qaStats.telegraphEligible}/${total}건)</div>
        ${renderBarList(qaStats.answerDistribution, total)}
      </div>
      ${domainBlock}
    </div>`;
    return { html, sparkData, passSummary: { pass: hardPass, total: hardTotal } };
  }

  // 서로 다른 필드(분류축)는 그룹당 1색으로 구분하고, 같은 축 내부(그 필드의 모든 막대)는
  // 항상 같은 파스텔 색을 사용한다(디자인 원칙 2.3). 값(letter 등) 단위로는 절대 순환하지 않는다.
  const TAXONOMY_COLOR_VARS = ['--taxonomy-1', '--taxonomy-2', '--taxonomy-3', '--taxonomy-4'];
  // 카테고리 분포는 필드 수가 많아(20개 이상) 전부 단일 accent만 쓰면 단조로워 필드 구분이 어렵다.
  // accent를 포함한 5색을 필드 인덱스 순서로 순환시켜 필드 간 시각적 구분을 준다(필드 내부는 항상 단일색 유지).
  const CATEGORICAL_COLOR_VARS = ['--accent', '--taxonomy-1', '--taxonomy-2', '--taxonomy-3', '--taxonomy-4'];

  function renderCategoricalSection(categorical, total) {
    const fields = Object.keys(categorical);
    if (fields.length === 0) return '';
    const blocks = fields
      .map((f, i) => {
        const colorVar = CATEGORICAL_COLOR_VARS[i % CATEGORICAL_COLOR_VARS.length];
        return `<div class="stats-field-block">
        <div class="stats-field-title"><span class="chart-legend-swatch" style="background:var(${colorVar})"></span> ${escapeHtml(f)}</div>
        ${renderBarList(categorical[f], total, `var(${colorVar})`)}
      </div>`;
      })
      .join('');
    return `<div class="stats-section"><h3>카테고리 분포</h3>${blocks}</div>`;
  }

  function renderDerivedTagsSection(derivedTags, total) {
    const fields = derivedTags ? Object.keys(derivedTags) : [];
    if (fields.length === 0) return '';
    const blocks = fields
      .map((f, i) => {
        const colorVar = TAXONOMY_COLOR_VARS[i % TAXONOMY_COLOR_VARS.length];
        return `<div class="stats-field-block">
          <div class="stats-field-title"><span class="chart-legend-swatch" style="background:var(${colorVar})"></span> ${escapeHtml(f)} (자동분류)</div>
          ${renderBarList(derivedTags[f], total, `var(${colorVar})`)}
        </div>`;
      })
      .join('');
    return `<div class="stats-section"><h3>출처 유형 자동 분류 (키워드 기반)</h3>${blocks}</div>`;
  }

  function renderTextStatsSection(textStats) {
    const fields = Object.keys(textStats);
    if (fields.length === 0) return '';
    const rows = fields
      .map((f) => {
        const s = textStats[f];
        return `<tr>
          <td>${escapeHtml(f)}</td>
          <td class="num">${s.count}</td>
          <td class="num">${s.distinctCount}</td>
          <td class="num">${s.duplicateCount}</td>
          <td class="num">${s.avgLen}</td>
          <td class="num">${s.minLen}</td>
          <td class="num">${s.maxLen}</td>
        </tr>`;
      })
      .join('');
    return `<div class="stats-section">
      <h3>텍스트 필드 길이 통계</h3>
      <table class="text-stats-table">
        <thead><tr><th>필드</th><th>건수</th><th>고유값</th><th>중복</th><th>평균길이</th><th>최소</th><th>최대</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
  }

  // --- Chart.js 기반 차트 (카테고리 비교, 스파크라인) ---
  let activeCharts = [];
  function destroyActiveCharts() {
    activeCharts.forEach((c) => { try { c.destroy(); } catch (e) { /* noop */ } });
    activeCharts = [];
  }

  function renderSparkline(id, series, colorVar) {
    const canvas = document.getElementById(id);
    if (!canvas || typeof Chart === 'undefined') return;
    const color = cssVar(colorVar);
    activeCharts.push(new Chart(canvas, {
      type: 'line',
      data: {
        labels: series.map((_, i) => i),
        datasets: [{
          data: series,
          borderColor: color,
          backgroundColor: color,
          borderWidth: 1.5,
          pointRadius: (ctx) => (ctx.dataIndex === series.length - 1 ? 3 : 0),
          pointBackgroundColor: color,
          tension: 0.3,
          fill: false,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false }, tooltip: { enabled: false } },
        scales: { x: { display: false }, y: { display: false } },
      },
    }));
  }

  // answer vs abstention_option 문자별 분포를 그룹 막대로 나란히 비교한다(디자인 원칙 2.6).
  // 서로 다른 두 분포 비교이므로 taxonomy 규칙에 따라 2색만 사용한다.
  function renderCategoryComparisonChart(answerDist, abstentionDist) {
    if (!answerDist || !abstentionDist) return '';
    return `<div class="stats-section">
      <h3>카테고리 비교: answer vs abstention_option</h3>
      <div class="chart-block">
        <div class="chart-canvas-wrap">
          <canvas id="chart-category-compare" role="img" aria-label="정답(answer)과 기권 옵션(abstention_option) 문자별 분포 비교 막대그래프"></canvas>
        </div>
        <div class="chart-legend">
          <span class="chart-legend-item"><span class="chart-legend-swatch" style="background:var(--taxonomy-1)"></span>answer</span>
          <span class="chart-legend-item"><span class="chart-legend-swatch" style="background:var(--taxonomy-2)"></span>abstention_option</span>
        </div>
      </div>
    </div>`;
  }

  function initCategoryComparisonChart(answerDist, abstentionDist) {
    const canvas = document.getElementById('chart-category-compare');
    if (!canvas || typeof Chart === 'undefined' || !answerDist || !abstentionDist) return;
    const letters = Array.from(new Set([...Object.keys(answerDist), ...Object.keys(abstentionDist)])).sort();
    const c1 = cssVar('--taxonomy-1');
    const c2 = cssVar('--taxonomy-2');
    const gridColor = cssVar('--border');
    const tickColor = cssVar('--text-muted');
    activeCharts.push(new Chart(canvas, {
      type: 'bar',
      data: {
        labels: letters,
        datasets: [
          { label: 'answer', data: letters.map((l) => answerDist[l] || 0), backgroundColor: c1 },
          { label: 'abstention_option', data: letters.map((l) => abstentionDist[l] || 0), backgroundColor: c2 },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: tickColor }, grid: { display: false } },
          y: { ticks: { color: tickColor }, grid: { color: gridColor }, beginAtZero: true },
        },
      },
    }));
  }

  // 원본 문서 -> 자동 분류 -> QA 생성 -> 품질 게이트 검증 흐름을 보여줘 각 지표가
  // 파이프라인의 어느 단계 결과물인지 맥락을 제공한다(디자인 원칙 2.7).
  function renderPipelineDiagram(stats, passSummary) {
    const derivedFieldCount = stats.derivedTags ? Object.keys(stats.derivedTags).length : 0;
    const nodes = [
      { cls: 'stage-source', title: '원본 문서/기출', desc: derivedFieldCount ? `${derivedFieldCount}개 출처 필드 감지` : '출처 필드 미감지' },
      { cls: 'stage-classify', title: '자동 분류(키워드 기반)', desc: derivedFieldCount ? `${derivedFieldCount}개 분류축(document_id/source 등)` : '해당없음' },
      { cls: 'stage-generate', title: 'QA 생성', desc: `총 ${stats.total}건` },
      { cls: 'stage-gate', title: '품질 게이트 검증', desc: passSummary ? `${passSummary.pass}/${passSummary.total} 충족` : '해당없음' },
    ];
    const html = nodes
      .map((n, i) => {
        const node = `<div class="pipeline-node ${n.cls}"><div class="pipeline-node-title">${escapeHtml(n.title)}</div><div class="pipeline-node-desc">${escapeHtml(n.desc)}</div></div>`;
        return i < nodes.length - 1 ? node + '<div class="pipeline-arrow" aria-hidden="true">→</div>' : node;
      })
      .join('');
    return `<div class="stats-section">
      <h3>데이터 파이프라인</h3>
      <div class="pipeline-diagram" role="img" aria-label="원본 문서에서 자동 분류, QA 생성, 품질 게이트 검증까지의 처리 흐름. ${nodes.map((n) => `${n.title}: ${n.desc}`).join(', ')}">${html}</div>
    </div>`;
  }

  function renderStats(stats) {
    destroyActiveCharts();
    const overview = `<div class="stats-section stats-overview">
      총 <strong>${stats.total}</strong>건 · 스키마: ${stats.schema === 'qa' ? 'QA(question/choices/answer)' : '일반'}${stats.parseErrors ? ` · 파싱오류 ${stats.parseErrors}건` : ''}
    </div>`;
    let qaSection = '';
    let sparkData = [];
    let passSummary = null;
    if (stats.qaStats) {
      const built = renderQaGateSection(stats.qaStats, stats.total, stats.structuralDuplicate, stats.domainAbstention, stats.adversarialNumericApprox, stats.history);
      qaSection = built.html;
      sparkData = built.sparkData;
      passSummary = built.passSummary;
    }
    const derivedSection = renderDerivedTagsSection(stats.derivedTags, stats.total);
    const abstentionDist = stats.categorical ? stats.categorical.abstention_option : null;
    const answerDist = stats.qaStats ? stats.qaStats.answerDistribution : null;
    const comparisonSection = renderCategoryComparisonChart(answerDist, abstentionDist);
    const categoricalSection = renderCategoricalSection(stats.categorical, stats.total);
    const textSection = renderTextStatsSection(stats.textStats);
    const pipelineSection = renderPipelineDiagram(stats, passSummary);
    el.statsView.innerHTML = overview + qaSection + comparisonSection + derivedSection + categoricalSection + textSection + pipelineSection;
    sparkData.forEach((s) => renderSparkline(s.id, s.series, s.colorVar));
    initCategoryComparisonChart(answerDist, abstentionDist);
  }

  async function loadStats() {
    if (!state.file) return;
    try {
      const stats = await fetchStats(state.file);
      renderStats(stats);
      showError(null);
    } catch (e) {
      showError(e.message);
    }
  }

  function setViewMode(mode) {
    state.viewMode = mode;
    const isStats = mode === 'stats';
    el.statsView.hidden = !isStats;
    el.recordList.hidden = isStats;
    el.paginationBar.hidden = isStats;
    el.statsBtn.textContent = isStats ? '목록으로' : '통계';
    if (isStats) loadStats();
  }

  let currentPageRecords = [];

  function bindRawJsonButtons(root) {
    root.querySelectorAll('.raw-json-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.idx, 10);
        const record = currentPageRecords.find((r) => r.__index__ === idx);
        openJsonModal(record);
      });
    });
  }

  function renderRecords(body) {
    currentPageRecords = body.records;
    if (body.records.length === 0) {
      el.recordList.innerHTML = '<div class="empty-state">표시할 레코드가 없습니다.</div>';
      return;
    }
    if (state.layout === 'table') {
      el.recordList.innerHTML = renderTable(body.records);
      el.recordList.querySelectorAll('.record-table tbody tr').forEach((tr) => {
        tr.addEventListener('click', () => {
          const idx = parseInt(tr.dataset.idx, 10);
          const record = currentPageRecords.find((r) => r.__index__ === idx);
          openJsonModal(record);
        });
      });
      return;
    }
    const schema = state.meta ? state.meta.schema : 'generic';
    const html = body.records
      .map((r) => {
        if (r.__parse_error__) return renderParseErrorCard(r);
        return schema === 'qa' ? renderQaCard(r) : renderGenericCard(r);
      })
      .join('');
    el.recordList.innerHTML = html;
    bindRawJsonButtons(el.recordList);
  }

  function updatePaginationUI(body) {
    el.totalPages.textContent = body.totalPages;
    el.pageInput.value = body.page;
    state.page = body.page;
    if (body.total === 0) {
      el.rangeStatus.textContent = '(0건)';
    } else {
      const start = (body.page - 1) * body.pageSize + 1;
      const end = Math.min(body.total, body.page * body.pageSize);
      el.rangeStatus.textContent = `(${start.toLocaleString()}–${end.toLocaleString()} / 총 ${body.total.toLocaleString()}건)`;
    }
    el.prevPage.disabled = body.page <= 1;
    el.firstPage.disabled = body.page <= 1;
    el.nextPage.disabled = body.page >= body.totalPages;
    el.lastPage.disabled = body.page >= body.totalPages;
  }

  async function refresh() {
    if (!state.file) return;
    try {
      const body = await fetchRecords();
      renderRecords(body);
      updatePaginationUI(body);
      renderChips();
      showError(null);
    } catch (e) {
      showError(e.message);
    }
  }

  async function openFile(file) {
    state.file = file;
    state.page = 1;
    state.filters = {};
    state.sort = '';
    state.order = 'asc';
    setViewMode('records');
    try {
      const meta = await fetchMeta(file);
      state.meta = meta;
      el.fileMeta.textContent = `총 ${meta.total.toLocaleString()}건 · 스키마: ${meta.schema === 'qa' ? 'QA(question/choices/answer)' : '일반'}${meta.parseErrors ? ` · 파싱오류 ${meta.parseErrors}건` : ''}`;
      buildFilterUI(meta.filterableFields);
      buildSortUI(meta.fields);
      showError(null);
      addRecent(file);
      await refresh();
    } catch (e) {
      showError(e.message);
      el.recordList.innerHTML = '';
      el.fileMeta.textContent = '';
    }
  }

  // --- Raw JSON 모달: Monaco(/vendor/vs/loader.js)가 있으면 정식 에디터, 없으면(단일 파일
  // 배포판 등) <pre> 기반 경량 구문강조로 대체한다. window.require 유무로 자동 판별한다.
  let monacoEditor = null;
  let monacoReady = null;
  let modalJsonText = '';

  function ensureMonaco() {
    if (!window.require || typeof window.require.config !== 'function') return Promise.resolve(false);
    if (monacoReady) return monacoReady;
    monacoReady = new Promise((resolve) => {
      window.require.config({ paths: { vs: '/vendor/vs' } });
      window.require(
        ['vs/editor/editor.main'],
        () => {
          monacoEditor = monaco.editor.create(document.getElementById('monaco-container'), {
            value: '',
            language: 'json',
            readOnly: true,
            automaticLayout: true,
            minimap: { enabled: false },
            theme: 'vs-dark',
          });
          resolve(true);
        },
        () => resolve(false)
      );
    });
    return monacoReady;
  }

  // escapeHtml을 먼저 적용하면 "가 &quot;로 바뀌어 아래 토큰 정규식이 전혀 매치되지 않는다.
  // 원문 JSON에서 먼저 토큰을 찾아 매치된 부분만 개별 escape하고, 나머지 구조 문자({}[],: 등)는
  // 그 자체로 안전한 ASCII라 그대로 둔다(JSON.stringify 출력에서 문자열 값 밖에는 <>& 가 나오지 않음).
  function highlightJson(json) {
    return json.replace(
      /("(\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\btrue\b|\bfalse\b|\bnull\b|-?\d+(\.\d+)?([eE][+-]?\d+)?)/g,
      (match) => {
        const safe = escapeHtml(match);
        if (/^"/.test(match)) return `<span class="json-${/:$/.test(match) ? 'key' : 'string'}">${safe}</span>`;
        if (match === 'true' || match === 'false') return `<span class="json-boolean">${safe}</span>`;
        if (match === 'null') return `<span class="json-null">${safe}</span>`;
        return `<span class="json-number">${safe}</span>`;
      }
    );
  }

  async function openJsonModal(record) {
    if (!record) return;
    const { __index__, ...clean } = record;
    el.modal.hidden = false;
    el.modalTitle.textContent = `Raw JSON — ${resolveId(record)}`;
    modalJsonText = JSON.stringify(clean, null, 2);
    const hasMonaco = await ensureMonaco();
    if (hasMonaco) {
      monacoEditor.setValue(modalJsonText);
    } else {
      document.getElementById('monaco-container').innerHTML = `<pre class="json-fallback">${highlightJson(modalJsonText)}</pre>`;
    }
  }

  function closeModal() { el.modal.hidden = true; }

  el.modalCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(modalJsonText);
      el.modalCopy.textContent = '복사됨 ✓';
    } catch (e) {
      el.modalCopy.textContent = '복사 실패';
    }
    setTimeout(() => { el.modalCopy.textContent = '복사'; }, 1200);
  });

  // --- wiring ---
  el.openBtn.addEventListener('click', () => openFile(el.fileInput.value.trim()));
  el.fileInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') openFile(el.fileInput.value.trim()); });

  let searchTimer = null;
  el.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = el.searchInput.value.trim();
      state.page = 1;
      refresh();
    }, 300);
  });

  el.pageSizeSelect.addEventListener('change', () => {
    state.pageSize = parseInt(el.pageSizeSelect.value, 10);
    state.page = 1;
    refresh();
  });

  el.firstPage.addEventListener('click', () => { state.page = 1; refresh(); });
  el.prevPage.addEventListener('click', () => { state.page = Math.max(1, state.page - 1); refresh(); });
  el.nextPage.addEventListener('click', () => { state.page = state.page + 1; refresh(); });
  el.lastPage.addEventListener('click', () => { state.page = 999999999; refresh(); });
  el.pageInput.addEventListener('change', () => {
    const v = parseInt(el.pageInput.value, 10);
    if (!isNaN(v) && v >= 1) { state.page = v; refresh(); }
  });

  el.modalClose.addEventListener('click', closeModal);
  el.modal.querySelector('.modal-backdrop').addEventListener('click', closeModal);

  el.statsBtn.addEventListener('click', () => {
    setViewMode(state.viewMode === 'stats' ? 'records' : 'stats');
  });

  // 입력 컨트롤 밖에서 ←/→ 키로 페이지를 이동한다. 모달이 열려 있으면 무시.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal(); return; }
    if (state.viewMode !== 'records' || !el.modal.hidden) return;
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'ArrowLeft' && !el.prevPage.disabled) { state.page = Math.max(1, state.page - 1); refresh(); }
    if (e.key === 'ArrowRight' && !el.nextPage.disabled) { state.page = state.page + 1; refresh(); }
  });

  // --- init ---
  applyTheme(localStorage.getItem(THEME_KEY) || '');
  renderRecent();
  const initial = new URLSearchParams(window.location.search);
  const initialFile = initial.get('file');
  if (initialFile) {
    el.fileInput.value = initialFile;
    openFile(initialFile);
  }
})();
