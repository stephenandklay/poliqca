/**
 * PoliQCA QCA 引擎共享类型定义
 */

/** 方向性假设：present = 预期该条件存在导致结果；absent = 预期缺失导致结果；none = 不设假设 */
export type Direction = 'present' | 'absent' | 'none';

/** 校准三锚点：T0 完全不隶属、Tc 交叉点、T1 完全隶属 */
export interface CalibrationAnchors {
  t0: number;
  tc: number;
  t1: number;
}

export type AnchorPreset = '95/50/5' | '75/50/25' | '90/50/10';

export interface CrispCalibrationOptions {
  /** 二分阈值；缺省使用样本中位数 */
  threshold?: number;
  /** 判定规则：ge = x >= threshold 记 1（默认）；gt = x > threshold 记 1 */
  rule?: 'ge' | 'gt';
  /** 反向条件（如 STB 内阁数越少越稳定）：结果取反 */
  reverse?: boolean;
}

export interface DirectCalibrationOptions {
  /** 手动三锚点（优先级高于 preset） */
  anchors?: CalibrationAnchors;
  /** 分位数自动锚点预设，默认 95/50/5 */
  preset?: AnchorPreset;
  /** 恰好等于 0.5 时自动微调为 0.501，默认开启 */
  adjustHalf?: boolean;
  /** 反向条件：高分位对应低隶属度（仅用于自动锚点） */
  reverse?: boolean;
}

/** 已校准的 QCA 案例（隶属度 + 结果隶属度） */
export interface QcaCase {
  id: string;
  label?: string;
  /** 每个前因条件的模糊/清晰隶属度（0~1） */
  memberships: Record<string, number>;
  /** 结果变量隶属度（0~1） */
  outcome: number;
}

/** 原始观测行（允许缺失值，由编排层做清单删除并记录） */
export interface QcaRawRow {
  id: string;
  label?: string;
  values: Record<string, number | null | undefined>;
}
