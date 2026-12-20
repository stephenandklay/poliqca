/**
 * 布尔最小化：Quine-McCluskey 质蕴涵项生成 + Petrick 最小覆盖，
 * 同时求解复杂解（Complex）、简约解（Parsimonious）与中间解（Intermediate），
 * 并按 Ragin / Fiss 规范标注核心/边缘条件与覆盖度指标。
 */

import type { Direction, QcaCase } from './types';
import type { TruthTableResult, TruthTableRow } from './truthTable';

export type LiteralRole =
  | 'core_present'
  | 'core_absent'
  | 'peripheral_present'
  | 'peripheral_absent'
  | 'dont_care';

export const ROLE_SYMBOLS: Record<LiteralRole, string> = {
  core_present: '●',
  core_absent: '⊗',
  peripheral_present: '•',
  peripheral_absent: '⊘',
  dont_care: '',
};

export interface PathLiteral {
  condition: string;
  /** true = 条件存在；false = 条件缺失（~X）；null = 无关项 */
  present: boolean | null;
  role: LiteralRole;
  symbol: string;
}

export interface SolutionPath {
  /** 可读表达式，如 "DEV*STB*~LIT" */
  term: string;
  /** 紧凑蕴涵项，如 "1-10"（与 conditions 顺序对齐，'-' 为无关项） */
  implicant: string;
  /** 每个条件（按 conditions 顺序）的角色与符号，供 Ragin 符号表渲染 */
  literals: PathLiteral[];
  rawCoverage: number;
  uniqueCoverage: number;
  consistency: number;
  priConsistency: number;
  /** 组态隶属度 > 0.5 的案例 ID */
  coveredCases: string[];
}

export type SolutionType = 'complex' | 'intermediate' | 'parsimonious';

export interface Solution {
  type: SolutionType;
  paths: SolutionPath[];
  solutionCoverage: number;
  solutionConsistency: number;
  solutionPRI: number;
}

export interface QmResult {
  primeImplicants: string[];
  selectedImplicants: string[];
  allMinimumCovers: string[][];
  literalCount: number;
}

export interface MinimizeOptions {
  /** 方向性假设：present / absent / none；未指定视为 none */
  expectations?: Record<string, Direction>;
}

export interface MinimizationResult {
  conditions: string[];
  complex: Solution;
  parsimonious: Solution;
  intermediate: Solution;
  /** 被中间解采纳的简易反事实（逻辑余项）编号列表 */
  easyCounterfactuals: string[];
}

/* ------------------------------------------------------------------ */
/* Quine-McCluskey                                                     */
/* ------------------------------------------------------------------ */

function combineImplicants(a: string, b: string): string | null {
  let diff = -1;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      if (a[i] === '-' || b[i] === '-' || diff !== -1) return null;
      diff = i;
    }
  }
  if (diff === -1) return null;
  return `${a.slice(0, diff)}-${a.slice(diff + 1)}`;
}

/** 质蕴涵项 p 是否覆盖最小项 m */
export function implicantCovers(implicant: string, minterm: string): boolean {
  if (implicant.length !== minterm.length) return false;
  for (let i = 0; i < implicant.length; i += 1) {
    if (implicant[i] !== '-' && implicant[i] !== minterm[i]) return false;
  }
  return true;
}

function minimalizeCovers(covers: number[][]): number[][] {
  const unique = new Map<string, number[]>();
  for (const cover of covers) {
    const key = cover.join(',');
    if (!unique.has(key)) unique.set(key, cover);
  }
  const list = [...unique.values()].sort((a, b) => a.length - b.length);
  const kept: number[][] = [];
  for (const cover of list) {
    const coverSet = new Set(cover);
    const isSuperset = kept.some((k) => k.every((x) => coverSet.has(x)));
    if (!isSuperset) kept.push(cover);
  }
  return kept;
}

/**
 * Quine-McCluskey 布尔最小化 + Petrick 最小覆盖。
 * @param k 条件数量
 * @param onSet 输出为 1 的最小项（如 ["101", "110"]）
 * @param dontCares 逻辑余项 / 无关项最小项
 */
