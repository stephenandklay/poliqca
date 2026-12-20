/**
 * 论文级 XY 散点图（纯 SVG）：
 * 白底 + 极细网格 + 45° 对角线 + CE-FDH 阶梯上限线 + 莫兰迪松绿/藏青散点；
 * 标签自动错位避让，悬停展示国家名与精确 (X, Y) 隶属度。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Image as ImageIcon } from 'lucide-react';
import type { XyPlotData } from '../engine';
import {
  downloadBlob,
  downloadText,
  safeFilename,
  serializeSvgElement,
  svgToPngBlob,
} from '../utils/exporters';

interface XyScatterPlotProps {
  data: XyPlotData;
  conditionLabel: string;
  outcomeLabel: string;
  outcomeCode?: string;
  countryNames: Record<string, { nameZh: string; iso3: string }>;
  necessary?: boolean;
  consistency?: number;
  coverage?: number;
}

const W = 640;
const H = 480;
const M = { top: 34, right: 34, bottom: 86, left: 70 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;
const TICKS = [0, 0.2, 0.4, 0.6, 0.8, 1];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const px = (v: number) => M.left + clamp01(v) * PLOT_W;
const py = (v: number) => M.top + (1 - clamp01(v)) * PLOT_H;

interface LabelPlacement {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

const CANDIDATES: Array<{ dx: number; dy: number; anchor: LabelPlacement['anchor'] }> = [
  { dx: 9, dy: -6, anchor: 'start' },
  { dx: 9, dy: 15, anchor: 'start' },
  { dx: -9, dy: -6, anchor: 'end' },
  { dx: -9, dy: 15, anchor: 'end' },
  { dx: 0, dy: -14, anchor: 'middle' },
  { dx: 0, dy: 20, anchor: 'middle' },
  { dx: 16, dy: 4, anchor: 'start' },
  { dx: -16, dy: 4, anchor: 'end' },
  { dx: 22, dy: -15, anchor: 'start' },
  { dx: -22, dy: -15, anchor: 'end' },
  { dx: 22, dy: 21, anchor: 'start' },
  { dx: -22, dy: 21, anchor: 'end' },
  { dx: 32, dy: -25, anchor: 'start' },
  { dx: -32, dy: -25, anchor: 'end' },
  { dx: 32, dy: 31, anchor: 'start' },
  { dx: -32, dy: 31, anchor: 'end' },
  { dx: 0, dy: -26, anchor: 'middle' },
  { dx: 0, dy: 33, anchor: 'middle' },
  { dx: 38, dy: 4, anchor: 'start' },
  { dx: -38, dy: 4, anchor: 'end' },
  // 远距候选：当数据点本身落在图例区域附近时，仍可把标签移到图例之外
  { dx: 0, dy: 48, anchor: 'middle' },
  { dx: 0, dy: 60, anchor: 'middle' },
  { dx: 0, dy: 74, anchor: 'middle' },
  { dx: 54, dy: 4, anchor: 'start' },
  { dx: -54, dy: 4, anchor: 'end' },
  { dx: 54, dy: -22, anchor: 'start' },
  { dx: -54, dy: -22, anchor: 'end' },
  { dx: 54, dy: 26, anchor: 'start' },
  { dx: -54, dy: 26, anchor: 'end' },
  { dx: 70, dy: -30, anchor: 'start' },
  { dx: -70, dy: -30, anchor: 'end' },
  { dx: 70, dy: 36, anchor: 'start' },
  { dx: -70, dy: 36, anchor: 'end' },
  { dx: 86, dy: 4, anchor: 'start' },
  { dx: -86, dy: 4, anchor: 'end' },
];

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface LabelEntry {
  id: string;
  iso: string;
  cx: number;
  cy: number;
  width: number;
  chosen: number;
  box: LabelBox;
}

/** 图例在 SVG 内的实际占位（含少量安全边距），标签需主动避让 */
const LEGEND_BOX: LabelBox = {
  x1: M.left + 10,
  y1: M.top + 10,
  x2: M.left + 12 + 192,
  y2: M.top + 12 + 56,
};

