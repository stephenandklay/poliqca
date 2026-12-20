import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  analyzeNecessity,
  buildTruthTable,
  buildXyPlotData,
  calibrateCrisp,
  calibrateDirect,
  calibrateDirectValue,
  checkRobustness,
  computeAnchors,
  findEasyCounterfactuals,
  quantile,
  quineMcCluskey,
  runQcaPipeline,
  type MinimizationResult,
  type NecessityResult,
  type QcaCase,
  type QcaModelConfig,
  type QcaRawRow,
  type Solution,
  type TruthTableResult,
} from './index';

/* ------------------------------------------------------------------ */
/* 测试数据加载                                                        */
/* ------------------------------------------------------------------ */

function loadJson<T>(relativePath: string): T {
  const abs = fileURLToPath(new URL(relativePath, import.meta.url));
  return JSON.parse(readFileSync(abs, 'utf8')) as T;
}

interface LipsetCase {
  id: string;
  name_zh: string;
  raw: Record<string, number>;
  crisp: Record<string, number>;
}

interface LipsetDataset {
  conditions: string[];
  outcome: string;
  variable_meta: Record<string, { crisp_threshold?: number }>;
  cases: LipsetCase[];
}

interface SnapshotCountry {
  iso3: string;
  name_zh: string;
  metrics: Record<string, number | null>;
}

interface PolicySnapshot {
  countries: SnapshotCountry[];
  data_access: Record<string, { endpoint: string; code: string }>;
}

const lipset = loadJson<LipsetDataset>('../../public/data/lipset_benchmark.json');
const snapshot = loadJson<PolicySnapshot>('../../public/data/policy_snapshot.json');

const fmt = (n: number, digits = 3) => n.toFixed(digits);

function printSolution(solution: Solution): void {
  console.log(
    `  [${solution.type}] paths=${solution.paths.length} ` +
      `solutionConsistency=${fmt(solution.solutionConsistency)} ` +
      `solutionCoverage=${fmt(solution.solutionCoverage)} ` +
      `solutionPRI=${fmt(solution.solutionPRI)}`,
  );
  for (const path of solution.paths) {
    console.log(
      `    ${path.term.padEnd(72)} raw=${fmt(path.rawCoverage)} unique=${fmt(path.uniqueCoverage)} cons=${fmt(path.consistency)} PRI=${fmt(path.priConsistency)}`,
    );
    console.log(
      `      symbols: ${path.literals
        .map((l) => `${l.condition}=${l.symbol === '' ? '空白' : l.symbol}`)
        .join('  ')} | cases=${path.coveredCases.join(',') || '-'}`,
    );
  }
}

/* ------------------------------------------------------------------ */
/* 1. 校准                                                             */
/* ------------------------------------------------------------------ */