export function quineMcCluskey(k: number, onSet: string[], dontCares: string[] = []): QmResult {
  const on = [...new Set(onSet)];
  if (on.length === 0) {
    return { primeImplicants: [], selectedImplicants: [], allMinimumCovers: [[]], literalCount: 0 };
  }
  for (const m of [...on, ...dontCares]) {
    if (m.length !== k || /[^01]/.test(m)) {
      throw new Error(`quineMcCluskey: 非法最小项 "${m}"（需为长度 ${k} 的 0/1 串）`);
    }
  }

  const start = new Set<string>([...on, ...dontCares]);
  const primeSet = new Set<string>();
  let current = start;

  while (current.size > 0) {
    const arr = [...current];
    const next = new Set<string>();
    const used = new Set<string>();
    for (let i = 0; i < arr.length; i += 1) {
      for (let j = i + 1; j < arr.length; j += 1) {
        const combined = combineImplicants(arr[i], arr[j]);
        if (combined !== null) {
          next.add(combined);
          used.add(arr[i]);
          used.add(arr[j]);
        }
      }
    }
    for (const term of arr) {
      if (!used.has(term)) primeSet.add(term);
    }
    current = next;
  }

  // 只保留至少覆盖一个 on-set 最小项的质蕴涵项
  const primeImplicants = [...primeSet]
    .filter((p) => on.some((m) => implicantCovers(p, m)))
    .sort((a, b) => {
      const la = a.split('').filter((ch) => ch !== '-').length;
      const lb = b.split('').filter((ch) => ch !== '-').length;
      return la - lb || a.localeCompare(b);
    });

  // Petrick 最小覆盖：对每个 on-set 最小项构造"可覆盖它的质蕴涵项"乘积和
  const coveringPrimes = on.map((m) =>
    primeImplicants.map((p, idx) => (implicantCovers(p, m) ? idx : -1)).filter((idx) => idx >= 0),
  );

  let covers: number[][] = [[]];
  for (const options of coveringPrimes) {
    const nextCovers: number[][] = [];
    for (const cover of covers) {
      for (const idx of options) {
        if (cover.includes(idx)) {
          nextCovers.push(cover);
        } else {
          nextCovers.push([...cover, idx].sort((a, b) => a - b));
        }
      }
    }
    covers = minimalizeCovers(nextCovers);
  }

  const literalCountOf = (cover: number[]): number =>
    cover.reduce((sum, idx) => sum + primeImplicants[idx].split('').filter((ch) => ch !== '-').length, 0);

  let bestCost = Number.POSITIVE_INFINITY;
  for (const cover of covers) {
    bestCost = Math.min(bestCost, literalCountOf(cover));
  }
  const minimumCovers = covers
    .filter((cover) => literalCountOf(cover) === bestCost)
    .map((cover) =>
      cover
        .map((idx) => primeImplicants[idx])
        .sort((a, b) => a.localeCompare(b)),
    )
    .sort((a, b) => a.join('|').localeCompare(b.join('|')));

  return {
    primeImplicants,
    selectedImplicants: minimumCovers[0] ?? [],
    allMinimumCovers: minimumCovers,
    literalCount: bestCost,
  };
}

/* ------------------------------------------------------------------ */
/* 组态评估                                                            */
/* ------------------------------------------------------------------ */

/** 案例对某个蕴涵项（组态路径）的隶属度 */
export function pathMembership(implicant: string, c: QcaCase, conditions: string[]): number {
  let m = 1;
  for (let i = 0; i < conditions.length; i += 1) {
    const ch = implicant[i];
    if (ch === '-') continue;
    const raw = c.memberships[conditions[i]];
    if (raw === undefined) {
      throw new Error(`pathMembership: 案例 ${c.id} 缺少条件 ${conditions[i]}`);
    }
    const literal = ch === '1' ? raw : 1 - raw;
    if (literal < m) m = literal;
    if (m === 0) break;
  }
  return m;
}

export function implicantToTerm(implicant: string, conditions: string[]): string {
  const parts: string[] = [];
  for (let i = 0; i < conditions.length; i += 1) {
    if (implicant[i] === '1') parts.push(conditions[i]);
    else if (implicant[i] === '0') parts.push(`~${conditions[i]}`);
  }
  return parts.join('*');
}

