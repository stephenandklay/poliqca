import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  MousePointerClick,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import AiSettingsModal from './AiSettingsModal';
import {
  AI_SETTINGS_EVENT,
  OFFLINE_POLICY_EXAMPLES,
  POLICY_TIERS,
  encodePolicyWithAi,
  hasUsableApiKey,
  loadAiSettings,
  type OfflinePolicyExample,
  type PolicyCodingResult,
} from '../utils/aiClient';
import { getShortVariableName, type Dataset, type VariableDef } from '../utils/dataset';
import { computeCleanMatrix, type CleanRow, type MissingStrategy } from '../utils/cleaning';
import { formatMetricValue } from '../utils/format';

interface DataCleanerProps {
  dataset: Dataset;
  includedIds: Set<string>;
  selectedCountryId: string | null;
  activeMetricId: string;
  strategy: MissingStrategy;
  manualEdits: Record<string, Record<string, number>>;
  onStrategyChange: (strategy: MissingStrategy) => void;
  onEditCell: (countryId: string, variableId: string, value: number) => void;
  onClearEdit: (countryId: string, variableId: string) => void;
  onResetEdits: () => void;
  onSelectCountry: (countryId: string) => void;
  onImportCsvClick: () => void;
}

const STRATEGIES: Array<{ id: MissingStrategy; label: string; hint: string }> = [
  {
    id: 'mrv',
    label: 'MRV 原始快照',
    hint: '保留 2018–2025 最近非空观测值，缺失不补造、不合成',
  },
  {
    id: 'median',
    label: '中位数填补',
    hint: '以当前样本列中位数填补缺失单元格，并明确标记为「填补」',
  },
  {
    id: 'drop',
    label: '剔除含缺失国家',
    hint: '剔除任意指标含缺失的国家，并在上方记录剔除名单',
  },
];

interface EditingCell {
  countryId: string;
  variableId: string;
  draft: string;
}

