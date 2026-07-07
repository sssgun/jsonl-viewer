// QA(question/choices/answer) 스키마 전용 품질 게이트 통계.
// SOP v2.0 게이트 정의를 참고 기준으로 계산한다.
// - Telegraphing<=25%(기권 문항은 분자·분모에서 배제, SOP §2), 카이제곱<=df별 임계치(SOP §2),
//   기권QA 20~30%(SOP §3), 계산형 문항<=15%(SOP §2), 정책 시뮬레이션(Always Longest/Shortest, SOP §2)
'use strict';

const { isPlainObject, getPath, normalizeChoices } = require('./schema');
const { round } = require('./field-stats');

const QA_LETTERS = 'ABCDEFG';
// 카이제곱 임계값(alpha=0.05), df=1..9. df = 선택지 수(k) - 1.
const CHI_SQUARE_CRITICAL_005 = { 1: 3.841, 2: 5.991, 3: 7.815, 4: 9.488, 5: 11.070, 6: 12.592, 7: 14.067, 8: 15.507, 9: 16.919 };

const NAMING_PATTERN = /^[a-z0-9_]+$/;
const CALCULATION_SUBCATEGORY_PATTERN = /^(calculation|computation)$/i;

function computeQaStats(records) {
  const answerCounts = {};
  let telegraphCount = 0;
  let telegraphEligible = 0;
  let alwaysShortestCount = 0;
  let abstentionCount = 0;
  let abstentionEligible = 0;
  let calculationCount = 0;
  const numChoicesCounts = {};
  const invalidAnswerSamples = [];
  let invalidAnswerCount = 0;
  const namingViolations = {}; // field -> Set(위반 값)

  const markNamingViolation = (field, value) => {
    if (typeof value !== 'string' || NAMING_PATTERN.test(value)) return;
    (namingViolations[field] = namingViolations[field] || new Set()).add(value);
  };

  for (const r of records) {
    if (!isPlainObject(r)) continue;
    const answer = r.answer;
    if (answer !== undefined && answer !== null) {
      const key = String(answer);
      answerCounts[key] = (answerCounts[key] || 0) + 1;
      if (!/^[A-Z]$/.test(key)) {
        invalidAnswerCount++;
        if (invalidAnswerSamples.length < 5) invalidAnswerSamples.push(key);
      }
    }
    // SOP §2: Telegraphing/정책 시뮬레이션은 기권형 문항을 분자·분모에서 동시 배제한 일반(Answerable) 문항만 대상으로 한다.
    const isAbstentionAnswer =
      r.abstention_option !== undefined && r.abstention_option !== null && String(answer) === String(r.abstention_option);
    const choices = normalizeChoices(r.choices);
    if (choices) {
      const n = Object.keys(choices).length;
      numChoicesCounts[n] = (numChoicesCounts[n] || 0) + 1;
      if (answer !== undefined && choices[answer] !== undefined && !isAbstentionAnswer) {
        telegraphEligible++;
        const lens = Object.entries(choices).map(([k, v]) => [k, String(v == null ? '' : v).length]);
        const maxLen = Math.max(...lens.map(([, l]) => l));
        const minLen = Math.min(...lens.map(([, l]) => l));
        const longest = lens.filter(([, l]) => l === maxLen);
        const shortest = lens.filter(([, l]) => l === minLen);
        if (longest.length === 1 && longest[0][0] === String(answer)) telegraphCount++;
        if (shortest.length === 1 && shortest[0][0] === String(answer)) alwaysShortestCount++;
      }
    }
    if (r.abstention_option !== undefined && r.abstention_option !== null) {
      abstentionEligible++;
      if (isAbstentionAnswer) abstentionCount++;
    }
    if (CALCULATION_SUBCATEGORY_PATTERN.test(String(r.sub_category || ''))) calculationCount++;

    markNamingViolation('category', r.category);
    markNamingViolation('sub_category', r.sub_category);
    markNamingViolation('domain', getPath(r, 'domain'));
    markNamingViolation('metadata.domain', getPath(r, 'metadata.domain'));
  }

  const total = records.length;
  const answerKeys = Object.keys(answerCounts);
  const allLettersValid = answerKeys.length > 0 && answerKeys.every((k) => QA_LETTERS.includes(k));
  // 문항의 선택지 개수(최빈값)에 맞춰 카테고리 수(k)를 정하고, 실제 관측된 정답 문자 수와 다르면
  // (예: 기권 옵션 포함 등) 관측된 고유 문자 수를 우선한다. A~G 범위를 벗어나면 카이제곱 생략.
  const modalNumChoices = Object.entries(numChoicesCounts).sort((a, b) => b[1] - a[1])[0];
  const k = Math.max(answerKeys.length, modalNumChoices ? parseInt(modalNumChoices[0], 10) : 0);
  let chiSquare = null;
  let chiSquareDf = null;
  let chiSquareGate = null;
  if (allLettersValid && total > 0 && k >= 2 && k <= QA_LETTERS.length) {
    const expected = total / k;
    const letterCounts = QA_LETTERS.slice(0, k).split('').map((l) => answerCounts[l] || 0);
    chiSquare = round(letterCounts.reduce((sum, c) => sum + ((c - expected) ** 2) / expected, 0), 2);
    chiSquareDf = k - 1;
    chiSquareGate = CHI_SQUARE_CRITICAL_005[chiSquareDf] || null;
  }

  return {
    answerDistribution: answerCounts,
    numChoicesDistribution: numChoicesCounts,
    chiSquare,
    chiSquareDf,
    chiSquareGate,
    telegraphCount,
    telegraphEligible,
    telegraphRate: telegraphEligible ? round(telegraphCount / telegraphEligible, 4) : null,
    telegraphGate: 0.25,
    alwaysLongestGate: 0.15, // SOP §2: 정책 시뮬레이션 권장 기준(무작위선 1/7 ≈ 14.3%)
    alwaysShortestCount,
    alwaysShortestRate: telegraphEligible ? round(alwaysShortestCount / telegraphEligible, 4) : null,
    abstentionCount,
    abstentionEligible,
    abstentionRate: abstentionEligible ? round(abstentionCount / abstentionEligible, 4) : null,
    abstentionGateMin: 0.2,
    abstentionGateMax: 0.3,
    calculationCount,
    calculationRatio: total ? round(calculationCount / total, 4) : null,
    calculationGate: 0.15,
    invalidAnswerCount,
    invalidAnswerSamples,
    namingViolations: Object.fromEntries(Object.entries(namingViolations).map(([f, set]) => [f, Array.from(set)])),
  };
}

