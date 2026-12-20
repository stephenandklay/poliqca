/**
 * 论文级一键导出引擎（全部在浏览器本地完成，零后端依赖）：
 *  - LaTeX booktabs 三线表（复制 / 预览 / .tex 下载）
 *  - Ragin 组态符号表纯白底 SVG / 2× PNG
 *  - 任意实时 SVG 图表（如 XY 散点图）序列化为 .svg 与 2× .png
 *  - 2D 论文级组态世界地图（Equal Earth 等积投影 + 仅绘海岸线）SVG / PNG
 *  - Markdown 实证结果草稿（.md）与完整复现数据包（.json）
 * 所有数值均直接取自当前真实计算结果，绝不编造未计算数值。
 */

import { geoEqualEarth, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import type {
  LiteralRole,
  QcaCase,
  QcaRunResult,
  RobustnessReport,
  Solution,
  SolutionPath,
  SolutionType,
} from '../engine';
import type { CleanResult } from './cleaning';
import type { Dataset, VariableDef } from './dataset';
import {
  buildProjectedCases,
  coveredCaseMemberships,
  inferPathTitle,
  pathColor,
  type PathSelection,
} from './pathProjection';
import { getLandGeometry, loadWorldTopology } from './world';

/* ------------------------------------------------------------------ */
/* 公共类型                                                             */
/* ------------------------------------------------------------------ */

export interface CountryNameMap {
  [id: string]: { nameZh: string; iso3: string };
}

export interface ExportThresholds {
  freqThreshold: number;
  consistencyThreshold: number;
  priThreshold: number;
}

export interface RaginExportParams {
  solution: Solution;
  conditions: string[];
  variableById: Map<string, VariableDef>;
  countryNames: CountryNameMap;
  solutionType: SolutionType;
  /** 结果变量展示名，如 "Carbon Productivity (Y)" */
  outcomeLabel?: string;
  /** 进入 QCA 校准的有效案例数，用于表注口径 */
  sampleSize?: number;
  thresholds?: ExportThresholds;
  methodLabel?: string;
}

export interface ExportModelConfig extends ExportThresholds {
  outcome: string;
  conditions: string[];
  method: 'direct' | 'crisp';
  preset: string;
  adjustHalf: boolean;
  expectations: Record<string, 'present' | 'absent' | 'none'>;
  solutionType: SolutionType;
}

export interface ReportExportParams {
  dataset: Dataset;
  config: ExportModelConfig;
  result: QcaRunResult;
  solution: Solution;
  variableById: Map<string, VariableDef>;
  countryNames: CountryNameMap;
  clean: CleanResult | null;
  strategy?: string;
  strategyLabel: string;
  manualEdits: Record<string, Record<string, number>>;
  robustness?: RobustnessReport | null;
  generatedAt?: string;
}

export interface PolicyMapExportParams {
  dataset: Dataset;
  solution: Solution;
  solutionType: SolutionType;
  selection: PathSelection;
  cases: QcaCase[];
  conditions: string[];
  variableById: Map<string, VariableDef>;
  countryNames?: CountryNameMap;
  outcomeLabel?: string;
  thresholds?: ExportThresholds;
  methodLabel?: string;
}

const SOLUTION_TYPE_LABELS: Record<SolutionType, string> = {
  intermediate: '中间解（Intermediate）',
  parsimonious: '简约解（Parsimonious）',
  complex: '复杂解（Complex）',
};

const SOLUTION_TYPE_SHORT: Record<SolutionType, string> = {
  intermediate: 'Intermediate Solution',
  parsimonious: 'Parsimonious Solution',
  complex: 'Complex Solution',
};

const SOLUTION_TYPE_ZH: Record<SolutionType, string> = {
  intermediate: '中间解',
  parsimonious: '简约解',
  complex: '复杂解',
};

const SOLUTION_TYPE_EN: Record<SolutionType, string> = {
  intermediate: 'Intermediate solution',
  parsimonious: 'Parsimonious solution',
  complex: 'Complex solution',
};

/** 顶刊三线表与学术图件统一衬线字体栈 */
export const ACADEMIC_SERIF_FONT =
  'Georgia, "Times New Roman", "Noto Serif CJK SC", "Songti SC", serif';

const SERIF_FONT_ATTR =
  "Georgia, 'Times New Roman', 'Noto Serif CJK SC', 'Songti SC', serif";

const FONT_FAMILY =
  "'Inter', 'PingFang SC', 'Microsoft YaHei', system-ui, -apple-system, 'Segoe UI', sans-serif";

const LATEX_SYMBOLS: Record<LiteralRole, string> = {
  core_present: '\\Large$\\bullet$',
  core_absent: '\\Large$\\otimes$',
  peripheral_present: '$\\bullet$',
  peripheral_absent: '$\\oslash$',
  dont_care: '',
};

export function solutionTypeEnglishLabel(solutionType: SolutionType): string {
  return SOLUTION_TYPE_EN[solutionType];
}

function toAcademicTitleCase(text: string): string {
  const minorWords = new Set([
    'a',
    'an',
    'and',
    'as',
    'at',
    'but',
    'by',
    'for',
    'in',
    'nor',
    'of',
    'on',
    'or',
    'per',
    'the',
    'to',
    'via',
    'vs',
    'with',
  ]);
  const words = text.trim().split(/\s+/);
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && minorWords.has(lower)) return lower;
      return word.replace(/[A-Za-z]/, (ch) => ch.toUpperCase());
    })
    .join(' ');
}

/** 将结果变量定义格式化为顶刊表题展示名，如 "Carbon Productivity (Y)" */
export function formatOutcomeLabel(variable?: {
  code: string;
  nameZh: string;
  nameEn?: string;
}): string {
  if (!variable) return 'Outcome';
  const raw = variable.nameEn?.trim() || variable.nameZh;
  const base = /[A-Za-z]/.test(raw) ? toAcademicTitleCase(raw) : raw;
  return `${base} (${variable.code})`;
}

/** 顶刊三线表表注（屏幕与 SVG 共用的纯文本口径） */
export function buildTableNoteText(
  params: Pick<RaginExportParams, 'sampleSize' | 'thresholds' | 'methodLabel'>,
): string {
  const parts: string[] = [
    "● core condition present; ⊗ core condition absent; • peripheral condition present; ⊘ peripheral condition absent; blank = don't care.",
    'Core and peripheral conditions are identified from the intersection of the parsimonious and intermediate solutions.',
  ];
  if (params.sampleSize != null) {
    parts.push(`N = ${params.sampleSize} cases.`);
  }
  if (params.thresholds) {
    const t = params.thresholds;
    parts.push(
      `Frequency threshold ≥ ${t.freqThreshold}; raw consistency threshold ≥ ${t.consistencyThreshold.toFixed(2)}; PRI threshold ≥ ${t.priThreshold.toFixed(2)}${params.methodLabel ? `; ${params.methodLabel}` : ''}.`,
    );
  } else if (params.methodLabel) {
    parts.push(`${params.methodLabel}.`);
  }
  return parts.join(' ');
}

const MARKDOWN_SYMBOLS: Record<LiteralRole, string> = {
  core_present: '●',
  core_absent: '⊗',
  peripheral_present: '•',
  peripheral_absent: '⊘',
  dont_care: '',
};

const EXPECTATION_LABELS: Record<string, string> = {
  present: '存在',
  absent: '缺失',
  none: '不设假设',
};

/* ------------------------------------------------------------------ */
/* 本地下载 / 剪贴板 / SVG → PNG                                       */
/* ------------------------------------------------------------------ */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1600);
}