function buildCellTitle(
  row: CleanRow,
  variable: VariableDef,
  median: number | null | undefined,
): string {
  const cell = row.cells[variable.id];
  if (!cell) return '';
  const parts: string[] = [];
  if (cell.isMissing) parts.push('缺失：未收录（可双击手动补录）');
  if (cell.isEdited) {
    parts.push(
      `已人工修订 · 原始值 ${
        cell.raw == null ? '未收录' : formatMetricValue(cell.raw, variable.decimals)
      }`,
    );
  }
  if (cell.isImputed) {
    parts.push(`中位数填补（列中位数 ${formatMetricValue(median, variable.decimals)}）`);
  }
  if (cell.isOutlier) {
    parts.push(
      `IQR 离群值 · 正常区间 [${formatMetricValue(
        cell.outlierLow,
        variable.decimals,
      )}, ${formatMetricValue(cell.outlierHigh, variable.decimals)}]`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : '双击单元格手动修订数值';
}

interface AiCodingDisplay {
  result: PolicyCodingResult;
  source: 'ai' | 'offline';
  countryId: string;
  countryLabel: string;
}

export default function DataCleaner({
  dataset,
  includedIds,
  selectedCountryId,
  activeMetricId,
  strategy,
  manualEdits,
  onStrategyChange,
  onEditCell,
  onClearEdit,
  onResetEdits,
  onSelectCountry,
  onImportCsvClick,
}: DataCleanerProps) {
  const [editing, setEditing] = useState<EditingCell | null>(null);

  /* ---------------------- AI 政策文本量化编码面板 ---------------------- */
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<'form' | 'result' | null>(null);
  const [aiCountryId, setAiCountryId] = useState('');
  const [aiText, setAiText] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiCodingDisplay | null>(null);
  const [aiApplied, setAiApplied] = useState<{
    countryId: string;
    prevEdit: number | undefined;
    score: number;
  } | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hasKey, setHasKey] = useState<boolean>(() => hasUsableApiKey(loadAiSettings()));

  const countryById = useMemo(
    () => new Map(dataset.countries.map((country) => [country.id, country])),
    [dataset],
  );
  const policyVar = dataset.variables.find((variable) => variable.id === 'carbon_policy_score');

  useEffect(() => {
    setAiOpen(false);
    setAiMode(null);
    setAiResult(null);
    setAiApplied(null);
    setAiError(null);
    setAiText('');
    setAiNotice(null);
    const preferred =
      selectedCountryId && countryById.has(selectedCountryId)
        ? selectedCountryId
        : countryById.has('SWE')
          ? 'SWE'
          : dataset.countries[0]?.id ?? '';
    setAiCountryId(preferred);
    // 仅在切换数据集时重置 AI 面板状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset.key, dataset.id]);

  useEffect(() => {
    const sync = () => setHasKey(hasUsableApiKey(loadAiSettings()));
    window.addEventListener(AI_SETTINGS_EVENT, sync);
    return () => window.removeEventListener(AI_SETTINGS_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!aiNotice) return;
    const timer = window.setTimeout(() => setAiNotice(null), 4200);
    return () => window.clearTimeout(timer);
  }, [aiNotice]);

  const clean = useMemo(
    () =>
      computeCleanMatrix({
        dataset,
        includedIds,
        variables: dataset.variables,
        strategy,
        manualEdits,
      }),
    [dataset, includedIds, strategy, manualEdits],
  );

  const activeStrategy = STRATEGIES.find((s) => s.id === strategy) ?? STRATEGIES[0];
  const totalManualEdits = useMemo(
    () =>
      Object.values(manualEdits).reduce(
        (sum, row) => sum + Object.values(row).filter((v) => Number.isFinite(v)).length,
        0,
      ),
    [manualEdits],
  );

  const startEdit = (row: CleanRow, variableId: string) => {
    const cell = row.cells[variableId];
    if (!cell) return;
    const initial =
      cell.raw != null ? String(cell.raw) : cell.value != null ? String(cell.value) : '';
    setEditing({ countryId: row.country.id, variableId, draft: initial });
  };

  const commitEdit = () => {
    if (!editing) return;
    const text = editing.draft.trim();
    const value = Number(text);
    if (text !== '' && Number.isFinite(value)) {
      onEditCell(editing.countryId, editing.variableId, value);
    }
    setEditing(null);
  };

  const toggleAiForm = () => {
    setAiError(null);
    if (aiOpen && aiMode === 'form') {
      setAiOpen(false);
      setAiMode(null);
      return;
    }
    setAiOpen(true);
    setAiMode('form');
    if (!aiCountryId && dataset.countries.length > 0) {
      setAiCountryId(
        countryById.has('SWE') ? 'SWE' : dataset.countries[0].id,
      );
    }
  };

  const fillPolicyDigest = (countryId: string) => {
    const country = countryById.get(countryId);
    if (!country) return;
    const lines: string[] = [];
    if (country.policyInstrument) {
      lines.push(`政策组合：${country.policyInstrument}`);
    }
    for (const policy of country.policies) {
      lines.push(`- ${policy.title}（${policy.agency}）`);
    }
    if (lines.length === 0) {
      setAiText(
        `${country.nameZh}：当前数据集未收录官方政策摘要，请粘贴该国碳税 / ETS / 气候法案原文摘要。`,
      );
    } else {
      setAiText(lines.join('\n'));
    }
    setAiError(null);
  };

  const runOfflineExample = (example: OfflinePolicyExample) => {
    const country = countryById.get(example.countryId);
    if (!country || !policyVar) {
      setAiError('当前数据集不包含该国家或碳政策强度变量（carbon_policy_score），无法应用离线示例。');
      return;
    }
    setAiOpen(true);
    setAiMode('result');
    setAiLoading(false);
    setAiError(null);
    setAiCountryId(example.countryId);
    setAiText(example.sourceText);
    setAiResult({
      result: example.result,
      source: 'offline',
      countryId: example.countryId,
      countryLabel: `${country.nameZh}（${country.iso3}）`,
    });
  };

  const runAiCoding = async () => {
    const country = countryById.get(aiCountryId);
    if (!policyVar) {
      setAiError('当前数据集不包含 carbon_policy_score（X5）变量，无法写入编码结果。');
      return;
    }
    if (!country) {
      setAiError('请先选择要编码的国家 / 经济体。');
      return;
    }
    if (!aiText.trim()) {
      setAiError('请先粘贴政策原文摘要，或点击「载入已收录政策摘要」。');
      return;
    }
    const settings = loadAiSettings();
    if (!hasUsableApiKey(settings)) {
      setHasKey(false);
      setAiError(
        '尚未配置可用的 API Key：已打开「AI 设置」弹窗（Key 仅存本机浏览器）；也可直接使用上方离线编码示例体验完整流程。',
      );
      setSettingsOpen(true);
      return;
    }
    setAiOpen(true);
    setAiMode('result');
    setAiLoading(true);
    setAiError(null);
    setAiResult(null);
    try {
      const result = await encodePolicyWithAi(settings, {
        countryName: `${country.nameZh}（${country.iso3}）`,
        policyText: aiText.trim(),
      });
      setAiResult({
        result,
        source: 'ai',
        countryId: country.id,
        countryLabel: `${country.nameZh}（${country.iso3}）`,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI 编码失败，请稍后重试。');
    } finally {
      setAiLoading(false);
    }
  };

  const applyCoding = () => {
    if (!aiResult || !policyVar) return;
    const target = countryById.get(aiResult.countryId);
    if (!target) {
      setAiError('当前数据集中未找到该国家，无法写入样本表。');
      return;
    }
    const prevEdit = manualEdits[aiResult.countryId]?.[policyVar.id];
    onEditCell(aiResult.countryId, policyVar.id, aiResult.result.score);
    setAiApplied({
      countryId: aiResult.countryId,
      prevEdit,
      score: aiResult.result.score,
    });
    setAiError(null);
    setAiNotice(
      `已写入 ${target.nameZh} 的 ${policyVar.code} = ${aiResult.result.score}，QCA 结果已同步重算；如需恢复可点击「重置试用」。`,
    );
  };

  const resetApplied = () => {
    if (!aiApplied || !policyVar) return;
    const target = countryById.get(aiApplied.countryId);
    if (aiApplied.prevEdit === undefined) {
      onClearEdit(aiApplied.countryId, policyVar.id);
    } else {
      onEditCell(aiApplied.countryId, policyVar.id, aiApplied.prevEdit);
    }
    setAiApplied(null);
    setAiError(null);
    setAiNotice(
      `已重置 ${target?.nameZh ?? aiApplied.countryId} 的 ${policyVar.code} 修订，恢复为原始样本值。`,
    );
  };

  const isAppliedForResult =
    Boolean(aiResult && aiApplied) && aiResult?.countryId === aiApplied?.countryId;

  const aiButtonDisabled = !hasKey || !policyVar;
  const aiButtonTooltip = !policyVar
    ? '当前数据集不包含 X5 碳政策强度变量，无法写入编码结果；可点击左侧离线示例体验流程'
    : !hasKey
      ? '尚未配置 API Key：请点击右侧「AI 设置」配置密钥，或点击左侧离线编码示例（瑞典 / 中国 / 巴西）直接体验完整流程'
      : '选择国家或粘贴政策原文摘要，按 5 档量表调用 AI 编码';

  const closeAiPanel = () => {
    setAiOpen(false);
    setAiMode(null);
  };

  return (
    <section className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-[#FDFBF7]/95 shadow-[0_10px_36px_rgba(30,36,43,0.06)]">
      {/* 工作舱头部 */}
      <div className="shrink-0 border-b border-[#EAE5DA] px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-navy/20 bg-navy/[0.07] text-navy">
              <SlidersHorizontal size={17} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold tracking-tight text-ink">
                  数据清洗与数值体检
                </h2>
                <span className="rounded-full border border-pine/25 bg-pine/10 px-2 py-0.5 text-[12px] font-medium text-pine tabular-nums">
                  有效样本 {clean.stats.rowCount} / {clean.stats.includedCount} 国
                </span>
              </div>
              <p className="mt-0.5 break-words text-[13px] leading-snug text-muted" title={dataset.titleZh}>
                {dataset.titleZh} · 步骤 ② 清洗编码
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onImportCsvClick}
              className="flex items-center gap-1.5 rounded-full border border-line bg-ivory px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:border-navy/35 hover:text-navy"
            >
              <Upload size={12} />
              导入 CSV
            </button>
            <button
              type="button"
              onClick={onResetEdits}
              disabled={totalManualEdits === 0}
              title="清除全部人工修订，恢复原始 MRV 快照"
              className="flex items-center gap-1.5 rounded-full border border-line bg-ivory px-2.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine disabled:cursor-not-allowed disabled:border-line/70 disabled:bg-transparent disabled:text-coast"
            >
              <RotateCcw size={12} />
              重置修订
              {totalManualEdits > 0 && (
                <span className="tabular-nums text-navy">({totalManualEdits})</span>
              )}
            </button>
          </div>
        </div>

        {/* 缺失值策略与统计 */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] font-medium uppercase tracking-wider text-muted">
              缺失值策略
            </span>
            <div className="flex items-center rounded-full border border-line bg-ivory p-0.5">
              {STRATEGIES.map((item) => {
                const active = strategy === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.hint}
                    onClick={() => {
                      setEditing(null);
                      onStrategyChange(item.id);
                    }}
                    className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-medium transition-all ${
                      active
                        ? 'bg-pine text-paper shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <span className="hidden text-[12px] text-muted/85 2xl:inline">{activeStrategy.hint}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[12px] tabular-nums">
            <span className="rounded-md border border-clay/30 bg-clay/[0.08] px-2 py-1 text-clay">
              缺失 {clean.stats.missingCells}
            </span>
            <span className="rounded-md border border-navy/25 bg-navy/[0.06] px-2 py-1 text-navy">
              填补 {clean.stats.imputedCells}
            </span>
            <span className="rounded-md border border-clay/25 bg-clay/[0.06] px-2 py-1 text-clay">
              IQR 离群 {clean.stats.outlierCells}
            </span>
            <span className="rounded-md border border-navy/25 bg-navy/[0.06] px-2 py-1 text-navy">
              人工修订 {clean.stats.editedCells}
            </span>
            {clean.stats.excludedCount > 0 && (
              <span className="rounded-md border border-clay/30 bg-clay/[0.08] px-2 py-1 text-clay">
                剔除 {clean.stats.excludedCount}
              </span>
            )}
          </div>
        </div>

        {strategy === 'drop' && clean.excluded.length > 0 && (
          <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-clay/25 bg-clay/[0.07] px-3 py-2 text-[13px] leading-relaxed text-clay">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-clay" />
            <span>
              已剔除 {clean.excluded.length} 个含缺失国家：
              {clean.excluded
                .map(
                  (item) =>
                    `${item.country.nameZh}（缺 ${item.missingVars.map((v) => v.nameZh).join('、')}）`,
                )
                .join('；')}
            </span>
          </div>
        )}
      </div>

      {/* 数值矩阵表 */}
      <div className="scroll-thin min-h-0 flex-1 overflow-auto px-4 pt-2">
        {clean.rows.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 text-center">
            <div className="rounded-xl border border-dashed border-coast/70 bg-ivory px-5 py-6 text-[13px] leading-relaxed text-muted">
              {clean.stats.includedCount === 0
                ? '样本池为空：请返回步骤 ①，在左侧样本池勾选纳入 QCA 分析的国家。'
                : '当前策略剔除了全部样本：请切换缺失值策略，或双击缺失单元格手动补录。'}
            </div>
          </div>
        ) : (
          <table className="w-full min-w-[1080px] border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-20">
              <tr>
                <th className="sticky left-0 z-30 min-w-[148px] border-b border-line bg-[#F4F0E8] px-2.5 py-2 text-left text-[12px] font-semibold uppercase tracking-wider text-muted">
                  国家 / 地区
                </th>
                {clean.columns.map((variable) => {
                  const active = variable.id === activeMetricId;
                  return (
                    <th
                      key={variable.id}
                      title={`${variable.code} · ${variable.nameZh}（${variable.unit}）${
                        variable.note ? ` · ${variable.note}` : ''
                      }`}
                      className={`min-w-[104px] border-b border-line px-2 py-1.5 text-right align-bottom ${
                        active ? 'bg-[#EAF0F4]' : 'bg-[#F4F0E8]'
                      }`}
                    >
                      <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                        <span
                          className={`text-[12px] font-bold ${
                            active ? 'text-navy' : 'text-pine'
                          }`}
                        >
                          {variable.code}
                        </span>
                        <span className="whitespace-nowrap text-[12.5px] font-medium text-ink">
                          {getShortVariableName(variable)}
                        </span>
                      </div>
                      <div className="mt-0.5 whitespace-normal break-words text-[11px] font-normal leading-tight text-muted/75">
                        {variable.unit}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {clean.rows.map((row) => {
                const isSelectedRow = row.country.id === selectedCountryId;
                return (
                  <tr
                    key={row.country.id}
                    onClick={() => onSelectCountry(row.country.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelectedRow ? 'bg-navy/[0.055]' : 'hover:bg-ivory'
                    }`}
                  >
                    <td
                      className={`sticky left-0 z-10 border-b border-divider px-2.5 py-1.5 ${
                        isSelectedRow ? 'bg-[#EEF3F6]' : 'bg-paper'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`break-words text-[13px] font-medium leading-snug ${
                                isSelectedRow ? 'text-navy' : 'text-ink'
                              }`}
                            >
                              {row.country.nameZh}
                            </span>
                            {row.hasMissing && (
                              <span
                                title={`该行存在 ${row.missingCount} 个缺失值`}
                                className="inline-flex items-center text-clay"
                              >
                                <AlertTriangle size={11} />
                              </span>
                            )}
                            {row.editedCount > 0 && (
                              <span
                                title="该行存在人工修订"
                                className="rounded border border-navy/30 bg-navy/[0.08] px-1 text-[12px] text-navy"
                              >
                                修订×{row.editedCount}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-start gap-1.5 text-[12px] leading-snug text-muted/85">
                            <span className="shrink-0 tabular-nums">{row.country.iso3}</span>
                            <span className="min-w-0 break-words">{row.country.nameEn}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {clean.columns.map((variable) => {
                      const cell = row.cells[variable.id];
                      if (!cell) return null;
                      const isEditing =
                        editing?.countryId === row.country.id &&
                        editing.variableId === variable.id;
                      const active = variable.id === activeMetricId;
                      const cellTitle = buildCellTitle(row, variable, clean.medians[variable.id]);

                      let cellTone = '';
                      if (cell.isMissing) {
                        cellTone = 'shadow-[inset_0_0_0_1px_rgba(196,115,53,0.38)]';
                      } else if (cell.isOutlier) {
                        cellTone = 'bg-clay/[0.08] shadow-[inset_0_0_0_1px_rgba(196,115,53,0.52)]';
                      } else if (cell.isEdited) {
                        cellTone = 'shadow-[inset_0_0_0_1px_rgba(43,91,132,0.32)]';
                      }

                      return (
                        <td
                          key={variable.id}
                          title={cellTitle}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            startEdit(row, variable.id);
                          }}
                          className={`border-b border-divider px-2 py-1.5 text-right align-middle tabular-nums transition-colors ${
                            active ? 'bg-navy/[0.025]' : ''
                          } ${cellTone}`}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              type="number"
                              step="any"
                              value={editing.draft}
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setEditing((prev) =>
                                  prev ? { ...prev, draft: e.target.value } : prev,
                                )
                              }
                              onBlur={commitEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitEdit();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setEditing(null);
                                }
                              }}
                              aria-label={`修订 ${row.country.nameZh} 的 ${variable.nameZh}`}
                              className="h-8 w-[96px] rounded-md border border-navy/55 bg-paper px-1.5 text-right text-[13px] text-ink outline-none shadow-[0_0_0_2px_rgba(43,91,132,0.12)] tabular-nums"
                            />
                          ) : cell.value == null ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-clay/40 bg-clay/10 px-1.5 py-0.5 text-[12px] font-medium text-clay">
                              <AlertTriangle size={10} />
                              未收录
                            </span>
                          ) : (
                            <div className="flex items-center justify-end gap-1">
                              {cell.isOutlier && (
                                <AlertTriangle
                                  size={11}
                                  className="shrink-0 text-clay"
                                  aria-label="IQR 离群值"
                                />
                              )}
                              <span
                                className={`font-medium ${
                                  cell.isEdited
                                    ? 'text-navy'
                                    : cell.isImputed
                                      ? 'text-navy/80 italic'
                                      : 'text-ink'
                                }`}
                              >
                                {formatMetricValue(cell.value, variable.decimals)}
                              </span>
                              {cell.isEdited && (
                                <span className="rounded border border-navy/30 bg-navy/[0.08] px-1 text-[12px] leading-4 text-navy">
                                  已修订
                                </span>
                              )}
                              {cell.isImputed && !cell.isEdited && (
                                <span className="rounded border border-navy/25 bg-navy/[0.05] px-1 text-[12px] leading-4 text-navy/85">
                                  填补
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 图例 + AI 政策文本量化编码面板（BYOK，无 Key 优雅降级） */}
      <div className="shrink-0 border-t border-divider px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-clay/70" />
              缺失「未收录」
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-clay/15 ring-1 ring-clay" />
              IQR 离群值（1.5×IQR）
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-sm bg-navy/65" />
              人工修订 / 中位数填补
            </span>
            <span className="flex items-center gap-1">
              <MousePointerClick size={11} />
              双击单元格修订
            </span>
          </div>
          <span className="tabular-nums">
            观测窗口 {dataset.dateWindow ?? '—'} · 策略：{activeStrategy.label}
          </span>
        </div>

        <div
          className="mt-2 rounded-xl border border-dashed border-coast/70 bg-ivory px-3 py-2"
          data-ai-coding-panel
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1.5">
              <Sparkles size={13} className="shrink-0 text-pine" />
              <span className="text-[12.5px] font-semibold text-ink">
                AI 政策文本量化编码
              </span>
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  hasKey
                    ? 'border-pine/30 bg-pine/10 text-pine'
                    : 'border-clay/35 bg-clay/10 text-clay'
                }`}
              >
                {hasKey ? '已配置 Key（仅本地）' : '未配置 Key · 可离线体验'}
              </span>
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-muted">离线示例</span>
                {OFFLINE_POLICY_EXAMPLES.map((example) => {
                  const exists = countryById.has(example.countryId) && Boolean(policyVar);
                  const active =
                    aiResult?.source === 'offline' && aiResult.countryId === example.countryId;
                  return (
                    <button
                      key={example.countryId}
                      type="button"
                      data-offline-example={example.countryId}
                      disabled={!exists}
                      onClick={() => runOfflineExample(example)}
                      title={
                        exists
                          ? `查看 ${example.label} 的离线编码原文依据与打分拆解`
                          : '当前数据集未包含该国家或 carbon_policy_score 变量'
                      }
                      className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-pine/40 bg-pine/10 text-pine'
                          : 'border-line bg-paper text-muted hover:border-pine/35 hover:text-pine'
                      } disabled:cursor-not-allowed disabled:opacity-45`}
                    >
                      {example.label}
                    </button>
                  );
                })}
                <span className="hidden text-[11px] text-muted/80 md:inline">无需 API Key</span>
              </span>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-1.5">
              <span
                className={aiButtonDisabled ? 'inline-flex cursor-not-allowed' : 'inline-flex'}
                title={aiButtonTooltip}
              >
                <button
                  type="button"
                  data-open-ai-form
                  onClick={toggleAiForm}
                  disabled={aiButtonDisabled}
                  title={aiButtonTooltip}
                  className={`flex items-center gap-1.5 rounded-full border bg-ivory px-2.5 py-1 text-[12px] font-medium transition-colors disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-45 ${
                    aiOpen
                      ? 'border-pine/35 text-pine'
                      : 'border-line text-muted enabled:hover:border-pine/35 enabled:hover:text-pine'
                  }`}
                >
                  <Wand2 size={12} />
                  AI 编码
                  {aiOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              </span>
              <button
                type="button"
                data-open-ai-settings
                onClick={() => setSettingsOpen(true)}
                title="配置 OpenAI 兼容 API（Key 仅存本地浏览器）"
                className="flex items-center gap-1.5 rounded-full border border-line bg-ivory px-2.5 py-1 text-[12px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
              >
                <Settings2 size={12} />
                AI 设置
              </button>
            </div>
          </div>

          {!aiOpen && (aiError || aiNotice) && (
            <div
              role={aiError ? 'alert' : 'status'}
              className={`mt-2 flex items-start gap-1.5 rounded-lg border px-3 py-2 text-[12px] leading-relaxed ${
                aiError
                  ? 'border-clay/30 bg-clay/[0.07] text-clay'
                  : 'border-pine/25 bg-pine/[0.06] text-pine'
              }`}
            >
              {aiError ? (
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
              )}
              <span data-ai-status>{aiError ?? aiNotice}</span>
            </div>
          )}

          {aiOpen && (
            <div
              className="absolute inset-y-0 right-0 z-40 flex w-[440px] max-w-[94%] flex-col border-l border-[#E5E0D5] bg-[#FDFBF7] shadow-xl"
              data-ai-drawer
              role="dialog"
              aria-label="AI 政策文本量化编码"
              style={{ backgroundColor: '#FDFBF7', opacity: 1 }}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#EAE5DA] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles size={14} className="text-pine" />
                  <span className="text-[13.5px] font-semibold text-ink">
                    AI 政策文本量化编码
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      hasKey
                        ? 'border-pine/30 bg-pine/10 text-pine'
                        : 'border-clay/35 bg-clay/10 text-clay'
                    }`}
                  >
                    {hasKey ? '已配置 Key（仅本地）' : '未配置 Key · 可离线体验'}
                  </span>
                </div>
                <button
                  type="button"
                  data-ai-drawer-close
                  onClick={closeAiPanel}
                  title="收起 AI 编码抽屉，恢复完整数据表"
                  aria-label="收起 AI 编码面板"
                  className="rounded-full border border-line bg-[#FFFFFF] p-1.5 text-muted transition-colors hover:border-pine/35 hover:text-ink"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto px-4 py-3">
                <p className="break-words text-[11.5px] leading-relaxed text-muted">
                  按预设 5 档 0–100 碳定价/气候政策强度量表返回建议分值、分档、原文依据摘录与评分理由；点击「应用到样本表」可直接修订{' '}
                  {policyVar ? `${policyVar.code} ${policyVar.nameZh}` : 'X5 碳定价与气候政策强度'}
                  并同步重算 QCA。基准分值范围为 0（无）–100（全面领先）。
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted">
                  {POLICY_TIERS.map((tier) => (
                    <span
                      key={tier.index}
                      className="rounded border border-line bg-paper px-1.5 py-0.5"
                      title={tier.desc}
                    >
                      Tier {tier.index} · {tier.min}–{tier.max} {tier.label}
                    </span>
                  ))}
                </div>
                {(aiError || aiNotice) && (
                  <div
                    role={aiError ? 'alert' : 'status'}
                    className={`flex items-start gap-1.5 rounded-lg border px-3 py-2 text-[12px] leading-relaxed ${
                      aiError
                        ? 'border-clay/30 bg-clay/[0.07] text-clay'
                        : 'border-pine/25 bg-pine/[0.06] text-pine'
                    }`}
                  >
                    {aiError ? (
                      <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    ) : (
                      <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
                    )}
                    <span data-ai-status>{aiError ?? aiNotice}</span>
                  </div>
                )}
              {aiMode === 'form' && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex min-w-[180px] flex-1 flex-col gap-1">
                      <span className="text-[12px] font-medium text-muted">
                        选择国家 / 经济体
                      </span>
                      <select
                        data-ai-country-select
                        value={aiCountryId}
                        onChange={(event) => {
                          setAiCountryId(event.target.value);
                          setAiError(null);
                        }}
                        className="h-9 w-full rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-2.5 text-[13px] text-ink outline-none focus:border-pine/50"
                      >
                        {dataset.countries.map((country) => (
                          <option key={country.id} value={country.id}>
                            {country.nameZh}（{country.iso3}）· 原始 X5 ={' '}
                            {formatMetricValue(
                              country.metrics.carbon_policy_score,
                              policyVar?.decimals,
                            )}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      data-ai-load-digest
                      onClick={() => fillPolicyDigest(aiCountryId)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-[#FFFFFF] px-2.5 text-[12px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
                    >
                      载入已收录政策摘要
                    </button>
                  </div>
                  <label className="block">
                    <span className="text-[12px] font-medium text-muted">
                      政策原文摘要（可粘贴任意碳定价 / ETS / 气候法案文本）
                    </span>
                    <textarea
                      data-ai-policy-input
                      rows={3}
                      value={aiText}
                      onChange={(event) => setAiText(event.target.value)}
                      placeholder="粘贴政策原文摘要，或点击上方「载入已收录政策摘要」自动填入当前数据集中的官方政策条目摘要…"
                      className="scroll-thin mt-1 w-full resize-y rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 py-2 text-[13px] leading-relaxed text-ink outline-none focus:border-pine/50"
                    />
                  </label>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] leading-relaxed text-muted">
                      AI 建议仅为辅助编码，请核对原文依据后再决定是否写入样本表。
                    </span>
                    <button
                      type="button"
                      data-ai-run
                      onClick={runAiCoding}
                      disabled={aiLoading || !policyVar}
                      className="inline-flex items-center gap-1.5 rounded-full border border-pine/35 bg-pine px-3.5 py-1.5 text-[12px] font-semibold text-paper shadow-sm transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {aiLoading ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Sparkles size={12} />
                      )}
                      {aiLoading ? 'AI 编码中…' : '开始 AI 编码'}
                    </button>
                  </div>
                  {!policyVar && (
                    <div className="rounded-lg border border-clay/25 bg-clay/[0.06] px-3 py-2 text-[12px] text-clay">
                      当前数据集不包含 carbon_policy_score（X5）变量，无法应用编码结果；可切换至「全球 36 国绿色低碳转型」数据集体验。
                    </div>
                  )}
                  {!hasKey && policyVar && (
                    <div className="rounded-lg border border-line bg-[#FAF8F3] px-3 py-2 text-[12px] leading-relaxed text-muted">
                      尚未配置 API Key：点击「开始 AI 编码」会提示配置；也可直接点击上方「体验离线编码示例（瑞典 / 中国 / 巴西）」零门槛体验原文依据展示、评分拆解与一键写入。
                    </div>
                  )}
                </div>
              )}

              {aiMode === 'result' && aiLoading && !aiResult && (
                <div className="flex items-center gap-2 px-2 py-4 text-[13px] text-muted">
                  <Loader2 size={15} className="animate-spin text-pine" />
                  正在按 5 档量表调用大模型编码，请稍候…
                </div>
              )}

              {aiMode === 'result' && aiResult && (
                <div
                  className="space-y-2.5"
                  data-ai-result
                  data-ai-source={aiResult.source}
                  data-ai-country={aiResult.countryId}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-ink">
                        {aiResult.countryLabel} · 碳政策强度编码
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                          aiResult.source === 'offline'
                            ? 'border-navy/25 bg-navy/[0.06] text-navy'
                            : 'border-clay/35 bg-clay/10 text-clay'
                        }`}
                      >
                        {aiResult.source === 'offline' ? '离线预置示例' : 'AI 生成 · 请人工复核'}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[11px] text-muted">建议分值</span>
                      <span
                        className="text-[22px] font-bold leading-none text-pine tabular-nums"
                        data-ai-score
                      >
                        {aiResult.result.score}
                      </span>
                      <span className="text-[11px] text-muted">/ 100</span>
                    </div>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFECE4]">
                    <div
                      className="h-full rounded-full bg-pine transition-[width] duration-300"
                      style={{ width: `${Math.max(3, aiResult.result.score)}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[12px]">
                    <span
                      className="rounded-full border border-navy/25 bg-navy/[0.06] px-2 py-0.5 font-medium text-navy"
                      data-ai-tier
                    >
                      {aiResult.result.tier}
                    </span>
                    <span className="text-muted tabular-nums">
                      原始快照值：
                      {formatMetricValue(
                        countryById.get(aiResult.countryId)?.metrics.carbon_policy_score,
                        policyVar?.decimals,
                      )}
                    </span>
                    {isAppliedForResult && aiApplied && (
                      <span className="rounded-full border border-pine/30 bg-pine/10 px-2 py-0.5 font-semibold text-pine tabular-nums">
                        已写入样本表 · {policyVar?.code} = {aiApplied.score}
                      </span>
                    )}
                  </div>

                  <div className="rounded-lg border border-pine/20 bg-[#FAF8F3] px-3 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      政策原文依据（摘录）
                    </div>
                    <p
                      className="mt-1 text-[12px] leading-relaxed text-ink"
                      data-ai-evidence
                    >
                      “{aiResult.result.evidence}”
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#EAE5DA] bg-[#FFFFFF] px-3 py-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                      评分理由
                    </div>
                    <p
                      className="mt-1 text-[12px] leading-relaxed text-muted"
                      data-ai-rationale
                    >
                      {aiResult.result.rationale}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-ai-apply
                      onClick={applyCoding}
                      disabled={!policyVar || !countryById.has(aiResult.countryId)}
                      title={
                        policyVar
                          ? `将 ${aiResult.countryLabel} 的 ${policyVar.code} 修订为 ${aiResult.result.score} 并重算 QCA`
                          : '当前数据集缺少 carbon_policy_score 变量'
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-pine/35 bg-pine px-3.5 py-1.5 text-[12px] font-semibold text-paper shadow-sm transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <CheckCircle2 size={12} />
                      应用到样本表
                    </button>
                    {isAppliedForResult && (
                      <button
                        type="button"
                        data-ai-reset
                        onClick={resetApplied}
                        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-medium text-muted transition-colors hover:border-clay/40 hover:text-clay"
                      >
                        <RotateCcw size={12} />
                        重置试用
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={closeAiPanel}
                      className="ml-auto text-[12px] font-medium text-muted transition-colors hover:text-ink"
                    >
                      收起
                    </button>
                  </div>

                  {!includedIds.has(aiResult.countryId) && (
                    <p className="text-[11px] leading-relaxed text-clay">
                      提示：{aiResult.countryLabel}{' '}
                      当前未纳入 QCA 样本池，写入样本表后会保留人工修订记录，但不会进入当前求解。
                    </p>
                  )}
                </div>
              )}
              </div>
            </div>
          )}
        </div>
      </div>

      <AiSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={(saved) => {
          const usable = hasUsableApiKey(saved);
          setHasKey(usable);
          setAiNotice(
            usable
              ? 'AI 设置已保存（Key 仅存本机浏览器 localStorage）。现在可使用「AI 编码」与「AI 深度润色」。'
              : '设置已保存，但尚未填写 API Key；可继续使用离线编码示例体验完整流程。',
          );
        }}
      />
    </section>
  );
}
