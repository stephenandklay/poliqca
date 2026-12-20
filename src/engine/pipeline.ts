/**
 * QCA 全流程编排：校准 → 必要条件 → 真值表 → 布尔最小化。
 * 前端工作台与稳健性检验均复用此单一入口，保证参数联动时计算口径一致。
 */

import {
  calibrateCrisp,
  calibrateDirect,
  computeAnchors,
  quantile,
} from './calibration';
import { analyzeNecessity, type NecessityResult } from './necessity';
import { buildTruthTable, type TruthTableOptions, type TruthTableResult } from './truthTable';
import { minimizeTruthTable, type MinimizationResult } from './minimizer';
import type {
  AnchorPreset,
  CalibrationAnchors,
  CrispCalibrationOptions,
  Direction,
  QcaCase,
  QcaRawRow,
} from './types';

export interface QcaCalibrationConfig {
  method: 'direct' | 'crisp';
  /** 直接法分位数锚点预设，默认 '95/50/5' */
  preset?: AnchorPreset;
  /** 0.5 → 0.501 微调开关，默认开启 */
  adjustHalf?: boolean;
  /** 手动三锚点（仅直接法；按变量名覆盖 preset 计算结果） */
  anchors?: Record<string, CalibrationAnchors>;
  /** 反向条件（仅作用于分位数自动锚点；crisp 用 crisp[variable].reverse） */
  reverse?: string[];
  /** 清晰集校准参数（仅 crisp 法） */
  crisp?: Record<string, CrispCalibrationOptions>;
}

export interface QcaModelConfig {
  conditions: string[];
  outcome: string;
  calibration: QcaCalibrationConfig;
  truthTable?: TruthTableOptions;
  expectations?: Record<string, Direction>;
}

export interface CalibratedVariableInfo {
  variable: string;
  method: 'direct' | 'crisp';
  anchors?: CalibrationAnchors;
  crispOptions?: CrispCalibrationOptions;
  rawMin: number;
  rawMax: number;
  calibratedMin: number;
  calibratedMax: number;
}

export interface QcaRunResult {
  calibratedCases: QcaCase[];
  excludedCases: string[];
  variableInfo: Record<string, CalibratedVariableInfo>;
  necessity: NecessityResult;
  truthTable: TruthTableResult;
  solutions: MinimizationResult;
}

/** 校验原始行完整性：缺失任一模型变量则剔除并记录（严禁填补伪造） */
export function splitCompleteRows(
  rows: QcaRawRow[],
  variables: string[],
): { complete: QcaRawRow[]; excluded: string[] } {
  const complete: QcaRawRow[] = [];
  const excluded: string[] = [];
  for (const row of rows) {
    const ok = variables.every((v) => {
      const value = row.values[v];
      return value !== null && value !== undefined && Number.isFinite(value);
    });
    if (ok) complete.push(row);
    else excluded.push(row.id);
  }
  return { complete, excluded };
}

/**
 * 运行完整 QCA 分析流程。
 * 缺失值采用清单删除（listwise deletion），被剔除案例 ID 在 excludedCases 中如实返回。
 */
export function runQcaPipeline(rows: QcaRawRow[], config: QcaModelConfig): QcaRunResult {
  const { conditions, outcome, calibration } = config;
  const variables = [...conditions, outcome];
  const { complete, excluded } = splitCompleteRows(rows, variables);

  const calibratedColumns: Record<string, number[]> = {};
  const variableInfo: Record<string, CalibratedVariableInfo> = {};
  const reverseSet = new Set(calibration.reverse ?? []);

  for (const variable of variables) {
    const rawValues = complete.map((r) => r.values[variable] as number);
    let memberships: number[];
    let info: CalibratedVariableInfo;

    if (calibration.method === 'crisp') {
      const baseOptions = calibration.crisp?.[variable] ?? {};
      const threshold = baseOptions.threshold ?? quantile(rawValues, 0.5);
      const resolvedOptions: CrispCalibrationOptions = { ...baseOptions, threshold };
      memberships = calibrateCrisp(rawValues, resolvedOptions);
      info = {
        variable,
        method: 'crisp',
        crispOptions: resolvedOptions,
        rawMin: Math.min(...rawValues),
        rawMax: Math.max(...rawValues),
        calibratedMin: 0,
        calibratedMax: 1,
      };
    } else {
      const preset = calibration.preset ?? '95/50/5';
      const anchors =
        calibration.anchors?.[variable] ??
        computeAnchors(rawValues, preset, reverseSet.has(variable));
      const result = calibrateDirect(rawValues, {
        anchors,
        adjustHalf: calibration.adjustHalf ?? true,
      });
      memberships = result.memberships;
      info = {
        variable,
        method: 'direct',
        anchors: result.anchors,
        rawMin: Math.min(...rawValues),
        rawMax: Math.max(...rawValues),
        calibratedMin: Math.min(...result.memberships),
        calibratedMax: Math.max(...result.memberships),
      };
    }

    calibratedColumns[variable] = memberships;
    variableInfo[variable] = info;
  }

  const calibratedCases: QcaCase[] = complete.map((row, i) => {
    const memberships: Record<string, number> = {};
    for (const condition of conditions) {
      memberships[condition] = calibratedColumns[condition][i];
    }
    return {
      id: row.id,
      label: row.label ?? row.id,
      memberships,
      outcome: calibratedColumns[outcome][i],
    };
  });

  const necessity = analyzeNecessity(calibratedCases, conditions, { threshold: 0.9 });
  const truthTable = buildTruthTable(calibratedCases, conditions, config.truthTable ?? {});
  const solutions = minimizeTruthTable(truthTable, calibratedCases, {
    expectations: config.expectations ?? {},
  });

  return {
    calibratedCases,
    excludedCases: excluded,
    variableInfo,
    necessity,
    truthTable,
    solutions,
  };
}
