/**
 * 单项必要条件检验（Necessity）与 XY 散点 / CE-FDH 上限线数据。
 *
 * Consistency(X >= Y) = Σ min(X_i, Y_i) / Σ Y_i
 * Coverage(X >= Y)    = Σ min(X_i, Y_i) / Σ X_i
 */

import type { QcaCase } from './types';

export interface NecessityOptions {
  /** 必要条件判定阈值，默认 0.90 */
  threshold?: number;
}

export interface NecessityRow {
  /** 条件表达式，如 "DEV" 或 "~DEV" */
  condition: string;
  /** 原始变量名 */
  variable: string;
  negated: boolean;
  consistency: number;
  coverage: number;
  isNecessary: boolean;
}

export interface NecessityResult {
  rows: NecessityRow[];
  threshold: number;
  sumOutcome: number;
  necessary: string[];
}

/** 计算 X_i（可指定取非集 1 - X）与 Y 的必要性一致性/覆盖度 */
export function necessityMeasures(
  cases: QcaCase[],
  variable: string,
  options: { negated?: boolean } = {},
): { consistency: number; coverage: number } {
  const negated = options.negated ?? false;
  let sumMin = 0;
  let sumX = 0;
  let sumY = 0;
  for (const c of cases) {
    const rawX = c.memberships[variable];
    if (rawX === undefined) {
      throw new Error(`necessityMeasures: 案例 ${c.id} 缺少条件 ${variable}`);
    }
    const x = negated ? 1 - rawX : rawX;
    const y = c.outcome;
    sumMin += Math.min(x, y);
    sumX += x;
    sumY += y;
  }
  return {
    consistency: sumY > 0 ? sumMin / sumY : 0,
    coverage: sumX > 0 ? sumMin / sumX : 0,
  };
}

/** 对所有条件及其非集（~X）执行必要条件检验，并高亮 consistency >= threshold */
export function analyzeNecessity(
  cases: QcaCase[],
  conditions: string[],
  options: NecessityOptions = {},
): NecessityResult {
  const threshold = options.threshold ?? 0.9;
  const rows: NecessityRow[] = [];
  let sumOutcome = 0;
  for (const c of cases) sumOutcome += c.outcome;

  for (const variable of conditions) {
    for (const negated of [false, true]) {
      const { consistency, coverage } = necessityMeasures(cases, variable, { negated });
      rows.push({
        condition: negated ? `~${variable}` : variable,
        variable,
        negated,
        consistency,
        coverage,
        isNecessary: consistency >= threshold - 1e-12,
      });
    }
  }
  return {
    rows,
    threshold,
    sumOutcome,
    necessary: rows.filter((r) => r.isNecessary).map((r) => r.condition),
  };
}

export interface XyPoint {
  id: string;
  label: string;
  x: number;
  y: number;
}

export interface CefdhPoint {
  x: number;
  y: number;
}

export interface XyPlotData {
  variable: string;
  negated: boolean;
  points: XyPoint[];
  /**
   * CE-FDH（Ceiling envelopment free disposal hull）阶梯上限线断点：
   * 按 x 升序去重，y 为截至该 x 的累计最大值；绘图时按 step-after 连接即可。
   */
  cefdhLine: CefdhPoint[];
}

/**
 * 生成 XY 散点图数据与 CE-FDH 上限阶梯线。
 * CE-FDH 定义：f(x) = max{ y_j : x_j <= x }，故为单调非降阶梯函数。
 */
export function buildXyPlotData(
  cases: QcaCase[],
  variable: string,
  options: { negated?: boolean } = {},
): XyPlotData {
  const negated = options.negated ?? false;
  const points: XyPoint[] = cases.map((c) => {
    const rawX = c.memberships[variable];
    if (rawX === undefined) {
      throw new Error(`buildXyPlotData: 案例 ${c.id} 缺少条件 ${variable}`);
    }
    return {
      id: c.id,
      label: c.label ?? c.id,
      x: negated ? 1 - rawX : rawX,
      y: c.outcome,
    };
  });

  const sorted = [...points].sort((a, b) => (a.x === b.x ? b.y - a.y : a.x - b.x));
  const cefdhLine: CefdhPoint[] = [];
  let runningMax = 0;
  let i = 0;
  while (i < sorted.length) {
    const x = sorted[i].x;
    while (i < sorted.length && sorted[i].x === x) {
      runningMax = Math.max(runningMax, sorted[i].y);
      i += 1;
    }
    cefdhLine.push({ x, y: runningMax });
  }

  return { variable, negated, points, cefdhLine };
}
