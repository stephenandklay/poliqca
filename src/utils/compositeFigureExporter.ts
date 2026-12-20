/**
 * 顶刊复合边际分布图导出（Elsevier / Decision Support Systems 风格）：
 * 1680 × 780 纯白画布，左右双子图 (a)/(b) 并排；每个子图由
 * 顶部边际条、中央黑框主图、右侧竖向边际条与底部残差条四块精密对齐面板组成。
 * 所有统计量（Consistency / Raw Cov / Unique Cov / PRI / 稳健性 Δ /
 * 高斯核密度 KDE / CE-FDH 阶梯上限线）均取自当前真实计算，绝不编造。
 */

import {
  analyzeNecessity,
  pathMembership,
  type NecessityResult,
  type QcaCase,
  type RobustnessReport,
  type Solution,
  type SolutionPath,
  type SolutionType,
} from '../engine';
import type { VariableDef } from './dataset';
import {
  escapeXml,
  type CountryNameMap,
  type ExportThresholds,
  type SvgBuildResult,
} from './exporters';

export interface CompositeFigureParams {
  solution: Solution;
  cases: QcaCase[];
  conditions: string[];
  variableById: Map<string, VariableDef>;
  countryNames?: CountryNameMap;
  solutionType: SolutionType;
  outcomeLabel?: string;
  datasetTitle?: string;
  calibrationLabel?: string;
  thresholds?: ExportThresholds;
  methodLabel?: string;
  robustness?: RobustnessReport | null;
  necessity?: NecessityResult | null;
}

export const COMPOSITE_FIGURE_WIDTH = 1680;
export const COMPOSITE_FIGURE_HEIGHT = 780;

const SERIF_FONT_ATTR = "Georgia, 'Times New Roman', 'Noto Serif CJK SC', serif";
const INK = '#1E242B';
/** 路径 H1 / 主充分性：深松绿（与全站 H1 一致） */
const PINE = '#1B6B56';
/** 路径 H2 / 高结果对照：静谧藏青（与全站 H2 一致） */
const NAVY = '#2B5B84';
/** CE-FDH 参考线 / 对比基线：低饱和陶土琥珀 */
const CLAY = '#C47335';
/** 非典型 / 背景点与参考点缀：石板灰 */
const SLATE = '#8A96A3';
const HIGH_GROUP_COLOR = NAVY;
const LOW_GROUP_COLOR = PINE;
/** 各主色对应的半透明填充（严格对齐全站 H1 / H2 透明度 0.20） */
const PINE_SOFT_FILL = 'rgba(27, 107, 86, 0.20)';
const NAVY_SOFT_FILL = 'rgba(43, 91, 132, 0.20)';
const CLAY_SOFT_FILL = 'rgba(196, 115, 53, 0.20)';
const SLATE_SOFT_FILL = 'rgba(138, 150, 163, 0.18)';

/* 画布与子图几何（左右严格镜像对齐） */
const W = COMPOSITE_FIGURE_WIDTH;
const H = COMPOSITE_FIGURE_HEIGHT;
const PAD_X = 26;
const SUB_GAP = 40;
const SUB_W = (W - PAD_X * 2 - SUB_GAP) / 2;
const MAIN_X_OFF = 50;
const MAIN_W = 520;
const TOP_Y = 28;
const TOP_H = 90;
const MAIN_Y = 130;
const MAIN_H = 360;
const RIGHT_GAP = 10;
const RIGHT_W = 106;
const RESIDUAL_Y = 552;
const RESIDUAL_H = 110;
const TITLE_Y = 708;
const FOOTNOTE_Y = 754;
/** 主图 y 域上下留白，避免 μ(Y) ≈ 1（如 URY）贴近顶边或被裁切 */
const Y_DOMAIN_PAD = 0.05;

const GRID_STEPS = 100;
const BIN_COUNT = 16;

interface FigurePoint {
  id: string;
  iso3: string;
  x: number;
  y: number;
  highlight: boolean;
}

interface StatRow {
  label: string;
  value: string;
}

interface PanelSpec {
  key: string;
  title: string;
  header: string;
  xAxisLabel: string;
  accent: string;
  softFill: string;
  points: FigurePoint[];
  statRows: StatRow[];
  footLines: string[];
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function clampSigned(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1, Math.min(1, value));
}

function f2(value: number): string {
  return (Number.isFinite(value) ? value : 0).toFixed(2);
}

function fixed(value: number, digits = 3): string {
  return Number.isFinite(value) ? value.toFixed(digits) : '—';
}

