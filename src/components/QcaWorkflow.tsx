/**
 * 步骤 ③：QCA 透明分析舱（居中宽敞工作台）
 * 四个子页：变量校准 → 必要条件与 NCA → 真值表 → 组态求解与稳健性。
 */

import {
  useEffect,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  FlaskConical,
  GitBranch,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Table2,
} from 'lucide-react';
import {
  buildXyPlotData,
  calibrateCrisp,
  calibrateDirect,
  checkRobustness,
  computeAnchors,
  type AnchorPreset,
  type CalibrationAnchors,
  type CrispCalibrationOptions,
  type Direction,
  type SolutionType,
  type TruthTableRow,
} from '../engine';
import type { QcaAnalysis } from '../hooks/useQcaAnalysis';
import { getShortVariableName, type VariableDef } from '../utils/dataset';
import type { CompositeFigureParams } from '../utils/compositeFigureExporter';
import { formatMetricValue } from '../utils/format';
import CompositeFigureCard from './CompositeFigureCard';
import RaginTable from './RaginTable';
import XyScatterPlot from './XyScatterPlot';

interface QcaWorkflowProps {
  analysis: QcaAnalysis;
  onProjectPath: (pathIndex: number) => void;
}

type Subpage = 1 | 2 | 3 | 4;

const PRESETS: AnchorPreset[] = ['95/50/5', '75/50/25', '90/50/10'];

const DIRECTION_OPTIONS: Array<{ id: Direction; label: string }> = [
  { id: 'present', label: '存在' },
  { id: 'absent', label: '缺失' },
  { id: 'none', label: '不设假设' },
];

const SOLUTION_TYPE_OPTIONS: Array<{ id: SolutionType; label: string }> = [
  { id: 'intermediate', label: '中间解' },
  { id: 'parsimonious', label: '简约解' },
  { id: 'complex', label: '复杂解' },
];

/* ------------------------------------------------------------------ */
/* 迷你直方图                                                          */
/* ------------------------------------------------------------------ */

interface MiniHistogramProps {
  values: number[];
  min: number;
  max: number;
  bins: number;
  color: string;
  markers?: Array<{ value: number; color: string }>;
  heightClass?: string;
}

