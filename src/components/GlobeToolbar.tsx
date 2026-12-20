import { ChevronDown, Layers } from 'lucide-react';
import type { Dataset } from '../utils/dataset';
import { getCoreVariables } from '../utils/dataset';
import { METRIC_GRADIENT_CSS } from '../utils/color';

interface GlobePathLegendItem {
  code: string;
  color: string;
  title?: string;
}

interface GlobeToolbarProps {
  dataset: Dataset;
  activeMetricId: string;
  onChangeMetric: (metricId: string) => void;
  compact?: boolean;
  rendering: boolean;
  pathLegend?: GlobePathLegendItem[];
}

export default function GlobeToolbar({
  dataset,
  activeMetricId,
  onChangeMetric,
  compact = false,
  rendering,
  pathLegend = [],
}: GlobeToolbarProps) {
  const coreOptions = getCoreVariables(dataset);
  const altOutcomeOptions = dataset.variables.filter(
    (v) => v.role === 'outcome_alt' && !coreOptions.some((core) => core.id === v.id),
  );
  const options = [...coreOptions, ...altOutcomeOptions];

  return (
    <div className="glass-panel pointer-events-auto flex items-center gap-2 rounded-full py-1.5 pl-3.5 pr-2">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted">
        <Layers size={13} className="text-navy" />
        <span className={compact ? 'sr-only' : ''}>着色指标</span>
      </div>
      <div className="relative">
        <select
          aria-label="切换地球着色指标"
          value={activeMetricId}
          onChange={(e) => onChangeMetric(e.target.value)}
          className="h-8 max-w-[210px] appearance-none rounded-full border border-line bg-ivory pl-3 pr-7 text-[13px] font-medium leading-none text-ink outline-none transition-colors hover:border-navy/40 focus:border-navy/55"
        >
          {options.map((v) => (
            <option key={v.id} value={v.id} className="bg-paper text-ink">
              {v.code} · {v.nameZh}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
        />
      </div>

      {!compact && (
        <div
          className="hidden items-center gap-1.5 md:flex"
          title="指标色带：浅青灰（低）→ 深松绿（高）"
        >
          <span className="text-xs text-muted/80">低</span>
          <div
            className="h-2 w-24 rounded-full border border-line/60"
            style={{ background: METRIC_GRADIENT_CSS }}
          />
          <span className="text-xs text-muted/80">高</span>
        </div>
      )}

      {compact && pathLegend.length > 0 && (
        <div
          className="flex items-center gap-2.5 border-l border-divider pl-2.5"
          data-globe-path-legend
        >
          {pathLegend.map((item) => (
            <span
              key={item.code}
              className="inline-flex items-center gap-1 text-[11.5px] font-semibold tabular-nums"
              style={{ color: item.color }}
              title={item.title ? `${item.code} · ${item.title}` : item.code}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: item.color }}
              />
              {item.code}
            </span>
          ))}
        </div>
      )}

      <div className="mx-0.5 h-3.5 w-px bg-divider" />

      {/* COBE 事件驱动按需渲染状态（无持续 rAF 空转） */}
      <div
        className="flex items-center gap-1.5 rounded-full border border-line bg-ivory px-2.5 py-1 text-xs font-medium text-muted"
        title={
          rendering
            ? '正在执行交互 / Fly-to / 展平动画，动画结束后自动停帧'
            : '事件驱动按需渲染：静止时无 requestAnimationFrame 空转，GPU 占用接近 0%'
        }
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            rendering ? 'animate-soft-pulse bg-navy' : 'bg-pine'
          }`}
        />
        <span className={compact ? 'sr-only' : ''}>
          {rendering ? '渲染中' : '按需渲染 · 静止停帧'}
        </span>
      </div>
    </div>
  );
}