function signed3(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(3)}`;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * clamp01(q);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/** 约 15 行高斯核密度估计（Silverman 自适应带宽，边界不折叠） */
function gaussianKde(values: number[], grid: number[]): number[] {
  if (values.length === 0) return grid.map(() => 0);
  const n = values.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / n;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, n - 1);
  const sd = Math.sqrt(Math.max(0, variance));
  const bw = Math.max(0.055, Math.min(0.16, 1.06 * (sd || 0.18) * Math.pow(n, -0.2)));
  const norm = 1 / (n * bw * Math.sqrt(2 * Math.PI));
  return grid.map((gx) =>
    values.reduce((sum, value) => {
      const z = (gx - value) / bw;
      return sum + Math.exp(-0.5 * z * z);
    }, 0) * norm,
  );
}

function histogramDensity(values: number[], binCount: number): number[] {
  const bins = new Array<number>(binCount).fill(0);
  for (const value of values) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor(clamp01(value) * binCount)));
    bins[idx] += 1;
  }
  const total = values.length || 1;
  return bins.map((count) => count / (total * (1 / binCount)));
}

function buildEnvelope(points: FigurePoint[]): Array<{
  x: number;
  mean: number;
  lo: number;
  hi: number;
}> {
  const bw = 0.18;
  const out: Array<{ x: number; mean: number; lo: number; hi: number }> = [];
  for (let i = 0; i <= 80; i += 1) {
    const gx = i / 80;
    let sw = 0;
    let sy = 0;
    let sy2 = 0;
    for (const p of points) {
      const z = (p.x - gx) / bw;
      const weight = Math.exp(-0.5 * z * z);
      sw += weight;
      sy += weight * p.y;
      sy2 += weight * p.y * p.y;
    }
    const mean = sw > 0 ? sy / sw : 0;
    const variance = sw > 0 ? Math.max(0, sy2 / sw - mean * mean) : 0;
    const band = Math.min(0.28, Math.max(0.04, Math.sqrt(variance) * 0.7));
    out.push({
      x: gx,
      mean: clamp01(mean),
      lo: clamp01(mean - band),
      hi: clamp01(mean + band),
    });
  }
  return out;
}

function buildCefdh(points: FigurePoint[]): Array<{ x: number; y: number }> {
  if (points.length === 0) return [];
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const out: Array<{ x: number; y: number }> = [];
  let runningMax = 0;
  let i = 0;
  while (i < sorted.length) {
    const x = sorted[i].x;
    let yMax = runningMax;
    while (i < sorted.length && sorted[i].x === x) {
      yMax = Math.max(yMax, sorted[i].y);
      i += 1;
    }
    runningMax = yMax;
    out.push({ x, y: yMax });
  }
  return out;
}

/**
 * 严格从当前求解路径的真实文字条件推导英文标题：
 * 同一套条件在 Y1 / Y2 等不同结果变量下会得到不同组态名称，
 * 不再复用固定文案；编号始终由当前路径在解中的真实序号（H1 / H2）绑定。
 */
function englishPathTitle(path: SolutionPath, index: number): string {
  const has = (condition: string, present: boolean) =>
    path.literals.some((literal) => literal.condition === condition && literal.present === present);
  const hasPolicy = has('carbon_policy_score', true);
  const hasNoPolicy = has('carbon_policy_score', false);
  const hasInstitution = has('gov_effectiveness', true) || has('reg_quality', true);
  const hasWeakInstitution =
    has('gov_effectiveness', false) || has('reg_quality', false);
  const rdPresent = has('rd_gdp', true);
  const lowRd = has('rd_gdp', false) && !rdPresent;
  const mfgPresent = has('manufacturing_gdp', true);
  const noMfg = has('manufacturing_gdp', false) && !mfgPresent;

  if (hasPolicy && hasInstitution) {
    if (rdPresent) return 'R&D–Policy Synergy';
    if (lowRd && noMfg) return 'Low-R&D Institutional & Policy Synergy';
    if (lowRd) return 'Low-R&D Institutional Policy Synergy';
    if (noMfg) return 'Institutional & Policy Synergy without Manufacturing';
    return 'Institutional & Policy Synergy';
  }
  if (hasPolicy && hasWeakInstitution) {
    if (lowRd && noMfg) return 'Low-R&D & Low-Manufacturing Policy-Led Catch-Up';
    if (lowRd) return 'Low-R&D Policy-Led Catch-Up';
    return 'Policy-Led Catch-Up';
  }
  if (hasPolicy && mfgPresent) return 'Industrial Policy Synergy';
  if (rdPresent && hasPolicy) return 'R&D & Policy Dual Drive';
  if (rdPresent) return 'R&D-Led Innovation';
  if (hasPolicy) return 'Policy-Driven Transformation';
  if (hasNoPolicy) return 'Weak Policy Constraint';

  // 任意其他结果变量 / 自定义条件集：按路径真实文字条件生成可辨识名称
  if (lowRd && hasWeakInstitution && noMfg) return 'Low-R&D & Weak-Institution Catch-Up';
  if (lowRd && hasWeakInstitution) return 'Low-R&D & Weak-Institution Path';
  const presentLabels: Record<string, string> = {
    rd_gdp: 'R&D',
    gov_effectiveness: 'Governance',
    reg_quality: 'Regulation',
    manufacturing_gdp: 'Manufacturing',
    carbon_policy_score: 'Carbon Policy',
  };
  const labelOf = (condition: string, present: boolean) => {
    const base = presentLabels[condition] ?? condition;
    if (present) return base;
    return condition === 'rd_gdp'
      ? 'Low R&D'
      : condition === 'gov_effectiveness' || condition === 'reg_quality'
        ? `Weak ${base}`
        : `No ${base}`;
  };
  const ordered = path.literals
    .filter((literal) => literal.present !== null)
    .slice(0, 2)
    .map((literal) => labelOf(literal.condition, literal.present === true));
  if (ordered.length > 0) return ordered.join(' · ');
  return `Configurational Path ${index + 1}`;
}

function conditionDisplay(
  variableById: Map<string, VariableDef>,
  condition: string,
  negated: boolean,
): string {
  const def = variableById.get(condition);
  const prefix = negated ? '~' : '';
  if (!def) return `${prefix}${condition}`;
  return `${prefix}${def.code} ${def.nameEn ?? def.nameZh}`;
}

function robustnessSummary(
  robustness?: RobustnessReport | null,
): { dCons: number; dCov: number } | null {
  if (!robustness) return null;
  const active = robustness.checks.filter((check) => !check.skipped);
  if (active.length === 0) return null;
  return {
    dCons:
      active.reduce((sum, check) => sum + check.deltaSolutionConsistency, 0) / active.length,
    dCov: active.reduce((sum, check) => sum + check.deltaSolutionCoverage, 0) / active.length,
  };
}

function robustnessLine(robustness?: RobustnessReport | null): string {
  const summary = robustnessSummary(robustness);
  if (!summary) return 'ΔCons — · ΔCov —';
  return `ΔCons ${signed3(summary.dCons)} · ΔCov ${signed3(summary.dCov)}`;
}

function buildPoints(
  cases: QcaCase[],
  countryNames: CountryNameMap | undefined,
  getX: (item: QcaCase) => number,
  highlightThreshold = 0.5,
): FigurePoint[] {
  const points: FigurePoint[] = [];
  for (const item of cases) {
    const x = clamp01(getX(item));
    const y = clamp01(item.outcome);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    points.push({
      id: item.id,
      iso3: countryNames?.[item.id]?.iso3 ?? item.id,
      x,
      y,
      highlight: x > highlightThreshold,
    });
  }
  return points;
}

function overlapArea(a: Box, b: Box): number {
  const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ox * oy;
}

function placeCaseLabels(
  points: FigurePoint[],
  mapX: (value: number) => number,
  mapY: (value: number) => number,
  bounds: Box,
  obstacles: Box[],
): Array<{ x: number; y: number; text: string; anchor: 'start' | 'end' | 'middle' }> {
  const highlighted = points
    .filter((point) => point.highlight)
    .sort((a, b) => b.y - a.y || a.x - b.x)
    .slice(0, 12);
  const placed: Box[] = [];
  const out: Array<{
    x: number;
    y: number;
    text: string;
    anchor: 'start' | 'end' | 'middle';
  }> = [];
  const candidates: Array<{
    dx: number;
    dy: number;
    anchor: 'start' | 'end' | 'middle';
  }> = [
    { dx: 8, dy: 3, anchor: 'start' },
    { dx: -8, dy: 3, anchor: 'end' },
    { dx: 0, dy: -7, anchor: 'middle' },
    { dx: 0, dy: 12, anchor: 'middle' },
    { dx: 7, dy: -6, anchor: 'start' },
    { dx: -7, dy: -6, anchor: 'end' },
    { dx: 7, dy: 11, anchor: 'start' },
    { dx: -7, dy: 11, anchor: 'end' },
  ];

  for (const point of highlighted) {
    const text = point.iso3 || point.id;
    const w = Math.max(22, text.length * 6.5 + 6);
    const h = 11.5;
    const px = mapX(point.x);
    const py = mapY(point.y);
    let best = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;
    let bestBox: Box = { x: px, y: py, w, h };
    for (const candidate of candidates) {
      const tx = px + candidate.dx;
      const ty = py + candidate.dy;
      const bx =
        candidate.anchor === 'start'
          ? tx
          : candidate.anchor === 'end'
            ? tx - w
            : tx - w / 2;
      const padBox: Box = { x: bx - 2, y: ty - 10.5, w: w + 4, h: h + 3 };
      let score = 0;
      if (
        padBox.x < bounds.x + 3 ||
        padBox.x + padBox.w > bounds.x + bounds.w - 3 ||
        padBox.y < bounds.y + 3 ||
        padBox.y + padBox.h > bounds.y + bounds.h - 3
      ) {
        score += 1e6;
      }
      for (const obstacle of obstacles) {
        const area = overlapArea(padBox, obstacle);
        if (area > 0) score += area * 10 + 50;
      }
      for (const prior of placed) {
        const area = overlapArea(padBox, prior);
        if (area > 0) score += area * 10 + 50;
      }
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
        bestBox = padBox;
      }
      if (score === 0) break;
    }
    placed.push(bestBox);
    out.push({
      x: px + best.dx,
      y: py + best.dy,
      text,
      anchor: best.anchor,
    });
  }
  return out;
}

function renderTopStrip(
  parts: string[],
  points: FigurePoint[],
  mainX: number,
  mainRight: number,
): void {
  const topBottom = TOP_Y + TOP_H;
  const mapX = (value: number) => mainX + clamp01(value) * MAIN_W;
  const mapDensityY = (density: number, maxDensity: number) =>
    topBottom - (Math.max(0, density) / maxDensity) * (TOP_H - 12);

  const grid = Array.from({ length: GRID_STEPS + 1 }, (_, i) => i / GRID_STEPS);
  const highX = points.filter((p) => p.y >= 0.5).map((p) => p.x);
  const lowX = points.filter((p) => p.y < 0.5).map((p) => p.x);
  const highHist = histogramDensity(highX, BIN_COUNT);
  const lowHist = histogramDensity(lowX, BIN_COUNT);
  const highKde = gaussianKde(highX, grid);
  const lowKde = gaussianKde(lowX, grid);
  const maxDensity = Math.max(
    1e-9,
    ...highHist,
    ...lowHist,
    ...highKde,
    ...lowKde,
  );

  // 顶部底板与 0.5 参考线（石板灰点缀）
  parts.push(
    `<rect x="${f2(mainX)}" y="${TOP_Y}" width="${MAIN_W}" height="${TOP_H}" fill="#FFFFFF"/>`,
  );
  parts.push(
    `<line x1="${f2(mapX(0.5))}" y1="${TOP_Y}" x2="${f2(mapX(0.5))}" y2="${topBottom}" stroke="${SLATE}" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.6"/>`,
  );

  const binW = MAIN_W / BIN_COUNT;
  const renderHist = (hist: number[], color: string) => {
    hist.forEach((density, index) => {
      if (density <= 0) return;
      const h = (density / maxDensity) * (TOP_H - 12);
      if (h <= 0.05) return;
      const x = mainX + index * binW + 0.6;
      parts.push(
        `<rect x="${f2(x)}" y="${f2(topBottom - h)}" width="${f2(binW - 1.2)}" height="${f2(h)}" fill="${color}" opacity="0.16"/>`,
      );
    });
  };
  renderHist(lowHist, LOW_GROUP_COLOR);
  renderHist(highHist, HIGH_GROUP_COLOR);

  const renderKde = (kde: number[], color: string, areaFill: string) => {
    const pts = grid.map((gx, index) => ({
      x: mapX(gx),
      y: mapDensityY(kde[index], maxDensity),
    }));
    const area = [
      `M ${f2(pts[0].x)} ${f2(topBottom)}`,
      ...pts.map((pt) => `L ${f2(pt.x)} ${f2(pt.y)}`),
      `L ${f2(pts[pts.length - 1].x)} ${f2(topBottom)}`,
      'Z',
    ].join(' ');
    const curve = pts
      .map((pt, index) => `${index === 0 ? 'M' : 'L'} ${f2(pt.x)} ${f2(pt.y)}`)
      .join(' ');
    parts.push(`<path d="${area}" fill="${areaFill}"/>`);
    parts.push(
      `<path d="${curve}" fill="none" stroke="${color}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  };
  renderKde(lowKde, LOW_GROUP_COLOR, PINE_SOFT_FILL);
  renderKde(highKde, HIGH_GROUP_COLOR, NAVY_SOFT_FILL);

  // 顶部边际条黑框坐标轴（1.1px）
  parts.push(
    `<line x1="${f2(mainX)}" y1="${TOP_Y}" x2="${f2(mainX)}" y2="${topBottom}" stroke="${INK}" stroke-width="1.1"/>`,
  );
  parts.push(
    `<line x1="${f2(mainX)}" y1="${topBottom}" x2="${f2(mainRight)}" y2="${topBottom}" stroke="${INK}" stroke-width="1.1"/>`,
  );
  for (let i = 0; i <= 4; i += 1) {
    const x = mapX(i / 4);
    parts.push(
      `<line x1="${f2(x)}" y1="${topBottom}" x2="${f2(x)}" y2="${topBottom + 3.5}" stroke="${INK}" stroke-width="0.9"/>`,
    );
  }
  for (let i = 1; i <= 3; i += 1) {
    const y = TOP_Y + (TOP_H * i) / 4;
    parts.push(
      `<line x1="${f2(mainX)}" y1="${f2(y)}" x2="${f2(mainX - 3.5)}" y2="${f2(y)}" stroke="${INK}" stroke-width="0.9" opacity="0.8"/>`,
    );
  }

  // 右上角图例
  const legendW = 152;
  const legendH = 17;
  const legendX = mainRight - legendW - 5;
  const legendY = TOP_Y + 5;
  parts.push(
    `<rect x="${f2(legendX)}" y="${legendY}" width="${legendW}" height="${legendH}" fill="#FFFFFF" opacity="0.94"/>`,
  );
  parts.push(
    `<rect x="${f2(legendX + 6)}" y="${legendY + 5}" width="7" height="7" fill="${HIGH_GROUP_COLOR}" opacity="0.75"/>`,
  );
  parts.push(
    `<text x="${f2(legendX + 17)}" y="${legendY + 12}" font-size="8.4" fill="#374151">μ(Y) ≥ 0.5</text>`,
  );
  parts.push(
    `<rect x="${f2(legendX + 78)}" y="${legendY + 5}" width="7" height="7" fill="${LOW_GROUP_COLOR}" opacity="0.75"/>`,
  );
  parts.push(
    `<text x="${f2(legendX + 89)}" y="${legendY + 12}" font-size="8.4" fill="#374151">μ(Y) &lt; 0.5</text>`,
  );
}

function renderRightStrip(
  parts: string[],
  points: FigurePoint[],
  mainRight: number,
  mapY: (value: number) => number,
  accent: string,
  softFill: string,
): void {
  const stripX = mainRight + RIGHT_GAP;
  const stripRight = stripX + RIGHT_W;
  parts.push(
    `<rect x="${f2(stripX)}" y="${MAIN_Y}" width="${RIGHT_W}" height="${MAIN_H}" fill="#FFFFFF" stroke="${INK}" stroke-width="1.1"/>`,
  );
  // 覆盖组使用当前路径/面板主色，非覆盖组使用浅石板灰背景色

  const grid = Array.from({ length: GRID_STEPS + 1 }, (_, i) => i / GRID_STEPS);
  const coveredY = points.filter((p) => p.x > 0.5).map((p) => p.y);
  const uncoveredY = points.filter((p) => p.x <= 0.5).map((p) => p.y);
  const coveredKde = gaussianKde(coveredY, grid);
  const uncoveredKde = gaussianKde(uncoveredY, grid);
  const maxDensity = Math.max(1e-9, ...coveredKde, ...uncoveredKde);

  const renderCurve = (kde: number[], color: string, areaFill: string) => {
    const pts = grid.map((gy, index) => ({
      x: stripX + (Math.max(0, kde[index]) / maxDensity) * (RIGHT_W - 8),
      y: mapY(gy),
    }));
    const area = [
      `M ${f2(stripX)} ${f2(mapY(0))}`,
      ...pts.map((pt) => `L ${f2(pt.x)} ${f2(pt.y)}`),
      `L ${f2(stripX)} ${f2(mapY(1))}`,
      'Z',
    ].join(' ');
    const curve = pts
      .map((pt, index) => `${index === 0 ? 'M' : 'L'} ${f2(pt.x)} ${f2(pt.y)}`)
      .join(' ');
    parts.push(`<path d="${area}" fill="${areaFill}"/>`);
    parts.push(
      `<path d="${curve}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
  };
  renderCurve(uncoveredKde, SLATE, SLATE_SOFT_FILL);
  renderCurve(coveredKde, accent, softFill);

  parts.push(
    `<line x1="${f2(stripX)}" y1="${f2(mapY(0.5))}" x2="${f2(stripRight)}" y2="${f2(mapY(0.5))}" stroke="${SLATE}" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.6"/>`,
  );

  // 右侧 95% / IQR 竖向须线
  const wxCovered = stripRight + 22;
  const wxUncovered = wxCovered + 34;
  const drawWhisker = (values: number[], wx: number, color: string) => {
    if (values.length === 0) return;
    const sorted = [...values].sort((a, b) => a - b);
    const p025 = quantileSorted(sorted, 0.025);
    const p25 = quantileSorted(sorted, 0.25);
    const median = quantileSorted(sorted, 0.5);
    const p75 = quantileSorted(sorted, 0.75);
    const p975 = quantileSorted(sorted, 0.975);
    parts.push(
      `<line x1="${f2(wx)}" y1="${f2(mapY(p025))}" x2="${f2(wx)}" y2="${f2(mapY(p975))}" stroke="${color}" stroke-width="0.9" opacity="0.72"/>`,
    );
    for (const endpoint of [p025, p975]) {
      parts.push(
        `<line x1="${f2(wx - 5)}" y1="${f2(mapY(endpoint))}" x2="${f2(wx + 5)}" y2="${f2(mapY(endpoint))}" stroke="${color}" stroke-width="0.9" opacity="0.82"/>`,
      );
    }
    parts.push(
      `<line x1="${f2(wx)}" y1="${f2(mapY(p25))}" x2="${f2(wx)}" y2="${f2(mapY(p75))}" stroke="${color}" stroke-width="4.4" stroke-linecap="round" opacity="0.86"/>`,
    );
    parts.push(
      `<line x1="${f2(wx - 6)}" y1="${f2(mapY(median))}" x2="${f2(wx + 6)}" y2="${f2(mapY(median))}" stroke="#FFFFFF" stroke-width="1.3"/>`,
    );
  };
  drawWhisker(uncoveredY, wxUncovered, SLATE);
  drawWhisker(coveredY, wxCovered, accent);

  const labelY = MAIN_Y + MAIN_H + 15;
  parts.push(
    `<text x="${f2(wxCovered)}" y="${labelY}" font-size="8.2" font-weight="600" fill="${accent}" text-anchor="middle">Cov</text>`,
  );
  parts.push(
    `<text x="${f2(wxUncovered)}" y="${labelY}" font-size="8.2" font-weight="600" fill="${SLATE}" text-anchor="middle">Non</text>`,
  );
  parts.push(
    `<text x="${f2((wxCovered + wxUncovered) / 2)}" y="${MAIN_Y + MAIN_H + 28}" font-size="7.8" fill="#6B7280" text-anchor="middle">95% / IQR</text>`,
  );
}

