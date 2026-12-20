/**
 * Ragin / Fiss 组态符号表：
 * Elsevier / Wiley 国际顶刊 booktabs 三线表风格（纯白纸面 #FFFFFF、学术衬线体、
 * 3 条主横线 + 分组跨列短线，无竖线/斑马纹/行分隔线）。
 * 条件为行、组态路径为列；「反投到地球 →」等交互按钮隔离在表格卡片顶部操作栏，
 * 导出 SVG / PNG / LaTeX 时仅包含论文表格本体。
 */

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Layers,
  Table2,
  X,
} from 'lucide-react';
import type {
  NecessityResult,
  QcaCase,
  RobustnessReport,
  Solution,
  SolutionType,
} from '../engine';
import type { VariableDef } from '../utils/dataset';
import type { CompositeFigureParams } from '../utils/compositeFigureExporter';
import {
  ACADEMIC_SERIF_FONT,
  buildLatexTable,
  buildRaginTableSvg,
  buildTableNoteText,
  copyText,
  downloadBlob,
  downloadText,
  formatOutcomeLabel,
  solutionTypeEnglishLabel,
  svgToPngBlob,
  type ExportThresholds,
} from '../utils/exporters';
import { pathColor } from '../utils/pathProjection';
import CompositeFigureModal from './CompositeFigureModal';

interface RaginTableProps {
  solution: Solution;
  conditions: string[];
  variableById: Map<string, VariableDef>;
  countryNames: Record<string, { nameZh: string; iso3: string }>;
  solutionType: SolutionType;
  onProjectPath: (pathIndex: number) => void;
  thresholds?: ExportThresholds;
  methodLabel?: string;
  outcomeVariable?: VariableDef;
  sampleSize?: number;
  cases?: QcaCase[];
  necessity?: NecessityResult | null;
  datasetTitle?: string;
  calibrationLabel?: string;
  robustness?: RobustnessReport | null;
}

const SOLUTION_LABELS: Record<SolutionType, string> = {
  intermediate: '中间解（Intermediate）',
  parsimonious: '简约解（Parsimonious）',
  complex: '复杂解（Complex）',
};

const ROLE_TITLES: Record<string, string> = {
  core_present: '核心条件存在（●）',
  core_absent: '核心条件缺失（⊗）',
  peripheral_present: '边缘条件存在（•）',
  peripheral_absent: '边缘条件缺失（⊘）',
  dont_care: '无关条件',
};

const PATH_METRICS: Array<{
  label: string;
  key: 'consistency' | 'rawCoverage' | 'uniqueCoverage' | 'priConsistency';
}> = [
  { label: 'Consistency', key: 'consistency' },
  { label: 'Raw Coverage', key: 'rawCoverage' },
  { label: 'Unique Coverage', key: 'uniqueCoverage' },
  { label: 'PRI', key: 'priConsistency' },
];

function formatTerm(
  literals: Solution['paths'][number]['literals'],
  variableById: Map<string, VariableDef>,
): string {
  return literals
    .filter((literal) => literal.present !== null)
    .map((literal) => {
      const def = variableById.get(literal.condition);
      const label = def ? `${def.code}·${def.nameEn ?? def.nameZh}` : literal.condition;
      return `${literal.present ? '' : '~'}${label}`;
    })
    .join(' * ');
}