function evaluatePath(
  implicant: string,
  cases: QcaCase[],
  conditions: string[],
  coreLiterals: Set<string>,
  sumY: number,
): SolutionPath {
  const memberships = cases.map((c) => pathMembership(implicant, c, conditions));
  let sumP = 0;
  let sumMinPY = 0;
  let sumMinPYNotY = 0;
  const coveredCases: string[] = [];
  for (let i = 0; i < cases.length; i += 1) {
    const p = memberships[i];
    const y = cases[i].outcome;
    sumP += p;
    sumMinPY += Math.min(p, y);
    sumMinPYNotY += Math.min(p, y, 1 - y);
    if (p > 0.5) coveredCases.push(cases[i].id);
  }
  const priDen = sumP - sumMinPYNotY;
  const literals: PathLiteral[] = conditions.map((condition, i) => {
    const ch = implicant[i];
    if (ch === '-') {
      return { condition, present: null, role: 'dont_care', symbol: '' };
    }
    const present = ch === '1';
    const isCore = coreLiterals.has(`${condition}:${ch}`);
    let role: LiteralRole;
    if (isCore) role = present ? 'core_present' : 'core_absent';
    else role = present ? 'peripheral_present' : 'peripheral_absent';
    return { condition, present, role, symbol: ROLE_SYMBOLS[role] };
  });

  return {
    term: implicantToTerm(implicant, conditions),
    implicant,
    literals,
    rawCoverage: sumY > 0 ? sumMinPY / sumY : 0,
    uniqueCoverage: 0, // 由 evaluateSolution 汇总全部路径后统一计算
    consistency: sumP > 0 ? sumMinPY / sumP : 0,
    priConsistency: priDen > 0 ? (sumMinPY - sumMinPYNotY) / priDen : 0,
    coveredCases,
  };
}

function evaluateSolution(
  type: SolutionType,
  implicants: string[],
  cases: QcaCase[],
  conditions: string[],
  coreLiterals: Set<string>,
): Solution {
  let sumY = 0;
  for (const c of cases) sumY += c.outcome;

  const paths = implicants.map((imp) => evaluatePath(imp, cases, conditions, coreLiterals, sumY));

  // 每条路径的案例隶属度向量，用于唯一覆盖度与总体解指标
  const membershipMatrix = implicants.map((imp) =>
    cases.map((c) => pathMembership(imp, c, conditions)),
  );

  let solutionCoverage = 0;
  let solutionConsistency = 0;
  let solutionPRI = 0;
  if (implicants.length > 0) {
    let sumS = 0;
    let sumMinSY = 0;
    let sumMinSYNotY = 0;
    for (let i = 0; i < cases.length; i += 1) {
      let s = 0;
      for (const row of membershipMatrix) s = Math.max(s, row[i]);
      const y = cases[i].outcome;
      sumS += s;
      sumMinSY += Math.min(s, y);
      sumMinSYNotY += Math.min(s, y, 1 - y);
    }
    solutionCoverage = sumY > 0 ? sumMinSY / sumY : 0;
    solutionConsistency = sumS > 0 ? sumMinSY / sumS : 0;
    const priDen = sumS - sumMinSYNotY;
    solutionPRI = priDen > 0 ? (sumMinSY - sumMinSYNotY) / priDen : 0;
  }

  // 唯一覆盖度：UniqueCov(p_j) = SolCov(P) - SolCov(P \ {p_j})
  // 其中 SolCov(P \ {p_j}) 为剔除 p_j 后其余路径并集（逐案例取 max）对 Y 的覆盖度。
  if (sumY > 0 && paths.length > 0) {
    paths.forEach((path, j) => {
      if (paths.length === 1) {
        path.uniqueCoverage = path.rawCoverage;
        return;
      }
      let covWithoutJNumerator = 0;
      for (let i = 0; i < cases.length; i += 1) {
        const y = cases[i].outcome;
        let otherMax = 0;
        for (let k = 0; k < membershipMatrix.length; k += 1) {
          if (k !== j) otherMax = Math.max(otherMax, membershipMatrix[k][i]);
        }
        covWithoutJNumerator += Math.min(otherMax, y);
      }
      const covWithoutJ = covWithoutJNumerator / sumY;
      path.uniqueCoverage = Math.max(0, solutionCoverage - covWithoutJ);
    });
  }

  // 较有解释力的路径排在前面
  paths.sort((a, b) => b.rawCoverage - a.rawCoverage || a.term.localeCompare(b.term));

  return {
    type,
    paths,
    solutionCoverage,
    solutionConsistency,
    solutionPRI,
  };
}