function renderBottomStrip(
  parts: string[],
  points: FigurePoint[],
  mainX: number,
  mainRight: number,
  accent: string,
  softFill: string,
): void {
  const bottom = RESIDUAL_Y + RESIDUAL_H;
  const mapX = (value: number) => mainX + clamp01(value) * MAIN_W;
  const mapR = (value: number) =>
    RESIDUAL_Y + (1 - (clampSigned(value) + 1) / 2) * RESIDUAL_H;

  parts.push(
    `<rect x="${f2(mainX)}" y="${RESIDUAL_Y}" width="${MAIN_W}" height="${RESIDUAL_H}" fill="#FFFFFF" stroke="${INK}" stroke-width="1.1"/>`,
  );

  for (const tick of [-1, -0.5, 0, 0.5, 1]) {
    const y = mapR(tick);
    parts.push(
      `<line x1="${f2(mainX - 5)}" y1="${f2(y)}" x2="${f2(mainX)}" y2="${f2(y)}" stroke="${INK}" stroke-width="0.9"/>`,
    );
    parts.push(
      `<text x="${f2(mainX - 8)}" y="${f2(y + 3)}" font-size="8.4" fill="#374151" text-anchor="end">${tick.toFixed(1)}</text>`,
    );
  }
  // 0.0 水平参考线（陶土琥珀对比基线）
  parts.push(
    `<line x1="${f2(mainX)}" y1="${f2(mapR(0))}" x2="${f2(mainRight)}" y2="${f2(mapR(0))}" stroke="${CLAY}" stroke-width="0.9" opacity="0.72"/>`,
  );

  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length > 0) {
    const residuals = sorted.map((point) => ({
      x: point.x,
      r: clampSigned(point.y - point.x),
    }));
    const bandOffset = 0.09;
    const upper = residuals.map(
      (item) => `${f2(mapX(item.x))},${f2(mapR(item.r + bandOffset))}`,
    );
    const lower = residuals
      .map((item) => `${f2(mapX(item.x))},${f2(mapR(item.r - bandOffset))}`)
      .reverse();
    parts.push(
      `<polygon points="${[...upper, ...lower].join(' ')}" fill="${softFill}"/>`,
    );
    const linePath = residuals
      .map(
        (item, index) =>
          `${index === 0 ? 'M' : 'L'} ${f2(mapX(item.x))} ${f2(mapR(item.r))}`,
      )
      .join(' ');
    parts.push(
      `<path d="${linePath}" fill="none" stroke="${accent}" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/>`,
    );
    residuals.forEach((item) => {
      parts.push(
        `<circle cx="${f2(mapX(item.x))}" cy="${f2(mapR(item.r))}" r="2" fill="${accent}" stroke="#FFFFFF" stroke-width="0.6"/>`,
      );
    });
  }

  for (let i = 0; i <= 5; i += 1) {
    const x = mapX(i / 5);
    parts.push(
      `<line x1="${f2(x)}" y1="${bottom}" x2="${f2(x)}" y2="${bottom + 3.5}" stroke="${INK}" stroke-width="0.9"/>`,
    );
    parts.push(
      `<text x="${f2(x)}" y="${bottom + 13}" font-size="8.4" fill="#374151" text-anchor="middle">${(i / 5).toFixed(1)}</text>`,
    );
  }

  // 残差子图标题置于子图框正上方独立留白处，不压住折线与置信带
  parts.push(
    `<text x="${f2(mainX)}" y="${RESIDUAL_Y - 9}" font-size="9.2" font-weight="600" fill="#374151">Residual  μ(Y) − μ(X)  (sorted by μ(X))</text>`,
  );
}