// LLM 생성 파이프라인의 템플릿 슬롯필링(수치만 바꿔 대량 생성) 결함 감지(SOP §2).
// 질문에서 숫자/변수대입을 마스킹한 스켈레톤의 단어 바이그램 Jaccard 유사도가 0.70 이상이고
// 스켈레톤 길이가 30자 이상인 문항 쌍을 구조적 중복으로 판정한다.
const STRUCTURAL_DUP_MAX_RECORDS = 3000;
const STRUCTURAL_DUP_JACCARD_GATE = 0.7; // 문항 쌍을 중복으로 판정하는 유사도 임계치
const STRUCTURAL_DUP_RATE_GATE = 0.2; // 전체 문항 대비 중복 판정 문항 비율의 품질 게이트
const STRUCTURAL_DUP_MIN_SKELETON_LEN = 30;

function buildQuestionSkeleton(question) {
  return question
    .replace(/[A-Za-z가-힣]{0,4}\s*=\s*-?\d+(\.\d+)?/g, ' # ')
    .replace(/-?\d+(\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
}

function wordBigramSet(skeleton) {
  const words = skeleton.split(' ').filter(Boolean);
  const bigrams = new Set();
  for (let i = 0; i < words.length - 1; i++) bigrams.add(words[i] + ' ' + words[i + 1]);
  return bigrams;
}

function computeStructuralDuplicateRate(records) {
  const questions = records.filter((r) => isPlainObject(r) && typeof r.question === 'string').map((r) => r.question);
  if (questions.length === 0) return null;
  if (questions.length > STRUCTURAL_DUP_MAX_RECORDS) {
    return { skipped: true, total: questions.length, reason: `대용량(${STRUCTURAL_DUP_MAX_RECORDS}건 초과) 생략`, gate: STRUCTURAL_DUP_RATE_GATE };
  }
  const skeletons = questions.map(buildQuestionSkeleton);
  const bigramSets = skeletons.map(wordBigramSet);
  const eligible = skeletons.map((s) => s.length >= STRUCTURAL_DUP_MIN_SKELETON_LEN);
  const flagged = new Array(questions.length).fill(false);

  for (let i = 0; i < questions.length; i++) {
    if (!eligible[i] || bigramSets[i].size === 0) continue;
    for (let j = i + 1; j < questions.length; j++) {
      if (!eligible[j] || bigramSets[j].size === 0) continue;
      const a = bigramSets[i];
      const b = bigramSets[j];
      const minSize = Math.min(a.size, b.size);
      const maxSize = Math.max(a.size, b.size);
      if (minSize / maxSize < STRUCTURAL_DUP_JACCARD_GATE) continue; // jaccard 상한이 이미 게이트 미만이므로 스킵 가능
      let inter = 0;
      for (const g of a) if (b.has(g)) inter++;
      const union = a.size + b.size - inter;
      if (union && inter / union >= STRUCTURAL_DUP_JACCARD_GATE) {
        flagged[i] = true;
        flagged[j] = true;
      }
    }
  }

  const duplicateCount = flagged.filter(Boolean).length;
  return {
    skipped: false,
    total: questions.length,
    duplicateCount,
    rate: round(duplicateCount / questions.length, 4),
    gate: STRUCTURAL_DUP_RATE_GATE,
  };
}

// SOP §3: 기권형 문항은 도메인별로 동등한 비중(예: 도메인별 20%)을 목표로 한다.
// domain/metadata.domain 필드가 있고 도메인이 2개 이상일 때만 편차 비교가 의미 있다.
function computeDomainAbstentionBreakdown(records) {
  const byDomain = {};
  for (const r of records) {
    if (!isPlainObject(r)) continue;
    const domain = getPath(r, 'domain') ?? getPath(r, 'metadata.domain');
    if (typeof domain !== 'string') continue;
    if (r.abstention_option === undefined || r.abstention_option === null) continue;
    const bucket = byDomain[domain] || (byDomain[domain] = { total: 0, abstentionCount: 0 });
    bucket.total++;
    if (String(r.answer) === String(r.abstention_option)) bucket.abstentionCount++;
  }
  const domains = Object.keys(byDomain);
  if (domains.length < 2) return null;
  const out = {};
  for (const domain of domains) {
    const b = byDomain[domain];
    out[domain] = { total: b.total, abstentionCount: b.abstentionCount, rate: b.total ? round(b.abstentionCount / b.total, 4) : null };
  }
  return out;
}

// SOP §5: 적대적 수치 오답(전체 문항의 80% 이상은 선택지가 수치 파라미터의 미세 변형 조합)의
// 근사치. 정답 판단이 필요한 정밀한 "미세 변형" 여부까지는 확인할 수 없으므로 각 문항의
// 비-기권 선택지 전원이 숫자를 포함하는지만 확인하는 참고용(근사) 지표다.
function computeAdversarialNumericApprox(records) {
  let eligible = 0;
  let allNumeric = 0;
  for (const r of records) {
    if (!isPlainObject(r)) continue;
    const choices = normalizeChoices(r.choices);
    if (!choices) continue;
    const abstentionKey = r.abstention_option;
    const nonAbstentionChoices = Object.entries(choices).filter(([k]) => String(k) !== String(abstentionKey));
    if (nonAbstentionChoices.length === 0) continue;
    eligible++;
    const allHaveDigit = nonAbstentionChoices.every(([, v]) => /\d/.test(String(v == null ? '' : v)));
    if (allHaveDigit) allNumeric++;
  }
  return eligible ? { eligible, count: allNumeric, rate: round(allNumeric / eligible, 4), gate: 0.8 } : null;
}

module.exports = {
  computeQaStats,
  computeStructuralDuplicateRate,
  computeDomainAbstentionBreakdown,
  computeAdversarialNumericApprox,
  buildQuestionSkeleton,
};