/* ------------------------------------------------------------------ */
/* 中间解：简易反事实筛选                                              */
/* ------------------------------------------------------------------ */

/**
 * 简易反事实（Easy Counterfactual）判定：
 * 逻辑余项 r 若与某个已观测正向组态 p 仅在条件 i 上不同，且 r 在该条件上的取值
 * 符合方向性假设（预期存在则 r_i=1，预期缺失则 r_i=0），则 r 为简易反事实。
 */
export function findEasyCounterfactuals(
  rows: TruthTableRow[],
  conditions: string[],
  expectations: Record<string, Direction> = {},
): TruthTableRow[] {
  const positiveBits = rows.filter((r) => r.outcome === 1).map((r) => r.bits);
  if (positiveBits.length === 0) return [];

  return rows.filter((r) => {
    if (r.outcome !== '?') return false;
    for (let i = 0; i < conditions.length; i += 1) {
      const expectation = expectations[conditions[i]] ?? 'none';
      if (expectation === 'none') continue;
      const matchesExpectation =
        (expectation === 'present' && r.bits[i] === 1) ||
        (expectation === 'absent' && r.bits[i] === 0);
      if (!matchesExpectation) continue;
      const adjacentPositive = positiveBits.some((p) =>
        p.every((bit, j) => (j === i ? bit !== r.bits[i] : bit === r.bits[i])),
      );
      if (adjacentPositive) return true;
    }
    return false;
  });
}

/* ------------------------------------------------------------------ */
/* 主入口                                                              */
/* ------------------------------------------------------------------ */

/**
 * 对真值表同时求解复杂解、简约解与中间解。
 *
 * - 复杂解：on-set = outcome 1 的观测行，不使用任何逻辑余项；
 * - 简约解：on-set = outcome 1，所有 outcome '?' 行作为 don't-care；
 * - 中间解：on-set = outcome 1，仅简易反事实（符合方向性假设的相邻余项）作为 don't-care。
 */
export function minimizeTruthTable(
  truthTable: TruthTableResult,
  cases: QcaCase[],
  options: MinimizeOptions = {},
): MinimizationResult {
  const conditions = truthTable.conditions;
  const k = conditions.length;
  const expectations = options.expectations ?? {};
  const ttRows = truthTable.rows;

  const onSet = ttRows.filter((r) => r.outcome === 1).map((r) => r.config);
  const remainderBits = ttRows.filter((r) => r.outcome === '?').map((r) => r.config);

  // 1. 复杂解
  const complexQm = quineMcCluskey(k, onSet, []);
  // 2. 简约解
  const parsimoniousQm = quineMcCluskey(k, onSet, remainderBits);
  // 3. 中间解
  const easyRows = findEasyCounterfactuals(ttRows, conditions, expectations);
  const easyConfigs = easyRows.map((r) => r.config);
  const intermediateQm = quineMcCluskey(k, onSet, easyConfigs);

  // 核心条件参照：简约解中出现过的带符号字面量（条件:取值）
  const coreLiterals = new Set<string>();
  for (const imp of parsimoniousQm.selectedImplicants) {
    for (let i = 0; i < k; i += 1) {
      if (imp[i] !== '-') coreLiterals.add(`${conditions[i]}:${imp[i]}`);
    }
  }

  return {
    conditions,
    complex: evaluateSolution('complex', complexQm.selectedImplicants, cases, conditions, coreLiterals),
    parsimonious: evaluateSolution(
      'parsimonious',
      parsimoniousQm.selectedImplicants,
      cases,
      conditions,
      coreLiterals,
    ),
    intermediate: evaluateSolution(
      'intermediate',
      intermediateQm.selectedImplicants,
      cases,
      conditions,
      coreLiterals,
    ),
    easyCounterfactuals: easyConfigs,
  };
}