function renderSubplot(parts: string[], spec: PanelSpec, x0: number): void {
  const mainX = x0 + MAIN_X_OFF;
  const mainRight = mainX + MAIN_W;
  const mapX = (value: number) => mainX + clamp01(value) * MAIN_W;
  // y 域上下各扩 Y_DOMAIN_PAD，给 μ(Y)≈1 的 URY 等顶边点与标签留出呼吸边距
  const mapY = (value: number) =>
    MAIN_Y + ((1 + Y_DOMAIN_PAD - clamp01(value)) / (1 + 2 * Y_DOMAIN_PAD)) * MAIN_H;
  const { accent, softFill, points } = spec;

  /* 1) 顶部边际条 */
  renderTopStrip(parts, points, mainX, mainRight);

  /* 2) 中央黑框主图 */
  parts.push(
    `<rect x="${f2(mainX)}" y="${MAIN_Y}" width="${MAIN_W}" height="${MAIN_H}" fill="#FFFFFF" stroke="${INK}" stroke-width="1.1"/>`,
  );
  // 上半三角极淡充分性阴影
  parts.push(
    `<polygon points="${f2(mainX)},${MAIN_Y} ${f2(mainRight)},${MAIN_Y} ${f2(mainX)},${f2(MAIN_Y + MAIN_H)}" fill="${accent}" opacity="0.05"/>`,
  );
  // 45° 虚线对角线 Y = X（陶土琥珀对比基线）
  parts.push(
    `<line x1="${f2(mapX(0))}" y1="${f2(mapY(0))}" x2="${f2(mapX(1))}" y2="${f2(mapY(1))}" stroke="${CLAY}" stroke-width="1" stroke-dasharray="5 4" opacity="0.82"/>`,
  );

  // 平滑趋势包络带
  if (points.length > 0) {
    const envelope = buildEnvelope(points);
    const upper = envelope.map(
      (item) => `${f2(mapX(item.x))},${f2(mapY(item.hi))}`,
    );
    const lower = envelope
      .map((item) => `${f2(mapX(item.x))},${f2(mapY(item.lo))}`)
      .reverse();
    parts.push(
      `<polygon points="${[...upper, ...lower].join(' ')}" fill="${softFill}"/>`,
    );
    const trendPath = envelope
      .map(
        (item, index) =>
          `${index === 0 ? 'M' : 'L'} ${f2(mapX(item.x))} ${f2(mapY(item.mean))}`,
      )
      .join(' ');
    parts.push(
      `<path d="${trendPath}" fill="none" stroke="${accent}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity="0.9"/>`,
    );
  }

  // CE-FDH 阶梯上限线
  const cefdh = buildCefdh(points);
  if (cefdh.length > 0) {
    let stepPath = `M ${f2(mapX(cefdh[0].x))} ${f2(mapY(cefdh[0].y))}`;
    for (let i = 1; i < cefdh.length; i += 1) {
      stepPath += ` H ${f2(mapX(cefdh[i].x))} V ${f2(mapY(cefdh[i].y))}`;
    }
    stepPath += ` H ${f2(mapX(1))}`;
    parts.push(
      `<path d="${stepPath}" fill="none" stroke="${CLAY}" stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round" opacity="0.95"/>`,
    );
  }

  // 所有有效样本散点：非典型/背景点用浅石板灰，典型案例放大高亮
  for (const point of points) {
    if (point.highlight) continue;
    parts.push(
      `<circle cx="${f2(mapX(point.x))}" cy="${f2(mapY(point.y))}" r="2.3" fill="${SLATE}" opacity="0.62"/>`,
    );
  }
  for (const point of points) {
    if (!point.highlight) continue;
    const cx = mapX(point.x);
    const cy = mapY(point.y);
    parts.push(
      `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="7" fill="${softFill}"/>`,
    );
    parts.push(
      `<circle cx="${f2(cx)}" cy="${f2(cy)}" r="4.3" fill="${accent}" stroke="#FFFFFF" stroke-width="1.2"/>`,
    );
  }

  // 统计摘要块与图例几何（先算矩形，供国码标注避让）
  const statW = 188;
  const statLines = 1 + spec.statRows.length + spec.footLines.length;
  const statH = 12 + statLines * 12.8;
  const statsBox: Box = { x: mainX + 9, y: MAIN_Y + 9, w: statW, h: statH };
  const legendW = 168;
  const legendH = 82;
  const legendBox: Box = {
    x: mainRight - 8 - legendW,
    y: MAIN_Y + MAIN_H - 8 - legendH,
    w: legendW,
    h: legendH,
  };

  // 防止重叠的 ISO3 国码标注
  const labels = placeCaseLabels(
    points,
    mapX,
    mapY,
    { x: mainX, y: MAIN_Y, w: MAIN_W, h: MAIN_H },
    [statsBox, legendBox],
  );
  for (const label of labels) {
    parts.push(
      `<text x="${f2(label.x)}" y="${f2(label.y)}" font-size="9" font-weight="600" fill="${INK}" text-anchor="${label.anchor}" stroke="#FFFFFF" stroke-width="2.6" paint-order="stroke" stroke-linejoin="round">${escapeXml(label.text)}</text>`,
    );
  }

  // 左上角内嵌衬线统计摘要块（纯白底，避免曲线透出）
  parts.push(
    `<rect x="${f2(statsBox.x)}" y="${f2(statsBox.y)}" width="${statW}" height="${f2(statH)}" rx="2" fill="#FFFFFF" stroke="${INK}" stroke-width="0.75" stroke-opacity="0.45"/>`,
  );
  let statY = statsBox.y + 15;
  parts.push(
    `<text x="${f2(statsBox.x + 8)}" y="${f2(statY)}" font-size="10" font-weight="700" fill="${accent}">${escapeXml(spec.header)}</text>`,
  );
  statY += 12.8;
  for (const row of spec.statRows) {
    parts.push(
      `<text x="${f2(statsBox.x + 8)}" y="${f2(statY)}" font-size="9.4" fill="#4B5563">${escapeXml(row.label)}</text>`,
    );
    parts.push(
      `<text x="${f2(statsBox.x + statW - 8)}" y="${f2(statY)}" font-size="9.4" font-weight="600" fill="${INK}" text-anchor="end" style="font-variant-numeric: tabular-nums">${escapeXml(row.value)}</text>`,
    );
    statY += 12.8;
  }
  for (const line of spec.footLines) {
    parts.push(
      `<text x="${f2(statsBox.x + 8)}" y="${f2(statY)}" font-size="8.7" fill="#4B5563" style="font-variant-numeric: tabular-nums">${escapeXml(line)}</text>`,
    );
    statY += 12.8;
  }

  // 右下角紧凑图例（细黑框、纯白底）
  parts.push(
    `<rect x="${f2(legendBox.x)}" y="${f2(legendBox.y)}" width="${legendW}" height="${legendH}" rx="2" fill="#FFFFFF" stroke="${INK}" stroke-width="0.75"/>`,
  );
  const legendRows: Array<{ y: number; node: string; text: string }> = [];
  const lx = legendBox.x + 10;
  const ly = legendBox.y + 15;
  legendRows.push({
    y: ly,
    node: `<circle cx="${f2(lx + 5)}" cy="${f2(ly - 3)}" r="3.6" fill="${accent}"/>`,
    text: 'Typical cases (μ > 0.5)',
  });
  legendRows.push({
    y: ly + 13,
    node: `<circle cx="${f2(lx + 5)}" cy="${f2(ly + 10)}" r="2.2" fill="${SLATE}" opacity="0.75"/>`,
    text: 'Other cases',
  });
  legendRows.push({
    y: ly + 26,
    node: `<line x1="${f2(lx)}" y1="${f2(ly + 23)}" x2="${f2(lx + 11)}" y2="${f2(ly + 23)}" stroke="${CLAY}" stroke-width="1.6"/>`,
    text: 'CE-FDH ceiling',
  });
  legendRows.push({
    y: ly + 39,
    node: `<line x1="${f2(lx)}" y1="${f2(ly + 36)}" x2="${f2(lx + 11)}" y2="${f2(ly + 36)}" stroke="${CLAY}" stroke-width="1" stroke-dasharray="3 2.5"/>`,
    text: 'Y = X reference',
  });
  legendRows.push({
    y: ly + 52,
    node: `<rect x="${f2(lx)}" y="${f2(ly + 45.5)}" width="11" height="6" fill="${softFill}"/><line x1="${f2(lx)}" y1="${f2(ly + 48.5)}" x2="${f2(lx + 11)}" y2="${f2(ly + 48.5)}" stroke="${accent}" stroke-width="1.5"/>`,
    text: 'Trend & envelope',
  });
  for (const row of legendRows) {
    parts.push(row.node);
    parts.push(
      `<text x="${f2(lx + 17)}" y="${f2(row.y)}" font-size="8.4" fill="#374151">${escapeXml(row.text)}</text>`,
    );
  }

  // 主图刻度与轴标题
  for (let i = 0; i <= 5; i += 1) {
    const value = i / 5;
    const x = mapX(value);
    parts.push(
      `<line x1="${f2(x)}" y1="${f2(MAIN_Y + MAIN_H)}" x2="${f2(x)}" y2="${f2(MAIN_Y + MAIN_H + 5)}" stroke="${INK}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${f2(x)}" y="${MAIN_Y + MAIN_H + 15}" font-size="9.2" fill="#374151" text-anchor="middle">${value.toFixed(1)}</text>`,
    );
    const y = mapY(value);
    parts.push(
      `<line x1="${f2(mainX - 5)}" y1="${f2(y)}" x2="${f2(mainX)}" y2="${f2(y)}" stroke="${INK}" stroke-width="1"/>`,
    );
    parts.push(
      `<text x="${f2(mainX - 8)}" y="${f2(y + 3.2)}" font-size="9.2" fill="#374151" text-anchor="end">${value.toFixed(1)}</text>`,
    );
  }
  parts.push(
    `<text x="${f2(x0 + 14)}" y="${f2(MAIN_Y + MAIN_H / 2)}" font-size="10.2" fill="#374151" text-anchor="middle" transform="rotate(-90 ${f2(x0 + 14)} ${f2(MAIN_Y + MAIN_H / 2)})">Outcome membership μ(Y)</text>`,
  );
  parts.push(
    `<text x="${f2(mainX + MAIN_W / 2)}" y="${MAIN_Y + MAIN_H + 29}" font-size="10" fill="#374151" text-anchor="middle">${escapeXml(spec.xAxisLabel)}</text>`,
  );

  /* 3) 右侧竖向边际条 + 95% / IQR 须线 */
  renderRightStrip(parts, points, mainRight, mapY, accent, softFill);

  /* 4) 底部残差条 */
  renderBottomStrip(parts, points, mainX, mainRight, accent, softFill);

  /* 子图标题 */
  parts.push(
    `<text x="${f2(x0 + SUB_W / 2)}" y="${TITLE_Y}" font-size="14" font-weight="600" fill="${INK}" text-anchor="middle">${escapeXml(spec.title)}</text>`,
  );
}

