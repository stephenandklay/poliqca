/**
 * 一键稳健性检验：
 *  1) 将一致性阈值提高 +0.05；
 *  2) 将直接法校准锚点切换为 90/50/10。
 * 对比替代情境与基准情境的中间解，报告路径保留情况、模糊子集关系与稳健性结论。
 */

import { pathMembership, type Solution } from './minimizer';
import { runQcaPipeline, type QcaModelConfig, type QcaRunResult } from './pipeline';
import type { QcaCase, QcaRawRow } from './types';

export type SubsetRelation =
  | 'equal'
  | 'alternative_subset_baseline'
  | 'baseline_subset_alternative'
  | 'overlapping';

export interface RobustnessCheck {
  id: string;
  label: string;
  kind: 'consistency_threshold' | 'calibration_anchors';
  /** 清晰集校准下不适用的检查会标记 skipped */
  skipped: boolean;
  parameterChange: string;
  alternativeRun: QcaRunResult;
  alternativeSolution: Solution;
  baselinePathTerms: string[];
  alternativePathTerms: string[];
  commonPaths: string[];
  newPaths: string[];
  droppedPaths: string[];
  subsetRelation: SubsetRelation;
  /** 替代解 ⊆ 基准解的模糊子集一致性 */
  altSubsetBaselineConsistency: number;
  /** 基准解 ⊆ 替代解的模糊子集一致性 */
  baselineSubsetAltConsistency: number;
  deltaSolutionConsistency: number;
  deltaSolutionCoverage: number;
  robust: boolean;
  summary: string;
}

export interface RobustnessReport {
  baselinePathTerms: string[];
  baselineSolutionConsistency: number;
  baselineSolutionCoverage: number;
  checks: RobustnessCheck[];
  overallRobust: boolean;
  summary: string;
}

const SUBSET_THRESHOLD = 0.9;
const CONSISTENCY_TOLERANCE = 0.05;

function solutionMembership(solution: Solution, cases: QcaCase[], conditions: string[]): number[] {
  return cases.map((c) => {
    let max = 0;
    for (const path of solution.paths) {
      max = Math.max(max, pathMembership(path.implicant, c, conditions));
    }
    return max;
  });
}

function subsetConsistency(sub: number[], sup: number[]): number {
  let sumSub = 0;
  let sumMin = 0;
  for (let i = 0; i < sub.length; i += 1) {
    sumSub += sub[i];
    sumMin += Math.min(sub[i], sup[i]);
  }
  return sumSub > 0 ? sumMin / sumSub : 1;
}

function compareSolutions(
  baseline: QcaRunResult,
  alternative: QcaRunResult,
  config: QcaModelConfig,
): Omit<
  RobustnessCheck,
  'id' | 'label' | 'kind' | 'skipped' | 'parameterChange' | 'alternativeRun' | 'summary'
> {
  const conditions = config.conditions;
  const baseSol = baseline.solutions.intermediate;
  const altSol = alternative.solutions.intermediate;
  const baselinePathTerms = baseSol.paths.map((p) => p.term);
  const alternativePathTerms = altSol.paths.map((p) => p.term);
  const altSet = new Set(alternativePathTerms);
  const baseSet = new Set(baselinePathTerms);
  const commonPaths = baselinePathTerms.filter((t) => altSet.has(t));
  const newPaths = alternativePathTerms.filter((t) => !baseSet.has(t));
  const droppedPaths = baselinePathTerms.filter((t) => !altSet.has(t));

  // 统一在替代校准后的案例空间中评估两个解的模糊集合隶属度
  const evalCases = alternative.calibratedCases;
  const baseVec = solutionMembership(baseSol, evalCases, conditions);
  const altVec = solutionMembership(altSol, evalCases, conditions);
  const altSubsetBaselineConsistency = subsetConsistency(altVec, baseVec);
  const baselineSubsetAltConsistency = subsetConsistency(baseVec, altVec);

  let subsetRelation: SubsetRelation;
  if (altSubsetBaselineConsistency >= 0.999 && baselineSubsetAltConsistency >= 0.999) {
    subsetRelation = 'equal';
  } else if (
    altSubsetBaselineConsistency >= SUBSET_THRESHOLD &&
    altSubsetBaselineConsistency > baselineSubsetAltConsistency
  ) {
    subsetRelation = 'alternative_subset_baseline';
  } else if (
    baselineSubsetAltConsistency >= SUBSET_THRESHOLD &&
    baselineSubsetAltConsistency > altSubsetBaselineConsistency
  ) {
    subsetRelation = 'baseline_subset_alternative';
  } else {
    subsetRelation = 'overlapping';
  }

  const deltaSolutionConsistency = altSol.solutionConsistency - baseSol.solutionConsistency;
  const deltaSolutionCoverage = altSol.solutionCoverage - baseSol.solutionCoverage;
  const robust =
    altSol.paths.length > 0 &&
    altSubsetBaselineConsistency >= SUBSET_THRESHOLD &&
    deltaSolutionConsistency >= -CONSISTENCY_TOLERANCE;

  return {
    alternativeSolution: altSol,
    baselinePathTerms,
    alternativePathTerms,
    commonPaths,
    newPaths,
    droppedPaths,
    subsetRelation,
    altSubsetBaselineConsistency,
    baselineSubsetAltConsistency,
    deltaSolutionConsistency,
    deltaSolutionCoverage,
    robust,
  };
}

