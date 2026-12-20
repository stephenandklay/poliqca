/**
 * Day 3 全局 QCA 响应式计算：
 * 步骤 ② 清洗后的有效样本 → 校准 → 必要条件 → 真值表 → 布尔最小化。
 * 所有参数变化均通过 useMemo 同步重算（< 50 ms），并在数据集切换时套用智能默认参数。
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  quantile,
  runQcaPipeline,
  splitCompleteRows,
  type AnchorPreset,
  type CalibrationAnchors,
  type CrispCalibrationOptions,
  type Direction,
  type MinimizationResult,
  type QcaModelConfig,
  type QcaRawRow,
  type QcaRunResult,
  type Solution,
  type SolutionType,
} from '../engine';
import { computeCleanMatrix, type MissingStrategy } from '../utils/cleaning';
import type { Dataset, VariableDef } from '../utils/dataset';

export type CalibrationMethod = 'direct' | 'crisp';

const GLOBAL_DEFAULT_CONDITIONS = [
  'rd_gdp',
  'gov_effectiveness',
  'reg_quality',
  'carbon_policy_score',
  'manufacturing_gdp',
];

const MIN_CONDITIONS = 3;
const MAX_CONDITIONS = 6;

export interface QcaAnalysisConfig {
  outcome: string;
  conditions: string[];
  method: CalibrationMethod;
  preset: AnchorPreset;
  adjustHalf: boolean;
  /** 手动三锚点（按变量覆盖分位数预设） */
  anchors: Record<string, CalibrationAnchors>;
  /** 清晰集参数覆盖（阈值 / 规则 / 反向） */
  crispOverrides: Record<string, CrispCalibrationOptions>;
  freqThreshold: number;
  consistencyThreshold: number;
  priThreshold: number;
  expectations: Record<string, Direction>;
  solutionType: SolutionType;
}

export interface UseQcaAnalysisParams {
  dataset: Dataset | null;
  includedIds: Set<string>;
  strategy: MissingStrategy;
  manualEdits: Record<string, Record<string, number>>;
}

function buildDefaultConfig(dataset: Dataset): QcaAnalysisConfig {
  const vars = dataset.variables;
  const isLipset = dataset.key === 'lipset' || Boolean(dataset.isBenchmark);
  const isGlobal = dataset.key === 'global';

  const outcomeVars = vars.filter((v) => v.role === 'outcome' || v.role === 'outcome_alt');
  const conditionVars = vars.filter((v) => v.role === 'condition' || v.role === 'condition_alt');

  let outcome = outcomeVars[0]?.id ?? vars[0]?.id ?? '';
  let conditions: string[];

  if (isGlobal) {
    if (vars.some((v) => v.id === 'carbon_productivity')) outcome = 'carbon_productivity';
    const preferred = GLOBAL_DEFAULT_CONDITIONS.filter((id) => vars.some((v) => v.id === id));
    conditions =
      preferred.length >= MIN_CONDITIONS
        ? preferred
        : conditionVars
            .map((v) => v.id)
            .filter((id) => id !== outcome)
            .slice(0, MAX_CONDITIONS);
  } else if (isLipset) {
    outcome = vars.find((v) => v.role === 'outcome')?.id ?? outcome;
    conditions = conditionVars.map((v) => v.id).filter((id) => id !== outcome);
  } else {
    conditions = conditionVars
      .map((v) => v.id)
      .filter((id) => id !== outcome)
      .slice(0, MAX_CONDITIONS);
    if (conditions.length < MIN_CONDITIONS) {
      for (const v of vars) {
        if (v.id === outcome || conditions.includes(v.id)) continue;
        conditions.push(v.id);
        if (conditions.length >= MIN_CONDITIONS) break;
      }
    }
  }

  const expectations: Record<string, Direction> = {};
  for (const condition of conditions) expectations[condition] = 'present';

  return {
    outcome,
    conditions,
    method: isLipset ? 'crisp' : 'direct',
    preset: '95/50/5',
    adjustHalf: true,
    anchors: {},
    crispOverrides: {},
    freqThreshold: 1,
    consistencyThreshold: 0.8,
    priThreshold: 0.7,
    expectations,
    solutionType: 'intermediate',
  };
}