export function downloadText(
  filename: string,
  content: string,
  mime = 'text/plain;charset=utf-8',
): void {
  downloadBlob(new Blob([content], { type: mime }), filename);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续尝试降级方案（无 HTTPS 或剪贴板权限受限）
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function safeFilename(text: string): string {
  return text.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'figure';
}

export interface SvgBuildResult {
  svg: string;
  width: number;
  height: number;
}

export function serializeSvgElement(
  svgEl: SVGSVGElement,
  options: { width?: number; height?: number } = {},
): SvgBuildResult {
  const vb = svgEl.viewBox?.baseVal;
  const rect = svgEl.getBoundingClientRect();
  const width =
    options.width ?? (vb && vb.width > 0 ? vb.width : rect.width > 0 ? rect.width : 640);
  const height =
    options.height ?? (vb && vb.height > 0 ? vb.height : rect.height > 0 ? rect.height : 480);
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  clone.setAttribute('width', String(Math.round(width)));
  clone.setAttribute('height', String(Math.round(height)));
  clone.setAttribute('viewBox', `0 0 ${Math.round(width)} ${Math.round(height)}`);
  clone.removeAttribute('class');
  clone.style.fontFamily = FONT_FAMILY;
  const xml = new XMLSerializer().serializeToString(clone);
  return {
    svg: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`,
    width,
    height,
  };
}

/** 将 SVG 字符串光栅化为 2× 高清 PNG Blob（浏览器本地 Canvas 完成） */
export function svgToPngBlob(
  svg: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      reject(new Error('当前环境不支持 Canvas 光栅化'));
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const cleanup = () => URL.revokeObjectURL(url);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          cleanup();
          reject(new Error('无法创建 Canvas 绘图上下文'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          cleanup();
          if (blob) resolve(blob);
          else reject(new Error('PNG 编码失败'));
        }, 'image/png');
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error('SVG 转 PNG 失败'));
      }
    };
    img.onerror = () => {
      cleanup();
      reject(new Error('SVG 转 PNG 失败：无法加载矢量图'));
    };
    img.src = url;
  });
}

export async function exportSvgElementAsPng(
  svgEl: SVGSVGElement,
  filename: string,
  options: { width?: number; height?: number; scale?: number } = {},
): Promise<void> {
  const scale = options.scale ?? 2;
  const built = serializeSvgElement(svgEl, options);
  const blob = await svgToPngBlob(built.svg, built.width, built.height, scale);
  downloadBlob(blob, filename);
}

/* ------------------------------------------------------------------ */
/* 基础转义与小工具                                                     */
/* ------------------------------------------------------------------ */

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function latexEscape(value: string): string {
  return value
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\$/g, '\\$')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}');
}

function markdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ').trim();
}

function wrapLongLine(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let rest = text;
  while (rest.length > maxChars) {
    let cut = rest.lastIndexOf(' ', maxChars);
    if (cut < Math.floor(maxChars * 0.5)) cut = maxChars;
    lines.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) lines.push(rest);
  return lines;
}

function wrapCommaList(text: string, maxChars: number): string[] {
  if (!text) return [];
  const parts = text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const part of parts) {
    const candidate = current ? `${current}, ${part}` : part;
    if (candidate.length > maxChars && current) {
      lines.push(current);
      current = part;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function isoCasesOf(
  path: SolutionPath,
  countryNames: CountryNameMap,
): string {
  return path.coveredCases.map((id) => countryNames[id]?.iso3 ?? id).join(', ');
}

/* ------------------------------------------------------------------ */
/* 1) LaTeX booktabs 三线表                                             */
/* ------------------------------------------------------------------ */

export function buildLatexTable(params: RaginExportParams): string {
  const {
    solution,
    conditions,
    variableById,
    countryNames,
    solutionType,
    outcomeLabel,
    sampleSize,
    thresholds,
    methodLabel,
  } = params;
  const n = solution.paths.length;
  if (n === 0) {
    return '% PoliQCA: No positive configurational paths under the current thresholds.\n';
  }
  const displayOutcome = (outcomeLabel?.trim() || 'Outcome').trim();
  const captionText = `Configurational paths for ${displayOutcome} (${SOLUTION_TYPE_EN[solutionType]})`;
  const colSpec = `l${'c'.repeat(n)}`;
  const lines: string[] = [];
  lines.push('% PoliQCA - publication-style booktabs three-line table (Elsevier / Wiley)');
  lines.push('% Required preamble: \\usepackage{booktabs}');
  lines.push('\\begin{table}[htbp]');
  lines.push('  \\centering');
  lines.push(`  \\caption{${latexEscape(captionText)}}`);
  lines.push('  \\label{tab:qca-solution}');
  lines.push('  \\small');
  lines.push(`  \\begin{tabular}{${colSpec}}`);
  lines.push('    \\toprule');
  lines.push(
    `    & \\multicolumn{${n}}{c}{\\textbf{Outcome: ${latexEscape(displayOutcome)}}} \\\\`,
  );
  lines.push(`    \\cmidrule(lr){2-${n + 1}}`);
  lines.push(
    `    Conditions & ${solution.paths
      .map((_, index) => `\\textbf{\\textit{H${index + 1}}}`)
      .join(' & ')} \\\\`,
  );
  lines.push('    \\midrule');

  for (const condition of conditions) {
    const def = variableById.get(condition);
    const label = def ? `${def.code} ${def.nameEn ?? def.nameZh}` : condition;
    const cells = solution.paths.map((path) => {
      const literal = path.literals.find((l) => l.condition === condition);
      return literal ? LATEX_SYMBOLS[literal.role] : '';
    });
    lines.push(`    ${latexEscape(label)} & ${cells.join(' & ')} \\\\`);
  }

  lines.push('    \\addlinespace[6pt]');
  const metricRows: Array<{
    label: string;
    key: 'consistency' | 'rawCoverage' | 'uniqueCoverage' | 'priConsistency';
  }> = [
    { label: 'Consistency', key: 'consistency' },
    { label: 'Raw Coverage', key: 'rawCoverage' },
    { label: 'Unique Coverage', key: 'uniqueCoverage' },
    { label: 'PRI', key: 'priConsistency' },
  ];
  for (const metric of metricRows) {
    const values = solution.paths.map((path) => path[metric.key].toFixed(3));
    lines.push(`    ${metric.label} & ${values.join(' & ')} \\\\`);
  }
  lines.push('    \\addlinespace[2pt]');
  const solutionMetricRows: Array<{
    label: string;
    value: number;
  }> = [
    { label: 'Solution Consistency', value: solution.solutionConsistency },
    { label: 'Solution Coverage', value: solution.solutionCoverage },
    { label: 'Solution PRI', value: solution.solutionPRI },
  ];
  for (const metric of solutionMetricRows) {
    lines.push(
      `    ${metric.label} & \\multicolumn{${n}}{c}{${metric.value.toFixed(3)}} \\\\`,
    );
  }
  lines.push('    \\addlinespace[4pt]');
  const caseCells = solution.paths.map((path) =>
    latexEscape(isoCasesOf(path, countryNames) || '---'),
  );
  lines.push(`    Typical cases (ISO3) & ${caseCells.join(' & ')} \\\\`);
  lines.push('    \\bottomrule');
  lines.push('  \\end{tabular}');
  lines.push('  \\par\\smallskip');
  lines.push('  \\begin{minipage}{\\linewidth}');
  lines.push('    \\footnotesize');

  const notePieces: string[] = [
    "\\textit{Note:} $\\Large\\bullet$ core condition present; $\\Large\\otimes$ core condition absent; $\\bullet$ peripheral condition present; $\\oslash$ peripheral condition absent; blank = don't care.",
    'Core and peripheral conditions are identified from the intersection of the parsimonious and intermediate solutions.',
  ];
  if (sampleSize != null) {
    notePieces.push(`$N = ${sampleSize}$ cases.`);
  }
  if (thresholds) {
    notePieces.push(
      `Frequency threshold $\\ge ${thresholds.freqThreshold}$; raw consistency threshold $\\ge ${thresholds.consistencyThreshold.toFixed(2)}$; PRI threshold $\\ge ${thresholds.priThreshold.toFixed(2)}$${methodLabel ? `; ${latexEscape(methodLabel)}` : ''}.`,
    );
  } else if (methodLabel) {
    notePieces.push(`${latexEscape(methodLabel)}.`);
  }
  lines.push(`    ${notePieces.join(' ')}`);
  lines.push('  \\end{minipage}');
  lines.push('\\end{table}');
  return `${lines.join('\n')}\n`;
}

/* ------------------------------------------------------------------ */
/* 2) Ragin 符号表纯白底论文级 SVG                                      */
/* ------------------------------------------------------------------ */

type SymbolRole = LiteralRole;

const TABLE_INK = '#111827';
const TABLE_SUB_INK = '#374151';

function drawSymbol(cx: number, cy: number, role: SymbolRole): string {
  if (role === 'core_present') {
    return `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="6.2" fill="${TABLE_INK}"/>`;
  }
  if (role === 'core_absent') {
    const d = 4.1;
    return [
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="6.2" fill="none" stroke="${TABLE_INK}" stroke-width="1.6"/>`,
      `<line x1="${(cx - d).toFixed(2)}" y1="${(cy - d).toFixed(2)}" x2="${(cx + d).toFixed(2)}" y2="${(cy + d).toFixed(2)}" stroke="${TABLE_INK}" stroke-width="1.5" stroke-linecap="round"/>`,
      `<line x1="${(cx + d).toFixed(2)}" y1="${(cy - d).toFixed(2)}" x2="${(cx - d).toFixed(2)}" y2="${(cy + d).toFixed(2)}" stroke="${TABLE_INK}" stroke-width="1.5" stroke-linecap="round"/>`,
    ].join('');
  }
  if (role === 'peripheral_present') {
    return `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="4.1" fill="${TABLE_SUB_INK}"/>`;
  }
  if (role === 'peripheral_absent') {
    const d = 3.1;
    return [
      `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="4.1" fill="none" stroke="${TABLE_SUB_INK}" stroke-width="1.25"/>`,
      `<line x1="${(cx - d).toFixed(2)}" y1="${(cy + d).toFixed(2)}" x2="${(cx + d).toFixed(2)}" y2="${(cy - d).toFixed(2)}" stroke="${TABLE_SUB_INK}" stroke-width="1.15" stroke-linecap="round"/>`,
    ].join('');
  }
  return '';
}

