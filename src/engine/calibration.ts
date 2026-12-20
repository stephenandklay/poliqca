/**
 * 变量校准：fsQCA 直接法（Log-odds 分段插值）与 csQCA 清晰集二分法。
 *
 * 数学公式（PROJECT_PLAN.md 4.3 节）：
 *   d = x - Tc
 *   d > 0: s = ln(0.95 / 0.05) / (T1 - Tc)
 *   d < 0: s = ln(0.05 / 0.95) / (T0 - Tc)
 *   mu(x) = exp(d*s) / (1 + exp(d*s)) = logistic(d*s)
 *   mu(x) === 0.5 时按配置微调为 0.501
 */

import type {
  AnchorPreset,
  CalibrationAnchors,
  CrispCalibrationOptions,
  DirectCalibrationOptions,
} from './types';

const LOG_ODDS = Math.log(0.95 / 0.05); // ≈ 2.944438979
const PRESET_PERCENTILES: Record<AnchorPreset, { high: number; mid: number; low: number }> = {
  '95/50/5': { high: 0.95, mid: 0.5, low: 0.05 },
  '75/50/25': { high: 0.75, mid: 0.5, low: 0.25 },
  '90/50/10': { high: 0.9, mid: 0.5, low: 0.1 },
};

/** 线性插值分位数（等价于 R quantile type = 7 / Excel PERCENTILE.INC） */
export function quantile(values: number[], p: number): number {
  if (values.length === 0) {
    throw new Error('quantile: 输入数组不能为空');
  }
  if (p < 0 || p > 1) {
    throw new Error(`quantile: p 必须在 [0, 1] 内，收到 ${p}`);
  }
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const frac = idx - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

/**
 * 按分位数预设计算三锚点。
 * 默认 T0 = 低分位（5%）、Tc = 中位数（50%）、T1 = 高分位（95%）。
 * reverse = true 时高低锚点互换（高分位 → 完全不隶属）。
 */
export function computeAnchors(
  values: number[],
  preset: AnchorPreset = '95/50/5',
  reverse = false,
): CalibrationAnchors {
  const p = PRESET_PERCENTILES[preset];
  const lowValue = quantile(values, p.low);
  const midValue = quantile(values, p.mid);
  const highValue = quantile(values, p.high);
  return reverse
    ? { t0: highValue, tc: midValue, t1: lowValue }
    : { t0: lowValue, tc: midValue, t1: highValue };
}

/** 数值稳定的 logistic 函数 */
function logistic(z: number): number {
  if (z >= 0) {
    const e = Math.exp(-z);
    return 1 / (1 + e);
  }
  const e = Math.exp(z);
  return e / (1 + e);
}

/**
 * 直接法校准单个观测值。
 * 返回 [0, 1] 区间隶属度；恰好 0.5 且 adjustHalf 开启时返回 0.501。
 */
export function calibrateDirectValue(
  x: number,
  anchors: CalibrationAnchors,
  adjustHalf = true,
): number {
  const { t0, tc, t1 } = anchors;
  if (![x, t0, tc, t1].every(Number.isFinite)) {
    throw new Error('calibrateDirectValue: 观测值与锚点必须为有限数值');
  }
  if (t0 === tc || t1 === tc) {
    throw new Error('calibrateDirectValue: 锚点 T0、T1 不能等于交叉点 Tc');
  }

  const d = x - tc;
  let mu: number;
  if (d === 0) {
    mu = 0.5;
  } else {
    const s = d > 0 ? LOG_ODDS / (t1 - tc) : -LOG_ODDS / (t0 - tc);
    mu = logistic(d * s);
  }
  // 数值上下界保护
  mu = Math.min(1, Math.max(0, mu));
  if (adjustHalf && mu === 0.5) return 0.501;
  return mu;
}

/** 直接法校准整列观测值，返回隶属度数组与实际使用的锚点 */
export function calibrateDirect(
  values: number[],
  options: DirectCalibrationOptions = {},
): { memberships: number[]; anchors: CalibrationAnchors } {
  const adjustHalf = options.adjustHalf ?? true;
  const anchors =
    options.anchors ?? computeAnchors(values, options.preset ?? '95/50/5', options.reverse ?? false);
  return {
    anchors,
    memberships: values.map((v) => calibrateDirectValue(v, anchors, adjustHalf)),
  };
}

/** csQCA 清晰集二分校准：返回 0 或 1 */
export function calibrateCrispValue(x: number, options: CrispCalibrationOptions = {}): 0 | 1 {
  const { threshold, rule = 'ge', reverse = false } = options;
  if (!Number.isFinite(x)) {
    throw new Error('calibrateCrispValue: 观测值必须为有限数值');
  }
  if (threshold === undefined) {
    throw new Error('calibrateCrispValue: 必须提供二分阈值');
  }
  const base = rule === 'gt' ? (x > threshold ? 1 : 0) : x >= threshold ? 1 : 0;
  const score = reverse ? 1 - base : base;
  return score as 0 | 1;
}

/** csQCA 整列校准；未提供 threshold 时使用样本中位数（ge 规则） */
export function calibrateCrisp(
  values: number[],
  options: CrispCalibrationOptions = {},
): number[] {
  const threshold = options.threshold ?? quantile(values, 0.5);
  return values.map((v) => calibrateCrispValue(v, { ...options, threshold }));
}