function boxOverlapArea(a: LabelBox, b: LabelBox): number {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function dotOverlapsBox(dotX: number, dotY: number, box: LabelBox, radius = 6.4): boolean {
  const nearestX = Math.max(box.x1, Math.min(dotX, box.x2));
  const nearestY = Math.max(box.y1, Math.min(dotY, box.y2));
  const dx = dotX - nearestX;
  const dy = dotY - nearestY;
  return dx * dx + dy * dy < radius * radius;
}

export default function XyScatterPlot({
  data,
  conditionLabel,
  outcomeLabel,
  outcomeCode = 'Y',
  countryNames,
  necessary = false,
  consistency,
  coverage,
}: XyScatterPlotProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const [pngBusy, setPngBusy] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!exportNotice) return;
    const timer = window.setTimeout(() => setExportNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [exportNotice]);

  const notifyExport = (message: string, tone: 'success' | 'error' = 'success') =>
    setExportNotice({ message, tone });

  const fileBase = `poliqca_xy_${safeFilename(conditionLabel)}`;

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    try {
      const built = serializeSvgElement(svgRef.current, { width: W, height: H });
      downloadText(`${fileBase}.svg`, built.svg, 'image/svg+xml;charset=utf-8');
      notifyExport(`纯白底 XY 散点图 SVG 已导出（${W}×${H}）`);
    } catch (err) {
      notifyExport(`SVG 导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    }
  };

  const handleExportPng = async () => {
    if (!svgRef.current || pngBusy) return;
    setPngBusy(true);
    try {
      const built = serializeSvgElement(svgRef.current, { width: W, height: H });
      const blob = await svgToPngBlob(built.svg, W, H, 2);
      downloadBlob(blob, `${fileBase}@2x.png`);
      notifyExport(`2× 高清 PNG 已导出（${W * 2}×${H * 2}）`);
    } catch (err) {
      notifyExport(`PNG 导出失败：${err instanceof Error ? err.message : '未知错误'}`, 'error');
    } finally {
      setPngBusy(false);
    }
  };

  const cefdhPath = useMemo(() => {
    if (data.cefdhLine.length === 0) return '';
    let d = `M ${px(data.cefdhLine[0].x).toFixed(2)} ${py(data.cefdhLine[0].y).toFixed(2)}`;
    for (let i = 1; i < data.cefdhLine.length; i += 1) {
      d += ` H ${px(data.cefdhLine[i].x).toFixed(2)} V ${py(data.cefdhLine[i].y).toFixed(2)}`;
    }
    const last = data.cefdhLine[data.cefdhLine.length - 1];
    if (last.x < 1) d += ` H ${px(1).toFixed(2)}`;
    return d;
  }, [data.cefdhLine]);

  const placements = useMemo<Record<string, LabelPlacement>>(() => {
    const map: Record<string, LabelPlacement> = {};
    const sorted = [...data.points].sort((a, b) => a.x - b.x || a.y - b.y);
    const dots = data.points.map((point) => ({ x: px(point.x), y: py(point.y) }));
    const bounds = {
      left: M.left + 3,
      right: M.left + PLOT_W - 3,
      top: M.top + 3,
      bottom: M.top + PLOT_H - 3,
    };

    const entries: LabelEntry[] = sorted.map((point) => {
      const iso = countryNames[point.id]?.iso3 ?? point.id;
      return {
        id: point.id,
        iso,
        cx: px(point.x),
        cy: py(point.y),
        width: iso.length * 7.4 + 6,
        chosen: -1,
        box: { x1: 0, y1: 0, x2: 0, y2: 0 },
      };
    });

    const evaluate = (
      entry: LabelEntry,
      candidateIndex: number,
      selfIndex: number,
    ): { box: LabelBox; score: number; candidate: (typeof CANDIDATES)[number] } => {
      const candidate = CANDIDATES[candidateIndex];
      const x = entry.cx + candidate.dx;
      const y = entry.cy + candidate.dy;
      const x1 =
        candidate.anchor === 'start'
          ? x
          : candidate.anchor === 'end'
            ? x - entry.width
            : x - entry.width / 2;
      const box: LabelBox = {
        x1: x1 - 2,
        y1: y - 13,
        x2: x1 + entry.width + 2,
        y2: y + 4,
      };
      let score = candidateIndex * 0.2 + Math.hypot(candidate.dx, candidate.dy) * 0.05;

      if (box.x1 < bounds.left) score += 2500 + (bounds.left - box.x1) * 80;
      if (box.x2 > bounds.right) score += 2500 + (box.x2 - bounds.right) * 80;
      if (box.y1 < bounds.top) score += 2500 + (bounds.top - box.y1) * 80;
      if (box.y2 > bounds.bottom) score += 2500 + (box.y2 - bounds.bottom) * 80;

      // 膨胀 2.5px 的隔离盒：不仅防重叠，也给紧邻标签（如 SWE / FIN）留出可读间隙
      const guardBox: LabelBox = {
        x1: box.x1 - 2.5,
        y1: box.y1 - 2.5,
        x2: box.x2 + 2.5,
        y2: box.y2 + 2.5,
      };

      // 图例遮挡：重罚（解决 IND 等顶部点贴图例）
      const legendOverlap = boxOverlapArea(guardBox, LEGEND_BOX);
      if (legendOverlap > 0) score += 6000 + legendOverlap * 20;

      // 其他 ISO3 标签碰撞（解决 CHL 重叠、SWE / FIN 粘连）
      for (let i = 0; i < entries.length; i += 1) {
        if (i === selfIndex) continue;
        const other = entries[i];
        if (other.chosen < 0) continue;
        const area = boxOverlapArea(guardBox, other.box);
        if (area > 0) score += 900 + area * 35;
      }

      // 避免标签盖住任何国家圆点（含自身与邻近点）
      for (const dot of dots) {
        if (dotOverlapsBox(dot.x, dot.y, box)) score += 260;
      }
      return { box, score, candidate };
    };

    // 1) 初始顺序贪心布局
    entries.forEach((entry, index) => {
      let bestIndex = 0;
      let bestScore = Number.POSITIVE_INFINITY;
      let bestBox = entry.box;
      for (let ci = 0; ci < CANDIDATES.length; ci += 1) {
        const result = evaluate(entry, ci, index);
        if (result.score < bestScore) {
          bestScore = result.score;
          bestIndex = ci;
          bestBox = result.box;
        }
        if (result.score < 0.5) break;
      }
      entry.chosen = bestIndex;
      entry.box = bestBox;
    });

    // 2) 迭代防碰撞重排：每轮基于其他标签的最新位置重新选位
    for (let pass = 0; pass < 8; pass += 1) {
      let changed = false;
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        let bestIndex = entry.chosen;
        let bestScore = evaluate(entry, entry.chosen, index).score;
        let bestBox = entry.box;
        for (let ci = 0; ci < CANDIDATES.length; ci += 1) {
          if (ci === entry.chosen) continue;
          const result = evaluate(entry, ci, index);
          if (result.score < bestScore - 0.01) {
            bestScore = result.score;
            bestIndex = ci;
            bestBox = result.box;
          }
        }
        if (bestIndex !== entry.chosen) {
          entry.chosen = bestIndex;
          entry.box = bestBox;
          changed = true;
        }
      }
      if (!changed) break;
    }

    for (const entry of entries) {
      const candidate = CANDIDATES[entry.chosen] ?? CANDIDATES[0];
      map[entry.id] = {
        x: entry.cx + candidate.dx,
        y: entry.cy + candidate.dy,
        anchor: candidate.anchor,
      };
    }
    return map;
  }, [data.points, countryNames]);

  const hovered = hoveredId ? data.points.find((p) => p.id === hoveredId) ?? null : null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold text-[#1E242B]">
              必要性 XY 散点 · {conditionLabel}
            </span>
            {necessary && (
              <span className="rounded-full border border-pine/30 bg-pine/10 px-2.5 py-0.5 text-xs font-semibold text-pine">
                必要条件
              </span>
            )}
          </div>
          <p className="mt-1 text-[13px] text-[#646E7A]">
            横轴 μ({conditionLabel}) · 纵轴 μ({outcomeCode}) {outcomeLabel}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 text-xs tabular-nums text-[#646E7A]">
          {consistency != null && (
            <span className="rounded-lg border border-[#EAE5DA] bg-[#FAF8F3] px-2.5 py-1 text-[13px]">
              Cons {consistency.toFixed(3)}
            </span>
          )}
          {coverage != null && (
            <span className="rounded-lg border border-[#EAE5DA] bg-[#FAF8F3] px-2.5 py-1 text-[13px]">
              Cov {coverage.toFixed(3)}
            </span>
          )}
          <span className="rounded-lg border border-[#EAE5DA] bg-[#FAF8F3] px-2.5 py-1 text-[13px]">
            n = {data.points.length}
          </span>
          <span className="inline-flex items-center gap-1.5" data-scatter-export-bar>
            <button
              type="button"
              data-export-scatter-svg
              onClick={handleExportSvg}
              title="导出纯白底论文级 XY 散点图 SVG"
              className="inline-flex items-center gap-1 rounded-full border border-[#E5E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#4E5A64] transition-colors hover:border-pine/40 hover:text-pine"
            >
              <Download size={12} />
              SVG
            </button>
            <button
              type="button"
              data-export-scatter-png
              onClick={handleExportPng}
              disabled={pngBusy}
              title="导出 2× 高清论文级 XY 散点图 PNG"
              className="inline-flex items-center gap-1 rounded-full border border-[#E5E0D5] bg-[#FFFFFF] px-2.5 py-1 text-[12px] font-medium text-[#4E5A64] transition-colors hover:border-pine/40 hover:text-pine disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ImageIcon size={12} />
              {pngBusy ? '导出中…' : 'PNG 2×'}
            </button>
          </span>
        </div>
      </div>

      {exportNotice && (
        <div
          role="status"
          className={`mx-4 mb-2 inline-flex animate-fade-in items-center gap-1.5 self-start rounded-full border px-2.5 py-1 text-[12px] font-medium ${
            exportNotice.tone === 'success'
              ? 'border-pine/30 bg-pine/[0.07] text-pine'
              : 'border-clay/35 bg-clay/[0.08] text-clay'
          }`}
        >
          {exportNotice.tone === 'success' ? (
            <CheckCircle2 size={12} />
          ) : (
            <AlertTriangle size={12} />
          )}
          {exportNotice.message}
        </div>
      )}

      <div className="relative min-h-0 flex-1 px-3 py-4">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full"
          role="img"
          aria-label={`${conditionLabel} 与 ${outcomeLabel} 的 XY 散点图`}
        >
          <rect x="0" y="0" width={W} height={H} fill="#FFFFFF" />

          {/* 极细网格 */}
          {TICKS.map((t) => (
            <g key={`grid-${t}`}>
              <line
                x1={px(t)}
                y1={M.top}
                x2={px(t)}
                y2={M.top + PLOT_H}
                stroke="#EFECE4"
                strokeWidth="0.9"
              />
              <line
                x1={M.left}
                y1={py(t)}
                x2={M.left + PLOT_W}
                y2={py(t)}
                stroke="#EFECE4"
                strokeWidth="0.9"
              />
            </g>
          ))}

          {/* 坐标轴 */}
          <line
            x1={M.left}
            y1={M.top + PLOT_H}
            x2={M.left + PLOT_W}
            y2={M.top + PLOT_H}
            stroke="#1E242B"
            strokeWidth="1.2"
          />
          <line
            x1={M.left}
            y1={M.top}
            x2={M.left}
            y2={M.top + PLOT_H}
            stroke="#1E242B"
            strokeWidth="1.2"
          />

          {/* 刻度 */}
          {TICKS.map((t) => (
            <g key={`tick-${t}`}>
              <line
                x1={px(t)}
                y1={M.top + PLOT_H}
                x2={px(t)}
                y2={M.top + PLOT_H + 5}
                stroke="#1E242B"
                strokeWidth="1"
              />
              <text
                x={px(t)}
                y={M.top + PLOT_H + 22}
                textAnchor="middle"
                fontSize="12"
                fill="#646E7A"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {t.toFixed(1)}
              </text>
              <line
                x1={M.left - 5}
                y1={py(t)}
                x2={M.left}
                y2={py(t)}
                stroke="#1E242B"
                strokeWidth="1"
              />
              <text
                x={M.left - 10}
                y={py(t) + 4}
                textAnchor="end"
                fontSize="12"
                fill="#646E7A"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {t.toFixed(1)}
              </text>
            </g>
          ))}

          {/* 轴标题（底部留白充足，不贴边） */}
          <text
            x={M.left + PLOT_W / 2}
            y={H - 18}
            textAnchor="middle"
            fontSize="13"
            fontWeight="600"
            fill="#1E242B"
          >
            条件隶属度 μ({conditionLabel})
          </text>
          <text
            x="22"
            y={M.top + PLOT_H / 2}
            textAnchor="middle"
            fontSize="13"
            fontWeight="600"
            fill="#1E242B"
            transform={`rotate(-90 22 ${M.top + PLOT_H / 2})`}
          >
            结果隶属度 μ({outcomeCode})
          </text>

          {/* 45° 对角线 */}
          <line
            x1={px(0)}
            y1={py(0)}
            x2={px(1)}
            y2={py(1)}
            stroke="#B9B2A4"
            strokeWidth="1.2"
            strokeDasharray="6 4"
          />

          {/* CE-FDH 阶梯上限线 */}
          {cefdhPath && (
            <path
              d={cefdhPath}
              fill="none"
              stroke="#C47335"
              strokeWidth="1.8"
              strokeLinejoin="round"
              strokeLinecap="round"
              opacity="0.9"
            />
          )}

          {/* 散点与避让后的 ISO3 标签 */}
          {data.points.map((point) => {
            const cx = px(point.x);
            const cy = py(point.y);
            const high = point.y >= 0.5;
            const isHovered = hoveredId === point.id;
            const iso = countryNames[point.id]?.iso3 ?? point.id;
            const placed = placements[point.id] ?? {
              x: cx + 8,
              y: cy - 5,
              anchor: 'start' as const,
            };
            return (
              <g
                key={point.id}
                onMouseEnter={() => setHoveredId(point.id)}
                onMouseLeave={() => setHoveredId((prev) => (prev === point.id ? null : prev))}
                style={{ cursor: 'pointer' }}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 8 : 5.2}
                  fill={high ? '#1B6B56' : '#2B5B84'}
                  fillOpacity={isHovered ? 1 : 0.84}
                  stroke="#FFFFFF"
                  strokeWidth="1.3"
                />
                <text
                  data-scatter-label={point.id}
                  x={placed.x}
                  y={placed.y}
                  textAnchor={placed.anchor}
                  fontSize={isHovered ? 13.5 : 12}
                  fontWeight={isHovered ? 700 : 500}
                  fill={isHovered ? '#1E242B' : '#646E7A'}
                  stroke="#FFFFFF"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  style={{ fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}
                >
                  {iso}
                </text>
              </g>
            );
          })}

          {/* 图例 */}
          <g transform={`translate(${M.left + 12}, ${M.top + 12})`}>
            <rect
              x="0"
              y="0"
              width="190"
              height="54"
              rx="8"
              fill="#FDFBF7"
              stroke="#EAE5DA"
              strokeWidth="0.9"
            />
            <line x1="10" y1="16" x2="34" y2="16" stroke="#B9B2A4" strokeDasharray="5 3" />
            <text x="42" y="20" fontSize="12" fill="#646E7A">
              45° 对角线（X = Y）
            </text>
            <line x1="10" y1="37" x2="34" y2="37" stroke="#C47335" strokeWidth="1.8" />
            <text x="42" y="41" fontSize="12" fill="#646E7A">
              CE-FDH 上限线（NCA）
            </text>
          </g>
        </svg>

        {hovered && (
          <div
            className="pointer-events-none absolute z-10 w-[218px] rounded-xl border border-[#E4DFD3] bg-[#FDFBF7] px-3.5 py-3 text-[13px] shadow-[0_12px_30px_rgba(30,36,43,0.12)]"
            style={{
              left: `${(px(hovered.x) / W) * 100}%`,
              top: `${(py(hovered.y) / H) * 100}%`,
              transform:
                px(hovered.x) > W * 0.62
                  ? 'translate(calc(-100% - 16px), -50%)'
                  : 'translate(16px, -50%)',
            }}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-[#1E242B]">
                {countryNames[hovered.id]?.nameZh ?? hovered.label}
              </span>
              <span className="text-xs tracking-wider text-[#646E7A] tabular-nums">
                {countryNames[hovered.id]?.iso3 ?? hovered.id}
              </span>
            </div>
            <div className="mt-2 space-y-1 text-[13px] text-[#646E7A] tabular-nums">
              <div className="flex items-center justify-between gap-3">
                <span>μ({conditionLabel})</span>
                <span className="font-semibold text-pine">{hovered.x.toFixed(3)}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>μ({outcomeCode})</span>
                <span className="font-semibold text-navy">{hovered.y.toFixed(3)}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