function buildPanelSpecs(params: CompositeFigureParams): [PanelSpec, PanelSpec] {
  const {
    solution,
    cases,
    conditions,
    variableById,
    countryNames,
    robustness,
    necessity,
  } = params;

  if (solution.paths.length === 1) {
    const necessityResult =
      necessity ?? analyzeNecessity(cases, conditions, { threshold: 0.9 });
    const sortedRows = [...necessityResult.rows].sort(
      (a, b) => b.consistency - a.consistency || Number(a.negated) - Number(b.negated),
    );
    const topRow = sortedRows[0];
    const leftAccent = CLAY;
    const leftPoints = topRow
      ? buildPoints(
          cases,
          countryNames,
          (item) => {
            const raw = item.memberships[topRow.variable] ?? 0;
            return topRow.negated ? 1 - raw : raw;
          },
          0.5,
        )
      : [];
    const leftSpec: PanelSpec = {
      key: 'nca',
      title: topRow
        ? `(a) NCA: ${conditionDisplay(variableById, topRow.variable, topRow.negated)}`
        : '(a) NCA: Highest Necessary Condition',
      header: topRow
        ? `NCA · ${topRow.negated ? '~' : ''}${variableById.get(topRow.variable)?.code ?? topRow.variable}`
        : 'NCA · Highest Necessity',
      xAxisLabel: 'NCA condition membership μ(X)',
      accent: leftAccent,
      softFill: CLAY_SOFT_FILL,
      points: leftPoints,
      statRows: topRow
        ? [
            { label: 'Consistency', value: fixed(topRow.consistency) },
            { label: 'Coverage', value: fixed(topRow.coverage) },
          ]
        : [],
      footLines: [
        `n = ${cases.length}`,
        `Necessity threshold = ${fixed(necessityResult.threshold)}`,
      ],
    };

    const rightAccent = PINE;
    const rightPoints = buildPoints(
      cases,
      countryNames,
      (item) => {
        let best = 0;
        for (const path of solution.paths) {
          best = Math.max(best, pathMembership(path.implicant, item, conditions));
        }
        return best;
      },
      0.5,
    );
    const rightSpec: PanelSpec = {
      key: 'solution',
      title: '(b) Solution: Overall Sufficiency',
      header: 'Solution · Overall Sufficiency',
      xAxisLabel: 'Solution membership μ(X)',
      accent: rightAccent,
      softFill: PINE_SOFT_FILL,
      points: rightPoints,
      statRows: [
        { label: 'Consistency', value: fixed(solution.solutionConsistency) },
        { label: 'Coverage', value: fixed(solution.solutionCoverage) },
        { label: 'PRI', value: fixed(solution.solutionPRI) },
      ],
      footLines: [`n = ${cases.length}`, robustnessLine(robustness)],
    };
    return [leftSpec, rightSpec];
  }

  const accents = [PINE, NAVY];
  const softFills = [PINE_SOFT_FILL, NAVY_SOFT_FILL];
  const prefixes = ['(a)', '(b)'];
  const specs = solution.paths.slice(0, 2).map((path, index): PanelSpec => {
    const points = buildPoints(
      cases,
      countryNames,
      (item) => pathMembership(path.implicant, item, conditions),
      0.5,
    );
    return {
      key: `path-${index}`,
      title: `${prefixes[index]} H${index + 1}: ${englishPathTitle(path, index)}`,
      header: `H${index + 1} · Path Sufficiency`,
      xAxisLabel: `Path H${index + 1} membership μ(X)`,
      accent: accents[index],
      softFill: softFills[index],
      points,
      statRows: [
        { label: 'Consistency', value: fixed(path.consistency) },
        { label: 'Raw Cov', value: fixed(path.rawCoverage) },
        { label: 'Unique Cov', value: fixed(path.uniqueCoverage) },
        { label: 'PRI', value: fixed(path.priConsistency) },
      ],
      footLines: [`n = ${cases.length}`, robustnessLine(robustness)],
    };
  });
  return [specs[0], specs[1]];
}