export default function RaginTable({
  solution,
  conditions,
  variableById,
  countryNames,
  solutionType,
  onProjectPath,
  thresholds,
  methodLabel,
  outcomeVariable,
  sampleSize,
  cases,
  necessity,
  datasetTitle,
  calibrationLabel,
  robustness,
}: RaginTableProps) {
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [compositePreviewOpen, setCompositePreviewOpen] = useState(false);

  const outcomeDisplay = formatOutcomeLabel(outcomeVariable);
  const solutionTypeEn = solutionTypeEnglishLabel(solutionType);
  const noteText = buildTableNoteText({ sampleSize, thresholds, methodLabel });

  const compositeParams = useMemo<CompositeFigureParams>(
    () => ({
      solution,
      cases: cases ?? [],
      conditions,
      variableById,
      countryNames,
      solutionType,
      outcomeLabel: outcomeDisplay,
      datasetTitle,
      calibrationLabel,
      thresholds,
      methodLabel,
      robustness: robustness ?? null,
      necessity: necessity ?? null,
    }),
    [
      solution,
      cases,
      conditions,
      variableById,
      countryNames,
      solutionType,
      outcomeDisplay,
      datasetTitle,
      calibrationLabel,
      thresholds,
      methodLabel,
      robustness,
      necessity,
    ],
  );

  const latex = useMemo(
    () =>
      buildLatexTable({
        solution,
        conditions,
        variableById,
        countryNames,
        solutionType,
        outcomeLabel: outcomeDisplay,
        sampleSize,
        thresholds,
        methodLabel,
      }),
    [
      solution,
      conditions,
      variableById,
      countryNames,
      solutionType,
      outcomeDisplay,
      sampleSize,
      thresholds,
      methodLabel,
    ],
  );

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!previewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  const notify = (message: string, tone: 'success' | 'error' = 'success') =>
    setNotice({ message, tone });

  const handleCopyLatex = async () => {
    const ok = await copyText(latex);
    notify(
      ok ? 'LaTeX booktabs 三线表已复制到剪贴板' : '复制失败：请打开「预览」弹窗手动复制',
      ok ? 'success' : 'error',
    );
  };

  const handleDownloadLatex = () => {
    downloadText(`poliqca_ragin_${solutionType}.tex`, latex, 'application/x-tex;charset=utf-8');
    notify(`已下载 LaTeX 源码（poliqca_ragin_${solutionType}.tex）`);
  };

  const handleDownloadSvg = () => {
    try {
      const built = buildRaginTableSvg({
        solution,
        conditions,
        variableById,
        countryNames,
        solutionType,
        outcomeLabel: outcomeDisplay,
        sampleSize,
        thresholds,
        methodLabel,
      });
      downloadText(`poliqca_ragin_${solutionType}.svg`, built.svg, 'image/svg+xml;charset=utf-8');
      notify(
        `已导出纯白底三线表 SVG（${Math.round(built.width)}×${Math.round(built.height)}）`,
      );
    } catch (err) {
      notify(`SVG 导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    }
  };

  const handleDownloadPng = async () => {
    try {
      const built = buildRaginTableSvg({
        solution,
        conditions,
        variableById,
        countryNames,
        solutionType,
        outcomeLabel: outcomeDisplay,
        sampleSize,
        thresholds,
        methodLabel,
      });
      const blob = await svgToPngBlob(built.svg, built.width, built.height, 2);
      downloadBlob(blob, `poliqca_ragin_${solutionType}.png`);
      notify(
        `已导出 2× 高清三线表 PNG（${Math.round(built.width * 2)}×${Math.round(built.height * 2)}）`,
      );
    } catch (err) {
      notify(`PNG 导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    }
  };

  if (solution.paths.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#D9D2C4] bg-[#FFFFFF] px-6 py-10 text-center text-sm leading-relaxed text-[#646E7A]">
        当前阈值与方向性假设下未得到正向组态路径，请回到「真值表」适当降低一致性阈值或调整 PRI 阈值。
      </div>
    );
  }

  const toolbarBtn =
    'inline-flex items-center gap-1 rounded-full border border-[#E5E0D5] bg-[#FAF8F3] px-2.5 py-1.5 text-[12px] font-medium text-[#4E5A64] transition-colors hover:border-pine/40 hover:text-pine';

  const previewModal =
    previewOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[85] flex items-center justify-center bg-[#1E242B]/35 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="LaTeX 三线表源码预览"
            data-latex-preview
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setPreviewOpen(false);
            }}
          >
            <div className="animate-fade-in-up flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-[#FDFBF7] shadow-[0_24px_64px_rgba(30,36,43,0.18)]">
              <div className="flex items-start justify-between gap-3 border-b border-[#EAE5DA] px-5 py-4">
                <div>
                  <h3 className="text-[15px] font-semibold tracking-tight text-ink">
                    LaTeX booktabs 三线表源码预览
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    需在导言区加载{' '}
                    <code className="rounded bg-[#FAF8F3] px-1 py-0.5 text-[11px] text-navy">
                      {'\\usepackage{booktabs}'}
                    </code>
                    ；已输出纯 ASCII 变量名与英文表注，可直接以 pdfLaTeX / XeLaTeX 编译（自定义中文变量请加
                    ctex）。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="关闭 LaTeX 预览"
                  className="rounded-full border border-line bg-ivory p-1.5 text-muted transition-colors hover:border-coast hover:text-ink"
                >
                  <X size={14} />
                </button>
              </div>
              <pre className="scroll-thin min-h-0 flex-1 overflow-auto border-b border-[#EAE5DA] bg-[#FFFFFF] px-5 py-4 text-[12px] leading-relaxed text-[#1E242B]">
                {latex}
              </pre>
              <div className="flex flex-wrap items-center justify-end gap-2 bg-[#FAF8F3] px-5 py-3">
                <button
                  type="button"
                  data-latex-preview-copy
                  onClick={handleCopyLatex}
                  className={toolbarBtn}
                >
                  <Copy size={12} />
                  复制源码
                </button>
                <button
                  type="button"
                  data-latex-preview-download
                  onClick={handleDownloadLatex}
                  className={toolbarBtn}
                >
                  <Download size={12} />
                  下载 .tex
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="rounded-full border border-pine/35 bg-pine px-3.5 py-1.5 text-[12px] font-semibold text-paper shadow-sm transition-colors hover:brightness-110"
                >
                  关闭
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]">
        {/* 顶部应用操作栏（交互 UI，不进入论文图件） */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <Table2 size={17} className="text-pine" />
            <span className="text-[15px] font-semibold text-[#1E242B]">
              Ragin / Fiss 组态符号表
            </span>
            <span className="rounded-full border border-[#EAE5DA] bg-[#FAF8F3] px-2.5 py-1 text-xs font-medium text-[#646E7A]">
              {SOLUTION_LABELS[solutionType]}
            </span>
          </div>

          {/* 论文级导出操作栏 */}
          <div
            className="flex flex-wrap items-center justify-end gap-1.5"
            data-ragin-export-bar
          >
            {notice && (
              <span
                role="status"
                className={`inline-flex animate-fade-in items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium ${
                  notice.tone === 'success'
                    ? 'border-pine/30 bg-pine/[0.07] text-pine'
                    : 'border-clay/35 bg-clay/[0.08] text-clay'
                }`}
              >
                {notice.tone === 'success' ? (
                  <CheckCircle2 size={12} />
                ) : (
                  <AlertTriangle size={12} />
                )}
                {notice.message}
              </span>
            )}
            <button
              type="button"
              data-export-latex-copy
              onClick={handleCopyLatex}
              title="复制可直接编译的 booktabs 三线表 LaTeX 源码"
              className={toolbarBtn}
            >
              <Copy size={12} />
              复制 LaTeX
            </button>
            <button
              type="button"
              data-export-latex-preview
              onClick={() => setPreviewOpen(true)}
              title="预览 LaTeX 三线表源码"
              className={toolbarBtn}
            >
              <Eye size={12} />
              预览
            </button>
            <button
              type="button"
              data-export-latex-download
              onClick={handleDownloadLatex}
              title="下载 .tex 文件"
              className={toolbarBtn}
            >
              <FileText size={12} />
              .tex
            </button>
            <button
              type="button"
              data-export-composite
              onClick={() => setCompositePreviewOpen(true)}
              title="预览并导出 Elsevier / DSS 风格双子图复合边际分布图（SVG / 3× PNG）"
              className={toolbarBtn}
            >
              <Layers size={12} />
              顶刊复合图 (SVG / 3× PNG)
            </button>
            <button
              type="button"
              data-export-ragin-svg
              onClick={handleDownloadSvg}
              title="导出纯白底顶刊三线表 SVG（不含任何交互按钮）"
              className={toolbarBtn}
            >
              <Download size={12} />
              SVG
            </button>
            <button
              type="button"
              data-export-ragin-png
              onClick={handleDownloadPng}
              title="导出 2× 高清顶刊三线表 PNG（不含任何交互按钮）"
              className={toolbarBtn}
            >
              <ImageIcon size={12} />
              PNG
            </button>
          </div>
        </div>

        {/* 独立轻交互行：「反投到地球 →」与论文表格本体完全隔离 */}
        <div
          className="flex flex-wrap items-center gap-1.5 border-b border-[#EFECE4] bg-[#FAF8F3]/70 px-5 py-2.5"
          data-project-bar
        >
          <span className="mr-1 inline-flex items-center gap-1 text-[12px] font-medium text-[#646E7A]">
            <ArrowUpRight size={12} />
            路径反投
          </span>
          {solution.paths.map((path, index) => {
            const color = pathColor(index);
            return (
              <button
                key={`${path.term}-project-${index}`}
                type="button"
                data-project-path={index}
                onClick={() => onProjectPath(index)}
                title={`将路径 H${index + 1} 反投到 COBE 地球（交互操作，不进入论文图件）`}
                className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors hover:brightness-95"
                style={{
                  borderColor: `${color}55`,
                  backgroundColor: `${color}0F`,
                  color,
                }}
              >
                H{index + 1} 反投到地球
                <ArrowUpRight size={12} />
              </button>
            );
          })}
          <span className="ml-auto hidden text-[11px] text-[#8A8F96] sm:inline">
            交互按钮不进入导出 SVG / PNG / LaTeX
          </span>
        </div>

        {/* 顶刊三线表论文纸面：纯白 #FFFFFF + 学术衬线体 */}
        <div
          className="px-4 pb-5 pt-5 sm:px-7 sm:pb-6 sm:pt-6"
          style={{
            backgroundColor: '#FFFFFF',
            color: '#111827',
            fontFamily: ACADEMIC_SERIF_FONT,
          }}
          data-ragin-paper
        >
          <div
            className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px] leading-snug sm:text-[13.5px]"
            data-ragin-caption
          >
            <span className="font-bold tracking-[0.03em] text-[#111827]">TABLE 1</span>
            <span aria-hidden="true" className="font-normal text-[#9CA3AF]">
              |
            </span>
            <span className="font-normal text-[#111827]">
              Configurational paths for {outcomeDisplay} ({solutionTypeEn})
            </span>
          </div>

          <div className="scroll-thin overflow-x-auto">
            <table
              className="w-full min-w-[680px] border-collapse text-[13px] leading-normal text-[#111827]"
              data-ragin-three-line-table
            >
              <thead>
                {/* \toprule：1.5px solid #111827（inset 阴影避免 Chrome 在 1× 屏将小数边框取整为 1px） */}
                <tr>
                  <th
                    scope="col"
                    className="w-[220px] px-3 pb-2 pt-3 text-left align-bottom"
                    style={{ boxShadow: 'inset 0 1.5px 0 0 #111827' }}
                    aria-hidden="true"
                  />
                  <th
                    scope="col"
                    colSpan={solution.paths.length}
                    className="px-0 pb-0 pt-3 text-center align-bottom"
                    style={{ boxShadow: 'inset 0 1.5px 0 0 #111827' }}
                  >
                    {/* 分组跨列表头 + \cmidrule(lr)：0.8px solid #374151，左右略缩进 */}
                    <div
                      className="mx-4 pb-1.5 text-center text-[12.5px] font-bold leading-snug text-[#111827]"
                      style={{ boxShadow: 'inset 0 -0.8px 0 0 #374151' }}
                      data-group-header
                    >
                      Outcome: {outcomeDisplay}
                    </div>
                  </th>
                </tr>
                {/* 列头：H1 / H2 粗斜体衬线；\midrule：0.8px solid #111827 */}
                <tr>
                  <th
                    scope="col"
                    className="px-3 pb-2.5 pt-2 text-left text-[13px] font-normal text-[#111827]"
                    style={{ boxShadow: 'inset 0 -0.8px 0 0 #111827' }}
                  >
                    Conditions
                  </th>
                  {solution.paths.map((path, index) => (
                    <th
                      key={`${path.term}-${index}`}
                      scope="col"
                      data-path-code={`H${index + 1}`}
                      className="px-3 pb-2.5 pt-2 text-center text-[13.5px] font-bold italic text-[#111827]"
                      style={{ boxShadow: 'inset 0 -0.8px 0 0 #111827' }}
                    >
                      H{index + 1}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* 条件区：无任何行分隔线、无斑马纹、无竖线 */}
                {conditions.map((condition) => {
                  const def = variableById.get(condition);
                  const label = def?.nameEn ?? def?.nameZh ?? condition;
                  return (
                    <tr key={condition}>
                      <th
                        scope="row"
                        className="px-3 py-3 text-left align-middle text-[13px] font-normal text-[#111827]"
                        title={def?.nameZh}
                      >
                        <span className="font-semibold">{def?.code ?? condition}</span>
                        <span className="ml-2">{label}</span>
                      </th>
                      {solution.paths.map((path, index) => {
                        const literal = path.literals.find((l) => l.condition === condition);
                        const symbol = literal?.symbol ?? '';
                        const isCore =
                          literal?.role === 'core_present' || literal?.role === 'core_absent';
                        return (
                          <td
                            key={`${condition}-${index}`}
                            className="px-3 py-3 text-center align-middle tabular-nums"
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                            title={literal ? ROLE_TITLES[literal.role] : ''}
                            data-role={literal?.role ?? 'dont_care'}
                          >
                            {symbol ? (
                              <span
                                className={`inline-block leading-none ${
                                  isCore
                                    ? 'text-[21px] font-bold text-[#111827]'
                                    : 'text-[18px] text-[#374151]'
                                }`}
                              >
                                {symbol}
                              </span>
                            ) : (
                              <span
                                className="inline-block h-[21px] w-4"
                                aria-label="Don't care"
                              />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}

                {/* 底部拟合指标区：以清爽留白与条件区分隔，不画额外横线 */}
                {PATH_METRICS.map((metric, rowIndex) => (
                  <tr key={metric.key}>
                    <th
                      scope="row"
                      className={`px-3 pb-2 text-left align-middle text-[13px] font-normal text-[#111827] ${
                        rowIndex === 0 ? 'pt-5' : 'pt-2'
                      }`}
                    >
                      {metric.label}
                    </th>
                    {solution.paths.map((path, index) => (
                      <td
                        key={`${metric.key}-${index}`}
                        className={`px-3 pb-2 text-center align-middle text-[13px] font-medium tabular-nums text-[#111827] ${
                          rowIndex === 0 ? 'pt-5' : 'pt-2'
                        }`}
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                      >
                        {path[metric.key].toFixed(3)}
                      </td>
                    ))}
                  </tr>
                ))}

                {[
                  { label: 'Solution Consistency', value: solution.solutionConsistency },
                  { label: 'Solution Coverage', value: solution.solutionCoverage },
                  { label: 'Solution PRI', value: solution.solutionPRI },
                ].map((metric) => (
                  <tr key={metric.label}>
                    <th
                      scope="row"
                      className="px-3 py-2 text-left align-middle text-[13px] font-normal text-[#111827]"
                    >
                      {metric.label}
                    </th>
                    <td
                      colSpan={solution.paths.length}
                      className="px-3 py-2 text-center align-middle text-[13px] font-semibold tabular-nums text-[#111827]"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {metric.value.toFixed(3)}
                    </td>
                  </tr>
                ))}

                {/* 典型案例（纯 ISO3 文本）+ \bottomrule：1.5px solid #111827 */}
                <tr>
                  <th
                    scope="row"
                    className="px-3 pb-4 pt-5 text-left align-top text-[13px] font-normal text-[#111827]"
                    style={{ boxShadow: 'inset 0 -1.5px 0 0 #111827' }}
                  >
                    Typical cases (ISO3)
                  </th>
                  {solution.paths.map((path, index) => (
                    <td
                      key={`cases-${index}`}
                      className="px-3 pb-4 pt-5 text-center align-top text-[12px] leading-relaxed tabular-nums text-[#111827]"
                      style={{
                        boxShadow: 'inset 0 -1.5px 0 0 #111827',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {path.coveredCases.length === 0
                        ? '—'
                        : path.coveredCases
                            .map((caseId) => countryNames[caseId]?.iso3 ?? caseId)
                            .join(', ')}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>

          {/* 底线正下方小号斜体表注 */}
          <p
            className="mt-2.5 text-[11px] leading-relaxed text-[#374151] sm:text-[11.5px]"
            data-ragin-note
          >
            <em className="font-medium italic">Note:</em> {noteText}
          </p>
        </div>

        {/* 应用辅助信息（交互参考，不进入论文图件） */}
        <div className="border-t border-[#EFECE4] bg-[#FAF8F3] px-5 py-3" data-path-terms>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8A8F96]">
            路径表达式（交互参考，不进入论文表）
          </div>
          <div className="space-y-1.5 text-xs leading-relaxed text-[#646E7A]">
            {solution.paths.map((path, index) => (
              <div key={`term-${index}`} className="flex items-start gap-2">
                <span
                  className="mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
                  style={{
                    color: pathColor(index),
                    backgroundColor: `${pathColor(index)}14`,
                  }}
                >
                  H{index + 1}
                </span>
                <span className="break-all">{formatTerm(path.literals, variableById)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      {previewModal}
      <CompositeFigureModal
        open={compositePreviewOpen}
        onClose={() => setCompositePreviewOpen(false)}
        params={compositeParams}
        filenameStem={`poliqca_composite_${solutionType}`}
        onNotify={notify}
      />
    </>
  );
}
