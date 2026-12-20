import type { CountryRecord, Dataset, VariableDef } from './dataset';

export type MissingStrategy = 'mrv' | 'median' | 'drop';

export interface CleanCell {
  value: number | null;
  raw: number | null;
  isEdited: boolean;
  isImputed: boolean;
  isMissing: boolean;
  isOutlier: boolean;
  outlierLow?: number;
  outlierHigh?: number;
}

export interface CleanRow {
  country: CountryRecord;
  cells: Record<string, CleanCell>;
  hasMissing: boolean;
  missingCount: number;
  editedCount: number;
  outlierCount: number;
}

export interface IqrStats {
  q1: number;
  q3: number;
  low: number;
  high: number;
  median: number;
}

export interface CleanResult {
  rows: CleanRow[];
  excluded: Array<{ country: CountryRecord; missingVars: VariableDef[] }>;
  columns: VariableDef[];
  iqr: Record<string, IqrStats | null>;
  medians: Record<string, number | null>;
  stats: {
    includedCount: number;
    rowCount: number;
    missingCells: number;
    imputedCells: number;
    outlierCells: number;
    editedCells: number;
    excludedCount: number;
  };
}

export function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(sorted.length - 1, base + 1)];
  return sorted[base] + (next - sorted[base]) * rest;
}

export function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  return quantile(values, 0.5);
}

export interface CleanMatrixParams {
  dataset: Dataset;
  includedIds: Set<string>;
  variables: VariableDef[];
  strategy: MissingStrategy;
  manualEdits: Record<string, Record<string, number>>;
}

/**
 * 生成清洗后的数值矩阵：
 * - mrv：MRV 原始快照（保留缺失，不合成）
 * - median：中位数填补（缺失单元格标记为 isImputed）
 * - drop：剔除任意指标含缺失的国家（记录 excluded）
 * 同时按列计算 IQR 上下界并标记离群值。
 */
export function computeCleanMatrix(params: CleanMatrixParams): CleanResult {
  const { dataset, includedIds, variables, strategy, manualEdits } = params;

  const selectedCountries = dataset.countries.filter((c) => includedIds.has(c.id));

  // 1. 原始值（含人工修订覆盖）
  const baseRows = selectedCountries.map((country) => {
    const edits = manualEdits[country.id] ?? {};
    const values: Record<string, { value: number | null; raw: number | null; isEdited: boolean }> =
      {};
    for (const variable of variables) {
      const raw = country.metrics[variable.id];
      const rawValue = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
      const editedValue = edits[variable.id];
      const hasEdit = typeof editedValue === 'number' && Number.isFinite(editedValue);
      values[variable.id] = {
        value: hasEdit ? editedValue : rawValue,
        raw: rawValue,
        isEdited: hasEdit,
      };
    }
    return { country, values };
  });

  // 2. 列中位数（基于当前样本、人工修订后的非空值）
  const medians: Record<string, number | null> = {};
  for (const variable of variables) {
    const nums: number[] = [];
    for (const row of baseRows) {
      const v = row.values[variable.id]?.value;
      if (v != null) nums.push(v);
    }
    medians[variable.id] = medianOf(nums);
  }

  // 3. 缺失策略
  const excluded: CleanResult['excluded'] = [];
  const keptBase: typeof baseRows = [];
  for (const row of baseRows) {
    const missingVars = variables.filter((v) => row.values[v.id]?.value == null);
    if (strategy === 'drop' && missingVars.length > 0) {
      excluded.push({ country: row.country, missingVars });
      continue;
    }
    keptBase.push(row);
  }

  // 4. 组装单元格 + 填补
  const rows: CleanRow[] = keptBase.map(({ country, values }) => {
    const cells: Record<string, CleanCell> = {};
    let missingCount = 0;
    let editedCount = 0;
    for (const variable of variables) {
      const base = values[variable.id];
      let value = base.value;
      let isImputed = false;
      if (value == null && strategy === 'median') {
        const med = medians[variable.id];
        if (med != null) {
          value = med;
          isImputed = true;
        }
      }
      const isMissing = value == null;
      if (isMissing) missingCount += 1;
      if (base.isEdited) editedCount += 1;
      cells[variable.id] = {
        value,
        raw: base.raw,
        isEdited: base.isEdited,
        isImputed,
        isMissing,
        isOutlier: false,
      };
    }
    return {
      country,
      cells,
      hasMissing: missingCount > 0,
      missingCount,
      editedCount,
      outlierCount: 0,
    };
  });

  // 5. 列 IQR 与离群值
  const iqr: Record<string, IqrStats | null> = {};
  for (const variable of variables) {
    const nums = rows
      .map((r) => r.cells[variable.id]?.value)
      .filter((v): v is number => v != null && Number.isFinite(v));
    if (nums.length < 4) {
      iqr[variable.id] = null;
      continue;
    }
    const q1 = quantile(nums, 0.25);
    const q3 = quantile(nums, 0.75);
    const med = quantile(nums, 0.5);
    const spread = q3 - q1;
    const low = q1 - 1.5 * spread;
    const high = q3 + 1.5 * spread;
    iqr[variable.id] = { q1, q3, low, high, median: med };
    if (spread <= 1e-12) continue;
    for (const row of rows) {
      const cell = row.cells[variable.id];
      if (!cell || cell.value == null) continue;
      if (cell.value < low - 1e-9 || cell.value > high + 1e-9) {
        cell.isOutlier = true;
        cell.outlierLow = low;
        cell.outlierHigh = high;
        row.outlierCount += 1;
      }
    }
  }

  let missingCells = 0;
  let imputedCells = 0;
  let outlierCells = 0;
  let editedCells = 0;
  for (const row of rows) {
    missingCells += row.missingCount;
    outlierCells += row.outlierCount;
    editedCells += row.editedCount;
    for (const variable of variables) {
      if (row.cells[variable.id]?.isImputed) imputedCells += 1;
    }
  }

  return {
    rows,
    excluded,
    columns: variables,
    iqr,
    medians,
    stats: {
      includedCount: selectedCountries.length,
      rowCount: rows.length,
      missingCells,
      imputedCells,
      outlierCells,
      editedCells,
      excludedCount: excluded.length,
    },
  };
}
