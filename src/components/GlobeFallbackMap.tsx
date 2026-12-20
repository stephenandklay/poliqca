/**
 * WebGL 不可用 / 上下文丢失 / 首帧空画布时的无缝 2D 兼容地球：
 * 复用 exporters.ts 同一份离线 Equal Earth 海岸线数据（world-coastline TopoJSON），
 * 保留 Warm Ivory 纸感配色、国家圆点着色、点击国家打开右侧详情卡，
 * 以及步骤 ④ 的 H1 / H2 高亮节点与原生曲线弧线；支持悬停提示、拖拽平移、滚轮缩放。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  geoEqualEarth,
  geoGraticule10,
  geoPath,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';
import type { CountryRecord, VariableDef } from '../utils/dataset';
import { buildMetricScale, metricColor, SEMANTIC } from '../utils/color';
import { formatMetricValue } from '../utils/format';
import { getLandGeometry, loadWorldTopology } from '../utils/world';
import type { CalibrationOverlay, PathHighlightCase } from './PolicyGlobe3D';

interface GlobeFallbackMapProps {
  countries: CountryRecord[];
  includedIds: Set<string>;
  selectedCountryId: string | null;
  activeMetricId: string;
  metricDef: VariableDef;
  width: number;
  height: number;
  offsetX?: number;
  flattened?: boolean;
  viewStep?: number | string;
  highlightPathCases?: PathHighlightCase[] | null;
  calibrationOverlay?: CalibrationOverlay | null;
  onSelectCountry: (countryId: string) => void;
}

interface MapGeometry {
  projection: GeoProjection;
  landPath: string;
  graticulePath: string;
}

interface MapView {
  zoom: number;
  tx: number;
  ty: number;
}

type LabelAnchor = 'start' | 'middle' | 'end';

interface MapDot {
  country: CountryRecord;
  x: number;
  y: number;
  radius: number;
  fill: string;
  muted: boolean;
  highlighted: boolean;
  selected: boolean;
  membership: number | null;
  labelText: string;
  cjk: boolean;
}

interface LabelCandidate {
  dx: number;
  dy: number;
  anchor: LabelAnchor;
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const MAP_W = 960;
const MAP_H = 500;
const DEFAULT_VIEW: MapView = { zoom: 1, tx: 0, ty: 0 };

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function overlapArea(a: Box, b: Box): number {
  const ox = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const oy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

function buildLabelCandidates(radius: number): LabelCandidate[] {
  const base = radius + 4;
  return [
    { dx: base, dy: 4, anchor: 'start' },
    { dx: -base, dy: 4, anchor: 'end' },
    { dx: 0, dy: -(radius + 6), anchor: 'middle' },
    { dx: 0, dy: radius + 14, anchor: 'middle' },
    { dx: base, dy: -8, anchor: 'start' },
    { dx: -base, dy: -8, anchor: 'end' },
    { dx: base, dy: 15, anchor: 'start' },
    { dx: -base, dy: 15, anchor: 'end' },
    { dx: base * 1.8, dy: 4, anchor: 'start' },
    { dx: -base * 1.8, dy: 4, anchor: 'end' },
    { dx: base * 1.4, dy: -19, anchor: 'start' },
    { dx: -base * 1.4, dy: -19, anchor: 'end' },
    { dx: base * 1.4, dy: 24, anchor: 'start' },
    { dx: -base * 1.4, dy: 24, anchor: 'end' },
  ];
}

function placeMapLabels(
  dots: MapDot[],
): Array<{ id: string; text: string; x: number; y: number; anchor: LabelAnchor; cjk: boolean }> {
  const entries = dots
    .filter((dot) => dot.labelText)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((dot) => {
      const textWidth = dot.labelText.length * (dot.cjk ? 12.5 : 7.2) + 8;
      return {
        dot,
        textWidth,
        candidates: buildLabelCandidates(dot.radius),
        chosen: 0,
        box: { x1: 0, y1: 0, x2: 0, y2: 0 },
      };
    });

  const candidateBox = (
    dot: MapDot,
    textWidth: number,
    candidate: LabelCandidate,
  ): Box => {
    const tx = dot.x + candidate.dx;
    const ty = dot.y + candidate.dy;
    const x1 =
      candidate.anchor === 'start'
        ? tx
        : candidate.anchor === 'end'
          ? tx - textWidth
          : tx - textWidth / 2;
    return { x1: x1 - 2, y1: ty - 12, x2: x1 + textWidth + 2, y2: ty + 4 };
  };

  const bounds: Box = { x1: 8, y1: 8, x2: MAP_W - 8, y2: MAP_H - 8 };

  const scoreCandidate = (
    entry: (typeof entries)[number],
    candidateIndex: number,
    selfIndex: number,
  ): number => {
    const candidate = entry.candidates[candidateIndex];
    const box = candidateBox(entry.dot, entry.textWidth, candidate);
    let score = candidateIndex * 0.05;
    if (box.x1 < bounds.x1 || box.x2 > bounds.x2 || box.y1 < bounds.y1 || box.y2 > bounds.y2) {
      score += 1e5;
    }
    for (let i = 0; i < entries.length; i += 1) {
      if (i === selfIndex) continue;
      const other = entries[i];
      if (other.chosen < 0 || !other.box) continue;
      const area = overlapArea(box, other.box);
      if (area > 0) score += area * 12 + 40;
    }

    // 避让国家圆点，避免 PRT / ESP 等近邻标签压住节点
    for (const dot of dots) {
      const nearestX = Math.max(box.x1, Math.min(dot.x, box.x2));
      const nearestY = Math.max(box.y1, Math.min(dot.y, box.y2));
      const dx = dot.x - nearestX;
      const dy = dot.y - nearestY;
      const radius = dot.radius + 1.5;
      if (dx * dx + dy * dy < radius * radius) score += 700;
    }
    return score;
  };

  // 初始贪心布局
  entries.forEach((entry, index) => {
    entry.chosen = -1;
    entry.box = { x1: 0, y1: 0, x2: 0, y2: 0 };
    let bestIndex = 0;
    let bestScore = Number.POSITIVE_INFINITY;
    for (let ci = 0; ci < entry.candidates.length; ci += 1) {
      const score = scoreCandidate(entry, ci, index);
      if (score < bestScore) {
        bestScore = score;
        bestIndex = ci;
      }
      if (score < 1) break;
    }
    entry.chosen = bestIndex;
    entry.box = candidateBox(entry.dot, entry.textWidth, entry.candidates[bestIndex]);
  });

  // 迭代防碰撞：多轮重排，逐步消除残余重叠
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    entries.forEach((entry, index) => {
      let bestIndex = entry.chosen;
      let bestScore = scoreCandidate(entry, entry.chosen, index);
      for (let ci = 0; ci < entry.candidates.length; ci += 1) {
        if (ci === entry.chosen) continue;
        const score = scoreCandidate(entry, ci, index);
        if (score < bestScore - 0.01) {
          bestScore = score;
          bestIndex = ci;
          changed = true;
        }
      }
      if (bestIndex !== entry.chosen) {
        entry.chosen = bestIndex;
        entry.box = candidateBox(entry.dot, entry.textWidth, entry.candidates[bestIndex]);
      }
    });
    if (!changed) break;
  }

  return entries.map((entry) => {
    const candidate = entry.candidates[entry.chosen] ?? entry.candidates[0];
    return {
      id: entry.dot.country.id,
      text: entry.dot.labelText,
      x: entry.dot.x + candidate.dx,
      y: entry.dot.y + candidate.dy,
      anchor: candidate.anchor,
      cjk: entry.dot.cjk,
    };
  });
}

export default function GlobeFallbackMap({
  countries,
  includedIds,
  selectedCountryId,
  activeMetricId,
  metricDef,
  width,
  height,
  offsetX = 0,
  flattened = false,
  viewStep = 1,
  highlightPathCases = null,
  calibrationOverlay = null,
  onSelectCountry,
}: GlobeFallbackMapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    tx: number;
    ty: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const [mapData, setMapData] = useState<MapGeometry | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<MapView>(DEFAULT_VIEW);
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState<{ id: string; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadWorldTopology()
      .then((topology) => {
        if (cancelled) return;
        const land = getLandGeometry(topology) as unknown as GeoPermissibleObjects;
        const projection = geoEqualEarth().fitExtent(
          [
            [20, 18],
            [MAP_W - 20, MAP_H - 18],
          ],
          land,
        );
        const pathGen = geoPath(projection);
        setMapData({
          projection,
          landPath: pathGen(land) ?? '',
          graticulePath: pathGen(geoGraticule10()) ?? '',
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : '海岸线数据加载失败');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setView(DEFAULT_VIEW);
  }, [viewStep]);

  // 滚轮缩放：非 passive 原生监听，避免页面级滚动与 React 被动监听警告
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !mapData) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const ctm = svg.getScreenCTM();
      if (!ctm) return;
      const point = svg.createSVGPoint();
      point.x = event.clientX;
      point.y = event.clientY;
      const local = point.matrixTransform(ctm.inverse());
      setView((prev) => {
        const factor = Math.exp(-event.deltaY * 0.0014);
        const nextZoom = clamp(prev.zoom * factor, 1, 4);
        if (Math.abs(nextZoom - 1) < 0.002) return DEFAULT_VIEW;
        const mapX = (local.x - prev.tx) / prev.zoom;
        const mapY = (local.y - prev.ty) / prev.zoom;
        return {
          zoom: nextZoom,
          tx: local.x - mapX * nextZoom,
          ty: local.y - mapY * nextZoom,
        };
      });
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [mapData]);

  const scale = useMemo(
    () => buildMetricScale(countries, activeMetricId),
    [countries, activeMetricId],
  );

  const countryById = useMemo(() => {
    const map = new Map<string, CountryRecord>();
    for (const country of countries) map.set(country.id, country);
    return map;
  }, [countries]);

  const pathMode = Boolean(highlightPathCases && highlightPathCases.length > 0);

  const highlightMap = useMemo(() => {
    const map = new Map<string, PathHighlightCase>();
    if (highlightPathCases) {
      for (const item of highlightPathCases) map.set(item.countryId, item);
    }
    return map;
  }, [highlightPathCases]);

  const dots = useMemo<MapDot[]>(() => {
    if (!mapData) return [];
    const list: MapDot[] = [];
    for (const country of countries) {
      if (!country.coords) continue;
      const xy = mapData.projection(country.coords);
      if (!xy) continue;
      const [x, y] = xy;
      const value = country.metrics[activeMetricId] ?? null;
      const norm = scale.normalize(value);
      const included = includedIds.has(country.id);
      const selected = selectedCountryId === country.id;
      const hoverResponsive = hovered?.id === country.id;
      const highlight = highlightMap.get(country.id);
      let radius = 3;
      let fill: string = metricColor(0.5);
      let muted = false;
      let highlighted = false;
      let membership: number | null = null;

      if (pathMode) {
        if (highlight) {
          highlighted = true;
          membership = clamp(highlight.membership, 0, 1);
          radius = 4.4 + membership * 4.6;
          fill =
            highlight.color ??
            (membership >= 0.5 ? SEMANTIC.emerald : SEMANTIC.glacier);
        } else {
          radius = 1.8;
          fill = '#CFC8BA';
          muted = true;
        }
      } else if (calibrationOverlay) {
        const m = calibrationOverlay.memberships[country.id];
        membership = m ?? null;
        if (m == null) {
          radius = 1.8;
          fill = '#CFC8BA';
          muted = true;
        } else {
          const clamped = clamp(m, 0, 1);
          radius = 3.2 + clamped * 5.2;
          fill =
            selected || hoverResponsive
              ? SEMANTIC.glacier
              : metricColor(0.18 + clamped * 0.82);
        }
      } else if (!included) {
        radius = 2;
        fill = '#CFC8BA';
        muted = true;
      } else if (value == null) {
        radius = 4.4;
        fill = SEMANTIC.amber;
      } else {
        radius = 3.2 + (norm ?? 0) * 4.4;
        fill =
          selected || hoverResponsive
            ? SEMANTIC.glacier
            : metricColor((norm ?? 0.5) * 0.82 + 0.18);
      }

      if (selected) radius += 1.2;
      if (hoverResponsive) radius += 0.9;

      const labelText = pathMode
        ? highlighted
          ? country.iso3
          : ''
        : selected
          ? country.nameZh
          : '';
      list.push({
        country,
        x,
        y,
        radius,
        fill,
        muted,
        highlighted,
        selected,
        membership,
        labelText,
        cjk: /[\u3400-\u9fff]/.test(labelText),
      });
    }
    // 普通点在下、路径高亮节点在上、选中点最上层
    list.sort((a, b) => {
      const layerA = a.selected ? 2 : a.highlighted ? 1 : 0;
      const layerB = b.selected ? 2 : b.highlighted ? 1 : 0;
      return layerA - layerB;
    });
    return list;
  }, [
    mapData,
    countries,
    activeMetricId,
    scale,
    includedIds,
    selectedCountryId,
    hovered?.id,
    pathMode,
    highlightMap,
    calibrationOverlay,
  ]);

  const labels = useMemo(() => placeMapLabels(dots), [dots]);

  // 步骤 ④ H1 / H2 路径弧线：由隶属度最高节点连向同组态其他国家
  const arcs = useMemo(() => {
    if (!mapData || !pathMode || !highlightPathCases || highlightPathCases.length < 2) {
      return [];
    }
    const located = highlightPathCases
      .map((item) => ({ item, country: countryById.get(item.countryId) }))
      .filter(
        (entry): entry is { item: PathHighlightCase; country: CountryRecord } =>
          Boolean(entry.country?.coords),
      )
      .map((entry) => ({
        ...entry,
        xy: mapData.projection(entry.country.coords as [number, number]),
      }))
      .filter(
        (
          entry,
        ): entry is {
          item: PathHighlightCase;
          country: CountryRecord;
          xy: [number, number];
        } => Boolean(entry.xy),
      );
    if (located.length < 2) return [];
    const hub = [...located].sort((a, b) => b.item.membership - a.item.membership)[0];
    const [hx, hy] = hub.xy;
    return located
      .filter((entry) => entry !== hub)
      .map((entry) => {
        const [x, y] = entry.xy;
        const dx = x - hx;
        const dy = y - hy;
        const dist = Math.hypot(dx, dy) || 1;
        const bend = Math.min(74, Math.max(16, dist * 0.22));
        const nx = -dy / dist;
        const ny = dx / dist;
        // 控制点尽量朝上拱起（较小 y），避免弧线压住节点
        const direction = ny > 0 ? -1 : 1;
        const cx = (hx + x) / 2 + nx * bend * direction;
        const cy = (hy + y) / 2 + ny * bend * direction;
        const color =
          entry.item.color ??
          (entry.item.membership >= 0.5 ? SEMANTIC.emerald : SEMANTIC.glacier);
        return {
          id: `${hub.item.countryId}-${entry.item.countryId}`,
          d: `M ${hx.toFixed(2)} ${hy.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`,
          color,
        };
      });
  }, [mapData, pathMode, highlightPathCases, countryById]);

  const centerFrac = 0.5 + (width > 0 ? offsetX / width : 0);
  const isSplit = Number(viewStep) === 4;
  const areaFrac = isSplit ? clamp(centerFrac * 2, 0.5, 1) : 1;
  const areaLeft = isSplit ? Math.max(0, centerFrac - areaFrac / 2) * width : 0;
  const areaWidth = Math.max(0, areaFrac * width);

  const handleDotSelect = (countryId: string) => {
    if (suppressClickRef.current) return;
    setHovered(null);
    onSelectCountry(countryId);
  };

  const handleDotEnter = (country: CountryRecord, event: React.MouseEvent): void => {
    setHovered({ id: country.id, x: event.clientX, y: event.clientY });
  };

  const handleDotMove = (country: CountryRecord, event: React.MouseEvent): void => {
    setHovered((prev) =>
      prev?.id === country.id ? { id: country.id, x: event.clientX, y: event.clientY } : prev,
    );
  };

  const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    if (target?.closest('[data-map-country]')) return;
    const svg = svgRef.current;
    if (!svg) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      tx: view.tx,
      ty: view.ty,
      moved: false,
    };
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      // 忽略不支持指针捕获的环境
    }
  };

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    setDragging(true);
    suppressClickRef.current = true;
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    const unit = ctm && ctm.a ? 1 / ctm.a : 1;
    setView((prev) => ({ ...prev, tx: drag.tx + dx * unit, ty: drag.ty + dy * unit }));
  };

  const finishPointer = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // 忽略
    }
    if (drag.moved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
  };

  const hoveredCountry = hovered ? countryById.get(hovered.id) ?? null : null;
  const hoveredDot = hovered ? dots.find((dot) => dot.country.id === hovered.id) ?? null : null;
  const viewMoved =
    Math.abs(view.zoom - 1) > 0.01 || Math.abs(view.tx) > 0.5 || Math.abs(view.ty) > 0.5;

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      data-globe-fallback="true"
      data-globe-fallback-dataset-count={countries.length}
      data-globe-fallback-size={`${Math.round(width)}x${Math.round(height)}`}
      data-globe-fallback-flattened={flattened ? 'true' : 'false'}
      style={{
        background:
          'radial-gradient(circle at 50% 45%, #FAF8F3 0%, #F4F1E9 60%, #EFECE4 100%)',
      }}
    >
      <div
        className="absolute bottom-[78px] top-[78px]"
        style={{ left: `${areaLeft}px`, width: `${areaWidth}px` }}
      >
        {loadError ? (
          <div className="flex h-full w-full items-center justify-center p-6">
            <div className="glass-panel rounded-xl border-clay/30 px-4 py-3 text-xs leading-relaxed text-clay">
              2D 兼容地图加载失败：{loadError}
            </div>
          </div>
        ) : !mapData ? (
          <div className="flex h-full w-full items-center justify-center p-6">
            <div className="glass-panel flex items-center gap-2 rounded-xl px-4 py-3 text-xs text-muted">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-pine/25 border-t-pine" />
              正在加载离线海岸线与 2D 兼容地图…
            </div>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${MAP_W} ${MAP_H}`}
            preserveAspectRatio="xMidYMid meet"
            className="relative h-full w-full select-none"
            role="img"
            aria-label="2D Equal Earth 兼容世界地图：Warm Ivory 纸感、国家圆点着色、路径高亮节点与弧线"
            style={{
              touchAction: 'none',
              cursor: dragging ? 'grabbing' : 'grab',
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointer}
            onPointerCancel={finishPointer}
            onDoubleClick={() => setView(DEFAULT_VIEW)}
          >
            <g transform={`translate(${view.tx.toFixed(2)} ${view.ty.toFixed(2)}) scale(${view.zoom.toFixed(3)})`}>
              <path
                d={mapData.graticulePath}
                fill="none"
                stroke="#E4DFD3"
                strokeWidth={0.5}
                pointerEvents="none"
              />
              <path
                d={mapData.landPath}
                fill="#F6F3EC"
                stroke="#A8A091"
                strokeWidth={0.6}
                strokeLinejoin="round"
                pointerEvents="none"
              />

              {arcs.map((arc) => (
                <g key={arc.id} pointerEvents="none" data-globe-fallback-arc={arc.id}>
                  <path
                    d={arc.d}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={4}
                    strokeLinecap="round"
                    opacity={0.12}
                  />
                  <path
                    d={arc.d}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    opacity={0.72}
                    pathLength={100}
                    className="globe-fallback-arc"
                  />
                </g>
              ))}

              {dots.map((dot) => {
                const { country, x, y, radius, fill, muted, highlighted, selected } = dot;
                return (
                  <g
                    key={country.id}
                    data-map-country={country.id}
                    data-map-highlighted={highlighted ? 'true' : 'false'}
                    onClick={() => handleDotSelect(country.id)}
                    onMouseEnter={(event) => handleDotEnter(country, event)}
                    onMouseMove={(event) => handleDotMove(country, event)}
                    onMouseLeave={() => setHovered(null)}
                    style={{ cursor: 'pointer' }}
                  >
                    {selected && (
                      <>
                        <circle
                          cx={x}
                          cy={y}
                          r={radius + 6.5}
                          fill="none"
                          stroke={SEMANTIC.glacier}
                          strokeWidth={1.1}
                          className="animate-soft-pulse"
                          pointerEvents="none"
                        />
                        <circle
                          cx={x}
                          cy={y}
                          r={radius + 3}
                          fill="none"
                          stroke="rgba(43,91,132,0.35)"
                          strokeWidth={0.9}
                          pointerEvents="none"
                        />
                      </>
                    )}
                    {highlighted && (
                      <circle
                        cx={x}
                        cy={y}
                        r={radius + 4.2}
                        fill={fill}
                        opacity={0.16}
                        pointerEvents="none"
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r={radius}
                      fill={fill}
                      stroke={muted ? 'rgba(253,251,247,0.75)' : '#FFFFFF'}
                      strokeWidth={highlighted ? 1.3 : 0.95}
                      opacity={muted ? 0.62 : 1}
                    />
                    <circle cx={x} cy={y} r={Math.max(radius + 5, 9)} fill="transparent" />
                  </g>
                );
              })}

              {labels.map((label) => (
                <text
                  key={`label-${label.id}`}
                  data-map-label={label.id}
                  x={label.x}
                  y={label.y}
                  textAnchor={label.anchor}
                  fontSize={label.cjk ? 11.5 : 10.5}
                  fontWeight={600}
                  fill={SEMANTIC.ink}
                  stroke="#FAF8F3"
                  strokeWidth={3.2}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  pointerEvents="none"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {label.text}
                </text>
              ))}
            </g>
          </svg>
        )}
      </div>

      {viewMoved && (
        <button
          type="button"
          onClick={() => setView(DEFAULT_VIEW)}
          title="重置 2D 兼容地图缩放与平移"
          className="glass-panel absolute z-20 rounded-full px-3 py-1.5 text-[11px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
          style={{
            left: `${Math.max(12, areaLeft + Math.min(areaWidth, width) - 112)}px`,
            bottom: '86px',
          }}
        >
          重置视图
        </button>
      )}

      {hovered && hoveredCountry && typeof window !== 'undefined' && (
        <div
          className="globe-tip pointer-events-none fixed z-50"
          style={{
            left: Math.min(hovered.x + 14, Math.max(8, window.innerWidth - 260)),
            top: Math.min(hovered.y + 14, Math.max(8, window.innerHeight - 144)),
          }}
        >
          <div className="globe-tip-head">
            <span className="globe-tip-name">{hoveredCountry.nameZh}</span>
            <span className="globe-tip-code">{hoveredCountry.iso3}</span>
          </div>
          <div className="globe-tip-metric">
            <span
              className="globe-tip-dot"
              style={{ background: hoveredDot?.fill ?? '#C4BDB0' }}
            />
            <span>
              {metricDef.code} · {metricDef.nameZh}
            </span>
          </div>
          <div className="globe-tip-foot">
            {hoveredCountry.metrics[activeMetricId] == null ? (
              <span className="globe-tip-missing">未收录</span>
            ) : (
              <span className="globe-tip-value">
                {formatMetricValue(
                  hoveredCountry.metrics[activeMetricId],
                  metricDef.decimals,
                )}
              </span>
            )}
            <span className="globe-tip-year">
              {hoveredCountry.metricYears[activeMetricId] != null
                ? `${hoveredCountry.metricYears[activeMetricId]} 年`
                : '基准数据'}
            </span>
            {!includedIds.has(hoveredCountry.id) && (
              <span className="globe-tip-note">· 未纳入样本</span>
            )}
          </div>
          {hoveredDot?.membership != null && (
            <div className="globe-tip-membership">
              <span>组态隶属度</span>
              <span className="tabular-nums">{hoveredDot.membership.toFixed(3)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
