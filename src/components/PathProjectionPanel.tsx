/**
 * 步骤 ④：组态路径卡片栈（右侧 36%，最小 400px）+ 典型案例国家对照卡。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  FileJson,
  FileText,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Route,
  RotateCcw,
  Settings2,
  Sparkles,
} from 'lucide-react';
import { checkRobustness, type RobustnessReport } from '../engine';
import type { QcaAnalysis } from '../hooks/useQcaAnalysis';
import type { CountryRecord } from '../utils/dataset';
import { formatMetricValue } from '../utils/format';
import type { CompositeFigureParams } from '../utils/compositeFigureExporter';
import {
  buildMarkdownReport,
  buildPolicyMapSvg,
  buildReproducePackage,
  downloadBlob,
  downloadText,
  svgToPngBlob,
  type CountryNameMap,
  type ReportExportParams,
} from '../utils/exporters';
import {
  AI_SETTINGS_EVENT,
  hasUsableApiKey,
  loadAiSettings,
  polishMechanismWithAi,
} from '../utils/aiClient';
import AiSettingsModal from './AiSettingsModal';
import CompositeFigureModal from './CompositeFigureModal';
import {
  buildPathMechanismSummary,
  buildProjectedCases,
  formatPathConditionParts,
  inferPathTitle,
  pathColor,
  type PathSelection,
} from '../utils/pathProjection';

interface PathProjectionPanelProps {
  analysis: QcaAnalysis;
  selectedPath: PathSelection;
  onSelectPath: (selection: PathSelection) => void;
  onFocusCountry: (countryId: string) => void;
  focusedCountryId: string | null;
}

const SOLUTION_LABELS: Record<string, string> = {
  intermediate: '中间解',
  parsimonious: '简约解',
  complex: '复杂解',
};

const STRATEGY_LABELS: Record<string, string> = {
  mrv: 'MRV 原始快照（保留 2018–2025 最近非空观测，缺失不补造）',
  median: '中位数填补缺失单元格（明示填补标记）',
  drop: '剔除任意指标含缺失的国家',
};

export default function PathProjectionPanel({
  analysis,
  selectedPath,
  onSelectPath,
  onFocusCountry,
  focusedCountryId,
}: PathProjectionPanelProps) {
  const { dataset, config, result, selectedSolution, variableById, clean, strategy, manualEdits, rawRows, modelConfig } =
    analysis;

  const [exportNotice, setExportNotice] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const [exportBusy, setExportBusy] = useState<'map-svg' | 'map-png' | 'md' | 'json' | null>(
    null,
  );
  const [aiPolishText, setAiPolishText] = useState<string | null>(null);
  const [aiPolishLoading, setAiPolishLoading] = useState(false);
  const [aiPolishError, setAiPolishError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [compositePreviewOpen, setCompositePreviewOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [hasKey, setHasKey] = useState<boolean>(() => hasUsableApiKey(loadAiSettings()));

  useEffect(() => {
    const sync = () => setHasKey(hasUsableApiKey(loadAiSettings()));
    sync();
    window.addEventListener(AI_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(() => setExportNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [exportMenuOpen]);

  const countryById = new Map<string, CountryRecord>();
  if (dataset) for (const country of dataset.countries) countryById.set(country.id, country);

  const countryNames = useMemo<CountryNameMap>(() => {
    const map: CountryNameMap = {};
    if (dataset) {
      for (const country of dataset.countries) {
        map[country.id] = { nameZh: country.nameZh, iso3: country.iso3 };
      }
    }
    return map;
  }, [dataset]);

  const outcomeDef = config ? variableById.get(config.outcome) : undefined;
  const paths = selectedSolution?.paths ?? [];
  const cases = result?.calibratedCases ?? [];
  const conditions = config?.conditions ?? [];

  const projected =
    selectedSolution && cases.length > 0
      ? buildProjectedCases(selectedSolution, selectedPath, cases, conditions)
      : [];

  const displayCases: Array<{
    countryId: string;
    membership: number;
    color: string;
    pathIndex: number;
    country: CountryRecord;
  }> = [];
  for (const item of projected) {
    const country = countryById.get(item.countryId);
    if (country) displayCases.push({ ...item, country });
  }

  const solutionSignature = selectedSolution
    ? `${selectedSolution.type}:${selectedSolution.paths.map((p) => p.term).join('|')}:${selectedSolution.solutionConsistency.toFixed(4)}:${selectedSolution.solutionCoverage.toFixed(4)}`
    : '';

  useEffect(() => {
    setAiPolishText(null);
    setAiPolishError(null);
  }, [selectedPath, solutionSignature]);

  const localMechanism = useMemo(() => {
    if (!selectedSolution || selectedSolution.paths.length === 0 || cases.length === 0) return '';
    return buildPathMechanismSummary({
      solution: selectedSolution,
      selection: selectedPath,
      cases,
      conditions,
      variableById,
      countryNames,
      outcomeName: outcomeDef?.nameZh,
    });
  }, [selectedSolution, selectedPath, cases, conditions, variableById, countryNames, outcomeDef?.nameZh]);

  const selectionSuffix = selectedPath === 'all' ? 'all' : `H${selectedPath + 1}`;

  // 当前选中路径（或全部路径）的中文条件组合 + 英文原式，供机制解读卡展示
  const combinationLines = useMemo(() => {
    if (!selectedSolution) return [];
    const indices =
      selectedPath === 'all'
        ? selectedSolution.paths.map((_, index) => index)
        : [selectedPath];
    return indices
      .map((index) => {
        const path = selectedSolution.paths[index];
        if (!path) return null;
        return {
          index,
          key: `H${index + 1}-${path.term}`,
          label: `H${index + 1}`,
          title: inferPathTitle(path, index),
          chineseParts: formatPathConditionParts(variableById, path),
          englishParts: path.term.split('*').filter(Boolean),
        };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
  }, [selectedSolution, selectedPath, variableById]);

  const compositeParams = useMemo<CompositeFigureParams | null>(() => {
    if (!dataset || !config || !result || !selectedSolution) return null;
    let robustness: RobustnessReport | null = null;
    try {
      if (rawRows.length > 0 && modelConfig) {
        robustness = checkRobustness(rawRows, modelConfig);
      }
    } catch {
      robustness = null;
    }
    return {
      solution: selectedSolution,
      cases: result.calibratedCases,
      conditions: config.conditions,
      variableById,
      countryNames,
      solutionType: selectedSolution.type,
      outcomeLabel: outcomeDef
        ? `${outcomeDef.nameEn ?? outcomeDef.nameZh} (${outcomeDef.code})`
        : config.outcome,
      datasetTitle: dataset.titleZh,
      calibrationLabel:
        config.method === 'crisp'
          ? 'csQCA crisp-set calibration'
          : `fsQCA direct calibration (${config.preset} percentiles${config.adjustHalf ? ', 0.5 → 0.501' : ''})`,
      thresholds: {
        freqThreshold: config.freqThreshold,
        consistencyThreshold: config.consistencyThreshold,
        priThreshold: config.priThreshold,
      },
      methodLabel: config.method === 'crisp' ? 'csQCA' : `fsQCA direct (${config.preset})`,
      robustness,
      necessity: result.necessity,
    };
  }, [
    dataset,
    config,
    result,
    selectedSolution,
    variableById,
    countryNames,
    outcomeDef,
    modelConfig,
    rawRows,
  ]);

  const notifyExport = (message: string, tone: 'success' | 'error' = 'success') =>
    setExportNotice({ message, tone });

  const buildReportParams = (): ReportExportParams | null => {
    if (!dataset || !config || !result || !selectedSolution) return null;
    let robustness = null;
    try {
      if (rawRows.length > 0 && modelConfig) {
        robustness = checkRobustness(rawRows, modelConfig);
      }
    } catch {
      robustness = null;
    }
    return {
      dataset,
      config,
      result,
      solution: selectedSolution,
      variableById,
      countryNames,
      clean,
      strategy,
      strategyLabel: STRATEGY_LABELS[strategy] ?? strategy,
      manualEdits,
      robustness,
    };
  };

  const handleExportMap = async (format: 'svg' | 'png') => {
    if (!dataset || !config || !result || !selectedSolution) return;
    setExportBusy(format === 'svg' ? 'map-svg' : 'map-png');
    try {
      const built = await buildPolicyMapSvg({
        dataset,
        solution: selectedSolution,
        solutionType: selectedSolution.type,
        selection: selectedPath,
        cases: result.calibratedCases,
        conditions: config.conditions,
        variableById,
        countryNames,
        outcomeLabel: outcomeDef?.nameZh,
        thresholds: {
          freqThreshold: config.freqThreshold,
          consistencyThreshold: config.consistencyThreshold,
          priThreshold: config.priThreshold,
        },
        methodLabel: config.method === 'crisp' ? 'csQCA' : `fsQCA direct (${config.preset})`,
      });
      if (format === 'svg') {
        downloadText(
          `poliqca_2d_map_${selectionSuffix}.svg`,
          built.svg,
          'image/svg+xml;charset=utf-8',
        );
        notifyExport(
          `2D 论文组态地图 SVG 已导出（${selectionSuffix}，${Math.round(built.width)}×${Math.round(built.height)}）`,
        );
      } else {
        const blob = await svgToPngBlob(built.svg, built.width, built.height, 2);
        downloadBlob(blob, `poliqca_2d_map_${selectionSuffix}.png`);
        notifyExport(
          `2D 论文组态地图 PNG 已导出（2× 高清 ${Math.round(built.width * 2)}×${Math.round(built.height * 2)}）`,
        );
      }
    } catch (err) {
      notifyExport(`2D 地图导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportMarkdown = () => {
    const params = buildReportParams();
    if (!params) return;
    try {
      const markdown = buildMarkdownReport(params);
      downloadText(
        `poliqca_evidence_report_${selectionSuffix}.md`,
        markdown,
        'text/markdown;charset=utf-8',
      );
      notifyExport(`Markdown 实证结果草稿已导出（poliqca_evidence_report_${selectionSuffix}.md）`);
    } catch (err) {
      notifyExport(`Markdown 导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    }
  };

  const handleExportReproduceJson = () => {
    const params = buildReportParams();
    if (!params) return;
    try {
      const json = buildReproducePackage(params);
      downloadText(
        `poliqca_repro_package_${selectionSuffix}.json`,
        json,
        'application/json;charset=utf-8',
      );
      notifyExport(`完整复现数据包已导出（poliqca_repro_package_${selectionSuffix}.json）`);
    } catch (err) {
      notifyExport(`复现包导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    }
  };

  const handleAiPolish = async () => {
    if (!localMechanism || !selectedSolution) return;
    const settings = loadAiSettings();
    if (!hasUsableApiKey(settings)) {
      setHasKey(false);
      setAiPolishError(
        '尚未配置可用的 API Key，请先在弹窗中填写（Key 仅存本机浏览器）；未配置时本地规则摘要仍可正常使用。',
      );
      setSettingsOpen(true);
      return;
    }
    setAiPolishLoading(true);
    setAiPolishError(null);
    try {
      const path =
        selectedPath === 'all' ? undefined : selectedSolution.paths[selectedPath];
      const pathLabel =
        selectedPath === 'all'
          ? '总体解（全部路径）'
          : `H${selectedPath + 1}（${path ? inferPathTitle(path, selectedPath) : ''}）`;
      const polished = await polishMechanismWithAi(settings, {
        pathLabel,
        draft: localMechanism,
        stats: {
          pathCount: selectedSolution.paths.length,
          solutionConsistency: selectedSolution.solutionConsistency,
          solutionCoverage: selectedSolution.solutionCoverage,
          solutionPRI: selectedSolution.solutionPRI,
        },
      });
      setAiPolishText(polished);
    } catch (err) {
      setAiPolishError(err instanceof Error ? err.message : 'AI 润色失败，请稍后重试。');
    } finally {
      setAiPolishLoading(false);
    }
  };

  const exportMenuBtn =
    'inline-flex items-center gap-1.5 rounded-full border border-[#DCD5C8] bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-semibold text-[#3F4A54] shadow-[0_2px_8px_rgba(30,36,43,0.05)] transition-colors hover:border-pine/45 hover:text-pine disabled:cursor-not-allowed disabled:opacity-60';
  const exportMenuItem =
    'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-ink transition-colors hover:bg-[#F6F2EA] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <section
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-[#FDFBF7]/95 shadow-[0_10px_36px_rgba(30,36,43,0.06)]"
      data-path-projection-panel
    >
      {/* 极简标题栏：1 个主标题 + 2 个关键状态标签 */}
      <div className="shrink-0 border-b border-[#EAE5DA] px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-navy/20 bg-navy/[0.07] text-navy">
            <Route size={18} />
          </div>
          <h2 className="text-base font-semibold tracking-tight text-ink">组态路径反投</h2>
          <span className="rounded-full border border-line bg-ivory px-2.5 py-1 text-xs font-medium text-muted">
            {SOLUTION_LABELS[config?.solutionType ?? 'intermediate']}
          </span>
          {selectedSolution && (
            <span className="rounded-full border border-pine/25 bg-pine/10 px-2.5 py-1 text-xs font-medium text-pine tabular-nums">
              {paths.length} 条路径
            </span>
          )}
        </div>
      </div>

      {/* 论文级一键导出操作栏：紧凑下拉菜单保留全部 5 项导出能力 */}
      {selectedSolution && paths.length > 0 && (
        <div
          className="relative z-20 shrink-0 border-b border-[#EAE5DA] bg-[#FAF8F3]/70 px-4 py-2.5"
          data-export-bar
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-1 text-[12px] font-semibold text-muted">
              <Download size={12} className="shrink-0" />
              论文导出
              <span className="hidden text-[11px] font-normal text-muted/80 sm:inline">
                · 浏览器本地生成
              </span>
            </span>
            <div className="relative shrink-0" ref={exportMenuRef}>
              <button
                type="button"
                data-export-menu-toggle
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
                aria-label="导出论文素材"
                onClick={() => setExportMenuOpen((open) => !open)}
                disabled={exportBusy !== null}
                title="导出论文素材（2D 地图 SVG / PNG、顶刊复合图、Markdown 报告、复现数据包）"
                className={exportMenuBtn}
              >
                {exportBusy ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <Download size={12} />
                )}
                <span>{exportBusy ? '导出中…' : '导出论文素材'}</span>
                <ChevronDown
                  size={12}
                  className={`transition-transform ${exportMenuOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {exportMenuOpen && (
                <div
                  role="menu"
                  data-export-menu
                  aria-label="论文素材导出选项"
                  className="absolute right-0 top-[calc(100%+6px)] z-50 w-[278px] rounded-xl border border-[#E0DACE] bg-[#FFFFFF] p-1.5 shadow-[0_16px_40px_rgba(30,36,43,0.16)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    data-export-map-svg
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleExportMap('svg');
                    }}
                    disabled={exportBusy !== null}
                    title="导出当前选中路径的 2D 等积投影论文组态地图（SVG，纯白底）"
                    className={exportMenuItem}
                  >
                    <MapIcon size={13} className="shrink-0 text-pine" />
                    <span className="min-w-0 flex-1">2D 论文组态地图 · SVG</span>
                    <span className="shrink-0 text-[11px] font-normal text-muted">矢量</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-export-map-png
                    onClick={() => {
                      setExportMenuOpen(false);
                      void handleExportMap('png');
                    }}
                    disabled={exportBusy !== null}
                    title="导出当前选中路径的 2D 论文组态地图 2× 高清 PNG"
                    className={exportMenuItem}
                  >
                    <MapIcon size={13} className="shrink-0 text-pine" />
                    <span className="min-w-0 flex-1">2D 论文组态地图 · PNG</span>
                    <span className="shrink-0 text-[11px] font-normal text-muted">2×</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-export-composite
                    onClick={() => {
                      setExportMenuOpen(false);
                      setCompositePreviewOpen(true);
                    }}
                    disabled={!compositeParams}
                    title="预览并导出 Elsevier / DSS 风格双子图复合边际分布图（SVG 矢量 / 3× 出版级 PNG）"
                    className={exportMenuItem}
                  >
                    <Layers size={13} className="shrink-0 text-pine" />
                    <span className="min-w-0 flex-1">顶刊复合图（SVG / 3× PNG）</span>
                  </button>
                  <div className="my-1 border-t border-[#EFECE4]" />
                  <button
                    type="button"
                    role="menuitem"
                    data-export-markdown
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportMarkdown();
                    }}
                    title="导出结构化 Markdown 实证结果草稿（含校准锚点、必要条件、Ragin 符号表、典型案例与稳健性结论）"
                    className={exportMenuItem}
                  >
                    <FileText size={13} className="shrink-0 text-pine" />
                    <span className="min-w-0 flex-1">Markdown 实证报告</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-export-repro-json
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportReproduceJson();
                    }}
                    title="导出完整复现数据包 JSON（清洗样本、人工修订、校准参数、真值表与解集合）"
                    className={exportMenuItem}
                  >
                    <FileJson size={13} className="shrink-0 text-pine" />
                    <span className="min-w-0 flex-1">完整复现数据包 · JSON</span>
                  </button>
                </div>
              )}
            </div>
          </div>
          {exportNotice && (
            <div
              role="status"
              className={`mt-1.5 flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] leading-relaxed ${
                exportNotice.tone === 'success'
                  ? 'border-pine/25 bg-pine/[0.06] text-pine'
                  : 'border-clay/30 bg-clay/[0.07] text-clay'
              }`}
            >
              {exportNotice.tone === 'success' ? (
                <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
              ) : (
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              )}
              <span>{exportNotice.message}</span>
            </div>
          )}
        </div>
      )}

      {/* 路径卡片栈 + 典型案例国家对照卡 */}
      <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-5 py-5">
        {!selectedSolution || paths.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D9D2C4] bg-[#FAF8F3] px-5 py-10 text-center text-sm leading-relaxed text-muted">
            当前尚未求解出正向组态路径。请返回步骤 ③「真值表」适当降低一致性阈值，或在「组态与稳健性」中调整方向性假设与解类型。
          </div>
        ) : (
          <>
            {/* 全部路径同屏对比 */}
            <button
              type="button"
              data-path-all
              onClick={() => onSelectPath('all')}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-all ${
                selectedPath === 'all'
                  ? 'border-navy/45 bg-navy/[0.07] shadow-[0_0_0_2px_rgba(43,91,132,0.07)]'
                  : 'border-[#E5E0D5] bg-[#FAF8F3] hover:border-navy/30'
              }`}
            >
              <span className="flex items-center gap-3">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                    selectedPath === 'all'
                      ? 'border-navy/35 bg-navy text-paper'
                      : 'border-line bg-paper text-navy'
                  }`}
                >
                  <Layers size={16} />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-ink">全部路径同屏对比</span>
                  <span className="mt-0.5 block text-xs text-muted tabular-nums">
                    {paths.length} 条路径 · 覆盖{' '}
                    {buildProjectedCases(selectedSolution, 'all', cases, conditions).length}{' '}
                    个典型案例
                  </span>
                </span>
              </span>
              <span className="flex items-center gap-1">
                {paths.map((_, index) => (
                  <span
                    key={index}
                    className="rounded px-1.5 py-0.5 text-xs font-bold text-white tabular-nums"
                    style={{ backgroundColor: pathColor(index) }}
                  >
                    H{index + 1}
                  </span>
                ))}
              </span>
            </button>

            {/* 单条路径卡片（精简） */}
            {paths.map((path, index) => {
              const color = pathColor(index);
              const active = selectedPath === index;
              const projectedCount = buildProjectedCases(
                selectedSolution,
                index,
                cases,
                conditions,
              ).length;
              const title = inferPathTitle(path, index);
              return (
                <button
                  key={`${path.term}-${index}`}
                  type="button"
                  data-path-card={`H${index + 1}`}
                  data-active={active ? 'true' : 'false'}
                  onClick={() => onSelectPath(index)}
                  className={`w-full rounded-xl border px-4 py-4 text-left transition-all ${
                    active
                      ? 'bg-[#FFFFFF] shadow-[0_8px_22px_rgba(30,36,43,0.07)]'
                      : 'bg-[#FAF8F3] hover:bg-[#FFFFFF]'
                  }`}
                  style={{
                    borderColor: active ? `${color}99` : '#E5E0D5',
                    boxShadow: active ? `inset 3px 0 0 ${color}` : undefined,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="inline-flex h-7 min-w-[34px] items-center justify-center rounded-md border px-2 text-[13px] font-bold tabular-nums"
                        style={{
                          borderColor: `${color}66`,
                          backgroundColor: `${color}18`,
                          color,
                        }}
                      >
                        H{index + 1}
                      </span>
                      <span className="min-w-0 break-words text-sm font-semibold leading-snug text-ink">
                        · {title}
                      </span>
                    </div>
                    {active && (
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-white"
                        style={{ backgroundColor: color }}
                        title="已反投到地球"
                      >
                        <Check size={12} strokeWidth={3} />
                      </span>
                    )}
                  </div>

                  {/* 核心符号摘要 */}
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                    {path.literals
                      .filter((literal) => literal.present !== null)
                      .map((literal) => {
                        const def = variableById.get(literal.condition);
                        const present = literal.present === true;
                        return (
                          <span
                            key={literal.condition}
                            className="inline-flex items-center gap-1"
                            style={{ color: present ? '#1B6B56' : '#C47335' }}
                            title={def?.nameZh ?? literal.condition}
                          >
                            <span className="text-[14px] leading-none">{literal.symbol}</span>
                            <span className="text-[13px] font-semibold tabular-nums">
                              {def?.code ?? literal.condition}
                            </span>
                          </span>
                        );
                      })}
                  </div>

                  {/* 3 个大字指标 */}
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <div>
                      <div className="text-xs text-muted">Cons</div>
                      <div className="mt-0.5 text-[17px] font-bold tabular-nums text-ink">
                        {path.consistency.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-muted">Cov</div>
                      <div className="mt-0.5 text-[17px] font-bold tabular-nums text-ink">
                        {path.rawCoverage.toFixed(3)}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-muted">国家数</div>
                      <div className="mt-0.5 text-[17px] font-bold tabular-nums text-ink">
                        {projectedCount}
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}

            {/* 典型案例国家对照卡 */}
            <div className="rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] px-5 py-4">
                <div className="flex items-center gap-2">
                  <MapPin size={16} className="text-pine" />
                  <span className="text-[15px] font-semibold text-ink">典型案例国家</span>
                </div>
                <span className="rounded-full border border-line bg-[#FAF8F3] px-2.5 py-1 text-xs text-muted tabular-nums">
                  {selectedPath === 'all' ? '全部路径' : `H${selectedPath + 1}`} ·{' '}
                  {displayCases.length} 国
                </span>
              </div>

              <div className="space-y-3 p-4">
                {displayCases.length === 0 ? (
                  <div className="px-2 py-5 text-center text-[13px] text-muted">
                    该路径下暂无隶属度 &gt; 0.5 的典型案例。
                  </div>
                ) : (
                  displayCases.map((item) => {
                    const { country } = item;
                    const color = item.color;
                    const value = country.metrics[config?.outcome ?? ''] ?? null;
                    const year = country.metricYears[config?.outcome ?? ''] ?? null;
                    const focused = focusedCountryId === country.id;
                    return (
                      <div
                        key={country.id}
                        data-country-case={country.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onFocusCountry(country.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onFocusCountry(country.id);
                          }
                        }}
                        className={`cursor-pointer rounded-xl border p-4 transition-all ${
                          focused
                            ? 'border-navy/50 bg-navy/[0.05] shadow-[0_0_0_2px_rgba(43,91,132,0.07)]'
                            : 'border-[#EAE5DA] bg-[#FDFBF7] hover:border-[#C9C2B4] hover:bg-[#FFFFFF]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: color }}
                            />
                            <span className="min-w-0 break-words text-[14px] font-semibold leading-snug text-ink">
                              {country.nameZh}
                            </span>
                            <span className="text-xs tracking-wider text-muted tabular-nums">
                              {country.iso3}
                            </span>
                            {selectedPath === 'all' && (
                              <span
                                className="rounded px-1.5 py-0.5 text-xs font-bold text-white tabular-nums"
                                style={{ backgroundColor: color }}
                              >
                                H{item.pathIndex + 1}
                              </span>
                            )}
                          </div>
                          <span
                            className="shrink-0 text-[14px] font-bold tabular-nums"
                            style={{ color }}
                          >
                            μ {item.membership.toFixed(3)}
                          </span>
                        </div>

                        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                          <div
                            className="h-full rounded-full transition-[width] duration-300"
                            style={{
                              width: `${Math.max(4, Math.min(100, item.membership * 100))}%`,
                              backgroundColor: color,
                            }}
                          />
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] tabular-nums">
                          <span className="rounded border border-line bg-[#FAF8F3] px-1.5 py-0.5 text-xs font-semibold text-pine">
                            {outcomeDef?.code ?? 'Y'}
                          </span>
                          <span className="text-muted">
                            {outcomeDef?.nameZh ?? config?.outcome}
                          </span>
                          <span className="font-semibold text-ink">
                            {formatMetricValue(value, outcomeDef?.decimals)}
                          </span>
                          {outcomeDef?.unit && (
                            <span className="text-xs text-muted">{outcomeDef.unit}</span>
                          )}
                          {year != null && (
                            <span className="text-xs text-muted">· {year} 年</span>
                          )}
                        </div>

                        {country.policies.length > 0 ? (
                          <div className="mt-3 space-y-2">
                            {country.policies.slice(0, 2).map((policy) => (
                              <a
                                key={policy.url}
                                href={policy.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`${policy.title} · ${policy.agency}`}
                                className="flex items-start gap-2 rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 py-2 text-[13px] text-navy transition-colors hover:border-navy/40 hover:bg-navy/[0.04]"
                              >
                                <FileText size={13} className="mt-0.5 shrink-0 text-pine" />
                                <span
                                  className="min-w-0 flex-1 break-words font-medium leading-snug"
                                  style={{ overflowWrap: 'anywhere' }}
                                >
                                  {policy.title}
                                </span>
                                <ExternalLink size={13} className="mt-0.5 shrink-0 text-navy" />
                              </a>
                            ))}
                          </div>
                        ) : (
                          <div className="mt-3 text-xs text-muted">
                            该数据集未收录官方政策原文链接。
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 组态路径机制解读：本地规则引擎即时生成 + 可选 BYOK AI 润色 */}
            {localMechanism && (
              <div
                className="rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]"
                data-mechanism-card
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkles size={16} className="text-pine" />
                    <span className="text-[15px] font-semibold text-ink">组态路径机制解读</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                        aiPolishText
                          ? 'border-clay/35 bg-clay/10 text-clay'
                          : 'border-line bg-[#FAF8F3] text-muted'
                      }`}
                    >
                      {aiPolishText ? 'AI 润色稿 · 请人工核验' : '本地规则引擎 · 即时生成'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {hasKey ? (
                      <>
                        <button
                          type="button"
                          data-ai-polish
                          onClick={handleAiPolish}
                          disabled={aiPolishLoading}
                          title="使用已配置的 API Key 将本地摘要润色为期刊风格讨论段落（不改变任何数值）"
                          className="inline-flex items-center gap-1 rounded-full border border-pine/35 bg-pine/10 px-2.5 py-1 text-[12px] font-medium text-pine transition-colors hover:bg-pine/15 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {aiPolishLoading ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Sparkles size={12} />
                          )}
                          {aiPolishLoading
                            ? 'AI 润色中…'
                            : aiPolishText
                              ? '重新润色'
                              : 'AI 深度润色学术阐释'}
                        </button>
                        <button
                          type="button"
                          data-open-ai-settings
                          onClick={() => setSettingsOpen(true)}
                          title="AI 设置（Key 仅存本地浏览器）"
                          aria-label="AI 设置"
                          className="rounded-full border border-line bg-[#FAF8F3] p-1.5 text-muted transition-colors hover:border-pine/35 hover:text-pine"
                        >
                          <Settings2 size={12} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        data-open-ai-settings
                        onClick={() => setSettingsOpen(true)}
                        title="配置 OpenAI 兼容 API Key（仅存本地浏览器）；未配置时可直接使用本地规则摘要"
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-[#FAF8F3] px-2.5 py-1 text-[12px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
                      >
                        <Settings2 size={12} />
                        配置 API Key 启用 AI 润色
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-3 px-5 py-4">
                  {combinationLines.length > 0 && (
                    <div
                      className="rounded-xl border border-[#EAE5DA] bg-[#FBF9F4] px-3 py-2.5"
                      data-mechanism-combination
                    >
                      <div className="mb-2 text-[11px] font-semibold tracking-wide text-muted">
                        中文条件组合（优先展示）
                      </div>
                      <div className="space-y-2">
                        {combinationLines.map((line) => (
                          <div key={line.key} className="space-y-1.5">
                            <div className="flex flex-wrap items-start gap-2">
                              <span
                                className="mt-0.5 inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums"
                                style={{ backgroundColor: pathColor(line.index) }}
                                title={line.title}
                              >
                                {line.label}
                              </span>
                              <code className="min-w-0 flex-1 whitespace-normal rounded-lg bg-[#F1ECE2] px-2.5 py-1.5 font-sans text-[12px] leading-relaxed text-ink">
                                {line.chineseParts.map((part, partIndex) => (
                                  <span
                                    key={`${part}-${partIndex}`}
                                    className="inline-block whitespace-nowrap"
                                  >
                                    {partIndex > 0 && (
                                      <span className="mx-1 text-muted">×</span>
                                    )}
                                    {part}
                                  </span>
                                ))}
                              </code>
                            </div>
                            <div className="flex flex-wrap items-baseline gap-x-1.5 pl-0.5 text-[11px] leading-relaxed text-muted">
                              <span className="shrink-0">英文原式</span>
                              <code className="min-w-0 font-mono text-[10.5px] text-muted">
                                {line.englishParts.map((part, partIndex) => (
                                  <span
                                    key={`${part}-${partIndex}`}
                                    className="inline-block whitespace-nowrap"
                                  >
                                    {partIndex > 0 && (
                                      <span className="mx-1 text-muted">*</span>
                                    )}
                                    {part}
                                  </span>
                                ))}
                              </code>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  <p
                    className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink [overflow-wrap:anywhere]"
                    data-mechanism-text
                    data-mechanism-source={aiPolishText ? 'ai' : 'local'}
                  >
                    {aiPolishText ?? localMechanism}
                  </p>
                  {aiPolishText && (
                    <button
                      type="button"
                      onClick={() => {
                        setAiPolishText(null);
                        setAiPolishError(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-[#FAF8F3] px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
                    >
                      <RotateCcw size={11} />
                      恢复本地规则摘要
                    </button>
                  )}
                  {aiPolishError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-clay/30 bg-clay/[0.07] px-3 py-2 text-[12px] leading-relaxed text-clay"
                    >
                      {aiPolishError}
                    </div>
                  )}
                  <p className="text-[11px] leading-relaxed text-muted">
                    本地摘要由规则引擎基于当前解的核心/边缘条件、覆盖度与典型国家即时生成；AI
                    润色仅改写表述、不改变任何数值。AI 输出仅供研究参考，请结合官方政策原文核验。
                  </p>
                </div>
              </div>
            )}

            {selectedSolution && (
              <div className="rounded-xl border border-[#EAE5DA] bg-[#FAF8F3] px-4 py-3 text-xs leading-relaxed text-muted tabular-nums">
                总体解：Consistency{' '}
                <span className="font-semibold text-ink">
                  {selectedSolution.solutionConsistency.toFixed(3)}
                </span>{' '}
                · Coverage{' '}
                <span className="font-semibold text-ink">
                  {selectedSolution.solutionCoverage.toFixed(3)}
                </span>{' '}
                · PRI{' '}
                <span className="font-semibold text-ink">
                  {selectedSolution.solutionPRI.toFixed(3)}
                </span>
              </div>
            )}
          </>
        )}
      </div>

      <AiSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(saved) => {
          const usable = hasUsableApiKey(saved);
          setHasKey(usable);
          if (usable) setAiPolishError(null);
        }}
      />

      {compositeParams && (
        <CompositeFigureModal
          open={compositePreviewOpen}
          onClose={() => setCompositePreviewOpen(false)}
          params={compositeParams}
          filenameStem={`poliqca_composite_${selectedSolution?.type ?? 'solution'}`}
          onNotify={notifyExport}
        />
      )}
    </section>
  );
}