function relationLabel(relation: SubsetRelation): string {
  switch (relation) {
    case 'equal':
      return '解集合等价';
    case 'alternative_subset_baseline':
      return '替代解为基准解的子集';
    case 'baseline_subset_alternative':
      return '基准解为替代解的子集';
    default:
      return '两解部分重叠';
  }
}

function buildSummary(
  label: string,
  comparison: ReturnType<typeof compareSolutions>,
): string {
  const baseCount = comparison.baselinePathTerms.length;
  const altCount = comparison.alternativePathTerms.length;
  const relation = relationLabel(comparison.subsetRelation);
  const verdict = comparison.robust ? '判定为稳健' : '判定为不够稳健';
  return (
    `${label}：中间解路径数 ${baseCount} → ${altCount}（保留 ${comparison.commonPaths.length} 条，` +
    `新增 ${comparison.newPaths.length} 条，消失 ${comparison.droppedPaths.length} 条）；` +
    `模糊子集一致性：替代⊆基准 = ${comparison.altSubsetBaselineConsistency.toFixed(3)}，` +
    `基准⊆替代 = ${comparison.baselineSubsetAltConsistency.toFixed(3)}（${relation}）；` +
    `解一致性变化 ${comparison.deltaSolutionConsistency >= 0 ? '+' : ''}${comparison.deltaSolutionConsistency.toFixed(3)}，` +
    `解覆盖度变化 ${comparison.deltaSolutionCoverage >= 0 ? '+' : ''}${comparison.deltaSolutionCoverage.toFixed(3)}；${verdict}。`
  );
}

/**
 * 执行一键稳健性检验（默认基准：中间解）。
 * 当基准为 csQCA 清晰集校准时，锚点切换检查标记 skipped（不适用）。
 */
export function checkRobustness(rows: QcaRawRow[], config: QcaModelConfig): RobustnessReport {
  const baseline = runQcaPipeline(rows, config);
  const baselineSol = baseline.solutions.intermediate;
  const checks: RobustnessCheck[] = [];

  // 检验 1：一致性阈值提高 +0.05
  {
    const baseThreshold = config.truthTable?.consistencyThreshold ?? 0.8;
    const newThreshold = Number((baseThreshold + 0.05).toFixed(4));
    const altConfig: QcaModelConfig = {
      ...config,
      truthTable: { ...config.truthTable, consistencyThreshold: newThreshold },
    };
    const altRun = runQcaPipeline(rows, altConfig);
    const comparison = compareSolutions(baseline, altRun, altConfig);
    const label = `一致性阈值 ${baseThreshold.toFixed(2)} → ${newThreshold.toFixed(2)}`;
    checks.push({
      id: 'consistency-plus-0.05',
      label,
      kind: 'consistency_threshold',
      skipped: false,
      parameterChange: `consistencyThreshold: ${baseThreshold} → ${newThreshold}`,
      alternativeRun: altRun,
      ...comparison,
      summary: buildSummary(label, comparison),
    });
  }

  // 检验 2：校准锚点切换为 90/50/10
  {
    const direct = config.calibration.method === 'direct';
    const altConfig: QcaModelConfig = {
      ...config,
      calibration: {
        ...config.calibration,
        preset: '90/50/10',
        // 切换预设锚点时清除逐变量手动锚点，确保检验真实生效
        anchors: undefined,
      },
    };
    const altRun = runQcaPipeline(rows, altConfig);
    const comparison = compareSolutions(baseline, altRun, altConfig);
    const basePreset = config.calibration.anchors
      ? '手动锚点'
      : config.calibration.preset ?? '95/50/5';
    const label = `校准锚点 ${basePreset} → 90/50/10`;
    checks.push({
      id: 'anchors-90-50-10',
      label,
      kind: 'calibration_anchors',
      skipped: !direct,
      parameterChange: direct ? `calibration preset: ${basePreset} → 90/50/10` : '仅适用于 fsQCA 直接法',
      alternativeRun: altRun,
      ...comparison,
      robust: direct ? comparison.robust : false,
      summary: direct
        ? buildSummary(label, comparison)
        : '当前为 csQCA 清晰集校准，锚点切换检验不适用（已跳过）。',
    });
  }

  const activeChecks = checks.filter((c) => !c.skipped);
  const overallRobust = activeChecks.length > 0 && activeChecks.every((c) => c.robust);
  const summary = overallRobust
    ? `稳健性检验通过（${activeChecks.length}/${activeChecks.length} 项稳健）：${activeChecks
        .map((c) => `${c.label} ${c.robust ? '✓' : '✗'}`)
        .join('；')}。`
    : `稳健性检验未全部通过：${activeChecks
        .map((c) => `${c.label} ${c.robust ? '✓' : '✗'}`)
        .join('；')}。`;

  return {
    baselinePathTerms: baselineSol.paths.map((p) => p.term),
    baselineSolutionConsistency: baselineSol.solutionConsistency,
    baselineSolutionCoverage: baselineSol.solutionCoverage,
    checks,
    overallRobust,
    summary,
  };
}