export function useQcaAnalysis({
  dataset,
  includedIds,
  strategy,
  manualEdits,
}: UseQcaAnalysisParams) {
  const datasetSig = dataset ? `${dataset.key}:${dataset.id}` : '';
  const defaults = useMemo(() => (dataset ? buildDefaultConfig(dataset) : null), [dataset]);

  const [state, setState] = useState<{ sig: string; config: QcaAnalysisConfig | null }>(() => ({
    sig: datasetSig,
    config: defaults,
  }));

  // 数据集切换：立即套用该数据集的智能默认参数
  useEffect(() => {
    if (!dataset) return;
    setState((prev) => {
      if (prev.sig === datasetSig && prev.config) return prev;
      return { sig: datasetSig, config: buildDefaultConfig(dataset) };
    });
  }, [dataset, datasetSig]);

  const config =
    state.sig === datasetSig && state.config ? state.config : defaults;

  const updateConfig = useCallback(
    (updater: (prev: QcaAnalysisConfig) => QcaAnalysisConfig) => {
      setState((prev) => {
        const base = prev.sig === datasetSig && prev.config ? prev.config : defaults;
        if (!base) return prev;
        return { sig: datasetSig, config: updater(base) };
      });
    },
    [datasetSig, defaults],
  );

  // 步骤 ② 清洗矩阵（与 DataCleaner 共用同一清洗口径）
  const clean = useMemo(() => {
    if (!dataset) return null;
    return computeCleanMatrix({
      dataset,
      includedIds,
      variables: dataset.variables,
      strategy,
      manualEdits,
    });
  }, [dataset, includedIds, strategy, manualEdits]);

  const rawRows = useMemo<QcaRawRow[]>(() => {
    if (!clean || !dataset) return [];
    return clean.rows.map((row) => {
      const values: Record<string, number | null> = {};
      for (const variable of dataset.variables) {
        values[variable.id] = row.cells[variable.id]?.value ?? null;
      }
      return {
        id: row.country.id,
        label: `${row.country.nameZh}(${row.country.iso3})`,
        values,
      };
    });
  }, [clean, dataset]);

  const variableById = useMemo(() => {
    const map = new Map<string, VariableDef>();
    if (dataset) for (const v of dataset.variables) map.set(v.id, v);
    return map;
  }, [dataset]);

  const outcomeOptions = useMemo<VariableDef[]>(() => {
    if (!dataset) return [];
    const list = dataset.variables.filter(
      (v) => v.role === 'outcome' || v.role === 'outcome_alt',
    );
    return list.length > 0 ? list : dataset.variables.slice(0, 1);
  }, [dataset]);

  const conditionOptions = useMemo<VariableDef[]>(() => {
    if (!dataset) return [];
    const outcome = config?.outcome;
    const list = dataset.variables.filter(
      (v) =>
        (v.role === 'condition' || v.role === 'condition_alt') && v.id !== outcome,
    );
    if (list.length > 0) return list;
    return dataset.variables.filter((v) => v.id !== outcome);
  }, [dataset, config?.outcome]);

  const modelVariables = useMemo(() => {
    if (!config || !config.outcome) return [];
    return [...config.conditions, config.outcome].filter(Boolean);
  }, [config]);
  const modelVarKey = modelVariables.join('|');

  const completeSplit = useMemo(() => {
    if (modelVariables.length === 0) return { complete: [] as QcaRawRow[], excluded: [] as string[] };
    return splitCompleteRows(rawRows, modelVariables);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawRows, modelVarKey]);

  const rawValuesByVar = useMemo<Record<string, number[]>>(() => {
    const map: Record<string, number[]> = {};
    for (const variable of modelVariables) map[variable] = [];
    for (const row of completeSplit.complete) {
      for (const variable of modelVariables) {
        const value = row.values[variable];
        if (typeof value === 'number' && Number.isFinite(value)) {
          map[variable].push(value);
        }
      }
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completeSplit, modelVarKey]);

  // 清晰集有效参数：校验集使用内置阈值，其余默认取完整样本列中位数
  const effectiveCrisp = useMemo<Record<string, CrispCalibrationOptions>>(() => {
    const out: Record<string, CrispCalibrationOptions> = {};
    if (!config) return out;
    for (const varId of modelVariables) {
      const def = variableById.get(varId);
      const values = rawValuesByVar[varId] ?? [];
      const metaThreshold = def?.crispThreshold;
      const threshold =
        metaThreshold != null ? metaThreshold : values.length > 0 ? quantile(values, 0.5) : 0;
      const base: CrispCalibrationOptions = {
        threshold,
        rule: def?.crispRule ?? 'ge',
        reverse: def?.crispReverse ?? false,
      };
      out[varId] = { ...base, ...(config.crispOverrides[varId] ?? {}) };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, modelVarKey, rawValuesByVar, variableById]);

  const modelConfig = useMemo<QcaModelConfig | null>(() => {
    if (!config || !config.outcome || modelVariables.length === 0) return null;
    const expectations: Record<string, Direction> = {};
    for (const condition of config.conditions) {
      expectations[condition] = config.expectations[condition] ?? 'present';
    }
    const manualAnchors =
      config.method === 'direct' && Object.keys(config.anchors).length > 0
        ? config.anchors
        : undefined;
    return {
      conditions: config.conditions,
      outcome: config.outcome,
      calibration: {
        method: config.method,
        preset: config.preset,
        adjustHalf: config.adjustHalf,
        anchors: manualAnchors,
        crisp: config.method === 'crisp' ? effectiveCrisp : undefined,
      },
      truthTable: {
        freqThreshold: config.freqThreshold,
        consistencyThreshold: config.consistencyThreshold,
        priThreshold: config.priThreshold,
      },
      expectations,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, modelVarKey, effectiveCrisp]);

  const computed = useMemo<{
    result: QcaRunResult | null;
    error: string | null;
    elapsedMs: number;
  }>(() => {
    if (!modelConfig || rawRows.length === 0 || modelConfig.conditions.length === 0) {
      return { result: null, error: null, elapsedMs: 0 };
    }
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    try {
      const result = runQcaPipeline(rawRows, modelConfig);
      const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
      return { result, error: null, elapsedMs: t1 - t0 };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'QCA 计算发生未知错误',
        elapsedMs: 0,
      };
    }
  }, [rawRows, modelConfig]);

  /* --------------------------- 配置更新动作 --------------------------- */

  const setOutcome = useCallback(
    (outcome: string) => {
      updateConfig((prev) => {
        const conditions = prev.conditions.filter((c) => c !== outcome);
        const expectations = { ...prev.expectations };
        for (const c of conditions) {
          if (!expectations[c]) expectations[c] = 'present';
        }
        return { ...prev, outcome, conditions, expectations };
      });
    },
    [updateConfig],
  );

  const toggleCondition = useCallback(
    (conditionId: string) => {
      updateConfig((prev) => {
        const has = prev.conditions.includes(conditionId);
        if (has) {
          if (prev.conditions.length <= MIN_CONDITIONS) return prev;
          return { ...prev, conditions: prev.conditions.filter((c) => c !== conditionId) };
        }
        if (prev.conditions.length >= MAX_CONDITIONS) return prev;
        return {
          ...prev,
          conditions: [...prev.conditions, conditionId],
          expectations: {
            ...prev.expectations,
            [conditionId]: prev.expectations[conditionId] ?? 'present',
          },
        };
      });
    },
    [updateConfig],
  );

  const setMethod = useCallback(
    (method: CalibrationMethod) => updateConfig((prev) => ({ ...prev, method })),
    [updateConfig],
  );

  const setPreset = useCallback(
    (preset: AnchorPreset) =>
      updateConfig((prev) => ({ ...prev, preset, anchors: {} })),
    [updateConfig],
  );

  const setAdjustHalf = useCallback(
    (adjustHalf: boolean) => updateConfig((prev) => ({ ...prev, adjustHalf })),
    [updateConfig],
  );

  const setAnchorsFor = useCallback(
    (variable: string, anchors: CalibrationAnchors) =>
      updateConfig((prev) => ({
        ...prev,
        anchors: { ...prev.anchors, [variable]: anchors },
      })),
    [updateConfig],
  );

  const resetAnchors = useCallback(
    (variable?: string) =>
      updateConfig((prev) => {
        if (!variable) return { ...prev, anchors: {} };
        const next = { ...prev.anchors };
        delete next[variable];
        return { ...prev, anchors: next };
      }),
    [updateConfig],
  );

  const setCrispOption = useCallback(
    (variable: string, patch: Partial<CrispCalibrationOptions>) =>
      updateConfig((prev) => ({
        ...prev,
        crispOverrides: {
          ...prev.crispOverrides,
          [variable]: {
            ...(effectiveCrisp[variable] ?? {}),
            ...(prev.crispOverrides[variable] ?? {}),
            ...patch,
          },
        },
      })),
    [updateConfig, effectiveCrisp],
  );

  const setFreqThreshold = useCallback(
    (freqThreshold: number) => updateConfig((prev) => ({ ...prev, freqThreshold })),
    [updateConfig],
  );

  const setConsistencyThreshold = useCallback(
    (consistencyThreshold: number) =>
      updateConfig((prev) => ({ ...prev, consistencyThreshold })),
    [updateConfig],
  );

  const setPriThreshold = useCallback(
    (priThreshold: number) => updateConfig((prev) => ({ ...prev, priThreshold })),
    [updateConfig],
  );

  const setExpectation = useCallback(
    (condition: string, direction: Direction) =>
      updateConfig((prev) => ({
        ...prev,
        expectations: { ...prev.expectations, [condition]: direction },
      })),
    [updateConfig],
  );

  const setSolutionType = useCallback(
    (solutionType: SolutionType) => updateConfig((prev) => ({ ...prev, solutionType })),
    [updateConfig],
  );

  const selectedSolution: Solution | null = useMemo(() => {
    if (!computed.result || !config) return null;
    const solutions: MinimizationResult = computed.result.solutions;
    return solutions[config.solutionType];
  }, [computed.result, config]);

  return {
    dataset,
    config,
    rawRows,
    clean,
    strategy,
    manualEdits,
    cleanStats: clean?.stats ?? null,
    includedCount: clean?.stats.includedCount ?? 0,
    // 计算结果
    result: computed.result,
    error: computed.error,
    elapsedMs: computed.elapsedMs,
    selectedSolution,
    completeRows: completeSplit.complete,
    excludedCaseIds: computed.result?.excludedCases ?? [],
    rawValuesByVar,
    effectiveCrisp,
    modelConfig,
    variableById,
    outcomeOptions,
    conditionOptions,
    minConditions: MIN_CONDITIONS,
    maxConditions: MAX_CONDITIONS,
    // 参数与动作
    setOutcome,
    toggleCondition,
    setMethod,
    setPreset,
    setAdjustHalf,
    setAnchorsFor,
    resetAnchors,
    setCrispOption,
    setFreqThreshold,
    setConsistencyThreshold,
    setPriThreshold,
    setExpectation,
    setSolutionType,
  };
}

export type QcaAnalysis = ReturnType<typeof useQcaAnalysis>;
