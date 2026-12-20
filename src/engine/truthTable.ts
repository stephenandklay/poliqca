/**
 * 真值表构建：穷举 2^k 组态，计算案例频数、原始一致性、PRI 一致性，
 * 并按频数阈值 / 原始一致性阈值 / PRI 阈值判定 outcome = 1 | 0 | '?'（逻辑余项）。
 *
 * Raw Consistency = Σ min(X_i, Y_i) / Σ X_i
 * PRI             = (Σ min(X_i, Y_i) - Σ min(X_i, Y_i, 1 - Y_i))
 *                   / (Σ X_i - Σ min(X_i, Y_i, 1 - Y_i))
 * 其中 X_i 为案例 i 在整行组态上的隶属度（各字面量隶属度取最小值）。
 */

import type { QcaCase } from './types';

export interface TruthTableOptions {
  /** 频数阈值，默认 1 */
  freqThreshold?: number;
  /** 原始一致性阈值，默认 0.80 */
  consistencyThreshold?: number;
  /** PRI 一致性阈值，默认 0.70 */
  priThreshold?: number;
}

export type TruthTableOutcome = 1 | 0 | '?';

export interface TruthTableCaseMembership {
  id: string;
  membership: number;
  outcome: number;
}

export interface TruthTableRow {
  /** 组态编号 0 .. 2^k - 1（按条件顺序的二进制值） */
  index: number;
  /** 每个条件的取值：1 = 条件存在，0 = 条件缺失（~X） */
  bits: number[];
  /** 二进制组态字符串，如 "10101" */
  config: string;
  /** 可读组态表达式，如 "DEV*~URB*LIT*IND*~STB" */
  label: string;
  /** 落入该组态的案例频数（组态隶属度 > 0.5） */
  frequency: number;
  /** 归属案例 ID 列表 */
  cases: string[];
  /** 所有对该组态隶属度 > 0 的案例明细（用于展开查看） */
  caseMemberships: TruthTableCaseMembership[];
  rawConsistency: number;
  priConsistency: number;
  outcome: TruthTableOutcome;
}

export interface TruthTableThresholds {
  frequency: number;
  rawConsistency: number;
  priConsistency: number;
}

export interface TruthTableResult {
  conditions: string[];
  rows: TruthTableRow[];
  positiveRows: TruthTableRow[];
  negativeRows: TruthTableRow[];
  remainderRows: TruthTableRow[];
  totalCases: number;
  thresholds: TruthTableThresholds;
}

const EPS = 1e-12;

/** 计算单个案例对某个组态（bits 字面量合取）的隶属度 */
export function configurationMembership(
  c: QcaCase,
  conditions: string[],
  bits: number[],
): number {
  let m = 1;
  for (let i = 0; i < conditions.length; i += 1) {
    const condition = conditions[i];
    const raw = c.memberships[condition];
    if (raw === undefined) {
      throw new Error(`configurationMembership: 案例 ${c.id} 缺少条件 ${condition}`);
    }
    const literal = bits[i] === 1 ? raw : 1 - raw;
    if (literal < m) m = literal;
    if (m === 0) break;
  }
  return m;
}

/** 由 bits 生成组态字符串与可读表达式 */
export function formatConfiguration(conditions: string[], bits: number[]): { config: string; label: string } {
  const config = bits.join('');
  const label = conditions
    .map((condition, i) => (bits[i] === 1 ? condition : `~${condition}`))
    .join('*');
  return { config, label };
}

/** 构建完整 2^k 真值表 */
export function buildTruthTable(
  cases: QcaCase[],
  conditions: string[],
  options: TruthTableOptions = {},
): TruthTableResult {
  const freqThreshold = options.freqThreshold ?? 1;
  const consistencyThreshold = options.consistencyThreshold ?? 0.8;
  const priThreshold = options.priThreshold ?? 0.7;

  if (conditions.length === 0) {
    throw new Error('buildTruthTable: 至少需要一个前因条件');
  }
  if (conditions.length > 12) {
    throw new Error('buildTruthTable: 条件数过多（最多 12 个，将产生超过 4096 行）');
  }

  const k = conditions.length;
  const totalRows = 2 ** k;
  const rows: TruthTableRow[] = [];

  for (let mask = 0; mask < totalRows; mask += 1) {
    const bits: number[] = [];
    for (let i = 0; i < k; i += 1) {
      bits.push((mask >> (k - 1 - i)) & 1);
    }
    const { config, label } = formatConfiguration(conditions, bits);

    let frequency = 0;
    const rowCases: string[] = [];
    const caseMemberships: TruthTableCaseMembership[] = [];
    let sumX = 0;
    let sumMinXY = 0;
    let sumMinXNotY = 0;

    for (const c of cases) {
      const m = configurationMembership(c, conditions, bits);
      const y = c.outcome;
      if (m > 0) {
        sumX += m;
        sumMinXY += Math.min(m, y);
        sumMinXNotY += Math.min(m, y, 1 - y);
        caseMemberships.push({ id: c.id, membership: m, outcome: y });
      }
      if (m > 0.5) {
        frequency += 1;
        rowCases.push(c.id);
      }
    }

    const rawConsistency = sumX > 0 ? sumMinXY / sumX : 0;
    const priDenominator = sumX - sumMinXNotY;
    const priConsistency = priDenominator > 0 ? (sumMinXY - sumMinXNotY) / priDenominator : 0;

    let outcome: TruthTableOutcome;
    if (frequency === 0 || frequency < freqThreshold) {
      outcome = '?';
    } else if (
      rawConsistency >= consistencyThreshold - EPS &&
      priConsistency >= priThreshold - EPS
    ) {
      outcome = 1;
    } else {
      outcome = 0;
    }

    rows.push({
      index: mask,
      bits,
      config,
      label,
      frequency,
      cases: rowCases,
      caseMemberships,
      rawConsistency,
      priConsistency,
      outcome,
    });
  }

  return {
    conditions: [...conditions],
    rows,
    positiveRows: rows.filter((r) => r.outcome === 1),
    negativeRows: rows.filter((r) => r.outcome === 0),
    remainderRows: rows.filter((r) => r.outcome === '?'),
    totalCases: cases.length,
    thresholds: {
      frequency: freqThreshold,
      rawConsistency: consistencyThreshold,
      priConsistency: priThreshold,
    },
  };
}