function MiniHistogram({
  values,
  min,
  max,
  bins,
  color,
  markers = [],
  heightClass = 'h-24',
}: MiniHistogramProps) {
  const counts = useMemo(() => {
    const out = new Array<number>(bins).fill(0);
    if (values.length === 0) return out;
    const span = max - min;
    for (const v of values) {
      if (!Number.isFinite(v)) continue;
      if (span <= 1e-12) {
        out[0] += 1;
        continue;
      }
      const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - min) / span) * bins)));
      out[idx] += 1;
    }
    return out;
  }, [values, min, max, bins]);

  const maxCount = Math.max(1, ...counts);
  const span = max - min || 1;

  return (
    <div className={`relative flex w-full items-end gap-[3px] ${heightClass}`}>
      {counts.map((count, index) => (
        <div
          key={index}
          className="flex-1 rounded-t-[2px] transition-all"
          style={{
            height: count > 0 ? `${Math.max(10, (count / maxCount) * 100)}%` : '2px',
            backgroundColor: count > 0 ? color : '#EAE5DA',
            opacity: count > 0 ? 0.86 : 0.7,
          }}
          title={`${count} 个样本`}
        />
      ))}
      {markers.map((marker, index) => {
        const left = Math.min(100, Math.max(0, ((marker.value - min) / span) * 100));
        return (
          <div
            key={index}
            className="pointer-events-none absolute bottom-0 top-0 w-[2px] rounded-full"
            style={{ left: `${left}%`, backgroundColor: marker.color }}
          />
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 单变量大卡（右侧详情）                                              */
/* ------------------------------------------------------------------ */

interface CalibrationVariableCardProps {
  variable: VariableDef;
  role: 'outcome' | 'condition';
  rawValues: number[];
  anchors: CalibrationAnchors;
  method: 'direct' | 'crisp';
  crisp: CrispCalibrationOptions;
  adjustHalf: boolean;
  preset: AnchorPreset;
  hasManualAnchors: boolean;
  onAnchorChange: (anchors: CalibrationAnchors) => void;
  onCrispChange: (patch: Partial<CrispCalibrationOptions>) => void;
  onResetAnchors: () => void;
}

function CalibrationVariableCard({
  variable,
  role,
  rawValues,
  anchors,
  method,
  crisp,
  adjustHalf,
  preset,
  hasManualAnchors,
  onAnchorChange,
  onCrispChange,
  onResetAnchors,
}: CalibrationVariableCardProps) {
  const rawMin = rawValues.length > 0 ? Math.min(...rawValues) : 0;
  const rawMax = rawValues.length > 0 ? Math.max(...rawValues) : 1;
  const spread = rawMax - rawMin;
  const pad = spread > 0 ? spread * 0.08 : Math.max(Math.abs(rawMax) * 0.1, 1);
  const domainMin = rawMin - pad;
  const domainMax = rawMax + pad;
  const domainSpan = domainMax - domainMin || 1;
  const step = Math.max(domainSpan / 400, 0.0001);
  const eps = Math.max(domainSpan * 0.001, step);

  const memberships = useMemo(() => {
    if (rawValues.length === 0) return [];
    try {
      if (method === 'crisp') return calibrateCrisp(rawValues, crisp);
      return calibrateDirect(rawValues, { anchors, adjustHalf }).memberships;
    } catch {
      return [];
    }
  }, [rawValues, method, crisp, anchors, adjustHalf]);

  const fmt = (v: number) => formatMetricValue(v, variable.decimals);
  const crispThreshold = crisp.threshold ?? (rawValues.length > 0 ? rawMin : 0);
  const crispRule = crisp.rule ?? 'ge';
  const crispReverse = Boolean(crisp.reverse);

  const anchorRows: Array<{
    key: 't0' | 'tc' | 't1';
    label: string;
    hint: string;
    color: string;
    value: number;
  }> = [
    { key: 't0', label: 'T0', hint: '完全不隶属', color: '#C47335', value: anchors.t0 },
    { key: 'tc', label: 'Tc', hint: '交叉点 0.5', color: '#2B5B84', value: anchors.tc },
    { key: 't1', label: 'T1', hint: '完全隶属', color: '#1B6B56', value: anchors.t1 },
  ];

  const handleAnchorInput = (key: 't0' | 'tc' | 't1', raw: number) => {
    if (!Number.isFinite(raw)) return;
    if (key === 't0') {
      onAnchorChange({ ...anchors, t0: Math.min(raw, anchors.tc - eps) });
    } else if (key === 'tc') {
      onAnchorChange({
        ...anchors,
        tc: Math.min(Math.max(raw, anchors.t0 + eps), anchors.t1 - eps),
      });
    } else {
      onAnchorChange({ ...anchors, t1: Math.max(raw, anchors.tc + eps) });
    }
  };

  return (
    <div
      data-calibration-card={variable.id}
      className="rounded-xl border border-pine/30 bg-[#FDFBF7] p-5 shadow-[0_10px_30px_rgba(30,36,43,0.06)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`mt-0.5 inline-flex h-8 min-w-[38px] items-center justify-center rounded-lg border px-2 text-sm font-bold tabular-nums ${
              role === 'outcome'
                ? 'border-pine/30 bg-pine/10 text-pine'
                : 'border-navy/25 bg-navy/[0.07] text-navy'
            }`}
          >
            {variable.code}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[16px] font-semibold text-ink">{variable.nameZh}</span>
              <span className="rounded-full border border-line bg-paper px-2 py-0.5 text-xs font-medium text-muted">
                {role === 'outcome' ? '结果变量' : '前因条件'}
              </span>

            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-muted tabular-nums">
              <span>{variable.unit || '无量纲'}</span>
              <span className="text-coast">·</span>
              <span>
                原始区间 [{fmt(rawMin)}, {fmt(rawMax)}]
              </span>
              <span className="text-coast">·</span>
              <span>n = {rawValues.length}</span>
            </div>
          </div>
        </div>

        {method === 'direct' && (
          <button
            type="button"
            onClick={onResetAnchors}
            disabled={!hasManualAnchors}
            title={hasManualAnchors ? `恢复 ${preset} 分位数自动锚点` : '当前已使用分位数自动锚点'}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-paper px-3 py-1.5 text-[13px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw size={13} />
            分位锚点
          </button>
        )}
      </div>

      {method === 'direct' ? (
        <div className="mt-5 space-y-4">
          {anchorRows.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-[128px_minmax(0,1fr)_120px] items-center gap-4"
            >
              <div className="flex items-baseline gap-2">
                <span
                  className="text-sm font-bold tabular-nums"
                  style={{ color: row.color }}
                >
                  {row.label}
                </span>
                <span className="text-[13px] text-muted">{row.hint}</span>
              </div>
              <input
                type="range"
                aria-label={`${variable.nameZh} ${row.label} 锚点`}
                data-anchor-slider={`${variable.id}:${row.key}`}
                min={domainMin}
                max={domainMax}
                step="any"
                value={row.value}
                onChange={(e) => handleAnchorInput(row.key, Number(e.target.value))}
                className="h-2 min-w-0 w-full cursor-pointer rounded-full bg-[#E5E0D5]"
                style={{ accentColor: row.color }}
              />
              <input
                type="number"
                aria-label={`${variable.nameZh} ${row.label} 数值`}
                data-anchor-input={`${variable.id}:${row.key}`}
                value={Number(row.value.toFixed(Math.max(variable.decimals ?? 2, 2)))}
                step={step}
                onChange={(e) => handleAnchorInput(row.key, Number(e.target.value))}
                className="h-11 w-full rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 text-right text-[15px] font-semibold text-ink outline-none tabular-nums focus:border-pine/50"
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-[128px_minmax(0,1fr)_120px] items-center gap-4">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-bold text-navy">阈值</span>
              <span className="text-[13px] text-muted">二分切分</span>
            </div>
            <input
              type="range"
              aria-label={`${variable.nameZh} 清晰集阈值`}
              data-anchor-slider={`${variable.id}:threshold`}
              min={domainMin}
              max={domainMax}
              step="any"
              value={crispThreshold}
              onChange={(e) => onCrispChange({ threshold: Number(e.target.value) })}
              className="h-2 min-w-0 w-full cursor-pointer rounded-full bg-[#E5E0D5]"
              style={{ accentColor: '#2B5B84' }}
            />
            <input
              type="number"
              aria-label={`${variable.nameZh} 清晰集阈值数值`}
              value={Number(crispThreshold.toFixed(Math.max(variable.decimals ?? 2, 2)))}
              step={step}
              onChange={(e) => onCrispChange({ threshold: Number(e.target.value) })}
              className="h-11 w-full rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 text-right text-[15px] font-semibold text-ink outline-none tabular-nums focus:border-navy/50"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted">
            <span className="rounded-lg border border-navy/25 bg-navy/[0.06] px-2.5 py-1 text-navy tabular-nums">
              规则：x {crispRule === 'gt' ? '>' : '≥'} {fmt(crispThreshold)} → 记 1
            </span>
            {crispReverse && (
              <span className="rounded-lg border border-clay/30 bg-clay/[0.08] px-2.5 py-1 text-clay">
                反向编码（越小越隶属）
              </span>
            )}
            {variable.crispThreshold != null && (
              <span className="rounded-lg border border-line bg-paper px-2.5 py-1">
                校验集预置阈值
              </span>
            )}
          </div>
        </div>
      )}

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-[#EFECE4] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between text-[13px] text-muted">
            <span className="font-medium text-ink">原始分布</span>
            <span className="tabular-nums">n = {rawValues.length}</span>
          </div>
          <div className="mt-3">
            <MiniHistogram
              values={rawValues}
              min={domainMin}
              max={domainMax}
              bins={20}
              color="#B9B2A4"
              markers={
                method === 'direct'
                  ? [
                      { value: anchors.t0, color: '#C47335' },
                      { value: anchors.tc, color: '#2B5B84' },
                      { value: anchors.t1, color: '#1B6B56' },
                    ]
                  : [{ value: crispThreshold, color: '#2B5B84' }]
              }
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-muted/80 tabular-nums">
            <span>{fmt(rawMin)}</span>
            <span>{fmt(rawMax)}</span>
          </div>
        </div>

        <div className="rounded-xl border border-[#EFECE4] bg-[#FFFFFF] p-4">
          <div className="flex items-center justify-between text-[13px] text-muted">
            <span className="font-medium text-ink">校准后 0–1 隶属度</span>
            <span className="tabular-nums">
              {method === 'crisp' ? 'csQCA 清晰集' : 'fsQCA 模糊集'}
            </span>
          </div>
          <div className="mt-3">
            <MiniHistogram values={memberships} min={0} max={1} bins={12} color="#1B6B56" />
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-muted/80 tabular-nums">
            <span>0.0</span>
            <span>1.0</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 主工作舱                                                            */
/* ------------------------------------------------------------------ */

export default function QcaWorkflow({ analysis, onProjectPath }: QcaWorkflowProps) {
  const {
    dataset,
    config,
    result,
    error,
    selectedSolution,
    rawValuesByVar,
    effectiveCrisp,
    variableById,
    outcomeOptions,
    conditionOptions,
  } = analysis;

  const [subpage, setSubpage] = useState<Subpage>(1);
  const [focusedVar, setFocusedVar] = useState<string>(config?.outcome ?? '');
  const [selectedNeed, setSelectedNeed] = useState<{ variable: string; negated: boolean } | null>(
    null,
  );
  const [showRemainders, setShowRemainders] = useState(false);
  const [expandedConfig, setExpandedConfig] = useState<string | null>(null);
  const [robustnessNonce, setRobustnessNonce] = useState(0);

  const countryNames = useMemo<Record<string, { nameZh: string; iso3: string }>>(() => {
    const map: Record<string, { nameZh: string; iso3: string }> = {};
    if (dataset) {
      for (const country of dataset.countries) {
        map[country.id] = { nameZh: country.nameZh, iso3: country.iso3 };
      }
    }
    return map;
  }, [dataset]);

  useEffect(() => {
    if (!config) return;
    const active = [config.outcome, ...config.conditions];
    if (!focusedVar || !active.includes(focusedVar)) setFocusedVar(config.outcome);
  }, [config, focusedVar]);

  const necessaryRows = result?.necessity.rows ?? [];
  const necessaryCount = necessaryRows.filter((r) => r.isNecessary).length;
  const maxNecessityConsistency =
    necessaryRows.length > 0 ? Math.max(...necessaryRows.map((r) => r.consistency)) : 0;

  const observedRows = useMemo(
    () => (result ? result.truthTable.rows.filter((r) => r.frequency > 0) : []),
    [result],
  );
  const truthRows = useMemo(() => {
    if (!result) return [];
    return showRemainders ? result.truthTable.rows : observedRows;
  }, [result, showRemainders, observedRows]);

  const selectedNecessity = useMemo(() => {
    if (!config) return null;
    if (selectedNeed && config.conditions.includes(selectedNeed.variable)) return selectedNeed;
    const first = config.conditions[0];
    return first ? { variable: first, negated: false } : null;
  }, [config, selectedNeed]);

  const selectedNecessityRow = useMemo(() => {
    if (!result || !selectedNecessity) return null;
    return (
      result.necessity.rows.find(
        (r) =>
          r.variable === selectedNecessity.variable && r.negated === selectedNecessity.negated,
      ) ?? null
    );
  }, [result, selectedNecessity]);

  const xyData = useMemo(() => {
    if (!result || !selectedNecessity) return null;
    try {
      return buildXyPlotData(result.calibratedCases, selectedNecessity.variable, {
        negated: selectedNecessity.negated,
      });
    } catch {
      return null;
    }
  }, [result, selectedNecessity]);

  const robustness = useMemo(() => {
    if (!analysis.modelConfig || analysis.rawRows.length === 0) return null;
    try {
      return checkRobustness(analysis.rawRows, analysis.modelConfig);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis.modelConfig, analysis.rawRows, robustnessNonce]);

  const tabs: Array<{
    id: Subpage;
    label: string;
    icon: ReactNode;
    badge: string;
    badgeTone: 'pine' | 'clay' | 'navy' | 'muted';
  }> = [
    {
      id: 1,
      label: '变量校准',
      icon: <SlidersHorizontal size={15} />,
      badge: result ? `${result.calibratedCases.length} 样本` : '—',
      badgeTone: 'navy',
    },
    {
      id: 2,
      label: '必要条件与 NCA',
      icon: <Activity size={15} />,
      badge: result
        ? necessaryCount > 0
          ? `必要 ${necessaryCount}`
          : `最高 ${maxNecessityConsistency.toFixed(3)}`
        : '—',
      badgeTone: necessaryCount > 0 ? 'pine' : 'muted',
    },
    {
      id: 3,
      label: '真值表',
      icon: <Table2 size={15} />,
      badge: result ? `正向 ${result.truthTable.positiveRows.length}` : '—',
      badgeTone: result && result.truthTable.positiveRows.length > 0 ? 'pine' : 'muted',
    },
    {
      id: 4,
      label: '组态与稳健性',
      icon: <GitBranch size={15} />,
      badge: selectedSolution
        ? `路径 ${selectedSolution.paths.length} · Cons ${selectedSolution.solutionConsistency.toFixed(3)}`
        : '—',
      badgeTone: selectedSolution && selectedSolution.paths.length > 0 ? 'pine' : 'clay',
    },
  ];

  const badgeToneClass = (tone: 'pine' | 'clay' | 'navy' | 'muted') => {
    switch (tone) {
      case 'pine':
        return 'border-pine/25 bg-pine/10 text-pine';
      case 'clay':
        return 'border-clay/30 bg-clay/10 text-clay';
      case 'navy':
        return 'border-navy/25 bg-navy/[0.07] text-navy';
      default:
        return 'border-line bg-paper text-muted';
    }
  };

  const methodLabel = config?.method === 'crisp' ? 'csQCA 清晰集' : 'fsQCA 直接法';
  const outcomeDef = config ? variableById.get(config.outcome) : undefined;
  const focusedDef = focusedVar ? variableById.get(focusedVar) : undefined;

  const compositeFigureParams = useMemo<CompositeFigureParams | null>(() => {
    if (!config || !result || !selectedSolution) return null;
    return {
      solution: selectedSolution,
      cases: result.calibratedCases,
      conditions: config.conditions,
      variableById,
      countryNames,
      solutionType: config.solutionType,
      outcomeLabel: outcomeDef
        ? `${outcomeDef.nameEn ?? outcomeDef.nameZh} (${outcomeDef.code})`
        : config.outcome,
      datasetTitle: dataset?.titleZh,
      calibrationLabel:
        config.method === 'crisp'
          ? 'csQCA crisp-set calibration'
          : `fsQCA direct calibration (${config.preset} percentiles${config.adjustHalf ? ', 0.5 → 0.501' : ''})`,
      thresholds: {
        freqThreshold: config.freqThreshold,
        consistencyThreshold: config.consistencyThreshold,
        priThreshold: config.priThreshold,
      },
      methodLabel:
        config.method === 'crisp'
          ? 'csQCA (crisp-set)'
          : `fsQCA direct method (${config.preset} percentiles)`,
      robustness: robustness ?? null,
      necessity: result.necessity ?? null,
    };
  }, [
    config,
    result,
    selectedSolution,
    variableById,
    countryNames,
    outcomeDef,
    dataset?.titleZh,
    robustness,
  ]);

  // 左侧变量列表：结果变量 + 已选条件 + 未选条件
  const selectedConditionIds = config?.conditions ?? [];
  const orderedConditionOptions = useMemo(() => {
    const selected = selectedConditionIds
      .map((id) => conditionOptions.find((opt) => opt.id === id))
      .filter((opt): opt is VariableDef => Boolean(opt));
    const unselected = conditionOptions.filter((opt) => !selectedConditionIds.includes(opt.id));
    return [...selected, ...unselected];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conditionOptions, selectedConditionIds.join('|')]);

  const anchorSummary = (varId: string, def: VariableDef): string => {
    if (!config) return '';
    if (config.method === 'crisp') {
      const crisp = effectiveCrisp[varId];
      return crisp ? `阈值 ${formatMetricValue(crisp.threshold ?? 0, def.decimals)}` : '未纳入';
    }
    const info = result?.variableInfo[varId];
    const fallbackValues = rawValuesByVar[varId] ?? [];
    const fallback =
      fallbackValues.length > 0 ? computeAnchors(fallbackValues, config.preset) : null;
    const anchors = info?.method === 'direct' && info.anchors ? info.anchors : fallback;
    if (!anchors) return '点击勾选纳入';
    return `T0 ${formatMetricValue(anchors.t0, def.decimals)} · Tc ${formatMetricValue(
      anchors.tc,
      def.decimals,
    )} · T1 ${formatMetricValue(anchors.t1, def.decimals)}`;
  };

  const renderVariableRow = (def: VariableDef, isOutcome: boolean) => {
    if (!config) return null;
    const checked = isOutcome || config.conditions.includes(def.id);
    const isFocused = focusedVar === def.id;
    const disabled = isOutcome
      ? false
      : checked
        ? config.conditions.length <= analysis.minConditions
        : config.conditions.length >= analysis.maxConditions;
    const handleRowClick = () => {
      if (isOutcome || checked) {
        setFocusedVar(def.id);
        return;
      }
      if (disabled) return;
      analysis.toggleCondition(def.id);
      setFocusedVar(def.id);
    };
    const handleToggle = (e: ReactMouseEvent) => {
      e.stopPropagation();
      if (isOutcome || disabled) return;
      const willAdd = !checked;
      analysis.toggleCondition(def.id);
      if (willAdd) setFocusedVar(def.id);
    };
    return (
      <div
        key={def.id}
        role="button"
        tabIndex={0}
        data-calibration-var={def.id}
        data-checked={checked ? 'true' : 'false'}
        onClick={handleRowClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleRowClick();
          }
        }}
        className={`cursor-pointer rounded-lg border p-2 transition-all ${
          isFocused
            ? 'border-pine/50 bg-[#FFFFFF] shadow-[0_0_0_2px_rgba(27,107,86,0.08)]'
            : checked
              ? 'border-[#E5E0D5] bg-[#FFFFFF]/75 hover:border-pine/30'
              : 'border-dashed border-[#D9D2C4] bg-transparent opacity-65 hover:opacity-100'
        } ${disabled ? 'cursor-not-allowed' : ''}`}
      >
        <div className="flex items-start gap-2">
          <button
            type="button"
            aria-pressed={checked}
            disabled={isOutcome || disabled}
            onClick={handleToggle}
            title={
              isOutcome
                ? '结果变量固定参与分析'
                : checked
                  ? '取消纳入该前因条件'
                  : '勾选纳入该前因条件'
            }
            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
              checked ? 'border-pine bg-pine text-white' : 'border-coast bg-paper'
            } disabled:cursor-not-allowed disabled:opacity-60`}
          >
            {checked && <Check size={11} strokeWidth={3} />}
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span
                className={`shrink-0 text-xs font-bold tabular-nums ${
                  isOutcome ? 'text-pine' : 'text-navy'
                }`}
              >
                {def.code}
              </span>
              <span className="break-words text-[12.5px] font-medium leading-snug text-ink">
                {def.nameZh}
              </span>
            </div>
            <div className="mt-0.5 break-words text-[11px] leading-snug text-muted tabular-nums">
              {checked ? anchorSummary(def.id, def) : '未纳入当前模型'}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-[#FDFBF7]/95 shadow-[0_10px_36px_rgba(30,36,43,0.06)]"
      data-qca-workflow
      data-qca-subpage={subpage}
    >
      {/* 极简标题栏：1 个主标题 + 2 个关键状态标签 */}
      <div className="shrink-0 border-b border-[#EAE5DA] px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-pine/25 bg-pine/10 text-pine">
            <FlaskConical size={18} />
          </div>
          <h2 className="text-base font-semibold tracking-tight text-ink">QCA 透明分析舱</h2>
          <span className="rounded-full border border-pine/25 bg-pine/10 px-2.5 py-1 text-xs font-medium text-pine tabular-nums">
            {result?.calibratedCases.length ?? 0} 国样本
            {analysis.excludedCaseIds.length > 0
              ? `（剔除 ${analysis.excludedCaseIds.length}）`
              : ''}
          </span>
          <span className="rounded-full border border-line bg-ivory px-2.5 py-1 text-xs font-medium text-muted">
            {methodLabel}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5E0D5] bg-[#F4F0E8] p-1.5 lg:grid-cols-4">
          {tabs.map((tab) => {
            const active = subpage === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-qca-tab={tab.id}
                onClick={() => setSubpage(tab.id)}
                className={`flex min-w-0 items-center justify-between gap-1.5 rounded-lg px-2.5 py-2.5 text-left text-[12.5px] font-medium transition-all ${
                  active
                    ? 'border border-pine/30 bg-pine text-paper shadow-sm'
                    : 'border border-transparent text-muted hover:bg-[#FDFBF7] hover:text-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={`shrink-0 ${active ? 'text-paper' : 'text-pine'}`}>
                    {tab.icon}
                  </span>
                  <span className="whitespace-nowrap leading-snug">{tab.label}</span>
                </span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${
                    active ? 'border-paper/35 bg-paper/15 text-paper' : badgeToneClass(tab.badgeTone)
                  }`}
                >
                  {tab.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 子页内容 */}
      <div className="scroll-thin min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-5 py-4">
        {error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-clay/30 bg-clay/[0.07] px-4 py-3 text-[13px] leading-relaxed text-clay">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>当前参数无法完成计算：{error}</span>
          </div>
        )}

        {!result || !config ? (
          <div className="flex min-h-[240px] items-center justify-center rounded-xl border border-dashed border-[#D9D2C4] bg-[#FAF8F3] px-6 py-10 text-center text-sm leading-relaxed text-muted">
            {error
              ? '请根据上方提示调整校准参数或样本。'
              : '当前样本池为空或指标缺失：请返回步骤 ① / ② 纳入有效国家并完成数据清洗。'}
          </div>
        ) : subpage === 1 ? (
          /* ------------------------- 子页 1：变量校准 ------------------------- */
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3 xl:flex-nowrap">
                <div className="flex shrink-0 items-center gap-2">
                  <span className="whitespace-nowrap text-[12.5px] font-semibold text-muted">
                    结果变量 Y
                  </span>
                  <div className="flex items-center rounded-full border border-[#E5E0D5] bg-[#FDFBF7] p-1">
                    {outcomeOptions.map((option) => {
                      const active = config.outcome === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          data-outcome-option={option.id}
                          onClick={() => analysis.setOutcome(option.id)}
                          className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12.5px] font-medium transition-all ${
                            active ? 'bg-pine text-paper shadow-sm' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {option.code} · {option.nameZh}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="whitespace-nowrap text-[12.5px] font-semibold text-muted">
                    校准方式
                  </span>
                  <div className="flex items-center rounded-full border border-[#E5E0D5] bg-[#FDFBF7] p-1">
                    {(
                      [
                        { id: 'direct', label: 'fsQCA 直接法' },
                        { id: 'crisp', label: 'csQCA 二分法' },
                      ] as const
                    ).map((item) => {
                      const active = config.method === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-method={item.id}
                          onClick={() => analysis.setMethod(item.id)}
                          className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12.5px] font-medium transition-all ${
                            active ? 'bg-navy text-paper shadow-sm' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="whitespace-nowrap text-[12.5px] font-semibold text-muted">
                    锚点预设
                  </span>
                  <div className="flex items-center rounded-full border border-[#E5E0D5] bg-[#FDFBF7] p-1">
                    {PRESETS.map((preset) => {
                      const active = config.preset === preset;
                      const disabled = config.method === 'crisp';
                      return (
                        <button
                          key={preset}
                          type="button"
                          data-preset={preset}
                          disabled={disabled}
                          title={
                            disabled
                              ? 'csQCA 清晰集使用二分阈值，不适用分位数锚点'
                              : `切换为 ${preset} 分位数锚点`
                          }
                          onClick={() => analysis.setPreset(preset)}
                          className={`whitespace-nowrap rounded-full px-2 py-1.5 text-xs font-medium tabular-nums transition-all ${
                            active && !disabled
                              ? 'bg-pine text-paper shadow-sm'
                              : 'text-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="button"
                  data-adjust-half
                  aria-pressed={config.adjustHalf}
                  onClick={() => analysis.setAdjustHalf(!config.adjustHalf)}
                  title="恰好等于 0.5 的模糊隶属度自动微调为 0.501"
                  className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-[12.5px] font-medium transition-colors ${
                    config.adjustHalf
                      ? 'border-pine/35 bg-pine/10 text-pine'
                      : 'border-line bg-[#FDFBF7] text-muted'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      config.adjustHalf
                        ? 'border-pine bg-pine text-white'
                        : 'border-coast bg-paper'
                    }`}
                  >
                    {config.adjustHalf && <Check size={10} strokeWidth={3} />}
                  </span>
                  0.5 → 0.501
                </button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
              {/* 左侧：变量切换列表（紧凑行高，1280×800 完整展示 X4 不被半裁） */}
              <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] p-2">
                <div className="flex items-center justify-between px-1 pb-1.5 pt-0.5">
                  <span className="text-[12.5px] font-semibold text-ink">变量列表</span>
                  <span className="text-[11px] text-muted tabular-nums">
                    已选 {config.conditions.length}/{analysis.maxConditions}
                  </span>
                </div>
                <div className="space-y-1">
                  {outcomeDef && renderVariableRow(outcomeDef, true)}
                  {orderedConditionOptions.map((def) => renderVariableRow(def, false))}
                </div>
              </div>

              {/* 右侧：当前聚焦单变量大卡 */}
              <div className="min-w-0">
                {focusedDef &&
                (focusedVar === config.outcome || config.conditions.includes(focusedVar)) ? (
                  <CalibrationVariableCard
                    variable={focusedDef}
                    role={focusedVar === config.outcome ? 'outcome' : 'condition'}
                    rawValues={rawValuesByVar[focusedVar] ?? []}
                    anchors={
                      result.variableInfo[focusedVar]?.method === 'direct' &&
                      result.variableInfo[focusedVar]?.anchors
                        ? result.variableInfo[focusedVar].anchors
                        : (rawValuesByVar[focusedVar]?.length ?? 0) > 0
                          ? computeAnchors(rawValuesByVar[focusedVar], config.preset)
                          : { t0: 0, tc: 0.5, t1: 1 }
                    }
                    method={config.method}
                    crisp={
                      effectiveCrisp[focusedVar] ?? {
                        threshold: rawValuesByVar[focusedVar]?.[0] ?? 0,
                        rule: 'ge',
                        reverse: false,
                      }
                    }
                    adjustHalf={config.adjustHalf}
                    preset={config.preset}
                    hasManualAnchors={Boolean(config.anchors[focusedVar])}
                    onAnchorChange={(next) => analysis.setAnchorsFor(focusedVar, next)}
                    onCrispChange={(patch) => analysis.setCrispOption(focusedVar, patch)}
                    onResetAnchors={() => analysis.resetAnchors(focusedVar)}
                  />
                ) : (
                  <div className="flex h-full min-h-[260px] items-center justify-center rounded-xl border border-dashed border-[#D9D2C4] bg-[#FAF8F3] text-[13px] text-muted">
                    请在左侧选择或勾选一个变量
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : subpage === 2 ? (
          /* --------------------- 子页 2：必要条件与 NCA --------------------- */
          <div className="space-y-5">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-5 py-4 text-[13px] ${
                necessaryCount > 0
                  ? 'border-pine/30 bg-pine/[0.06] text-pine'
                  : 'border-[#E5E0D5] bg-[#FAF8F3] text-muted'
              }`}
            >
              <span className="flex items-center gap-2">
                <Activity size={15} />
                {necessaryCount > 0 ? (
                  <span>
                    检出 <span className="font-semibold">{necessaryCount}</span>{' '}
                    个潜在必要条件（Consistency ≥ 0.900）：
                    <span className="ml-1.5 font-semibold">
                      {result.necessity.necessary.join('、')}
                    </span>
                  </span>
                ) : (
                  <span>
                    未检出 Consistency ≥ 0.900 的必要条件，当前最高值为{' '}
                    <span className="font-semibold tabular-nums text-ink">
                      {maxNecessityConsistency.toFixed(3)}
                    </span>
                  </span>
                )}
              </span>
              <span className="text-xs tabular-nums text-muted">
                点击任意行切换右侧 XY 散点
              </span>
            </div>

            <div className="grid gap-5 lg:grid-cols-[minmax(430px,470px)_minmax(0,1fr)]">
              {/* 必要条件表：四列完整展示 */}
              <div className="overflow-hidden rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]">
                <div className="flex items-center justify-between border-b border-[#EFECE4] px-5 py-4">
                  <span className="text-[15px] font-semibold text-ink">单项必要条件检验</span>
                  <span className="text-xs text-muted tabular-nums">
                    阈值 {result.necessity.threshold.toFixed(3)}
                  </span>
                </div>
                <div className="scroll-thin max-h-[600px] overflow-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead className="sticky top-0 z-10 bg-[#FAF8F3]">
                      <tr className="border-b border-[#EAE5DA] text-[13px] text-muted">
                        <th className="px-4 py-3 text-left font-semibold">条件</th>
                        <th className="w-[108px] px-3 py-3 text-right font-semibold whitespace-nowrap">
                          Consistency
                        </th>
                        <th className="w-[92px] px-3 py-3 text-right font-semibold">Coverage</th>
                        <th className="w-[96px] px-4 py-3 text-right font-semibold">判定</th>
                      </tr>
                    </thead>
                    <tbody>
                      {necessaryRows.map((row) => {
                        const selected =
                          selectedNecessity?.variable === row.variable &&
                          selectedNecessity?.negated === row.negated;
                        const def = variableById.get(row.variable);
                        const near = !row.isNecessary && row.consistency >= 0.85;
                        return (
                          <tr
                            key={row.condition}
                            data-necessity-row={row.condition}
                            onClick={() =>
                              setSelectedNeed({ variable: row.variable, negated: row.negated })
                            }
                            className={`cursor-pointer border-b border-[#F0ECE4] transition-colors ${
                              selected
                                ? 'bg-pine/[0.07] shadow-[inset_3px_0_0_#1B6B56]'
                                : 'hover:bg-[#FAF8F3]'
                            }`}
                          >
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-bold tabular-nums ${
                                    row.negated
                                      ? 'bg-clay/10 text-clay'
                                      : 'bg-navy/[0.08] text-navy'
                                  }`}
                                >
                                  {row.negated ? '~' : ''}
                                  {def?.code ?? row.variable}
                                </span>
                                <span className="text-[13px] leading-snug text-ink">
                                  {def?.nameZh ?? row.variable}
                                </span>
                              </div>
                            </td>
                            <td
                              className={`px-3 py-3 text-right font-semibold tabular-nums ${
                                row.isNecessary ? 'text-pine' : 'text-ink'
                              }`}
                            >
                              {row.consistency.toFixed(3)}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums text-muted">
                              {row.coverage.toFixed(3)}
                            </td>
                            <td className="px-4 py-3 text-right">
                              {row.isNecessary ? (
                                <span className="inline-flex whitespace-nowrap rounded-full border border-pine/30 bg-pine/10 px-2 py-0.5 text-xs font-semibold text-pine">
                                  必要条件
                                </span>
                              ) : near ? (
                                <span className="inline-flex whitespace-nowrap rounded-full border border-clay/35 bg-clay/10 px-2 py-0.5 text-xs font-medium text-clay">
                                  临界
                                </span>
                              ) : (
                                <span className="text-xs text-muted/60">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="min-w-0">
                {xyData && selectedNecessity ? (
                  <XyScatterPlot
                    data={xyData}
                    conditionLabel={`${
                      selectedNecessity.negated ? '~' : ''
                    }${variableById.get(selectedNecessity.variable)?.code ?? selectedNecessity.variable}`}
                    outcomeLabel={outcomeDef?.nameZh ?? config.outcome}
                    outcomeCode={outcomeDef?.code ?? 'Y'}
                    countryNames={countryNames}
                    necessary={selectedNecessityRow?.isNecessary ?? false}
                    consistency={selectedNecessityRow?.consistency}
                    coverage={selectedNecessityRow?.coverage}
                  />
                ) : (
                  <div className="flex h-full min-h-[320px] items-center justify-center rounded-xl border border-dashed border-[#D9D2C4] bg-[#FFFFFF] text-[13px] text-muted">
                    请选择左侧任一条件行查看 XY 散点
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : subpage === 3 ? (
          /* --------------------------- 子页 3：真值表 --------------------------- */
          <div className="space-y-5">
            <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-5 py-4">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
                <label className="flex min-w-[220px] flex-1 items-center gap-3">
                  <span className="w-[92px] shrink-0 text-[13px] font-medium text-muted">
                    频数阈值
                  </span>
                  <input
                    type="range"
                    data-truth-threshold="frequency"
                    min={1}
                    max={5}
                    step={1}
                    value={config.freqThreshold}
                    onChange={(e) => analysis.setFreqThreshold(Number(e.target.value))}
                    className="h-2 min-w-0 flex-1 cursor-pointer rounded-full bg-[#E5E0D5]"
                    style={{ accentColor: '#2B5B84' }}
                  />
                  <span className="w-8 shrink-0 text-right text-sm font-semibold text-ink tabular-nums">
                    {config.freqThreshold}
                  </span>
                </label>

                <label className="flex min-w-[250px] flex-1 items-center gap-3">
                  <span className="w-[124px] shrink-0 text-[13px] font-medium text-muted">
                    原始一致性阈值
                  </span>
                  <input
                    type="range"
                    data-truth-threshold="consistency"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={config.consistencyThreshold}
                    onChange={(e) =>
                      analysis.setConsistencyThreshold(Number(e.target.value))
                    }
                    className="h-2 min-w-0 flex-1 cursor-pointer rounded-full bg-[#E5E0D5]"
                    style={{ accentColor: '#1B6B56' }}
                  />
                  <span className="w-12 shrink-0 text-right text-sm font-semibold text-ink tabular-nums">
                    {config.consistencyThreshold.toFixed(2)}
                  </span>
                </label>

                <label className="flex min-w-[220px] flex-1 items-center gap-3">
                  <span className="w-[76px] shrink-0 text-[13px] font-medium text-muted">
                    PRI 阈值
                  </span>
                  <input
                    type="range"
                    data-truth-threshold="pri"
                    min={0.5}
                    max={1}
                    step={0.01}
                    value={config.priThreshold}
                    onChange={(e) => analysis.setPriThreshold(Number(e.target.value))}
                    className="h-2 min-w-0 flex-1 cursor-pointer rounded-full bg-[#E5E0D5]"
                    style={{ accentColor: '#C47335' }}
                  />
                  <span className="w-12 shrink-0 text-right text-sm font-semibold text-ink tabular-nums">
                    {config.priThreshold.toFixed(2)}
                  </span>
                </label>

                <button
                  type="button"
                  data-show-remainders
                  aria-pressed={showRemainders}
                  onClick={() => setShowRemainders((prev) => !prev)}
                  className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors ${
                    showRemainders
                      ? 'border-navy/35 bg-navy/10 text-navy'
                      : 'border-[#E5E0D5] bg-[#FDFBF7] text-muted'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded border ${
                      showRemainders
                        ? 'border-navy bg-navy text-white'
                        : 'border-coast bg-paper'
                    }`}
                  >
                    {showRemainders && <Check size={10} strokeWidth={3} />}
                  </span>
                  显示逻辑余项（{result.truthTable.remainderRows.length}）
                </button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] px-5 py-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[15px] font-semibold text-ink">真值表</span>
                  <span className="rounded-full border border-line bg-[#FAF8F3] px-2.5 py-1 text-xs text-muted tabular-nums">
                    观测 {observedRows.length} · 正向 {result.truthTable.positiveRows.length} ·
                    逻辑余项 {result.truthTable.remainderRows.length}
                  </span>
                </div>
                <span className="text-xs text-muted">点击行展开国家名单</span>
              </div>

              {truthRows.length === 0 ? (
                <div className="px-6 py-10 text-center text-sm text-muted">
                  当前阈值下没有满足频数要求的观测组态，请降低频数阈值或打开逻辑余项。
                </div>
              ) : (
                <div className="scroll-thin max-h-[600px] overflow-x-auto overflow-y-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead className="sticky top-0 z-10 bg-[#FAF8F3]">
                      <tr className="border-b border-[#EAE5DA] text-muted">
                        {result.truthTable.conditions.map((condition) => {
                          const def = variableById.get(condition);
                          return (
                            <th
                              key={condition}
                              title={def ? `${def.code} · ${def.nameZh}` : condition}
                              className="min-w-[116px] px-2 py-3 text-center font-semibold"
                            >
                              <div className="flex items-center justify-center gap-1 whitespace-nowrap">
                                <span className="text-[12px] font-bold text-ink">
                                  {def?.code ?? condition}
                                </span>
                                <span className="text-[12.5px] font-medium text-ink">
                                  {def ? getShortVariableName(def) : condition}
                                </span>
                              </div>
                            </th>
                          );
                        })}
                        <th className="min-w-[72px] px-3 py-3 text-center text-[13px] font-semibold">
                          频数
                        </th>
                        <th className="min-w-[104px] px-3 py-3 text-center text-[13px] font-semibold whitespace-nowrap">
                          Raw Cons.
                        </th>
                        <th className="min-w-[84px] px-3 py-3 text-center text-[13px] font-semibold">
                          PRI
                        </th>
                        <th className="min-w-[88px] px-3 py-3 text-center text-[13px] font-semibold">
                          Outcome
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {truthRows.map((row) => (
                        <FragmentRow
                          key={row.config}
                          row={row}
                          conditions={result.truthTable.conditions}
                          variableById={variableById}
                          expanded={expandedConfig === row.config}
                          countryNames={countryNames}
                          onToggle={() =>
                            setExpandedConfig((prev) => (prev === row.config ? null : row.config))
                          }
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* ------------------- 子页 4：组态求解与稳健性 ------------------- */
          <div className="space-y-5">
            <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F3] px-5 py-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[13px] font-semibold text-muted">方向性假设</span>
                  {config.conditions.map((condition) => {
                    const def = variableById.get(condition);
                    const current = config.expectations[condition] ?? 'present';
                    return (
                      <div
                        key={condition}
                        className="flex items-center gap-2 rounded-lg border border-[#E5E0D5] bg-[#FDFBF7] px-2.5 py-1.5"
                      >
                        <span className="text-[13px] font-semibold text-ink tabular-nums">
                          {def?.code ?? condition}
                        </span>
                        <span
                          className="text-[13px] leading-snug text-muted"
                          title={def?.nameZh}
                        >
                          {def?.nameZh ?? condition}
                        </span>
                        <div className="flex items-center rounded-full border border-line bg-[#F4F0E8] p-0.5">
                          {DIRECTION_OPTIONS.map((opt) => {
                            const active = current === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                data-expectation-condition={condition}
                                data-expectation-value={opt.id}
                                onClick={() => analysis.setExpectation(condition, opt.id)}
                                className={`rounded-full px-2 py-1 text-xs font-medium transition-colors ${
                                  active
                                    ? 'bg-pine text-paper shadow-sm'
                                    : 'text-muted hover:text-ink'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="text-[13px] font-semibold text-muted">解类型</span>
                  <div className="flex items-center rounded-full border border-[#E5E0D5] bg-[#FDFBF7] p-1">
                    {SOLUTION_TYPE_OPTIONS.map((item) => {
                      const active = config.solutionType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-solution-type={item.id}
                          onClick={() => analysis.setSolutionType(item.id)}
                          className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium transition-all ${
                            active ? 'bg-navy text-paper shadow-sm' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {selectedSolution && (
              <RaginTable
                solution={selectedSolution}
                conditions={config.conditions}
                variableById={variableById}
                countryNames={countryNames}
                solutionType={config.solutionType}
                onProjectPath={onProjectPath}
                thresholds={{
                  freqThreshold: config.freqThreshold,
                  consistencyThreshold: config.consistencyThreshold,
                  priThreshold: config.priThreshold,
                }}
                methodLabel={
                  config.method === 'crisp'
                    ? 'csQCA (crisp-set)'
                    : `fsQCA direct method (${config.preset} percentiles)`
                }
                outcomeVariable={outcomeDef}
                sampleSize={result?.calibratedCases.length}
                cases={result?.calibratedCases ?? []}
                necessity={result?.necessity ?? null}
                datasetTitle={dataset?.titleZh}
                calibrationLabel={
                  config.method === 'crisp'
                    ? 'csQCA crisp-set calibration'
                    : `fsQCA direct calibration (${config.preset} percentiles${config.adjustHalf ? ', 0.5 → 0.501' : ''})`
                }
                robustness={robustness}
              />
            )}

            {selectedSolution && compositeFigureParams && (
              <CompositeFigureCard
                params={compositeFigureParams}
                filenameStem={`poliqca_composite_${config.solutionType}`}
              />
            )}

            <div
              className="rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]"
              data-robustness-card
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[15px] font-semibold text-ink">一键稳健性检验</span>
                  <span className="rounded-full border border-[#EAE5DA] bg-[#FAF8F3] px-2.5 py-1 text-xs text-muted">
                    阈值 0.80 → 0.85 · 锚点 95/50/5 → 90/50/10
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  {robustness && (
                    <span
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        robustness.overallRobust
                          ? 'border-pine/30 bg-pine/10 text-pine'
                          : 'border-clay/35 bg-clay/10 text-clay'
                      }`}
                    >
                      {robustness.overallRobust ? '整体稳健' : '存在敏感项 · 需谨慎解释'}
                    </span>
                  )}
                  <button
                    type="button"
                    data-robustness-rerun
                    onClick={() => setRobustnessNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#FAF8F3] px-3 py-1.5 text-[13px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
                  >
                    <RefreshCw size={12} />
                    重新检验
                  </button>
                </div>
              </div>

              {!robustness ? (
                <div className="px-6 py-8 text-center text-[13px] text-muted">
                  暂无法执行稳健性检验（当前参数或样本不足）。
                </div>
              ) : (
                <div className="grid gap-4 px-5 py-4 lg:grid-cols-2">
                  {robustness.checks.map((check) => {
                    const verdict = check.skipped
                      ? '不适用'
                      : check.robust
                        ? '稳健'
                        : '敏感，需谨慎解释';
                    return (
                      <div
                        key={check.id}
                        data-robustness-check={check.id}
                        data-robust={check.skipped ? 'skipped' : check.robust ? 'true' : 'false'}
                        className={`rounded-lg border p-4 ${
                          check.skipped
                            ? 'border-[#EAE5DA] bg-[#FAF8F3]'
                            : check.robust
                              ? 'border-pine/25 bg-pine/[0.045]'
                              : 'border-clay/30 bg-clay/[0.055]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-ink">
                            {check.label}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                              check.skipped
                                ? 'border-line bg-paper text-muted'
                                : check.robust
                                  ? 'border-pine/30 bg-pine/10 text-pine'
                                  : 'border-clay/35 bg-clay/10 text-clay'
                            }`}
                          >
                            {verdict}
                          </span>
                        </div>
                        {check.skipped ? (
                          <p className="mt-2 text-xs leading-relaxed text-muted">
                            {check.summary}
                          </p>
                        ) : (
                          <>
                            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] tabular-nums">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted">路径数</span>
                                <span className="font-semibold text-ink">
                                  {check.baselinePathTerms.length} →{' '}
                                  {check.alternativePathTerms.length}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted">替代⊆基准</span>
                                <span className="font-semibold text-ink">
                                  {check.altSubsetBaselineConsistency.toFixed(3)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted">Δ Consistency</span>
                                <span
                                  className={`font-semibold ${
                                    check.deltaSolutionConsistency >= 0
                                      ? 'text-pine'
                                      : 'text-clay'
                                  }`}
                                >
                                  {check.deltaSolutionConsistency >= 0 ? '+' : ''}
                                  {check.deltaSolutionConsistency.toFixed(3)}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-muted">Δ Coverage</span>
                                <span
                                  className={`font-semibold ${
                                    check.deltaSolutionCoverage >= 0 ? 'text-pine' : 'text-clay'
                                  }`}
                                >
                                  {check.deltaSolutionCoverage >= 0 ? '+' : ''}
                                  {check.deltaSolutionCoverage.toFixed(3)}
                                </span>
                              </div>
                            </div>
                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                              <span className="rounded border border-line bg-paper px-2 py-0.5 tabular-nums">
                                保留 {check.commonPaths.length}
                              </span>
                              <span className="rounded border border-line bg-paper px-2 py-0.5 tabular-nums">
                                新增 {check.newPaths.length}
                              </span>
                              <span className="rounded border border-line bg-paper px-2 py-0.5 tabular-nums">
                                消失 {check.droppedPaths.length}
                              </span>
                            </div>
                            <p className="mt-2 break-words text-xs leading-relaxed text-muted">
                              {check.summary}
                            </p>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 真值表行（清晰分列矩阵 + 展开国家胶囊）                             */
/* ------------------------------------------------------------------ */

interface FragmentRowProps {
  row: TruthTableRow;
  conditions: string[];
  variableById: Map<string, VariableDef>;
  expanded: boolean;
  countryNames: Record<string, { nameZh: string; iso3: string }>;
  onToggle: () => void;
}

function FragmentRow({
  row,
  conditions,
  variableById,
  expanded,
  countryNames,
  onToggle,
}: FragmentRowProps) {
  const [showOtherCases, setShowOtherCases] = useState(false);
  const outcome = row.outcome;
  const outcomeClass =
    outcome === 1
      ? 'bg-[#1B6B56] text-white border-[#1B6B56]'
      : outcome === 0
        ? 'bg-[#EFECE4] text-[#646E7A] border-[#E0DACD]'
        : 'bg-[#FAF8F3] text-[#8A8F96] border-dashed border-[#C9C2B4]';
  const sortedMemberships = [...row.caseMemberships].sort((a, b) => b.membership - a.membership);
  const typicalMemberships = sortedMemberships.filter((member) => member.membership >= 0.5);
  const otherMemberships = sortedMemberships.filter((member) => member.membership < 0.5);

  const renderMemberPill = (
    member: (typeof sortedMemberships)[number],
    emphasis: boolean,
  ) => {
    const info = countryNames[member.id];
    return (
      <span
        key={member.id}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] ${
          emphasis
            ? 'border-[#D6DED8] bg-[#FFFFFF] text-ink'
            : 'border-[#E5E0D5] bg-[#FFFFFF] text-muted'
        }`}
        title={`组态隶属度 ${member.membership.toFixed(3)} · 结果隶属度 ${member.outcome.toFixed(3)}`}
      >
        <span className="break-words leading-snug">{info?.nameZh ?? member.id}</span>
        <span className="text-xs text-muted tabular-nums">{info?.iso3 ?? member.id}</span>
        <span
          className={`text-xs font-semibold tabular-nums ${
            emphasis ? 'text-pine' : 'text-muted'
          }`}
        >
          {member.membership.toFixed(2)}
        </span>
      </span>
    );
  };

  return (
    <>
      <tr
        data-truth-row={row.config}
        data-truth-outcome={String(outcome)}
        onClick={onToggle}
        className={`cursor-pointer border-b border-[#F0ECE4] transition-colors ${
          expanded ? 'bg-pine/[0.055]' : 'hover:bg-[#FAF8F3]'
        }`}
      >
        {conditions.map((condition, index) => {
          const bit = row.bits[index] === 1;
          return (
            <td
              key={condition}
              className="px-3 py-3 text-center"
              title={`${variableById.get(condition)?.code ?? condition} = ${bit ? 1 : 0}`}
            >
              {bit ? (
                <span className="inline-flex items-center gap-1.5 text-[13px] font-bold text-pine tabular-nums">
                  <span className="h-2 w-2 rounded-full bg-[#1B6B56]" />1
                </span>
              ) : (
                <span className="text-[13px] text-[#B7B1A5] tabular-nums">0</span>
              )}
            </td>
          );
        })}
        <td className="px-3 py-3 text-center text-[13px] font-medium text-ink tabular-nums">
          {row.frequency}
        </td>
        <td className="px-3 py-3 text-center text-[13px] text-ink tabular-nums">
          {row.rawConsistency.toFixed(3)}
        </td>
        <td className="px-3 py-3 text-center text-[13px] text-muted tabular-nums">
          {row.priConsistency.toFixed(3)}
        </td>
        <td className="px-3 py-3 text-center">
          <span
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border text-sm font-bold tabular-nums ${outcomeClass}`}
          >
            {outcome}
          </span>
        </td>
      </tr>
      {expanded && (
        <tr className="border-b border-[#EAE5DA] bg-[#FDFBF7]">
          <td colSpan={conditions.length + 4} className="px-4 py-4">
            {sortedMemberships.length === 0 ? (
              <span className="text-[13px] text-muted">无观测案例落入该组态（逻辑余项）。</span>
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center gap-2 text-[12px] font-semibold text-ink">
                    <span className="h-2 w-2 rounded-full bg-pine" />
                    典型归属案例（μ ≥ 0.50，共 {typicalMemberships.length} 国）
                  </div>
                  {typicalMemberships.length === 0 ? (
                    <div className="text-[12px] leading-relaxed text-muted">
                      本组态暂无 μ ≥ 0.50 的典型案例（频数 {row.frequency} 来自较低隶属度案例）。
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {typicalMemberships.map((member) => renderMemberPill(member, true))}
                    </div>
                  )}
                </div>

                {otherMemberships.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        setShowOtherCases((prev) => !prev);
                      }}
                      aria-expanded={showOtherCases}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-muted transition-colors hover:border-navy/35 hover:text-navy"
                    >
                      <ChevronDown
                        size={12}
                        className={`transition-transform ${showOtherCases ? 'rotate-180' : ''}`}
                      />
                      其余参照案例（μ &lt; 0.50，共 {otherMemberships.length} 国）
                      {showOtherCases ? ' · 收起' : ' · 展开'}
                    </button>
                    {showOtherCases && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {otherMemberships.map((member) => renderMemberPill(member, false))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