function buildFootnote(params: CompositeFigureParams): string {
  const { cases, solutionType, outcomeLabel, datasetTitle, calibrationLabel, methodLabel, thresholds } =
    params;
  const parts: string[] = [];
  if (datasetTitle) parts.push(datasetTitle);
  if (outcomeLabel) parts.push(`Outcome: ${outcomeLabel}`);
  parts.push(
    calibrationLabel ??
      methodLabel ??
      `${solutionType} solution calibration (${solutionType})`,
  );
  if (thresholds) {
    parts.push(
      `freq ≥ ${thresholds.freqThreshold}; raw cons ≥ ${thresholds.consistencyThreshold.toFixed(2)}; PRI ≥ ${thresholds.priThreshold.toFixed(2)}`,
    );
  }
  parts.push(
    `N = ${cases.length} calibrated cases; high-outcome group μ(Y) ≥ 0.5; typical cases μ(X) > 0.5; CE-FDH ceiling and Gaussian KDE computed from displayed cases`,
  );
  return parts.join(' · ');
}

/**
 * 生成 Elsevier / DSS 风格双子图复合边际分布矢量图（1680 × 780）。
 * 路径数 ≥ 2 时 (a) = H1、(b) = H2；仅 1 条路径时 (a) = 最高必要条件 NCA、(b) = 中间解总体充分性。
 */
