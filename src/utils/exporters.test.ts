import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkRobustness, runQcaPipeline, type QcaRawRow } from '../engine';
import { OFFLINE_POLICY_EXAMPLES, tierForScore } from './aiClient';
import { computeCleanMatrix } from './cleaning';
import { adaptGlobalDataset } from './dataset';
import {
  buildLatexTable,
  buildMarkdownReport,
  buildPolicyMapSvg,
  buildRaginTableSvg,
  buildReproducePackage,
  type CountryNameMap,
  type ExportModelConfig,
  type RaginExportParams,
  type ReportExportParams,
} from './exporters';
import { buildCompositeFigureSvg } from './compositeFigureExporter';
import { buildPathMechanismSummary } from './pathProjection';

const snapshot = JSON.parse(
  readFileSync(resolve(process.cwd(), 'public/data/policy_snapshot.json'), 'utf8'),
);
const dataset = adaptGlobalDataset(snapshot);

const conditions = [
  'rd_gdp',
  'gov_effectiveness',
  'reg_quality',
  'manufacturing_gdp',
  'carbon_policy_score',
];
const outcome = 'carbon_productivity';

const includedIds = new Set(dataset.countries.map((c) => c.id));
const clean = computeCleanMatrix({
  dataset,
  includedIds,
  variables: dataset.variables,
  strategy: 'mrv',
  manualEdits: {},
});
const rawRows: QcaRawRow[] = clean.rows.map((row) => {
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

const config: ExportModelConfig = {
  outcome,
  conditions,
  method: 'direct',
  preset: '95/50/5',
  adjustHalf: true,
  freqThreshold: 1,
  consistencyThreshold: 0.8,
  priThreshold: 0.7,
  expectations: Object.fromEntries(conditions.map((c) => [c, 'present'])) as Record<
    string,
    'present' | 'absent' | 'none'
  >,
  solutionType: 'intermediate',
};

const result = runQcaPipeline(rawRows, {
  conditions,
  outcome,
  calibration: { method: 'direct', preset: '95/50/5', adjustHalf: true },
  truthTable: { freqThreshold: 1, consistencyThreshold: 0.8, priThreshold: 0.7 },
  expectations: config.expectations,
});
const solution = result.solutions.intermediate;
const variableById = new Map(dataset.variables.map((v) => [v.id, v]));
const countryNames: CountryNameMap = {};
for (const country of dataset.countries) {
  countryNames[country.id] = { nameZh: country.nameZh, iso3: country.iso3 };
}
const robustness = checkRobustness(rawRows, {
  conditions,
  outcome,
  calibration: { method: 'direct', preset: '95/50/5', adjustHalf: true },
  truthTable: { freqThreshold: 1, consistencyThreshold: 0.8, priThreshold: 0.7 },
  expectations: config.expectations,
});

const raginParams: RaginExportParams = {
  solution,
  conditions,
  variableById,
  countryNames,
  solutionType: 'intermediate',
  outcomeLabel: 'Carbon Productivity (Y)',
  sampleSize: 35,
  thresholds: {
    freqThreshold: config.freqThreshold,
    consistencyThreshold: config.consistencyThreshold,
    priThreshold: config.priThreshold,
  },
  methodLabel: 'fsQCA direct method (95/50/5 percentiles)',
};

const reportParams: ReportExportParams = {
  dataset,
  config,
  result,
  solution,
  variableById,
  countryNames,
  clean,
  strategy: 'mrv',
  strategyLabel: 'MRV 原始快照',
  manualEdits: {},
  robustness,
  generatedAt: '2026-12-20T00:00:00.000Z',
};

describe('论文级导出引擎', () => {
  it('LaTeX booktabs 三线表符合顶刊规范（分组表头、粗斜体列头、唯一规则线与表注）', () => {
    const tex = buildLatexTable(raginParams);
    expect(tex.length).toBeGreaterThan(500);
    for (const token of [
      '\\begin{table}',
      '\\begin{tabular}{lcc}',
      '\\caption{Configurational paths for Carbon Productivity (Y) (Intermediate solution)}',
      '\\toprule',
      '\\multicolumn{2}{c}{\\textbf{Outcome: Carbon Productivity (Y)}}',
      '\\cmidrule(lr){2-3}',
      'Conditions & \\textbf{\\textit{H1}} & \\textbf{\\textit{H2}} \\\\',
      '\\midrule',
      '\\bottomrule',
      '\\addlinespace[6pt]',
      '\\end{tabular}',
      '\\end{table}',
      '\\Large$\\bullet$',
      '\\Large$\\otimes$',
      '\\oslash',
      'Consistency',
      'Raw Coverage',
      'Unique Coverage',
      'PRI',
      'Solution Consistency & \\multicolumn{2}{c}{0.894}',
      'Solution Coverage & \\multicolumn{2}{c}{0.655}',
      'Solution PRI & \\multicolumn{2}{c}{0.793}',
      'Typical cases (ISO3)',
      '\\footnotesize',
      '\\textit{Note:}',
      '$N = 35$ cases',
      'Frequency threshold $\\ge 1$',
      'fsQCA direct method (95/50/5 percentiles)',
      'H1',
      'H2',
    ]) {
      expect(tex).toContain(token);
    }
    // 仅保留 3 条主横线 + 1 条分组短线，无 \hline / 多余 \midrule
    expect((tex.match(/\\toprule\b/g) ?? []).length).toBe(1);
    expect((tex.match(/\\midrule\b/g) ?? []).length).toBe(1);
    expect((tex.match(/\\bottomrule\b/g) ?? []).length).toBe(1);
    expect((tex.match(/\\cmidrule\(lr\)/g) ?? []).length).toBe(1);
    expect(tex).not.toMatch(/\\hline/);
    // 内置英文数据集输出纯 ASCII，可直接在 Overleaf 以 pdfLaTeX + booktabs 零报错编译
    expect(tex).not.toMatch(/[^\x00-\x7F]/);
    expect(tex).not.toMatch(/NaN|undefined/);
  });

  it('Ragin 符号表 SVG 为纯白底衬线三线表，含表题/分组短线/表注且不含界面交互元素', () => {
    const built = buildRaginTableSvg(raginParams);
    expect(built.width).toBeGreaterThanOrEqual(680);
    expect(built.height).toBeGreaterThan(300);
    expect(built.svg.startsWith('<?xml')).toBe(true);
    expect(built.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(built.svg).toContain('width="' + built.width + '"');
    expect(built.svg).toContain('fill="#FFFFFF"');
    expect(built.svg).toContain('font-family="Georgia');
    for (const token of [
      'TABLE 1',
      'Configurational paths for Carbon Productivity (Y) (Intermediate solution)',
      'Outcome: Carbon Productivity (Y)',
      'Conditions',
      'H1',
      'H2',
      'font-weight="700"',
      'font-style="italic"',
      'Consistency',
      'Raw Coverage',
      'Unique Coverage',
      'PRI',
      'Solution Consistency',
      'Solution Coverage',
      'Solution PRI',
      '0.894',
      '0.655',
      '0.793',
      'Note:',
      'N = 35 cases',
      'Frequency threshold ≥ 1',
      '⊘ peripheral condition absent',
      'font-variant-numeric: tabular-nums',
    ]) {
      expect(built.svg).toContain(token);
    }
    // 严格 3 条主横线 + 1 条分组短线，样式与线宽符合规范
    expect((built.svg.match(/data-rule="/g) ?? []).length).toBe(4);
    expect(built.svg).toMatch(/stroke="#111827" stroke-width="1\.5" data-rule="top"/);
    expect(built.svg).toMatch(/stroke="#111827" stroke-width="1\.5" data-rule="bottom"/);
    expect(built.svg).toMatch(/stroke="#111827" stroke-width="0\.8" data-rule="midrule"/);
    expect(built.svg).toMatch(/stroke="#374151" stroke-width="0\.8" data-rule="cmidrule"/);
    // 无旧版行分隔线、无交互按钮
    expect(built.svg).not.toContain('#F0ECE4');
    expect(built.svg).not.toContain('<button');
    expect(built.svg).not.toContain('#2B5B84');
    expect(built.svg).not.toMatch(/NaN|undefined/);
  });

  it('顶刊复合边际分布图 SVG 为 1680×780 双子图并含真实统计量与无 NaN 坐标', () => {
    const built = buildCompositeFigureSvg({
      solution,
      cases: result.calibratedCases,
      conditions,
      variableById,
      countryNames,
      solutionType: 'intermediate',
      outcomeLabel: 'Carbon Productivity (Y)',
      datasetTitle: dataset.titleZh,
      calibrationLabel: 'fsQCA direct calibration (95/50/5 percentiles, 0.5 → 0.501)',
      thresholds: raginParams.thresholds,
      methodLabel: 'fsQCA direct method (95/50/5 percentiles)',
      robustness,
      necessity: result.necessity,
    });
    expect(built.width).toBe(1680);
    expect(built.height).toBe(780);
    expect(built.svg.startsWith('<?xml')).toBe(true);
    expect(built.svg).toContain('<svg');
    expect(built.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(built.svg).toContain('width="1680"');
    expect(built.svg).toContain('height="780"');
    expect(built.svg).toContain('fill="#FFFFFF"');
    expect(built.svg).toContain('font-family="Georgia');
    expect(built.svg).toContain('tabular-nums');
    expect(built.svg).toContain('(a)');
    expect(built.svg).toContain('(b)');
    expect(built.svg).toContain('(a) H1: Institutional &amp; Policy Synergy');
    expect(built.svg).toContain('(b) H2: Policy-Led Catch-Up');
    for (const path of solution.paths.slice(0, 2)) {
      expect(built.svg).toContain(path.consistency.toFixed(3));
      expect(built.svg).toContain(path.rawCoverage.toFixed(3));
      expect(built.svg).toContain(path.uniqueCoverage.toFixed(3));
      expect(built.svg).toContain(path.priConsistency.toFixed(3));
    }
    for (const token of [
      '0.885',
      '0.514',
      '0.929',
      '0.352',
      'Consistency',
      'Raw Cov',
      'Unique Cov',
      'PRI',
      'n = 35',
      'ΔCons',
      'ΔCov',
      'CE-FDH ceiling',
      'Typical cases',
      'μ(Y) ≥ 0.5',
      '95% / IQR',
      'Residual',
      'fsQCA direct calibration (95/50/5 percentiles, 0.5 → 0.501)',
      '#1B6B56',
      '#2B5B84',
      '#C47335',
      '#8A96A3',
      'rgba(27, 107, 86, 0.20)',
      'rgba(43, 91, 132, 0.20)',
    ]) {
      expect(built.svg).toContain(token);
    }
    expect(built.svg).not.toContain('<button');
    expect(built.svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('仅 1 条路径时复合图左图渲染最高必要条件 NCA、右图渲染中间解总体充分性', () => {
    const singleSolution = { ...solution, paths: solution.paths.slice(0, 1) };
    const built = buildCompositeFigureSvg({
      solution: singleSolution,
      cases: result.calibratedCases,
      conditions,
      variableById,
      countryNames,
      solutionType: 'intermediate',
      outcomeLabel: 'Carbon Productivity (Y)',
      datasetTitle: dataset.titleZh,
      thresholds: raginParams.thresholds,
      methodLabel: 'fsQCA direct method (95/50/5 percentiles)',
      robustness,
      necessity: result.necessity,
    });
    expect(built.width).toBe(1680);
    expect(built.height).toBe(780);
    expect(built.svg).toContain('(a) NCA:');
    expect(built.svg).toContain('(b) Solution: Overall Sufficiency');
    expect(built.svg).toContain('Necessity threshold');
    expect(built.svg).toContain('Coverage');
    expect(built.svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('Markdown 实证草稿覆盖样本、锚点、必要条件、Ragin 表、典型案例、政策链接与稳健性', () => {
    const md = buildMarkdownReport(reportParams);
    expect(md).toContain('# PoliQCA 实证结果草稿');
    expect(md).toContain('## 1. 样本与数据清洗说明');
    expect(md).toContain('## 2. 校准锚点');
    expect(md).toContain('## 3. 单项必要条件检验');
    expect(md).toContain('## 4. Ragin / Fiss 组态符号表');
    expect(md).toContain('## 5. 路径覆盖的典型案例与官方政策链接');
    expect(md).toContain('## 6. 稳健性检验结论');
    expect(md).toContain('35');
    expect(md).toContain('MAR');
    expect(md).toContain('0.894');
    expect(md).toContain('0.655');
    expect(md).toContain('0.793');
    expect(md).toContain('gov_effectiveness*reg_quality*manufacturing_gdp*carbon_policy_score');
    expect(md).toContain('https://www.government.se');
    expect(md).toContain('稳健');
    expect(md).not.toMatch(/NaN|undefined/);
  });

  it('复现数据包 JSON 可解析且包含清洗样本、人工修订、校准参数、真值表与解集合', () => {
    const raw = buildReproducePackage(reportParams);
    const pkg = JSON.parse(raw);
    expect(pkg.schema_version).toBe('1.0.0');
    expect(pkg.dataset.id).toBe(dataset.id);
    expect(pkg.cleaning.rows).toHaveLength(36);
    expect(pkg.cleaning.rows[0].raw).toBeTruthy();
    expect(pkg.cleaning.rows[0].cleaned).toBeTruthy();
    expect(pkg.cleaning.manual_edits).toEqual({});
    expect(pkg.model.outcome).toBe(outcome);
    expect(pkg.model.conditions).toEqual(conditions);
    expect(pkg.model.complete_case_ids).toHaveLength(35);
    expect(pkg.model.excluded_case_ids).toEqual(['MAR']);
    expect(pkg.model.calibration.resolved.rd_gdp.anchors).toBeTruthy();
    expect(pkg.truth_table.rows).toHaveLength(32);
    expect(pkg.solutions.intermediate.paths).toHaveLength(2);
    expect(pkg.solutions.parsimonious.paths.length).toBeGreaterThan(0);
    expect(pkg.robustness.checks).toHaveLength(2);
    expect(pkg.robustness.overall_robust).toBe(false);
  });

  it('2D 论文组态地图 SVG 使用 Equal Earth 投影、仅绘海岸线并高亮对应国家', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const fileName = url.split('/').pop() ?? 'world-coastline.topo.json';
      const text = readFileSync(resolve(process.cwd(), 'public/data', fileName), 'utf8');
      return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    try {
      const all = await buildPolicyMapSvg({
        dataset,
        solution,
        solutionType: 'intermediate',
        selection: 'all',
        cases: result.calibratedCases,
        conditions,
        variableById,
        countryNames,
        outcomeLabel: '国家碳生产率',
        thresholds: {
          freqThreshold: 1,
          consistencyThreshold: 0.8,
          priThreshold: 0.7,
        },
        methodLabel: 'fsQCA direct (95/50/5)',
      });
      expect(all.width).toBe(960);
      expect(all.height).toBeGreaterThan(560);
      expect(all.svg.startsWith('<?xml')).toBe(true);
      expect(all.svg).toContain('Equal Earth');
      expect(all.svg).toContain('Coastline only');
      expect(all.svg).toContain('<path d="M');
      expect(all.svg).toContain('fill="#FFFFFF"');
      expect(all.svg).toContain('H1');
      expect(all.svg).toContain('H2');
      expect(all.svg).toContain('SWE');
      expect(all.svg).toContain('ESP');
      expect(all.svg).toContain('Solution Consistency = 0.894');
      expect(all.svg).not.toMatch(/NaN|undefined/);
      // 仅陆地整体轮廓（1 条主 land path + 圆形点位），不绘制内部国界
      expect((all.svg.match(/<path /g) ?? []).length).toBe(1);

      const single = await buildPolicyMapSvg({
        dataset,
        solution,
        solutionType: 'intermediate',
        selection: 0,
        cases: result.calibratedCases,
        conditions,
        variableById,
        countryNames,
      });
      expect(single.svg).toContain('H1');
      expect(single.svg).not.toContain('H2');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('本地规则机制摘要基于真实路径指标生成且不编造数值', () => {
    const single = buildPathMechanismSummary({
      solution,
      selection: 0,
      cases: result.calibratedCases,
      conditions,
      variableById,
      countryNames,
      outcomeName: '国家碳生产率',
    });
    expect(single).toContain('H1');
    expect(single).toContain('0.885');
    expect(single).toContain('0.303');
    expect(single).toContain('瑞士');
    expect(single).not.toMatch(/NaN|undefined/);

    const all = buildPathMechanismSummary({
      solution,
      selection: 'all',
      cases: result.calibratedCases,
      conditions,
      variableById,
      countryNames,
    });
    expect(all).toContain('总体解');
    expect(all).toContain('0.894');
    expect(all).toContain('H2');
    expect(all).not.toMatch(/NaN|undefined/);
  });

  it('离线政策编码示例与 5 档量表分档保持一致', () => {
    expect(OFFLINE_POLICY_EXAMPLES.map((e) => e.countryId)).toEqual(['SWE', 'CHN', 'BRA']);
    for (const example of OFFLINE_POLICY_EXAMPLES) {
      expect(example.result.score).toBeGreaterThanOrEqual(0);
      expect(example.result.score).toBeLessThanOrEqual(100);
      expect(example.result.tier).toBe(tierForScore(example.result.score));
      expect(example.result.evidence.length).toBeGreaterThan(20);
      expect(example.result.rationale.length).toBeGreaterThan(10);
    }
    expect(tierForScore(0)).toContain('Tier 1');
    expect(tierForScore(50)).toContain('Tier 3');
    expect(tierForScore(100)).toContain('Tier 5');
  });
});