describe('Step 3.1 校准：fsQCA Direct Method 与 csQCA 清晰集', () => {
  const anchors = { t0: 10, tc: 50, t1: 90 };

  it('边界值：T1 → 0.95，Tc → 0.501（可关闭），T0 → 0.05', () => {
    expect(calibrateDirectValue(anchors.t1, anchors)).toBeCloseTo(0.95, 10);
    expect(calibrateDirectValue(anchors.tc, anchors)).toBeCloseTo(0.501, 10);
    expect(calibrateDirectValue(anchors.tc, anchors, false)).toBeCloseTo(0.5, 10);
    expect(calibrateDirectValue(anchors.t0, anchors)).toBeCloseTo(0.05, 10);
  });

  it('锚点之外保持 [0,1] 且有界：低于 T0 更接近 0，高于 T1 更接近 1', () => {
    const below = calibrateDirectValue(0, anchors);
    const above = calibrateDirectValue(100, anchors);
    expect(below).toBeGreaterThan(0);
    expect(below).toBeLessThan(0.05);
    expect(above).toBeGreaterThan(0.95);
    expect(above).toBeLessThan(1);
  });

  it('单调性：隶属度随观测值单调非降，跨越交叉点处为 0.5（可微调为 0.501）', () => {
    const xs = [0, 10, 20, 30, 40, 49.999, 50, 50.001, 60, 70, 80, 90, 100];
    // 关闭 0.5 微调时，Log-odds 校准严格单调递增
    const raw = xs.map((x) => calibrateDirectValue(x, anchors, false));
    for (let i = 1; i < raw.length; i += 1) {
      expect(raw[i]).toBeGreaterThan(raw[i - 1]);
    }
    expect(raw[6]).toBeCloseTo(0.5, 10);
    expect(raw[5]).toBeLessThan(0.5);
    expect(raw[7]).toBeGreaterThan(0.5);

    // 开启微调时：仅恰好等于 0.5 的点偏移为 0.501，其余点不变
    const adjusted = xs.map((x) => calibrateDirectValue(x, anchors, true));
    expect(adjusted[6]).toBe(0.501);
    adjusted.forEach((m, i) => {
      if (i !== 6) expect(m).toBeCloseTo(raw[i], 10);
    });
  });

  it('分位数锚点：95/50/5、75/50/25、90/50/10 与反向条件', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(quantile(values, 0.05)).toBeCloseTo(5.95, 10);
    expect(quantile(values, 0.5)).toBeCloseTo(50.5, 10);
    expect(quantile(values, 0.95)).toBeCloseTo(95.05, 10);

    const expectAnchors = (
      actual: { t0: number; tc: number; t1: number },
      expected: { t0: number; tc: number; t1: number },
    ) => {
      expect(actual.t0).toBeCloseTo(expected.t0, 10);
      expect(actual.tc).toBeCloseTo(expected.tc, 10);
      expect(actual.t1).toBeCloseTo(expected.t1, 10);
    };
    expectAnchors(computeAnchors(values, '95/50/5'), { t0: 5.95, tc: 50.5, t1: 95.05 });
    expectAnchors(computeAnchors(values, '75/50/25'), { t0: 25.75, tc: 50.5, t1: 75.25 });
    expectAnchors(computeAnchors(values, '90/50/10'), { t0: 10.9, tc: 50.5, t1: 90.1 });
    expectAnchors(computeAnchors(values, '95/50/5', true), { t0: 95.05, tc: 50.5, t1: 5.95 });
  });

  it('直接法整列校准：手动锚点优先于预设，且不产生恰好 0.5', () => {
    const values = [10, 30, 50, 70, 90];
    const { memberships, anchors: used } = calibrateDirect(values, {
      preset: '75/50/25',
      anchors,
      adjustHalf: true,
    });
    expect(used).toEqual(anchors);
    expect(memberships[0]).toBeCloseTo(0.05, 10);
    expect(memberships[2]).toBe(0.501);
    expect(memberships[4]).toBeCloseTo(0.95, 10);
    expect(memberships.every((m) => m > 0 && m < 1 && m !== 0.5)).toBe(true);
  });

  it('csQCA 清晰集二分：阈值、>=/> 规则与反向条件', () => {
    expect(calibrateCrisp([549, 550, 551], { threshold: 550, rule: 'ge' })).toEqual([0, 1, 1]);
    expect(calibrateCrisp([549, 550, 551], { threshold: 550, rule: 'gt' })).toEqual([0, 0, 1]);
    // STB：内阁数 < 10 记 1（稳定），>= 10 记 0
    expect(calibrateCrisp([4, 9, 10, 11], { threshold: 10, rule: 'ge', reverse: true })).toEqual([
      1, 1, 0, 0,
    ]);
    // 缺省阈值使用中位数
    expect(calibrateCrisp([1, 2, 3, 4])).toEqual([0, 0, 1, 1]);
  });
});

/* ------------------------------------------------------------------ */
/* 2. 必要条件 / 真值表 / 最小化 细粒度单元测试                        */
/* ------------------------------------------------------------------ */