function estimateTextWidth(text: string, fontSize: number): number {
  let width = 0;
  for (const ch of text) {
    if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) width += fontSize;
    else if (ch === ' ') width += fontSize * 0.28;
    else if (/[ilI1.,:;'|]/.test(ch)) width += fontSize * 0.32;
    else if (/[mwMW]/.test(ch)) width += fontSize * 0.82;
    else if (/[A-Z]/.test(ch)) width += fontSize * 0.68;
    else width += fontSize * 0.52;
  }
  return width;
}

export function buildRaginTableSvg(params: RaginExportParams): SvgBuildResult {
  const {
    solution,
    conditions,
    variableById,
    countryNames,
    solutionType,
    outcomeLabel,
    sampleSize,
    thresholds,
    methodLabel,
  } = params;
  const padX = 28;
  if (solution.paths.length === 0) {
    const w = 680;
    const h = 140;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${SERIF_FONT_ATTR}"><rect width="${w}" height="${h}" fill="#FFFFFF"/><text x="${padX}" y="70" font-size="13" fill="${TABLE_INK}">No positive configurational paths under the current thresholds.</text></svg>`;
    return { svg, width: w, height: h };
  }

  const pathCount = solution.paths.length;
  const displayOutcome = (outcomeLabel?.trim() || 'Outcome').trim();
  const captionRest = `Configurational paths for ${displayOutcome} (${SOLUTION_TYPE_EN[solutionType]})`;
  const captionFont = 13.5;
  const captionWidth =
    estimateTextWidth('TABLE 1', captionFont) +
    26 +
    estimateTextWidth('|', captionFont) +
    26 +
    estimateTextWidth(captionRest, captionFont);

  const conditionLabels = conditions.map((condition) => {
    const def = variableById.get(condition);
    return {
      condition,
      code: def?.code ?? condition,
      name: def?.nameEn ?? def?.nameZh ?? condition,
    };
  });
  const labelFont = 12.5;
  const maxCondWidth = conditionLabels.reduce(
    (max, item) =>
      Math.max(max, estimateTextWidth(item.code, labelFont) + 8 + estimateTextWidth(item.name, labelFont)),
    0,
  );
  const baseLabelWidth = Math.max(
    250,
    Math.ceil(maxCondWidth + 28),
    Math.ceil(estimateTextWidth('Typical cases (ISO3)', labelFont) + 28),
    Math.ceil(estimateTextWidth('Solution Consistency', labelFont) + 28),
  );
  const groupText = `Outcome: ${displayOutcome}`;
  const groupFont = 12.5;
  const colWidth = Math.max(
    160,
    Math.ceil(estimateTextWidth(groupText, groupFont) / pathCount + 40),
  );
  const computedWidth = padX * 2 + baseLabelWidth + pathCount * colWidth;
  const width = Math.max(680, Math.ceil(captionWidth + padX * 2), computedWidth);
  const labelWidth = baseLabelWidth + Math.max(0, width - computedWidth);
  const pathStart = padX + labelWidth;
  const colCenter = (index: number) => pathStart + index * colWidth + colWidth / 2;
  const pathAreaCenter = (pathStart + (width - padX)) / 2;

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${width}" height="__HEIGHT__" fill="#FFFFFF"/>`);

  // 顶刊表题：TABLE 1 | Configurational paths for <Outcome> (<solution type>)
  const captionBaseline = 34;
  parts.push(
    `<text x="${padX}" y="${captionBaseline}" font-size="${captionFont}" fill="${TABLE_INK}"><tspan font-weight="700" letter-spacing="0.03em">TABLE 1</tspan><tspan dx="10" fill="#9CA3AF" font-weight="400">|</tspan><tspan dx="10" font-weight="400">${escapeXml(captionRest)}</tspan></text>`,
  );

  // 顶线 \toprule：1.5px solid #111827
  const topRuleY = 52;
  parts.push(
    `<line x1="${padX}" y1="${topRuleY}" x2="${width - padX}" y2="${topRuleY}" stroke="${TABLE_INK}" stroke-width="1.5" data-rule="top"/>`,
  );

  // 一级跨列分组表头 + 分组短线 \cmidrule(lr)
  const groupBaseline = topRuleY + 27;
  parts.push(
    `<text x="${pathAreaCenter.toFixed(2)}" y="${groupBaseline}" font-size="${groupFont}" font-weight="700" fill="${TABLE_INK}" text-anchor="middle">${escapeXml(groupText)}</text>`,
  );
  const cmidruleY = groupBaseline + 9;
  const cmidruleInset = Math.min(16, colWidth * 0.12);
  parts.push(
    `<line x1="${(pathStart + cmidruleInset).toFixed(2)}" y1="${cmidruleY}" x2="${(width - padX - cmidruleInset).toFixed(2)}" y2="${cmidruleY}" stroke="${TABLE_SUB_INK}" stroke-width="0.8" data-rule="cmidrule"/>`,
  );

  // 栏目行：Conditions 左对齐；H1/H2 粗斜体居中
  const headerBaseline = cmidruleY + 22;
  parts.push(
    `<text x="${padX}" y="${headerBaseline}" font-size="12.5" font-weight="400" fill="${TABLE_INK}">Conditions</text>`,
  );
  solution.paths.forEach((_, index) => {
    parts.push(
      `<text x="${colCenter(index).toFixed(2)}" y="${headerBaseline}" font-size="13.5" font-weight="700" font-style="italic" fill="${TABLE_INK}" text-anchor="middle">H${index + 1}</text>`,
    );
  });

  // 栏目线 \midrule：0.8px solid #111827
  const midRuleY = headerBaseline + 11;
  parts.push(
    `<line x1="${padX}" y1="${midRuleY}" x2="${width - padX}" y2="${midRuleY}" stroke="${TABLE_INK}" stroke-width="0.8" data-rule="midrule"/>`,
  );

  // 条件行：数据行内部绝不绘制横线
  const rowH = 34;
  let cursorY = midRuleY;
  for (const item of conditionLabels) {
    const baseline = cursorY + 22;
    parts.push(
      `<text x="${padX}" y="${baseline}" font-size="${labelFont}" fill="${TABLE_INK}"><tspan font-weight="600">${escapeXml(item.code)}</tspan><tspan dx="8" font-weight="400">${escapeXml(item.name)}</tspan></text>`,
    );
    solution.paths.forEach((path, index) => {
      const literal = path.literals.find((l) => l.condition === item.condition);
      if (literal && literal.role !== 'dont_care') {
        parts.push(drawSymbol(colCenter(index), cursorY + 17, literal.role));
      }
    });
    cursorY += rowH;
  }

  // 拟合指标区：清爽留白分隔（无额外横线）
  const metricRowH = 27;
  let metricsY = cursorY + 12;
  const pathMetrics: Array<{
    label: string;
    key: 'consistency' | 'rawCoverage' | 'uniqueCoverage' | 'priConsistency';
  }> = [
    { label: 'Consistency', key: 'consistency' },
    { label: 'Raw Coverage', key: 'rawCoverage' },
    { label: 'Unique Coverage', key: 'uniqueCoverage' },
    { label: 'PRI', key: 'priConsistency' },
  ];
  for (const metric of pathMetrics) {
    const baseline = metricsY + 18;
    parts.push(
      `<text x="${padX}" y="${baseline}" font-size="${labelFont}" fill="${TABLE_INK}">${metric.label}</text>`,
    );
    solution.paths.forEach((path, index) => {
      parts.push(
        `<text x="${colCenter(index).toFixed(2)}" y="${baseline}" font-size="12.5" font-weight="500" fill="${TABLE_INK}" text-anchor="middle" style="font-variant-numeric: tabular-nums">${path[metric.key].toFixed(3)}</text>`,
      );
    });
    metricsY += metricRowH;
  }
  metricsY += 3;
  const solutionMetrics: Array<{ label: string; value: number }> = [
    { label: 'Solution Consistency', value: solution.solutionConsistency },
    { label: 'Solution Coverage', value: solution.solutionCoverage },
    { label: 'Solution PRI', value: solution.solutionPRI },
  ];
  for (const metric of solutionMetrics) {
    const baseline = metricsY + 18;
    parts.push(
      `<text x="${padX}" y="${baseline}" font-size="${labelFont}" fill="${TABLE_INK}">${metric.label}</text>`,
    );
    parts.push(
      `<text x="${pathAreaCenter.toFixed(2)}" y="${baseline}" font-size="12.5" font-weight="600" fill="${TABLE_INK}" text-anchor="middle" style="font-variant-numeric: tabular-nums">${metric.value.toFixed(3)}</text>`,
    );
    metricsY += metricRowH;
  }

  // 典型案例行（纯 ISO3 文本，无彩色标签）
  const casesTopY = metricsY + 8;
  const charsPerCol = Math.max(14, Math.floor((colWidth - 28) / (11.5 * 0.56)));
  const caseLines = solution.paths.map((path) => {
    const wrapped = wrapCommaList(isoCasesOf(path, countryNames), charsPerCol);
    return wrapped.length > 0 ? wrapped : ['—'];
  });
  const maxCaseLines = Math.max(1, ...caseLines.map((lines) => lines.length));
  const caseRowH = Math.max(28, maxCaseLines * 15 + 14);
  parts.push(
    `<text x="${padX}" y="${(casesTopY + 18).toFixed(2)}" font-size="${labelFont}" fill="${TABLE_INK}">Typical cases (ISO3)</text>`,
  );
  caseLines.forEach((lines, index) => {
    const cx = colCenter(index);
    const firstBase = casesTopY + caseRowH / 2 - ((lines.length - 1) * 15) / 2 + 4;
    lines.forEach((line, lineIndex) => {
      parts.push(
        `<text x="${cx.toFixed(2)}" y="${(firstBase + lineIndex * 15).toFixed(2)}" font-size="11.5" fill="${TABLE_INK}" text-anchor="middle">${escapeXml(line)}</text>`,
      );
    });
  });
  cursorY = casesTopY + caseRowH;

  // 底线 \bottomrule：1.5px solid #111827
  const bottomRuleY = cursorY + 6;
  parts.push(
    `<line x1="${padX}" y1="${bottomRuleY}" x2="${width - padX}" y2="${bottomRuleY}" stroke="${TABLE_INK}" stroke-width="1.5" data-rule="bottom"/>`,
  );

  // 底线正下方小号斜体表注：符号说明 + 口径说明（按语义断行，避免截断符号释义）
  const noteFont = 10.5;
  const maxNoteChars = Math.max(60, Math.floor((width - padX * 2) / 5.2));
  const caliberParts: string[] = [];
  if (sampleSize != null) caliberParts.push(`N = ${sampleSize} cases.`);
  if (thresholds) {
    caliberParts.push(
      `Frequency threshold ≥ ${thresholds.freqThreshold}; raw consistency threshold ≥ ${thresholds.consistencyThreshold.toFixed(2)}; PRI threshold ≥ ${thresholds.priThreshold.toFixed(2)}${methodLabel ? `; ${methodLabel}` : ''}.`,
    );
  } else if (methodLabel) {
    caliberParts.push(`${methodLabel}.`);
  }
  const noteParagraphs = [
    'Core and peripheral conditions are identified from the intersection of the parsimonious and intermediate solutions.',
    ...(caliberParts.length > 0 ? [caliberParts.join(' ')] : []),
  ].flatMap((paragraph) => wrapLongLine(paragraph, maxNoteChars));
  const noteLines = [
    'Note: ● core condition present; ⊗ core condition absent;',
    "• peripheral condition present; ⊘ peripheral condition absent; blank = don't care.",
    ...noteParagraphs,
  ];
  let noteBaseline = bottomRuleY + 21;
  noteLines.forEach((line, index) => {
    if (index === 0 && line.startsWith('Note:')) {
      const rest = line.slice(5).trimStart();
      parts.push(
        `<text x="${padX}" y="${noteBaseline}" font-size="${noteFont}" fill="${TABLE_SUB_INK}"><tspan font-style="italic" font-weight="600">Note:</tspan>${rest ? `<tspan dx="4">${escapeXml(rest)}</tspan>` : ''}</text>`,
      );
    } else {
      parts.push(
        `<text x="${padX}" y="${noteBaseline}" font-size="${noteFont}" fill="${TABLE_SUB_INK}">${escapeXml(line)}</text>`,
      );
    }
    noteBaseline += 15;
  });

  const height = Math.round(noteBaseline - 15 + 22);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Publication-style three-line QCA table" font-family="${SERIF_FONT_ATTR}">\n${parts
    .join('\n')
    .replace('__HEIGHT__', String(height))}\n</svg>`;
  return { svg, width, height };
}

/* ------------------------------------------------------------------ */
/* 3) 2D 论文级组态世界地图（Equal Earth + 仅海岸线）                    */
/* ------------------------------------------------------------------ */

export async function buildPolicyMapSvg(
  params: PolicyMapExportParams,
): Promise<SvgBuildResult> {
  const {
    dataset,
    solution,
    solutionType,
    selection,
    cases,
    conditions,
    outcomeLabel,
    thresholds,
    methodLabel,
  } = params;

  const W = 960;
  const projectionBox: [[number, number], [number, number]] = [
    [28, 64],
    [W - 28, 468],
  ];

  const topology = await loadWorldTopology();
  const land = getLandGeometry(topology) as unknown as GeoPermissibleObjects;
  const projection = geoEqualEarth().fitExtent(projectionBox, land);
  const pathGen = geoPath(projection);
  const landPath = pathGen(land) ?? '';

  const legendItems: Array<{ index: number; path: SolutionPath }> = [];
  if (selection === 'all') {
    solution.paths.forEach((path, index) => legendItems.push({ index, path }));
  } else if (solution.paths[selection]) {
    legendItems.push({ index: selection, path: solution.paths[selection] });
  }

  const projected = buildProjectedCases(solution, selection, cases, conditions);
  const countryById = new Map(dataset.countries.map((c) => [c.id, c]));

  const legendTop = 486;
  const legendPad = 12;
  const itemH = 34;
  const boxH = legendPad * 2 + Math.max(1, legendItems.length) * itemH + 36;
  const H = legendTop + boxH + 18;

  const parts: string[] = [];
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#FFFFFF"/>`);

  // 标题
  const titleText =
    selection === 'all'
      ? '组态路径全球分布图 · 全部路径'
      : `组态路径全球分布图 · H${selection + 1} ${inferPathTitle(
          solution.paths[selection],
          selection,
        )}`;
  parts.push(
    `<text x="28" y="30" font-size="17" font-weight="700" fill="#1E242B" font-family="${FONT_FAMILY}">${escapeXml(titleText)}</text>`,
  );
  parts.push(
    `<text x="${W - 28}" y="30" font-size="10.5" fill="#646E7A" text-anchor="end" font-family="${FONT_FAMILY}">${escapeXml(
      `Equal Earth projection · ${SOLUTION_TYPE_SHORT[solutionType]}${methodLabel ? ` · ${methodLabel}` : ''}`,
    )}</text>`,
  );
  const subtitleBits = [
    dataset.titleZh,
    outcomeLabel ? `结果变量：${outcomeLabel}` : null,
    `N = ${cases.length}`,
    `Solution Cons = ${solution.solutionConsistency.toFixed(3)}`,
    `Cov = ${solution.solutionCoverage.toFixed(3)}`,
    `PRI = ${solution.solutionPRI.toFixed(3)}`,
  ].filter(Boolean);
  parts.push(
    `<text x="28" y="49" font-size="11" fill="#646E7A" font-family="${FONT_FAMILY}">${escapeXml(
      subtitleBits.join('  ·  '),
    )}</text>`,
  );

  // 陆地与海岸线（不绘制任何内部国界）
  parts.push(
    `<path d="${landPath}" fill="#F6F3EC" stroke="#A8A091" stroke-width="0.55" stroke-linejoin="round"/>`,
  );

  // 样本国家淡色背景点，提供地理语境
  const highlightedIds = new Set(projected.map((item) => item.countryId));
  for (const country of dataset.countries) {
    if (!country.coords || highlightedIds.has(country.id)) continue;
    const xy = projection(country.coords);
    if (!xy) continue;
    parts.push(
      `<circle cx="${xy[0].toFixed(2)}" cy="${xy[1].toFixed(2)}" r="1.7" fill="#D5CEC0"/>`,
    );
  }

  // 高亮组态案例国家
  for (const item of projected) {
    const country = countryById.get(item.countryId);
    if (!country?.coords) continue;
    const xy = projection(country.coords);
    if (!xy) continue;
    const [x, y] = xy;
    const radius = 3.2 + Math.max(0, Math.min(1, item.membership)) * 4.2;
    const iso = country.iso3;
    parts.push(
      `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${(radius + 4).toFixed(2)}" fill="${item.color}" opacity="0.16"/>`,
    );
    parts.push(
      `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="${radius.toFixed(2)}" fill="${item.color}" stroke="#FFFFFF" stroke-width="1.2"/>`,
    );
    parts.push(
      `<text x="${(x + radius + 3.5).toFixed(2)}" y="${(y + 3.2).toFixed(2)}" font-size="9.5" font-weight="600" fill="#1E242B" stroke="#FFFFFF" stroke-width="2.6" paint-order="stroke" stroke-linejoin="round" font-family="${FONT_FAMILY}">${escapeXml(iso)}</text>`,
    );
  }

  // 图例与指标盒
  parts.push(
    `<rect x="24" y="${legendTop}" width="${W - 48}" height="${boxH}" rx="10" fill="#FDFBF7" stroke="#E5E0D5" stroke-width="0.9"/>`,
  );
  legendItems.forEach((item, row) => {
    const color = pathColor(item.index);
    const rowY = legendTop + legendPad + row * itemH;
    parts.push(
      `<circle cx="44" cy="${rowY + 11}" r="5" fill="${color}"/>`,
    );
    parts.push(
      `<text x="58" y="${rowY + 15}" font-size="12" font-weight="700" fill="${color}" font-family="${FONT_FAMILY}">H${item.index + 1}</text>`,
    );
    parts.push(
      `<text x="84" y="${rowY + 15}" font-size="12" font-weight="600" fill="#1E242B" font-family="${FONT_FAMILY}">${escapeXml(
        inferPathTitle(item.path, item.index),
      )}</text>`,
    );
    parts.push(
      `<text x="${W - 40}" y="${rowY + 15}" font-size="10.5" fill="#646E7A" text-anchor="end" font-family="${FONT_FAMILY}">${escapeXml(
        `Cons ${item.path.consistency.toFixed(3)} · Raw Cov ${item.path.rawCoverage.toFixed(3)} · Unique Cov ${item.path.uniqueCoverage.toFixed(3)} · PRI ${item.path.priConsistency.toFixed(3)}`,
      )}</text>`,
    );
    parts.push(
      `<text x="58" y="${rowY + 28}" font-size="9.5" fill="#646E7A" font-family="${FONT_FAMILY}">Path: ${escapeXml(item.path.term)}</text>`,
    );
  });
  if (legendItems.length === 0) {
    parts.push(
      `<text x="44" y="${legendTop + 28}" font-size="11.5" fill="#646E7A" font-family="${FONT_FAMILY}">当前选择下无正向组态路径。</text>`,
    );
  }
  const summaryY = legendTop + boxH - 30;
  parts.push(
    `<line x1="40" y1="${summaryY - 12}" x2="${W - 40}" y2="${summaryY - 12}" stroke="#EAE5DA" stroke-width="0.8"/>`,
  );
  const thresholdText = thresholds
    ? `  ·  Thresholds: freq ≥ ${thresholds.freqThreshold}, raw cons ≥ ${thresholds.consistencyThreshold.toFixed(2)}, PRI ≥ ${thresholds.priThreshold.toFixed(2)}`
    : '';
  parts.push(
    `<text x="40" y="${summaryY + 4}" font-size="10.5" font-weight="600" fill="#1E242B" font-family="${FONT_FAMILY}">${escapeXml(
      `Solution Consistency = ${solution.solutionConsistency.toFixed(3)}  ·  Solution Coverage = ${solution.solutionCoverage.toFixed(3)}  ·  Solution PRI = ${solution.solutionPRI.toFixed(3)}${thresholdText}`,
    )}</text>`,
  );
  parts.push(
    `<text x="40" y="${summaryY + 20}" font-size="9.5" fill="#8A8F96" font-family="${FONT_FAMILY}">${escapeXml(
      'Equal Earth equal-area projection · Coastline only (no disputed borders) · Dot size = path membership μ · Generated locally by PoliQCA',
    )}</text>`,
  );

  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="2D 论文级组态世界地图">\n${parts.join(
    '\n',
  )}\n</svg>`;
  return { svg, width: W, height: H };
}

/* ------------------------------------------------------------------ */
/* 4) Markdown 实证结果草稿                                             */
/* ------------------------------------------------------------------ */

function roleOfCondition(path: SolutionPath, condition: string): LiteralRole {
  return path.literals.find((l) => l.condition === condition)?.role ?? 'dont_care';
}

export function buildMarkdownReport(params: ReportExportParams): string {
  const {
    dataset,
    config,
    result,
    solution,
    variableById,
    countryNames,
    clean,
    strategyLabel,
    manualEdits,
    robustness,
  } = params;
  const generatedAt = params.generatedAt ?? new Date().toISOString();
  const outcomeDef = variableById.get(config.outcome);
  const lines: string[] = [];

  lines.push(`# PoliQCA 实证结果草稿 — ${dataset.titleZh}`);
  lines.push('');
  lines.push(`> 自动生成时间：${generatedAt} ｜ 生成方式：PoliQCA 纯前端本地 QCA 引擎（全部数值取自当前真实计算，未编造任何未计算数值）`);
  lines.push(`> 当前解类型：**${SOLUTION_TYPE_LABELS[config.solutionType]}** ｜ 方法：${config.method === 'crisp' ? 'csQCA 清晰集二分法' : `fsQCA 直接法（${config.preset} 分位锚点）`}`);
  lines.push('');

  /* 1. 样本说明 */
  lines.push('## 1. 样本与数据清洗说明');
  lines.push('');
  lines.push(`- 数据集：${dataset.titleZh}（\`${dataset.id}\`）${dataset.dateWindow ? `，观测窗口 ${dataset.dateWindow}` : ''}`);
  if (dataset.generatedAt) lines.push(`- 数据快照生成时间：${dataset.generatedAt}`);
  lines.push(
    `- 结果变量：**${outcomeDef ? `${outcomeDef.code} ${outcomeDef.nameZh}` : config.outcome}**${outcomeDef?.unit ? `（${outcomeDef.unit}）` : ''}`,
  );
  lines.push(
    `- 前因条件：${config.conditions
      .map((id) => {
        const def = variableById.get(id);
        return def ? `${def.code} ${def.nameZh}` : id;
      })
      .join('；')}`,
  );
  lines.push(`- 清洗策略：${strategyLabel}`);
  if (clean) {
    lines.push(
      `- 清洗统计：纳入样本池 ${clean.stats.includedCount} 国；清洗后有效行 ${clean.stats.rowCount} 行；缺失单元格 ${clean.stats.missingCells}；中位数填补 ${clean.stats.imputedCells}；IQR 离群值 ${clean.stats.outlierCells}；人工修订 ${clean.stats.editedCells}；策略剔除 ${clean.stats.excludedCount}`,
    );
  }
  lines.push(
    `- 进入 QCA 校准的有效案例：**${result.calibratedCases.length}** 个${result.excludedCases.length > 0 ? `；因模型变量缺失被清单删除（listwise deletion）${result.excludedCases.length} 个：${result.excludedCases.map((id) => `${countryNames[id]?.nameZh ?? id}（${countryNames[id]?.iso3 ?? id}）`).join('、')}` : ''}`,
  );
  const editEntries: Array<{ countryId: string; variableId: string; value: number }> = [];
  for (const [countryId, row] of Object.entries(manualEdits ?? {})) {
    for (const [variableId, value] of Object.entries(row)) {
      if (Number.isFinite(value)) editEntries.push({ countryId, variableId, value });
    }
  }
  if (editEntries.length > 0) {
    lines.push(
      `- 人工修订记录（${editEntries.length} 项）：${editEntries
        .map((entry) => {
          const c = countryNames[entry.countryId];
          const v = variableById.get(entry.variableId);
          return `${c?.nameZh ?? entry.countryId} · ${v?.code ?? entry.variableId} = ${entry.value}`;
        })
        .join('；')}`,
    );
  } else {
    lines.push('- 人工修订记录：无');
  }
  lines.push('');

  /* 2. 校准锚点 */
  lines.push('## 2. 校准锚点');
  lines.push('');
  if (config.method === 'crisp') {
    lines.push('| 变量 | 角色 | 原始最小值 | 原始最大值 | 清晰集阈值 | 判定规则 | 反向编码 |');
    lines.push('| :--- | :--- | ---: | ---: | ---: | :--- | :--- |');
  } else {
    lines.push('| 变量 | 角色 | 方法 | 原始最小值 | 原始最大值 | T0（完全不隶属） | Tc（交叉点） | T1（完全隶属） |');
    lines.push('| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |');
  }
  const modelVars = [config.outcome, ...config.conditions];
  for (const varId of modelVars) {
    const def = variableById.get(varId);
    const info = result.variableInfo[varId];
    const label = def ? `${def.code} ${def.nameZh}` : varId;
    const roleLabel = varId === config.outcome ? '结果变量' : '前因条件';
    const decimals = def?.decimals;
    if (!info) {
      lines.push(`| ${markdownCell(label)} | ${roleLabel} | — | — | — | — | — | — |`);
      continue;
    }
    if (info.method === 'crisp') {
      const opts = info.crispOptions ?? {};
      lines.push(
        `| ${markdownCell(label)} | ${roleLabel} | ${info.rawMin.toFixed(decimals ?? 2)} | ${info.rawMax.toFixed(decimals ?? 2)} | ${(opts.threshold ?? 0).toFixed(decimals ?? 2)} | x ${opts.rule === 'gt' ? '>' : '≥'} 阈值 → 1 | ${opts.reverse ? '是' : '否'} |`,
      );
    } else {
      const anchors = info.anchors ?? { t0: 0, tc: 0, t1: 0 };
      lines.push(
        `| ${markdownCell(label)} | ${roleLabel} | 直接法（${config.preset}） | ${info.rawMin.toFixed(decimals ?? 2)} | ${info.rawMax.toFixed(decimals ?? 2)} | ${anchors.t0.toFixed(decimals ?? 2)} | ${anchors.tc.toFixed(2)} | ${anchors.t1.toFixed(decimals ?? 2)} |`,
      );
    }
  }
  lines.push('');
  if (config.method === 'direct') {
    lines.push(`- 锚点预设：${config.preset}；0.5 → 0.501 微调：${config.adjustHalf ? '开启' : '关闭'}`);
  }
  lines.push('');

  /* 3. 必要条件结论 */
  lines.push('## 3. 单项必要条件检验');
  lines.push('');
  lines.push(`判定阈值：Consistency ≥ ${result.necessity.threshold.toFixed(3)}。`);
  lines.push('');
  lines.push('| 条件 | Consistency | Coverage | 判定 |');
  lines.push('| :--- | ---: | ---: | :--- |');
  const sortedNecessity = [...result.necessity.rows].sort((a, b) => b.consistency - a.consistency);
  for (const row of sortedNecessity) {
    const def = variableById.get(row.variable);
    const label = row.negated
      ? `~${def?.code ?? row.variable}（${def?.nameZh ?? row.variable}缺失）`
      : `${def?.code ?? row.variable}（${def?.nameZh ?? row.variable}）`;
    const verdict = row.isNecessary ? '**必要条件**' : row.consistency >= 0.85 ? '临界' : '—';
    lines.push(
      `| ${markdownCell(label)} | ${row.consistency.toFixed(3)} | ${row.coverage.toFixed(3)} | ${verdict} |`,
    );
  }
  lines.push('');
  if (result.necessity.necessary.length > 0) {
    lines.push(
      `**结论**：在 Consistency ≥ ${result.necessity.threshold.toFixed(3)} 的判定标准下，检出 ${result.necessity.necessary.length} 个潜在必要条件：${result.necessity.necessary.join('、')}。`,
    );
  } else {
    const top = sortedNecessity[0];
    const topDef = top ? variableById.get(top.variable) : undefined;
    lines.push(
      `**结论**：未检出 Consistency ≥ ${result.necessity.threshold.toFixed(3)} 的必要条件；最高值为 ${top ? `${top.negated ? '~' : ''}${topDef?.code ?? top.variable}（${(topDef?.nameZh ?? top.variable)}）` : '—'}，Consistency = ${top ? top.consistency.toFixed(3) : '—'}、Coverage = ${top ? top.coverage.toFixed(3) : '—'}。`,
    );
  }
  lines.push('');

  /* 4. Ragin 符号表 */
  lines.push(`## 4. Ragin / Fiss 组态符号表（${SOLUTION_TYPE_ZH[config.solutionType]}）`);
  lines.push('');
  if (solution.paths.length === 0) {
    lines.push('当前阈值与方向性假设下未得到正向组态路径。');
  } else {
    const header = [
      '前因条件',
      ...solution.paths.map((_, index) => `H${index + 1}`),
    ];
    lines.push(`| ${header.join(' | ')} |`);
    lines.push(`| :--- | ${solution.paths.map(() => ':---:').join(' | ')} |`);
    for (const condition of config.conditions) {
      const def = variableById.get(condition);
      const label = def ? `${def.code} ${def.nameZh}` : condition;
      const cells = solution.paths.map((path) => {
        const role = roleOfCondition(path, condition);
        return MARKDOWN_SYMBOLS[role] || ' ';
      });
      lines.push(`| ${markdownCell(label)} | ${cells.join(' | ')} |`);
    }
    const metricSpec: Array<{
      label: string;
      key: 'consistency' | 'rawCoverage' | 'uniqueCoverage' | 'priConsistency';
    }> = [
      { label: 'Consistency', key: 'consistency' },
      { label: 'Raw Coverage', key: 'rawCoverage' },
      { label: 'Unique Coverage', key: 'uniqueCoverage' },
      { label: 'PRI', key: 'priConsistency' },
    ];
    for (const metric of metricSpec) {
      lines.push(
        `| ${metric.label} | ${solution.paths.map((path) => path[metric.key].toFixed(3)).join(' | ')} |`,
      );
    }
    lines.push(
      `| 典型案例 | ${solution.paths.map((path) => markdownCell(isoCasesOf(path, countryNames) || '—')).join(' | ')} |`,
    );
    lines.push('');
    lines.push(
      `- 符号说明：● 核心条件存在；⊗ 核心条件缺失；• 边缘条件存在；⊘ 边缘条件缺失；空白为无关条件。`,
    );
    lines.push(
      `- 总体解指标：Solution Consistency = **${solution.solutionConsistency.toFixed(3)}** · Solution Coverage = **${solution.solutionCoverage.toFixed(3)}** · Solution PRI = **${solution.solutionPRI.toFixed(3)}**`,
    );
    lines.push(
      `- 路径表达式：${solution.paths.map((path, index) => `H${index + 1} = \`${path.term}\``).join('；')}`,
    );
    lines.push(
      `- 真值表阈值：频数 ≥ ${config.freqThreshold}，原始一致性 ≥ ${config.consistencyThreshold.toFixed(2)}，PRI ≥ ${config.priThreshold.toFixed(2)}；正向组态 ${result.truthTable.positiveRows.length} 个，逻辑余项 ${result.truthTable.remainderRows.length} 个。`,
    );
    lines.push(
      `- 方向性假设：${config.conditions
        .map((id) => {
          const def = variableById.get(id);
          return `${def?.code ?? id}=${EXPECTATION_LABELS[config.expectations[id] ?? 'none'] ?? config.expectations[id] ?? '不设假设'}`;
        })
        .join('；')}`,
    );
  }
  lines.push('');

  /* 5. 路径典型案例与政策链接 */
  lines.push('## 5. 路径覆盖的典型案例与官方政策链接');
  lines.push('');
  if (solution.paths.length === 0) {
    lines.push('无正向组态路径，故无典型案例列表。');
  } else {
    solution.paths.forEach((path, index) => {
      lines.push(
        `### H${index + 1} · ${inferPathTitle(path, index)}（\`${path.term}\`）`,
      );
      lines.push('');
      lines.push(
        `- 路径指标：Consistency = ${path.consistency.toFixed(3)} · Raw Coverage = ${path.rawCoverage.toFixed(3)} · Unique Coverage = ${path.uniqueCoverage.toFixed(3)} · PRI = ${path.priConsistency.toFixed(3)}`,
      );
      const memberships = coveredCaseMemberships(path, result.calibratedCases, config.conditions);
      if (memberships.length === 0) {
        lines.push('- 典型案例国家：无（路径隶属度 > 0.5 的案例为 0）');
      } else {
        lines.push(`- 典型案例国家（路径隶属度 μ > 0.5，共 ${memberships.length} 个）：`);
        lines.push('');
        lines.push('  | 国家 | ISO3 | 路径隶属度 μ | 结果变量原始值 |');
        lines.push('  | :--- | :--- | ---: | ---: |');
        for (const item of memberships) {
          const country = dataset.countries.find((c) => c.id === item.caseId);
          const name = country?.nameZh ?? countryNames[item.caseId]?.nameZh ?? item.caseId;
          const iso = country?.iso3 ?? countryNames[item.caseId]?.iso3 ?? item.caseId;
          const rawValue = country?.metrics[config.outcome];
          const rawText =
            rawValue == null || !Number.isFinite(rawValue)
              ? '—'
              : rawValue.toFixed(outcomeDef?.decimals ?? 2);
          lines.push(
            `  | ${markdownCell(name)} | ${iso} | ${item.membership.toFixed(3)} | ${rawText}${outcomeDef?.unit ? ` ${outcomeDef.unit}` : ''} |`,
          );
        }
        lines.push('');
        lines.push('  **官方政策链接**：');
        lines.push('');
        let linkCount = 0;
        const seenUrls = new Set<string>();
        for (const item of memberships) {
          const country = dataset.countries.find((c) => c.id === item.caseId);
          if (!country) continue;
          for (const policy of country.policies) {
            if (seenUrls.has(policy.url)) continue;
            seenUrls.add(policy.url);
            linkCount += 1;
            lines.push(
              `  - ${country.nameZh}： [${policy.title}](${policy.url}) — ${policy.agency}`,
            );
          }
        }
        if (linkCount === 0) lines.push('  - 该路径覆盖国家在当前数据集中未收录官方政策链接。');
      }
      lines.push('');
    });
  }

  /* 6. 稳健性检验 */
  lines.push('## 6. 稳健性检验结论');
  lines.push('');
  if (!robustness) {
    lines.push('本次导出未包含稳健性检验结果。');
  } else {
    lines.push(`- 总体判定：**${robustness.overallRobust ? '整体稳健' : '存在敏感项，需谨慎解释'}** — ${robustness.summary}`);
    lines.push('');
    lines.push('| 检验项 | 基准路径数 | 替代路径数 | 替代⊆基准一致性 | 基准⊆替代一致性 | ΔConsistency | ΔCoverage | 判定 |');
    lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |');
    for (const check of robustness.checks) {
      if (check.skipped) {
        lines.push(`| ${markdownCell(check.label)} | — | — | — | — | — | — | 不适用 |`);
      } else {
        lines.push(
          `| ${markdownCell(check.label)} | ${check.baselinePathTerms.length} | ${check.alternativePathTerms.length} | ${check.altSubsetBaselineConsistency.toFixed(3)} | ${check.baselineSubsetAltConsistency.toFixed(3)} | ${check.deltaSolutionConsistency >= 0 ? '+' : ''}${check.deltaSolutionConsistency.toFixed(3)} | ${check.deltaSolutionCoverage >= 0 ? '+' : ''}${check.deltaSolutionCoverage.toFixed(3)} | ${check.robust ? '稳健' : '敏感'} |`,
        );
      }
    }
    lines.push('');
    for (const check of robustness.checks) {
      lines.push(`- ${check.summary}`);
    }
  }
  lines.push('');

  /* 7. 方法与参数备忘 */
  lines.push('## 7. 方法与参数备忘');
  lines.push('');
  lines.push(
    `- 校准：${config.method === 'crisp' ? 'csQCA 清晰集二分法' : `fsQCA 直接法（${config.preset} 分位锚点；0.5 → 0.501 ${config.adjustHalf ? '开启' : '关闭'}）`}`,
  );
  lines.push(
    `- 真值表：频数阈值 ≥ ${config.freqThreshold}；原始一致性阈值 ≥ ${config.consistencyThreshold.toFixed(2)}；PRI 阈值 ≥ ${config.priThreshold.toFixed(2)}`,
  );
  lines.push(
    `- 布尔最小化：Quine-McCluskey 质蕴涵项 + Petrick 最小覆盖；核心/边缘条件依据简约解与中间解的交集判定；当前解类型为${SOLUTION_TYPE_LABELS[config.solutionType]}。`,
  );
  lines.push(
    '- 政策编码说明：X5「碳定价与气候政策强度」为 0–100 指数，基准编码参考 World Bank Carbon Pricing Dashboard 与官方气候法案索引；若使用 AI 辅助编码，其建议分值与原文依据摘录须由研究者人工复核后方可纳入正式分析。',
  );
  lines.push('- 复现：本报告全部数值均由 PoliQCA 纯前端引擎基于当前样本与参数实时计算；完整复现数据包可通过「导出复现包 (JSON)」获取。');
  lines.push('');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* 5) 完整复现数据包 JSON                                               */
