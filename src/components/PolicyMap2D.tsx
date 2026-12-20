import { useEffect, useMemo, useState } from 'react';
import {
  geoEqualEarth,
  geoGraticule10,
  geoPath,
  type GeoPermissibleObjects,
  type GeoProjection,
} from 'd3-geo';
import { Moon, Sun } from 'lucide-react';
import type { CountryRecord, Dataset, VariableDef } from '../utils/dataset';
import { buildMetricScale, metricColor, SEMANTIC } from '../utils/color';
import { formatMetricValue } from '../utils/format';
import { getLandGeometry, loadWorldTopology } from '../utils/world';

interface PolicyMap2DProps {
  dataset: Dataset;
  includedIds: Set<string>;
  selectedCountryId: string | null;
  activeMetricId: string;
  metricDef: VariableDef;
  onSelectCountry: (countryId: string) => void;
}

interface HoverState {
  country: CountryRecord;
  x: number;
  y: number;
}

interface MapGeometry {
  projection: GeoProjection;
  landPath: string;
  graticulePath: string;
}

export default function PolicyMap2D({
  dataset,
  includedIds,
  selectedCountryId,
  activeMetricId,
  metricDef,
  onSelectCountry,
}: PolicyMap2DProps) {
  const [mapData, setMapData] = useState<MapGeometry | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [hovered, setHovered] = useState<HoverState | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadWorldTopology()
      .then((topology) => {
        if (cancelled) return;
        const land = getLandGeometry(topology) as unknown as GeoPermissibleObjects;
        const projection = geoEqualEarth().fitExtent(
          [
            [18, 18],
            [942, 482],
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
        if (!cancelled) setLoadError(err instanceof Error ? err.message : '海岸线数据加载失败');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const scale = useMemo(
    () => buildMetricScale(dataset.countries, activeMetricId),
    [dataset.countries, activeMetricId],
  );

  const isLight = theme === 'light';
  const hoveredValue = hovered ? hovered.country.metrics[activeMetricId] : null;
  const hoveredYear = hovered ? hovered.country.metricYears[activeMetricId] : null;
  const hoveredId = hovered?.country.id ?? null;

  if (loadError) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6">
        <div className="glass-panel rounded-xl border-clay/30 px-4 py-3 text-xs text-clay">
          {loadError}
        </div>
      </div>
    );
  }

  if (!mapData) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6">
        <div className="glass-panel flex items-center gap-2 rounded-xl px-4 py-3 text-xs text-muted">
          <span className="h-3 w-3 animate-spin rounded-full border-2 border-pine/25 border-t-pine" />
          正在加载离线海岸线 TopoJSON…
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full overflow-hidden"
      style={{ backgroundColor: isLight ? '#FAF8F3' : '#1E242B' }}
    >
      {isLight && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, #FAF8F3 0%, #F4F1E9 60%, #EFECE4 100%)',
          }}
        />
      )}
      <svg
        viewBox="0 0 960 500"
        preserveAspectRatio="xMidYMid meet"
        className="relative h-full w-full"
        role="img"
        aria-label="Equal Earth 等积世界地图：仅显示海岸线与国家点位，不显示争议边界"
      >
        <path
          d={mapData.graticulePath}
          fill="none"
          stroke={isLight ? '#E4DFD3' : 'rgba(234, 229, 218, 0.12)'}
          strokeWidth={0.5}
        />
        <path
          d={mapData.landPath}
          fill={isLight ? '#FFFFFF' : '#2A323B'}
          stroke={isLight ? '#C9C2B4' : '#8A929C'}
          strokeWidth={0.6}
          strokeLinejoin="round"
        />
        {dataset.countries.map((country) => {
          if (!country.coords) return null;
          const [lng, lat] = country.coords;
          const xy = mapData.projection([lng, lat]);
          if (!xy) return null;
          const [x, y] = xy;
          const value = country.metrics[activeMetricId] ?? null;
          const normalized = scale.normalize(value);
          const included = includedIds.has(country.id);
          const selected = selectedCountryId === country.id;
          const isHovered = hoveredId === country.id;
          const missing = value == null;
          const radius = included
            ? (missing ? 3.8 : 3.2 + (normalized ?? 0) * 4.4) + (isHovered ? 1.2 : 0)
            : 2;
          const fill =
            selected || isHovered
              ? SEMANTIC.glacier
              : included
                ? missing
                  ? SEMANTIC.amber
                  : metricColor(normalized ?? 0)
                : '#CFC8BA';

          return (
            <g key={country.id}>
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
                  />
                  <circle
                    cx={x}
                    cy={y}
                    r={radius + 3}
                    fill="none"
                    stroke="rgba(43,91,132,0.35)"
                    strokeWidth={0.9}
                  />
                </>
              )}
              <circle
                cx={x}
                cy={y}
                r={radius}
                fill={fill}
                stroke={
                  selected || isHovered
                    ? SEMANTIC.glacier
                    : isLight
                      ? 'rgba(27,107,86,0.42)'
                      : 'rgba(250,248,243,0.55)'
                }
                strokeWidth={0.85}
                className="cursor-pointer"
                onClick={() => onSelectCountry(country.id)}
                onMouseEnter={(e) => setHovered({ country, x: e.clientX, y: e.clientY })}
                onMouseLeave={() => setHovered(null)}
              />
              {selected && (
                <text
                  x={x + radius + 6}
                  y={y + 3.5}
                  fontSize={11}
                  fontWeight={600}
                  fill={isLight ? '#1E242B' : '#FAF8F3'}
                  className="pointer-events-none select-none"
                  style={{
                    paintOrder: 'stroke',
                    stroke: isLight ? '#FAF8F3' : '#1E242B',
                    strokeWidth: 3,
                  }}
                >
                  {country.nameZh}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <button
        type="button"
        onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        className="glass-panel absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium text-muted transition-colors hover:text-ink"
        title="切换 2D 地图米白 / 深色底图"
      >
        {isLight ? (
          <Moon size={12} className="text-navy" />
        ) : (
          <Sun size={12} className="text-clay" />
        )}
        {isLight ? '切换深色底图' : '切换米白论文底图'}
      </button>

      {hovered && (
        <div
          className="glass-panel pointer-events-none fixed z-50 w-[212px] rounded-xl px-3 py-2.5"
          style={{
            left: Math.min(hovered.x + 14, Math.max(8, window.innerWidth - 228)),
            top: Math.min(hovered.y + 14, Math.max(8, window.innerHeight - 122)),
          }}
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-ink">{hovered.country.nameZh}</span>
            <span className="text-[10px] tracking-wider text-muted tabular-nums">
              {hovered.country.iso3}
            </span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{
                background: includedIds.has(hovered.country.id)
                  ? hoveredValue == null
                    ? SEMANTIC.amber
                    : metricColor(scale.normalize(hoveredValue) ?? 0)
                  : '#CFC8BA',
              }}
            />
            {metricDef.code} · {metricDef.nameZh}
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            {hoveredValue == null ? (
              <span className="rounded-md border border-clay/40 bg-clay/10 px-1.5 py-0.5 text-[11px] font-medium text-clay">
                未收录
              </span>
            ) : (
              <span className="text-lg font-semibold text-ink tabular-nums">
                {formatMetricValue(hoveredValue, metricDef.decimals)}
              </span>
            )}
            <span className="text-[11px] text-muted tabular-nums">
              {hoveredYear != null ? `${hoveredYear} 年` : '基准数据'}
            </span>
          </div>
          {!includedIds.has(hovered.country.id) && (
            <div className="mt-1 text-[10px] text-muted">未纳入当前 QCA 样本</div>
          )}
        </div>
      )}
    </div>
  );
}