describe('Step 3.2–3.4 必要条件、PRI、Quine-McCluskey 基础性质', () => {
  it('必要条件公式：Consistency = Σmin(X,Y)/ΣY，Coverage = Σmin(X,Y)/ΣX', () => {
    const cases: QcaCase[] = [
      { id: 'A', memberships: { X: 1 }, outcome: 1 },
      { id: 'B', memberships: { X: 0.5 }, outcome: 1 },
    ];
    const result = analyzeNecessity(cases, ['X']);
    const xRow = result.rows.find((r) => r.condition === 'X')!;
    const notXRow = result.rows.find((r) => r.condition === '~X')!;
    expect(xRow.consistency).toBeCloseTo(1.5 / 2, 10);
    expect(xRow.coverage).toBeCloseTo(1.5 / 1.5, 10);
    expect(notXRow.consistency).toBeCloseTo(0.5 / 2, 10);
    expect(notXRow.coverage).toBeCloseTo(0.5 / 0.5, 10);
    expect(xRow.isNecessary).toBe(false);
    expect(notXRow.isNecessary).toBe(false);
  });

  it('PRI 公式与双阈值判定（原始一致性高但 PRI 低时判为 0）', () => {
    const cases: QcaCase[] = [
      { id: 'A', memberships: { X: 0.9 }, outcome: 0.9 },
      { id: 'B', memberships: { X: 0.6 }, outcome: 0.2 },
    ];
    const tt = buildTruthTable(cases, ['X'], {
      freqThreshold: 1,
      consistencyThreshold: 0.7,
      priThreshold: 0.7,
    });
    const row = tt.rows.find((r) => r.config === '1')!;
    // ΣX = 1.5, Σmin(X,Y) = 0.9 + 0.2 = 1.1, Σmin(X,Y,1-Y) = 0.1 + 0.2 = 0.3
    expect(row.frequency).toBe(2);
    expect(row.cases).toEqual(['A', 'B']);
    expect(row.rawConsistency).toBeCloseTo(1.1 / 1.5, 10);
    expect(row.priConsistency).toBeCloseTo((1.1 - 0.3) / (1.5 - 0.3), 10);
    expect(row.outcome).toBe(0);

    const relaxed = buildTruthTable(cases, ['X'], {
      freqThreshold: 1,
      consistencyThreshold: 0.7,
      priThreshold: 0.6,
    });
    expect(relaxed.rows.find((r) => r.config === '1')!.outcome).toBe(1);
  });

  it('CE-FDH 上限阶梯线单调非降且包络所有散点', () => {
    const cases: QcaCase[] = [
      { id: 'A', memberships: { X: 0.2 }, outcome: 0.9 },
      { id: 'B', memberships: { X: 0.4 }, outcome: 0.3 },
      { id: 'C', memberships: { X: 0.6 }, outcome: 0.2 },
      { id: 'D', memberships: { X: 0.6 }, outcome: 0.8 },
      { id: 'E', memberships: { X: 0.9 }, outcome: 0.1 },
    ];
    const plot = buildXyPlotData(cases, 'X');
    expect(plot.points).toHaveLength(5);
    // x=0.2 → 0.9；x=0.4 → max(0.9,0.3)=0.9；x=0.6 → max(0.9,0.2,0.8)=0.9；x=0.9 → 0.9
    expect(plot.cefdhLine).toEqual([
      { x: 0.2, y: 0.9 },
      { x: 0.4, y: 0.9 },
      { x: 0.6, y: 0.9 },
      { x: 0.9, y: 0.9 },
    ]);
    for (let i = 1; i < plot.cefdhLine.length; i += 1) {
      expect(plot.cefdhLine[i].y).toBeGreaterThanOrEqual(plot.cefdhLine[i - 1].y);
    }
    // 包络性质：对任意散点 (x,y)，CE-FDH 在 x 处（截至 x 的最大值）≥ y
    for (const p of plot.points) {
      const atX = [...plot.cefdhLine].reverse().find((c) => c.x <= p.x + 1e-12)!;
      expect(atX.y).toBeGreaterThanOrEqual(p.y);
    }
    // 取非集散点 x 轴翻转：1 - x
    const negPlot = buildXyPlotData(cases, 'X', { negated: true });
    const flipped = negPlot.points.map((p) => p.x).sort((a, b) => a - b);
    [0.1, 0.4, 0.4, 0.6, 0.8].forEach((expected, i) => {
      expect(flipped[i]).toBeCloseTo(expected, 10);
    });
  });

  it('Quine-McCluskey：质蕴涵项合并与 Petrick 最小覆盖', () => {
    expect(quineMcCluskey(3, ['111', '110', '101', '100']).selectedImplicants).toEqual(['1--']);
    expect(quineMcCluskey(3, ['000', '001', '010', '011']).selectedImplicants).toEqual(['0--']);
    // 利用逻辑余项合并：on = 11-? 110/111 + dc 100/101 应得到 1--
    const withDc = quineMcCluskey(3, ['110', '111'], ['100', '101']);
    expect(withDc.selectedImplicants).toEqual(['1--']);
    expect(withDc.literalCount).toBe(1);
    // 需要两个质蕴涵项覆盖全部 on-set
    const two = quineMcCluskey(3, ['100', '111']);
    expect(two.selectedImplicants.sort()).toEqual(['100', '111']);
  });

  it('简易反事实：仅当余项与正向行相邻且符合方向性假设时纳入', () => {
    // 正向行 10（A 存在、B 缺失时结果发生）；余项 11 与正向行仅差 B
    const cases: QcaCase[] = [
      { id: 'A', memberships: { A: 1, B: 0 }, outcome: 1 },
      { id: 'B', memberships: { A: 0, B: 0 }, outcome: 0 },
      { id: 'C', memberships: { A: 0, B: 1 }, outcome: 0 },
    ];
    const tt = buildTruthTable(cases, ['A', 'B'], { freqThreshold: 1 });
    expect(tt.rows.find((r) => r.config === '10')!.outcome).toBe(1);
    expect(tt.rows.find((r) => r.config === '11')!.outcome).toBe('?');
    // 余项 11 在 B 上取 1，符合"预期 B 存在"→ 简易反事实
    const easy = findEasyCounterfactuals(tt.rows, ['A', 'B'], { A: 'present', B: 'present' });
    expect(easy.map((r) => r.config)).toEqual(['11']);
    // 若预期 B 缺失，则余项 11 与预期方向相反 → 不作为简易反事实
    const hard = findEasyCounterfactuals(tt.rows, ['A', 'B'], { A: 'present', B: 'absent' });
    expect(hard).toEqual([]);
    // 未设方向性假设时不纳入任何简易反事实（中间解退化为复杂解）
    expect(findEasyCounterfactuals(tt.rows, ['A', 'B'], {})).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* 3. Lipset 基准数据集全流程                                          */
/* ------------------------------------------------------------------ */

describe('Step 4.2 Lipset 欧洲 18 国基准数据集（算法精度校准）', () => {
  const rows: QcaRawRow[] = lipset.cases.map((c) => ({
    id: c.id,
    label: `${c.id} ${c.name_zh}`,
    values: { ...c.raw },
  }));

  const lipsetConfig: QcaModelConfig = {
    conditions: ['DEV', 'URB', 'LIT', 'IND', 'STB'],
    outcome: 'SURV',
    calibration: {
      method: 'crisp',
      crisp: {
        DEV: { threshold: 550, rule: 'ge' },
        URB: { threshold: 50, rule: 'ge' },
        LIT: { threshold: 75, rule: 'ge' },
        IND: { threshold: 30, rule: 'ge' },
        STB: { threshold: 10, rule: 'ge', reverse: true },
        SURV: { threshold: 0, rule: 'gt' },
      },
    },
    truthTable: { freqThreshold: 1, consistencyThreshold: 0.8, priThreshold: 0.7 },
    expectations: { DEV: 'present', URB: 'present', LIT: 'present', IND: 'present', STB: 'present' },
  };

  const run = runQcaPipeline(rows, lipsetConfig);
  const necessity: NecessityResult = run.necessity;
  const truthTable: TruthTableResult = run.truthTable;
  const solutions: MinimizationResult = run.solutions;

  it('清晰集校准与基准 JSON 中预先计算的 crisp 列完全一致', () => {
    expect(run.excludedCases).toEqual([]);
    expect(run.calibratedCases).toHaveLength(18);
    for (const c of lipset.cases) {
      const calibrated = run.calibratedCases.find((x) => x.id === c.id)!;
      for (const cond of lipset.conditions) {
        expect(calibrated.memberships[cond]).toBe(c.crisp[cond]);
      }
      expect(calibrated.outcome).toBe(c.crisp.SURV);
    }
  });

  it('必要条件：DEV / LIT / STB 一致性为 1.000 且覆盖度合理', () => {
    const byCondition = new Map(necessity.rows.map((r) => [r.condition, r]));
    expect(byCondition.get('DEV')!.consistency).toBeCloseTo(1.0, 10);
    // DEV=1 的案例共 10 个，其中 8 个正向（AU、DE 未存续）→ coverage = 8/10 = 0.8
    expect(byCondition.get('DEV')!.coverage).toBeCloseTo(0.8, 10);
    expect(byCondition.get('LIT')!.consistency).toBeCloseTo(1.0, 10);
    expect(byCondition.get('STB')!.consistency).toBeCloseTo(1.0, 10);
    expect(byCondition.get('IND')!.consistency).toBeCloseTo(0.75, 10);
    expect(byCondition.get('DEV')!.isNecessary).toBe(true);
    expect(byCondition.get('STB')!.isNecessary).toBe(true);
    expect(byCondition.get('~DEV')!.consistency).toBeCloseTo(0, 10);
  });

  it('真值表：9 个观测组态、3 个正向组态、23 个逻辑余项，数值在 [0,1]', () => {
    const observed = truthTable.rows.filter((r) => r.frequency > 0);
    expect(observed).toHaveLength(9);
    expect(truthTable.rows).toHaveLength(32);
    expect(truthTable.positiveRows.map((r) => r.config).sort()).toEqual([
      '10101',
      '10111',
      '11111',
    ]);
    expect(truthTable.remainderRows).toHaveLength(23);
    expect(observed.reduce((s, r) => s + r.frequency, 0)).toBe(18);
    // 清晰集下 PRI 与 raw consistency 相等，正向行均为 1
    for (const r of observed) {
      expect(r.rawConsistency).toBeGreaterThanOrEqual(0);
      expect(r.rawConsistency).toBeLessThanOrEqual(1);
      expect(r.priConsistency).toBeCloseTo(r.rawConsistency, 10);
      if (r.outcome === 1) expect(r.rawConsistency).toBeCloseTo(1, 10);
    }
    const posCases = observed.filter((r) => r.outcome === 1).flatMap((r) => r.cases).sort();
    expect(posCases).toEqual(['BE', 'CZ', 'FI', 'FR', 'IE', 'NL', 'SE', 'UK']);
  });

  it('复杂解：DEV*LIT*IND*STB + DEV*~URB*LIT*STB，解一致性/覆盖度 = 1', () => {
    const complex = solutions.complex;
    expect(complex.paths.map((p) => p.term).sort()).toEqual([
      'DEV*LIT*IND*STB',
      'DEV*~URB*LIT*STB',
    ]);
    expect(complex.solutionConsistency).toBeCloseTo(1, 10);
    expect(complex.solutionCoverage).toBeCloseTo(1, 10);
    for (const p of complex.paths) {
      expect(p.consistency).toBeCloseTo(1, 10);
      expect(p.rawCoverage).toBeGreaterThan(0);
      expect(p.rawCoverage).toBeLessThanOrEqual(1);
      expect(p.uniqueCoverage).toBeGreaterThan(0);
      expect(p.uniqueCoverage).toBeLessThanOrEqual(p.rawCoverage + 1e-12);
    }
  });

  it('简约解：DEV*STB 覆盖全部 8 个正向案例', () => {
    const parsimonious = solutions.parsimonious;
    expect(parsimonious.paths).toHaveLength(1);
    expect(parsimonious.paths[0].term).toBe('DEV*STB');
    expect(parsimonious.paths[0].rawCoverage).toBeCloseTo(1, 10);
    expect(parsimonious.paths[0].uniqueCoverage).toBeCloseTo(1, 10);
    expect(parsimonious.paths[0].consistency).toBeCloseTo(1, 10);
    expect(parsimonious.paths[0].coveredCases.sort()).toEqual(
      ['BE', 'CZ', 'FI', 'FR', 'IE', 'NL', 'SE', 'UK'],
    );
  });

  it('中间解：DEV*LIT*STB，DEV/STB 为核心条件、LIT 为边缘条件', () => {
    const intermediate = solutions.intermediate;
    expect(intermediate.paths).toHaveLength(1);
    const path = intermediate.paths[0];
    expect(path.term).toBe('DEV*LIT*STB');
    expect(path.consistency).toBeCloseTo(1, 10);
    expect(path.rawCoverage).toBeCloseTo(1, 10);

    const roles = Object.fromEntries(path.literals.map((l) => [l.condition, l]));
    expect(roles.DEV.role).toBe('core_present');
    expect(roles.DEV.symbol).toBe('●');
    expect(roles.STB.role).toBe('core_present');
    expect(roles.LIT.role).toBe('peripheral_present');
    expect(roles.LIT.symbol).toBe('•');
    expect(roles.URB.role).toBe('dont_care');
    expect(roles.IND.role).toBe('dont_care');
    expect(intermediate.solutionConsistency).toBeCloseTo(1, 10);
    expect(intermediate.solutionCoverage).toBeCloseTo(1, 10);
  });

  it('打印 Lipset 完整结果（必要条件 + 真值表 + 三类解）', () => {
    console.log('\n========== Lipset 基准数据集结果 ==========');
    console.log('-- 必要条件 --');
    for (const r of necessity.rows) {
      console.log(
        `  ${r.condition.padEnd(5)} cons=${fmt(r.consistency)} cov=${fmt(r.coverage)}${r.isNecessary ? '  ★必要条件' : ''}`,
      );
    }
    console.log('-- 真值表（观测行）--');
    for (const r of truthTable.rows.filter((x) => x.frequency > 0)) {
      console.log(
        `  ${r.config} freq=${String(r.frequency).padStart(2)} raw=${fmt(r.rawConsistency)} PRI=${fmt(r.priConsistency)} out=${r.outcome} cases=${r.cases.join(',')}`,
      );
    }
    console.log('-- 组态解 --');
    printSolution(solutions.complex);
    printSolution(solutions.parsimonious);
    printSolution(solutions.intermediate);

    expect(solutions.intermediate.paths[0].term).toBe('DEV*LIT*STB');
  });
});

/* ------------------------------------------------------------------ */
/* 4. 36 国绿色低碳主数据集实证验证                                    */
/* ------------------------------------------------------------------ */

describe('Step 4.3 全球 36 国绿色低碳主数据集 fsQCA 实证验证', () => {
  const conditions = [
    'rd_gdp',
    'gov_effectiveness',
    'reg_quality',
    'manufacturing_gdp',
    'carbon_policy_score',
  ];

  const rows: QcaRawRow[] = snapshot.countries.map((c) => ({
    id: c.iso3,
    label: `${c.name_zh}(${c.iso3})`,
    values: {
      rd_gdp: c.metrics.rd_gdp,
      gov_effectiveness: c.metrics.gov_effectiveness,
      reg_quality: c.metrics.reg_quality,
      manufacturing_gdp: c.metrics.manufacturing_gdp,
      carbon_policy_score: c.metrics.carbon_policy_score,
      gdp_per_capita: c.metrics.gdp_per_capita,
      carbon_productivity: c.metrics.carbon_productivity,
      renewable_share: c.metrics.renewable_share,
    },
  }));

  function makeConfig(outcome: 'carbon_productivity' | 'renewable_share'): QcaModelConfig {
    return {
      conditions,
      outcome,
      calibration: { method: 'direct', preset: '95/50/5', adjustHalf: true },
      truthTable: { freqThreshold: 1, consistencyThreshold: 0.8, priThreshold: 0.7 },
      expectations: Object.fromEntries(conditions.map((c) => [c, 'present'])) as QcaModelConfig['expectations'],
    };
  }

  it('数据快照真实缺失情况：仅摩洛哥（MAR）缺失研发投入 rd_gdp，清单删除不伪造', () => {
    const coreMetrics = [
      'co2_per_gdp',
      'renewable_share',
      'rd_gdp',
      'gov_effectiveness',
      'reg_quality',
      'gdp_per_capita',
      'carbon_productivity',
    ];
    const missing: Record<string, string[]> = {};
    for (const key of coreMetrics) {
      const ids = snapshot.countries.filter((c) => c.metrics[key] === null || c.metrics[key] === undefined).map((c) => c.iso3);
      if (ids.length > 0) missing[key] = ids;
    }
    expect(snapshot.countries).toHaveLength(36);
    expect(missing).toEqual({ rd_gdp: ['MAR'] });
    // 确认快照记录了真实数据访问来源（v2 API 不可用时回退官方 Data360）
    expect(Object.keys(snapshot.data_access).length).toBeGreaterThanOrEqual(6);
  });

  it('国家碳生产率 (Y)：完整 fsQCA 流程产出 2 条高一致性组态路径', () => {
    const run = runQcaPipeline(rows, makeConfig('carbon_productivity'));
    expect(run.calibratedCases).toHaveLength(35);
    expect(run.excludedCases).toEqual(['MAR']);

    // 校准结果均位于 (0,1)，无恰好 0.5，无 NaN
    for (const c of run.calibratedCases) {
      for (const v of [...conditions, 'carbon_productivity']) {
        const m = v === 'carbon_productivity' ? c.outcome : c.memberships[v];
        expect(Number.isFinite(m)).toBe(true);
        expect(m).toBeGreaterThan(0);
        expect(m).toBeLessThan(1);
        expect(m).not.toBe(0.5);
      }
    }

    const { truthTable, solutions, necessity } = run;
    expect(truthTable.rows).toHaveLength(32);
    expect(truthTable.positiveRows).toHaveLength(3);
    expect(truthTable.positiveRows.map((r) => r.config).sort()).toEqual([
      '00001',
      '01111',
      '11111',
    ]);
    // 必要条件无 ≥ 0.90（最高为碳政策强度 0.880）
    expect(necessity.necessary).toEqual([]);
    expect(necessity.rows.every((r) => r.consistency < 0.9)).toBe(true);

    const intermediate = solutions.intermediate;
    expect(intermediate.paths.length).toBeGreaterThanOrEqual(2);
    expect(intermediate.paths.length).toBeLessThanOrEqual(4);
    expect(intermediate.paths.map((p) => p.term).sort()).toEqual([
      'gov_effectiveness*reg_quality*manufacturing_gdp*carbon_policy_score',
      '~gov_effectiveness*~reg_quality*~manufacturing_gdp*carbon_policy_score',
    ]);
    for (const p of intermediate.paths) {
      expect(p.consistency).toBeGreaterThanOrEqual(0.8);
      expect(p.rawCoverage).toBeGreaterThan(0);
      expect(p.rawCoverage).toBeLessThanOrEqual(1);
      expect(p.uniqueCoverage).toBeGreaterThan(0);
    }
    expect(intermediate.solutionConsistency).toBeCloseTo(0.894, 2);
    expect(intermediate.solutionCoverage).toBeCloseTo(0.655, 2);
    expect(intermediate.solutionPRI).toBeCloseTo(0.793, 2);

    // 宪法解与简约解路径数量与指标
    expect(solutions.complex.paths).toHaveLength(2);
    expect(solutions.parsimonious.paths.map((p) => p.term).sort()).toEqual([
      'reg_quality*manufacturing_gdp*carbon_policy_score',
      '~gov_effectiveness*carbon_policy_score',
    ]);
    expect(solutions.parsimonious.solutionConsistency).toBeCloseTo(0.873, 2);

    // 路径角色：第一条中 reg_quality / manufacturing / policy 为核心存在条件
    const p1 = intermediate.paths.find((p) => p.term.startsWith('gov_effectiveness'))!;
    expect(p1.literals.find((l) => l.condition === 'gov_effectiveness')!.role).toBe('peripheral_present');
    expect(p1.literals.find((l) => l.condition === 'reg_quality')!.role).toBe('core_present');
    expect(p1.literals.find((l) => l.condition === 'manufacturing_gdp')!.role).toBe('core_present');
    expect(p1.literals.find((l) => l.condition === 'carbon_policy_score')!.role).toBe('core_present');
    const p2 = intermediate.paths.find((p) => p.term.startsWith('~gov_effectiveness'))!;
    expect(p2.literals.find((l) => l.condition === 'gov_effectiveness')!.role).toBe('core_absent');
    expect(p2.literals.find((l) => l.condition === 'reg_quality')!.role).toBe('peripheral_absent');
    expect(p2.literals.find((l) => l.condition === 'carbon_policy_score')!.role).toBe('core_present');

    // 唯一覆盖度：SolCov(P) - SolCov(P \ {p_j})（模糊重叠路径下严格小于 rawCoverage）
    expect(p1.uniqueCoverage).toBeCloseTo(0.303, 2);
    expect(p2.uniqueCoverage).toBeCloseTo(0.141, 2);
    expect(p1.uniqueCoverage).toBeLessThan(p1.rawCoverage);
    expect(p2.uniqueCoverage).toBeLessThan(p2.rawCoverage);

    // 打印结果
    console.log('\n========== 主数据集：国家碳生产率 (Y) ==========');
    console.log(`有效样本 ${run.calibratedCases.length} 国；剔除 ${run.excludedCases.join(',')}（rd_gdp 缺失）`);
    console.log('-- 必要条件 --');
    for (const r of [...necessity.rows].sort((a, b) => b.consistency - a.consistency)) {
      console.log(
        `  ${r.condition.padEnd(22)} cons=${fmt(r.consistency)} cov=${fmt(r.coverage)}${r.isNecessary ? '  ★必要条件' : ''}`,
      );
    }
    console.log('-- 真值表（观测行）--');
    for (const r of truthTable.rows.filter((x) => x.frequency > 0)) {
      console.log(
        `  ${r.config} freq=${String(r.frequency).padStart(2)} raw=${fmt(r.rawConsistency)} PRI=${fmt(r.priConsistency)} out=${r.outcome} | ${r.cases.join(',')}`,
      );
    }
    console.log('-- 组态解 --');
    printSolution(solutions.complex);
    printSolution(solutions.parsimonious);
    printSolution(solutions.intermediate);
  });

  it('可再生能源占比（备选 Y）：完整 fsQCA 流程产出 2 条高一致性组态路径', () => {
    const run = runQcaPipeline(rows, makeConfig('renewable_share'));
    expect(run.calibratedCases).toHaveLength(35);
    expect(run.excludedCases).toEqual(['MAR']);

    const { truthTable, solutions, necessity } = run;
    expect(truthTable.rows).toHaveLength(32);
    expect(truthTable.positiveRows.map((r) => r.config).sort()).toEqual(['00000', '00001', '01101']);
    expect(necessity.necessary).toEqual([]);

    const intermediate = solutions.intermediate;
    expect(intermediate.paths.length).toBeGreaterThanOrEqual(2);
    expect(intermediate.paths.length).toBeLessThanOrEqual(4);
    expect(intermediate.paths.map((p) => p.term).sort()).toEqual([
      '~rd_gdp*gov_effectiveness*reg_quality*~manufacturing_gdp*carbon_policy_score',
      '~rd_gdp*~gov_effectiveness*~reg_quality*~manufacturing_gdp',
    ]);
    for (const p of intermediate.paths) {
      expect(p.consistency).toBeGreaterThanOrEqual(0.8);
      expect(p.rawCoverage).toBeGreaterThan(0);
      expect(p.rawCoverage).toBeLessThanOrEqual(1);
    }
    expect(intermediate.solutionConsistency).toBeCloseTo(0.887, 2);
    expect(intermediate.solutionCoverage).toBeCloseTo(0.519, 2);
    expect(intermediate.solutionPRI).toBeCloseTo(0.735, 2);

    // 简约解与中间解对比：~gdp 等核心缺失条件
    expect(solutions.parsimonious.paths.map((p) => p.term).sort()).toEqual([
      '~rd_gdp*~manufacturing_gdp*carbon_policy_score',
      '~reg_quality*~manufacturing_gdp*~carbon_policy_score',
    ]);

    console.log('\n========== 主数据集：可再生能源占比（备选 Y） ==========');
    console.log(`有效样本 ${run.calibratedCases.length} 国；剔除 ${run.excludedCases.join(',')}（rd_gdp 缺失）`);
    console.log('-- 真值表（观测行）--');
    for (const r of truthTable.rows.filter((x) => x.frequency > 0)) {
      console.log(
        `  ${r.config} freq=${String(r.frequency).padStart(2)} raw=${fmt(r.rawConsistency)} PRI=${fmt(r.priConsistency)} out=${r.outcome} | ${r.cases.join(',')}`,
      );
    }
    console.log('-- 组态解 --');
    printSolution(solutions.complex);
    printSolution(solutions.parsimonious);
    printSolution(solutions.intermediate);
  });

  it('唯一覆盖度：多路径模糊集解满足 UniqueCov ≤ RawCov，重叠时严格小于', () => {
    for (const outcome of ['carbon_productivity', 'renewable_share'] as const) {
      const run = runQcaPipeline(rows, makeConfig(outcome));
      const solution = run.solutions.intermediate;
      expect(solution.paths.length).toBeGreaterThan(1);
      const sumRaw = solution.paths.reduce((sum, p) => sum + p.rawCoverage, 0);
      const hasOverlap = sumRaw > solution.solutionCoverage + 1e-12;
      expect(hasOverlap).toBe(true);
      for (const p of solution.paths) {
        expect(p.uniqueCoverage).toBeGreaterThanOrEqual(0);
        expect(p.uniqueCoverage).toBeLessThanOrEqual(p.rawCoverage + 1e-12);
        if (hasOverlap) {
          expect(p.uniqueCoverage).toBeLessThan(p.rawCoverage);
        }
      }
    }
  });

  it('一键稳健性检验：阈值 +0.05 与锚点 90/50/10 给出子集关系与摘要', () => {
    const renewableReport = checkRobustness(rows, makeConfig('renewable_share'));
    expect(renewableReport.checks).toHaveLength(2);
    const [thresholdCheck, anchorCheck] = renewableReport.checks;
    expect(thresholdCheck.kind).toBe('consistency_threshold');
    expect(thresholdCheck.parameterChange).toContain('0.8');
    expect(thresholdCheck.parameterChange).toContain('0.85');
    expect(thresholdCheck.commonPaths.sort()).toEqual(
      [
        '~rd_gdp*gov_effectiveness*reg_quality*~manufacturing_gdp*carbon_policy_score',
        '~rd_gdp*~gov_effectiveness*~reg_quality*~manufacturing_gdp',
      ].sort(),
    );
    expect(thresholdCheck.altSubsetBaselineConsistency).toBeCloseTo(1, 10);
    expect(thresholdCheck.robust).toBe(true);
    expect(anchorCheck.kind).toBe('calibration_anchors');
    expect(anchorCheck.parameterChange).toContain('90/50/10');
    expect(anchorCheck.subsetRelation).toBe('alternative_subset_baseline');
    expect(anchorCheck.robust).toBe(true);
    expect(renewableReport.overallRobust).toBe(true);
    expect(renewableReport.summary).toContain('通过');

    const carbonReport = checkRobustness(rows, makeConfig('carbon_productivity'));
    expect(carbonReport.checks).toHaveLength(2);
    expect(carbonReport.checks[0].robust).toBe(true);
    expect(carbonReport.checks[0].subsetRelation).toBe('equal');
    expect(carbonReport.checks[1].subsetRelation).toBe('baseline_subset_alternative');
    // 碳生产率解在锚点切换后由 2 条扩展为 3 条，如实判定为需谨慎解释
    expect(carbonReport.checks[1].alternativePathTerms).toHaveLength(3);
    expect(carbonReport.checks[1].robust).toBe(false);
    expect(carbonReport.overallRobust).toBe(false);

    console.log('\n========== 一键稳健性检验 ==========');
    console.log('碳生产率：', carbonReport.summary);
    for (const c of carbonReport.checks) console.log('  -', c.summary);
    console.log('可再生能源：', renewableReport.summary);
    for (const c of renewableReport.checks) console.log('  -', c.summary);
  });
});