export function buildCompositeFigureSvg(params: CompositeFigureParams): SvgBuildResult {
  const { solution } = params;
  if (solution.paths.length === 0) {
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Composite marginal distribution figure" font-family="${SERIF_FONT_ATTR}" style="font-variant-numeric: tabular-nums">\n<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>\n<text x="${W / 2}" y="${H / 2}" font-size="16" fill="${INK}" text-anchor="middle">No positive configurational paths under the current thresholds.</text>\n</svg>`;
    return { svg, width: W, height: H };
  }

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);

  const [leftSpec, rightSpec] = buildPanelSpecs(params);
  renderSubplot(parts, leftSpec, PAD_X);
  renderSubplot(parts, rightSpec, PAD_X + SUB_W + SUB_GAP);

  // 最底行居中图注
  const noteText = buildFootnote(params);
  const noteChars = noteText.length + 6;
  const noteFont = Math.max(8.4, Math.min(10.4, 1580 / Math.max(1, noteChars * 0.52)));
  parts.push(
    `<text x="${W / 2}" y="${FOOTNOTE_Y}" font-size="${f2(noteFont)}" fill="#4B5563" text-anchor="middle"><tspan font-style="italic" font-weight="600">Note:</tspan><tspan dx="4">${escapeXml(noteText)}</tspan></text>`,
  );

  const ariaLabel = `Composite marginal distribution figure: ${leftSpec.title}; ${rightSpec.title}`;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(ariaLabel)}" font-family="${SERIF_FONT_ATTR}" style="font-variant-numeric: tabular-nums">\n${parts.join('\n')}\n</svg>`;
  return { svg, width: W, height: H };
}