/* ------------------------------------------------------------------ */

export function buildReproducePackage(params: ReportExportParams): string {
  const {
    dataset,
    config,
    result,
    solution,
    variableById,
    clean,
    strategyLabel,
    manualEdits,
    robustness,
  } = params;
  const outcomeDef = variableById.get(config.outcome);

  const cleanRows = (clean?.rows ?? []).map((row) => {
    const raw: Record<string, number | null> = {};
    const cleaned: Record<string, number | null> = {};
    const flags: Record<string, { isEdited: boolean; isImputed: boolean; isMissing: boolean; isOutlier: boolean }> = {};
    for (const variable of dataset.variables) {
      const cell = row.cells[variable.id];
      raw[variable.id] = cell?.raw ?? null;
      cleaned[variable.id] = cell?.value ?? null;
      flags[variable.id] = {
        isEdited: Boolean(cell?.isEdited),
        isImputed: Boolean(cell?.isImputed),
        isMissing: Boolean(cell?.isMissing),
        isOutlier: Boolean(cell?.isOutlier),
      };
    }
    return {
      id: row.country.id,
      iso3: row.country.iso3,
      nameZh: row.country.nameZh,
      nameEn: row.country.nameEn,
      region: row.country.region,
      raw,
      cleaned,
      flags,
    };
  });

  const resolvedAnchors: Record<string, unknown> = {};
  for (const varId of [config.outcome, ...config.conditions]) {
    const info = result.variableInfo[varId];
    if (!info) continue;
    resolvedAnchors[varId] =
      info.method === 'crisp'
        ? { method: 'crisp', rawMin: info.rawMin, rawMax: info.rawMax, ...info.crispOptions }
        : {
            method: 'direct',
            rawMin: info.rawMin,
            rawMax: info.rawMax,
            anchors: info.anchors,
          };
  }

  const payload = {
    schema_version: '1.0.0',
    generator: 'PoliQCA — client-side transparent QCA workbench',
    generated_at: params.generatedAt ?? new Date().toISOString(),
    dataset: {
      key: dataset.key,
      id: dataset.id,
      title_zh: dataset.titleZh,
      subtitle_zh: dataset.subtitleZh,
      generated_at: dataset.generatedAt ?? null,
      date_window: dataset.dateWindow ?? null,
      description: dataset.description ?? null,
      is_benchmark: Boolean(dataset.isBenchmark),
      variables: dataset.variables,
      countries: dataset.countries.map((c) => ({
        id: c.id,
        iso3: c.iso3,
        name_zh: c.nameZh,
        name_en: c.nameEn,
        region: c.region,
        coords: c.coords,
        policy_instrument: c.policyInstrument ?? null,
        policies: c.policies,
        metrics: c.metrics,
        metric_years: c.metricYears,
      })),
    },
    cleaning: {
      strategy: params.strategy ?? null,
      strategy_label: strategyLabel,
      manual_edits: manualEdits ?? {},
      stats: clean?.stats ?? null,
      rows: cleanRows,
      excluded_by_strategy: (clean?.excluded ?? []).map((item) => ({
        id: item.country.id,
        iso3: item.country.iso3,
        name_zh: item.country.nameZh,
        missing_variables: item.missingVars.map((v) => v.id),
      })),
    },
    model: {
      outcome: config.outcome,
      outcome_label: outcomeDef?.nameZh ?? config.outcome,
      conditions: config.conditions,
      solution_type: config.solutionType,
      calibration: {
        method: config.method,
        preset: config.preset,
        adjust_half: config.adjustHalf,
        resolved: resolvedAnchors,
      },
      truth_table_thresholds: {
        frequency: config.freqThreshold,
        raw_consistency: config.consistencyThreshold,
        pri: config.priThreshold,
      },
      directional_expectations: config.expectations,
      complete_case_ids: result.calibratedCases.map((c) => c.id),
      excluded_case_ids: result.excludedCases,
    },
    truth_table: {
      thresholds: result.truthTable.thresholds,
      positive_configs: result.truthTable.positiveRows.map((r) => r.config),
      remainder_configs: result.truthTable.remainderRows.map((r) => r.config),
      rows: result.truthTable.rows.map((row) => ({
        index: row.index,
        config: row.config,
        label: row.label,
        bits: row.bits,
        frequency: row.frequency,
        cases: row.cases,
        raw_consistency: row.rawConsistency,
        pri_consistency: row.priConsistency,
        outcome: row.outcome,
      })),
    },
    necessity: result.necessity,
    solutions: {
      complex: result.solutions.complex,
      intermediate: result.solutions.intermediate,
      parsimonious: result.solutions.parsimonious,
      easy_counterfactuals: result.solutions.easyCounterfactuals,
      selected_solution: solution,
    },
    calibrated_cases: result.calibratedCases,
    robustness: robustness
      ? {
          overall_robust: robustness.overallRobust,
          summary: robustness.summary,
          baseline_path_terms: robustness.baselinePathTerms,
          baseline_solution_consistency: robustness.baselineSolutionConsistency,
          baseline_solution_coverage: robustness.baselineSolutionCoverage,
          checks: robustness.checks.map((check) => ({
            id: check.id,
            label: check.label,
            kind: check.kind,
            skipped: check.skipped,
            parameter_change: check.parameterChange,
            baseline_path_terms: check.baselinePathTerms,
            alternative_path_terms: check.alternativePathTerms,
            common_paths: check.commonPaths,
            new_paths: check.newPaths,
            dropped_paths: check.droppedPaths,
            subset_relation: check.subsetRelation,
            alt_subset_baseline_consistency: check.altSubsetBaselineConsistency,
            baseline_subset_alt_consistency: check.baselineSubsetAltConsistency,
            delta_solution_consistency: check.deltaSolutionConsistency,
            delta_solution_coverage: check.deltaSolutionCoverage,
            robust: check.robust,
            summary: check.summary,
          })),
        }
      : null,
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}
