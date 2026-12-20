import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import createGlobe, { type COBEOptions, type Globe, type Marker } from 'cobe';
import type { CountryRecord, VariableDef } from '../utils/dataset';
import { buildMetricScale, metricColor, SEMANTIC } from '../utils/color';
import { escapeHtml, formatMetricValue } from '../utils/format';
import type { FocusTarget } from '../utils/pathProjection';
import {
  hasValidRenderedPixels,
  probeWebGLSupport,
  type WebGLFallbackReason,
} from '../utils/webgl';
import GlobeFallbackMap from './GlobeFallbackMap';

/** Day 3：QCA 组态路径反投高亮案例 */
export interface PathHighlightCase {
  countryId: string;
  membership: number;
  color?: string;
}

/** Day 3：步骤 ③ 校准聚焦变量的隶属度实时着色 */
export interface CalibrationOverlay {
  variable: string;
  label?: string;
  memberships: Record<string, number>;
}

interface PolicyGlobe3DProps {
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
  focusTarget?: FocusTarget | null;
  onSelectCountry: (countryId: string) => void;
  onRenderingChange?: (rendering: boolean) => void;
  onFallbackChange?: (fallback: boolean) => void;
}

interface CobeArcItem {
  from: [number, number];
  to: [number, number];
  color: [number, number, number];
}

const FLY_TO_MS = 800;
const FLATTEN_MS = 700;
const OFFSET_MS = 700;
const ARC_GROW_MS = 700;

// 画布安全间距：3D 球体略缩小，2D 展平图缩放居中，避免与顶部导航 / 底部指标栏重叠
const SPHERE_SCALE = 0.92;
const FLAT_SCALE = 0.88;
const FLAT_SCALE_STEP4 = 0.68;

// 米白纸雕配色
const IVORY_BASE: [number, number, number] = [0.985, 0.976, 0.955];
const IVORY_GLOW: [number, number, number] = [0.94, 0.92, 0.87];
const PINE: [number, number, number] = [0.106, 0.42, 0.337];
const NAVY: [number, number, number] = [0.169, 0.357, 0.518];
const CLAY: [number, number, number] = [0.769, 0.451, 0.208];
const MUTED: [number, number, number] = [0.75, 0.725, 0.675];

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const easeInOutCubic = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  if ([r, g, b].some((v) => Number.isNaN(v))) return MUTED;
  return [r, g, b];
}

function markerDomId(country: CountryRecord): string {
  return `c-${country.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/** 经纬度 → 使该点正对镜头的 phi / theta（COBE 坐标约定） */
function flyToAngles(lng: number, lat: number): { phi: number; theta: number } {
  return {
    phi: -Math.PI / 2 - (lng * Math.PI) / 180,
    theta: (lat * Math.PI) / 180,
  };
}

function buildTooltipHtml(
  country: CountryRecord,
  metricDef: VariableDef,
  activeMetricId: string,
  value: number | null,
  colorHex: string,
  included: boolean,
  membership: number | null,
): string {
  const year = country.metricYears[activeMetricId];
  const yearText = year != null ? `${year} 年` : '基准数据';
  const valueHtml =
    value == null
      ? '<span class="globe-tip-missing">未收录</span>'
      : `<span class="globe-tip-value">${formatMetricValue(value, metricDef.decimals)}</span>`;
  const membershipHtml =
    membership != null
      ? `<div class="globe-tip-membership"><span>组态隶属度</span><span class="tabular-nums">${membership.toFixed(3)}</span></div>`
      : '';
  return `<div class="globe-tip">
    <div class="globe-tip-head">
      <span class="globe-tip-name">${escapeHtml(country.nameZh)}</span>
      <span class="globe-tip-code">${escapeHtml(country.iso3)}</span>
    </div>
    <div class="globe-tip-metric">
      <span class="globe-tip-dot" style="background:${colorHex}"></span>
      <span>${escapeHtml(metricDef.code)} · ${escapeHtml(metricDef.nameZh)}</span>
    </div>
    <div class="globe-tip-foot">
      ${valueHtml}
      <span class="globe-tip-year">${escapeHtml(yearText)}</span>
      ${included ? '' : '<span class="globe-tip-note">· 未纳入样本</span>'}
    </div>
    ${membershipHtml}
  </div>`;
}

export default function PolicyGlobe3D({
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
  focusTarget = null,
  onSelectCountry,
  onRenderingChange,
  onFallbackChange,
}: PolicyGlobe3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const globeRef = useRef<Globe | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const labelElsRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const anchorElsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const coordsRef = useRef<Map<string, [number, number]>>(new Map());

  const onRenderingChangeRef = useRef(onRenderingChange);
  onRenderingChangeRef.current = onRenderingChange;
  const onFallbackChangeRef = useRef(onFallbackChange);
  onFallbackChangeRef.current = onFallbackChange;

  const [rendering, setRendering] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [globeEngine, setGlobeEngine] = useState<{
    mode: 'webgl' | 'fallback';
    reason: WebGLFallbackReason | null;
  }>(() => {
    const probe = probeWebGLSupport();
    if (probe.supported) return { mode: 'webgl', reason: null };
    return { mode: 'fallback', reason: probe.reason ?? 'no-context' };
  });
  const fallbackRef = useRef(globeEngine.mode === 'fallback');
  const healthTimerRef = useRef<number | null>(null);
  const healthAttemptsRef = useRef(0);

  // 将 WebGL 降级状态同步给外层（用于右上角视图切换高亮与「2D 兼容视图」提示）
  useEffect(() => {
    onFallbackChangeRef.current?.(globeEngine.mode === 'fallback');
  }, [globeEngine.mode]);
  useEffect(
    () => () => {
      onFallbackChangeRef.current?.(false);
    },
    [],
  );

  const initialAngles = useMemo(() => flyToAngles(35, 26), []);
  const phiRef = useRef(initialAngles.phi);
  const thetaRef = useRef(initialAngles.theta);
  const zoomRef = useRef(1);
  const baseScaleRef = useRef(flattened ? FLAT_SCALE : SPHERE_SCALE);
  const flattenRef = useRef(flattened ? 1 : 0);
  const offsetXRef = useRef(flattened ? 0 : offsetX);

  const rafIdsRef = useRef<Set<number>>(new Set());
  const pendingAnimsRef = useRef(0);
  const renderingFlagRef = useRef(false);
  const frameCountRef = useRef(0);
  const mountedRef = useRef(false);

  const markersRef = useRef<Marker[]>([]);
  const arcsRef = useRef<CobeArcItem[]>([]);
  const arcProgressRef = useRef(1);
  const pathMode = Boolean(highlightPathCases && highlightPathCases.length > 0);

  const countryById = useMemo(() => {
    const map = new Map<string, CountryRecord>();
    for (const c of countries) map.set(c.id, c);
    return map;
  }, [countries]);

  coordsRef.current = useMemo(() => {
    const map = new Map<string, [number, number]>();
    for (const c of countries) if (c.coords) map.set(c.id, c.coords);
    return map;
  }, [countries]);

  const scale = useMemo(
    () => buildMetricScale(countries, activeMetricId),
    [countries, activeMetricId],
  );

  const highlightMap = useMemo(() => {
    const map = new Map<string, PathHighlightCase>();
    if (highlightPathCases) {
      for (const item of highlightPathCases) map.set(item.countryId, item);
    }
    return map;
  }, [highlightPathCases]);

  const highlightKey = useMemo(
    () =>
      highlightPathCases
        ?.map((item) => `${item.countryId}:${item.membership}:${item.color ?? ''}`)
        .join('|') ?? '',
    [highlightPathCases],
  );

  // 当前指标对应的展示色（十六进制），供 tooltip / label / markers 共用
  const fillColorOf = useCallback(
    (country: CountryRecord): string => {
      if (pathMode) {
        const hl = highlightMap.get(country.id);
        if (!hl) return '#C4BDB0';
        return hl.color ?? (hl.membership >= 0.5 ? SEMANTIC.emerald : SEMANTIC.glacier);
      }
      if (calibrationOverlay) {
        const membership = calibrationOverlay.memberships[country.id];
        if (membership == null) return '#C4BDB0';
        return metricColor(0.18 + clamp(membership, 0, 1) * 0.82);
      }
      if (!includedIds.has(country.id)) return '#C4BDB0';
      const value = country.metrics[activeMetricId] ?? null;
      if (value == null) return SEMANTIC.amber;
      return metricColor(scale.normalize(value) ?? 0.5);
    },
    [pathMode, highlightMap, calibrationOverlay, includedIds, activeMetricId, scale],
  );

  // ---------------- 国家点位（大小 / 颜色映射当前指标） ----------------
  const markers = useMemo<Marker[]>(() => {
    const list: Marker[] = [];
    for (const country of countries) {
      if (!country.coords) continue;
      const [lng, lat] = country.coords;
      const value = country.metrics[activeMetricId] ?? null;
      const norm = scale.normalize(value);
      const included = includedIds.has(country.id);
      const selected = selectedCountryId === country.id;
      const hovered = hoveredId === country.id;
      const highlight = highlightMap.get(country.id);
      let size = 0.026;
      let color: [number, number, number] = PINE;

      if (pathMode) {
        if (highlight) {
          const membership = clamp(highlight.membership, 0, 1);
          size = 0.045 + membership * 0.05;
          color = hexToRgb01(
            highlight.color ?? (membership >= 0.5 ? SEMANTIC.emerald : SEMANTIC.glacier),
          );
        } else {
          size = 0.014;
          color = MUTED;
        }
      } else if (calibrationOverlay) {
        const membership = calibrationOverlay.memberships[country.id];
        if (membership == null) {
          size = 0.014;
          color = MUTED;
        } else {
          const m = clamp(membership, 0, 1);
          size = 0.024 + m * 0.056 + (selected ? 0.016 : 0) + (hovered ? 0.01 : 0);
          color =
            selected || hovered ? NAVY : hexToRgb01(metricColor(0.18 + m * 0.82));
        }
      } else if (!included) {
        size = 0.015;
        color = MUTED;
      } else if (value == null) {
        size = 0.038;
        color = CLAY;
      } else {
        size = 0.026 + (norm ?? 0) * 0.044 + (selected ? 0.02 : 0) + (hovered ? 0.012 : 0);
        color = selected || hovered ? NAVY : hexToRgb01(metricColor(0.32 + (norm ?? 0) * 0.68));
      }

      list.push({ location: [lat, lng], size, color, id: markerDomId(country) });
    }
    return list;
  }, [
    countries,
    includedIds,
    selectedCountryId,
    hoveredId,
    activeMetricId,
    scale,
    pathMode,
    highlightMap,
    calibrationOverlay,
  ]);

  // ---------------- Day 3 组态路径弧线 ----------------
  const arcs = useMemo<CobeArcItem[]>(() => {
    if (!pathMode || !highlightPathCases || highlightPathCases.length < 2) return [];
    const located = highlightPathCases
      .map((item) => ({ item, country: countryById.get(item.countryId) }))
      .filter(
        (entry): entry is { item: PathHighlightCase; country: CountryRecord } =>
          Boolean(entry.country && entry.country.coords),
      );
    if (located.length < 2) return [];
    const hub = [...located].sort((a, b) => b.item.membership - a.item.membership)[0];
    const hubCoords = hub.country.coords as [number, number];
    return located
      .filter((entry) => entry !== hub)
      .map((entry) => {
        const coords = entry.country.coords as [number, number];
        const rgb = entry.item.color ? hexToRgb01(entry.item.color) : NAVY;
        return {
          from: [hubCoords[1], hubCoords[0]] as [number, number],
          to: [coords[1], coords[0]] as [number, number],
          color: rgb,
        };
      });
  }, [pathMode, highlightPathCases, countryById]);

  markersRef.current = markers;
  arcsRef.current = arcs;

  // ---------------- 渲染与按需动画 ----------------
  const setRenderingFlag = useCallback((value: boolean) => {
    if (renderingFlagRef.current === value) return;
    renderingFlagRef.current = value;
    setRendering(value);
    onRenderingChangeRef.current?.(value);
    hostRef.current?.setAttribute('data-globe-rendering', String(value));
  }, []);

  /** 任一 WebGL 异常：销毁 COBE 并切换到 2D Equal Earth 兼容地图 */
  const switchToFallback = useCallback(
    (reason: WebGLFallbackReason) => {
      if (fallbackRef.current) return;
      fallbackRef.current = true;
      if (healthTimerRef.current != null) {
        window.clearTimeout(healthTimerRef.current);
        healthTimerRef.current = null;
      }
      for (const id of rafIdsRef.current) cancelAnimationFrame(id);
      rafIdsRef.current.clear();
      pendingAnimsRef.current = 0;
      renderingFlagRef.current = false;
      setRendering(false);
      onRenderingChangeRef.current?.(false);
      setHoveredId(null);
      setGlobeEngine({ mode: 'fallback', reason });
      const globe = globeRef.current;
      globeRef.current = null;
      if (globe) {
        try {
          globe.destroy();
        } catch {
          // 忽略销毁异常
        }
      }
    },
    [],
  );

  /** 将 COBE 内部 marker 锚点位置同步到可点击标签（不依赖 CSS Anchor Positioning 兼容性） */
  const syncLabels = useCallback(() => {
    const labelEls = labelElsRef.current;
    if (labelEls.size === 0) return;
    const flatten = clamp(flattenRef.current, 0, 1);
    const phi = phiRef.current;
    const theta = thetaRef.current;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    // 同步 COBE 内部的 marker 锚点（数据集切换时会新增 / 移除）
    const wrapper = canvasRef.current?.parentElement;
    if (wrapper) {
      const map = anchorElsRef.current;
      for (const node of Array.from(wrapper.children)) {
        if (!(node instanceof HTMLDivElement)) continue;
        const anchorName =
          node.style.getPropertyValue('anchor-name') ||
          /anchor-name:\s*(--cobe-[\w-]+)/.exec(node.style.cssText)?.[1] ||
          '';
        if (anchorName.startsWith('--cobe-c-')) {
          map.set(anchorName.replace('--cobe-', ''), node);
        }
      }
    }

    labelEls.forEach((el, countryId) => {
      const domId = `c-${countryId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
      const anchor = anchorElsRef.current.get(domId);
      if (!anchor) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        return;
      }
      el.style.left = anchor.style.left;
      el.style.top = anchor.style.top;

      if (flatten < 0.5) {
        const coords = coordsRef.current.get(countryId);
        let visible = false;
        let opacity = 0;
        if (coords) {
          const [lng, lat] = coords;
          const latR = (lat * Math.PI) / 180;
          const lngR = (lng * Math.PI) / 180;
          // 旋转后朝向镜头的 z 分量：正对镜头时 z=1
          const z =
            sinT * Math.sin(latR) +
            cosT * Math.cos(latR) * Math.cos(lngR + phi + Math.PI / 2);
          visible = z > 0.05;
          opacity = clamp((z - 0.03) / 0.32, 0, 1);
        }
        el.style.opacity = visible ? String(opacity) : '0';
        el.style.pointerEvents = visible ? 'auto' : 'none';
      } else {
        const left = parseFloat(anchor.style.left);
        const top = parseFloat(anchor.style.top);
        const visible = Number.isFinite(left) && Number.isFinite(top) && left > -5 && left < 105 && top > -8 && top < 108;
        el.style.opacity = visible ? '1' : '0';
        el.style.pointerEvents = visible ? 'auto' : 'none';
      }
    });
  }, []);

  const applyGlobe = useCallback(() => {
    const globe = globeRef.current;
    if (!globe) return;
    const progress = arcProgressRef.current;
    const arcsWithProgress = arcsRef.current.map((a) => ({ ...a, progress }));
    try {
      globe.update({
        phi: phiRef.current,
        theta: thetaRef.current,
        scale: baseScaleRef.current * zoomRef.current,
        offset: [offsetXRef.current, 0],
        flatten: flattenRef.current,
        markers: markersRef.current,
        arcs: arcsWithProgress,
      });
    } catch {
      switchToFallback('context-lost');
    }
    frameCountRef.current += 1;
    hostRef.current?.setAttribute('data-globe-frame', String(frameCountRef.current));
    hostRef.current?.setAttribute(
      'data-globe-scale',
      (baseScaleRef.current * zoomRef.current).toFixed(3),
    );
    syncLabels();
  }, [syncLabels, switchToFallback]);

  /** 首帧像素健康检测：最多重绘重试 2 次，仍无有效像素则自动切换 2D 地图 */
  const verifyRenderedFrame = useCallback(() => {
    if (fallbackRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (hasValidRenderedPixels(canvas)) return;
    if (healthAttemptsRef.current >= 2) {
      switchToFallback('blank-first-frame');
      return;
    }
    healthAttemptsRef.current += 1;
    if (healthTimerRef.current != null) window.clearTimeout(healthTimerRef.current);
    healthTimerRef.current = window.setTimeout(() => {
      healthTimerRef.current = null;
      if (fallbackRef.current || !globeRef.current) return;
      applyGlobe();
      verifyRenderedFrame();
    }, 110);
  }, [applyGlobe, switchToFallback]);

  const animate = useCallback(
    (duration: number, onFrame: (progress: number) => void, onDone?: () => void) => {
      const start = performance.now();
      pendingAnimsRef.current += 1;
      setRenderingFlag(true);
      let currentId = 0;
      const finish = () => {
        rafIdsRef.current.delete(currentId);
        pendingAnimsRef.current = Math.max(0, pendingAnimsRef.current - 1);
        if (pendingAnimsRef.current === 0) setRenderingFlag(false);
        onDone?.();
      };
      const tick = (now: number) => {
        const p = duration <= 0 ? 1 : clamp((now - start) / duration, 0, 1);
        onFrame(p);
        if (p < 1) {
          currentId = requestAnimationFrame(tick);
          rafIdsRef.current.add(currentId);
        } else {
          finish();
        }
      };
      currentId = requestAnimationFrame(tick);
      rafIdsRef.current.add(currentId);
    },
    [setRenderingFlag],
  );

  // 1) 初始化 COBE：无内部 rAF，只有 update 时渲染一帧
  useEffect(() => {
    if (fallbackRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      switchToFallback('context-lost');
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    const options: COBEOptions = {
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      width,
      height,
      phi: phiRef.current,
      theta: thetaRef.current,
      dark: 0,
      diffuse: 1.1,
      mapSamples: 16000,
      mapBrightness: 4.5,
      baseColor: IVORY_BASE,
      glowColor: IVORY_GLOW,
      markerColor: PINE,
      markerElevation: 0.014,
      markers: markersRef.current,
      arcs: arcsRef.current.map((a) => ({ ...a, progress: arcProgressRef.current })),
      arcColor: NAVY,
      arcWidth: 0.55,
      arcHeight: 0.28,
      flatten: flattenRef.current,
      scale: baseScaleRef.current * zoomRef.current,
      offset: [offsetXRef.current, 0],
    };
    let globe: Globe;
    try {
      globe = createGlobe(canvas, options);
    } catch {
      switchToFallback('no-context');
      return;
    }
    globeRef.current = globe;
    mountedRef.current = true;
    frameCountRef.current = 1;
    hostRef.current?.setAttribute('data-globe-frame', '1');
    hostRef.current?.setAttribute('data-globe-rendering', 'false');

    applyGlobe();
    verifyRenderedFrame();

    return () => {
      mountedRef.current = false;
      if (healthTimerRef.current != null) {
        window.clearTimeout(healthTimerRef.current);
        healthTimerRef.current = null;
      }
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const id of rafIdsRef.current) cancelAnimationFrame(id);
      rafIdsRef.current.clear();
      pendingAnimsRef.current = 0;
      renderingFlagRef.current = false;
      anchorElsRef.current.clear();
      if (globeRef.current === globe) {
        try {
          globe.destroy();
        } catch {
          // 忽略销毁异常
        }
        globeRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) 视口尺寸变化：重新渲染一帧
  useEffect(() => {
    if (!globeRef.current) return;
    globeRef.current.update({ width, height });
    applyGlobe();
  }, [width, height, applyGlobe]);

  // 3) 点位 / 指标 / 选中 / 悬停变化：按需重绘一帧
  useEffect(() => {
    if (!globeRef.current) return;
    applyGlobe();
  }, [markers, arcs, applyGlobe]);

  // 弧线 progress 生长动画（仅 Day 3 传入 highlightPathCases 时）
  useEffect(() => {
    if (!globeRef.current) return;
    if (!pathMode) {
      arcProgressRef.current = 1;
      applyGlobe();
      return;
    }
    arcProgressRef.current = 0;
    animate(ARC_GROW_MS, (p) => {
      arcProgressRef.current = easeOutCubic(p);
      applyGlobe();
    });
  }, [pathMode, highlightKey, animate, applyGlobe]);

  // 4) 3D ↔ 2D：平滑插值 COBE 原生 flatten（700ms 卷轴展平）
  const prevFlattenedRef = useRef(flattened);
  useEffect(() => {
    if (!globeRef.current) return;
    if (prevFlattenedRef.current === flattened && mountedRef.current) return;
    prevFlattenedRef.current = flattened;
    const isStep4 = viewStep === 4;
    // 步骤 ④ 展平时地图仍居中于左侧 66% 主舞台，其余阶段居中于全画布
    const flatOffset = isStep4 ? offsetX : 0;
    const flatScale = isStep4 ? FLAT_SCALE_STEP4 : FLAT_SCALE;
    const startFlatten = flattenRef.current;
    const endFlatten = flattened ? 1 : 0;
    const startOffset = offsetXRef.current;
    const endOffset = flattened ? flatOffset : offsetX;
    const startScale = baseScaleRef.current;
    const endScale = flattened ? flatScale : SPHERE_SCALE;
    if (
      Math.abs(endFlatten - startFlatten) < 0.001 &&
      Math.abs(endOffset - startOffset) < 0.5 &&
      Math.abs(endScale - startScale) < 0.001
    ) {
      flattenRef.current = endFlatten;
      offsetXRef.current = endOffset;
      baseScaleRef.current = endScale;
      applyGlobe();
      return;
    }
    animate(
      FLATTEN_MS,
      (p) => {
        const e = easeInOutCubic(p);
        flattenRef.current = startFlatten + (endFlatten - startFlatten) * e;
        offsetXRef.current = startOffset + (endOffset - startOffset) * e;
        baseScaleRef.current = startScale + (endScale - startScale) * e;
        applyGlobe();
      },
      () => {
        flattenRef.current = endFlatten;
        offsetXRef.current = endOffset;
        baseScaleRef.current = endScale;
        applyGlobe();
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flattened]);

  // 5) 步骤呼吸式布局 / 窗口宽度变化：平移光球（未展平时）
  const prevOffsetRef = useRef(offsetX);
  const prevWidthRef = useRef(width);
  useEffect(() => {
    if (!globeRef.current) return;
    const widthChanged = prevWidthRef.current !== width;
    const offsetChanged = prevOffsetRef.current !== offsetX;
    prevWidthRef.current = width;
    prevOffsetRef.current = offsetX;
    if (!widthChanged && !offsetChanged) return;
    if (flattened || flattenRef.current > 0.01) {
      // 展平（或正在展平）状态下由 flatten 动画统一控制 offset，保持居中
      if (flattenRef.current > 0.99) {
        offsetXRef.current = flattened && viewStep === 4 ? offsetX : 0;
        applyGlobe();
      }
      return;
    }
    const start = offsetXRef.current;
    animate(
      OFFSET_MS,
      (p) => {
        offsetXRef.current = start + (offsetX - start) * easeInOutCubic(p);
        applyGlobe();
      },
      () => {
        offsetXRef.current = offsetX;
        applyGlobe();
      },
    );
  }, [offsetX, width, flattened, animate, applyGlobe]);

  // 6) 点击国家：800ms Fly-to 平滑聚焦（结束后自动停帧）
  useEffect(() => {
    if (!globeRef.current || !selectedCountryId) return;
    const target = countryById.get(selectedCountryId);
    if (!target?.coords) return;
    const [lng, lat] = target.coords;
    const { phi: targetPhiRaw, theta: targetThetaRaw } = flyToAngles(lng, lat);
    const startPhi = phiRef.current;
    // 选择等效最近角度，避免绕地球多转一圈
    const delta = ((targetPhiRaw - startPhi + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const targetPhi = startPhi + delta;
    const startTheta = thetaRef.current;
    const targetTheta = clamp(targetThetaRaw, -1.25, 1.25);
    animate(
      FLY_TO_MS,
      (p) => {
        const e = easeInOutCubic(p);
        phiRef.current = startPhi + (targetPhi - startPhi) * e;
        thetaRef.current = startTheta + (targetTheta - startTheta) * e;
        applyGlobe();
      },
      () => {
        phiRef.current = targetPhi;
        thetaRef.current = targetTheta;
        applyGlobe();
      },
    );
  }, [selectedCountryId, countryById, animate, applyGlobe]);

  // 6.1) 组态路径反投：镜头平滑 Fly-to 聚焦路径核心区域（结束后自动停帧）
  const prevFocusKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!focusTarget) {
      prevFocusKeyRef.current = null;
      return;
    }
    if (!globeRef.current) return;
    if (prevFocusKeyRef.current === focusTarget.key) return;
    prevFocusKeyRef.current = focusTarget.key;

    const { phi: targetPhiRaw, theta: targetThetaRaw } = flyToAngles(
      focusTarget.lng,
      focusTarget.lat,
    );
    const startPhi = phiRef.current;
    const delta =
      ((targetPhiRaw - startPhi + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    const targetPhi = startPhi + delta;
    const startTheta = thetaRef.current;
    const targetTheta = clamp(targetThetaRaw, -1.25, 1.25);
    animate(
      FLY_TO_MS,
      (p) => {
        const e = easeInOutCubic(p);
        phiRef.current = startPhi + (targetPhi - startPhi) * e;
        thetaRef.current = startTheta + (targetTheta - startTheta) * e;
        applyGlobe();
      },
      () => {
        phiRef.current = targetPhi;
        thetaRef.current = targetTheta;
        applyGlobe();
      },
    );
  }, [focusTarget, animate, applyGlobe]);

  // 7) 交互：拖拽旋转（含惯性）+ 滚轮缩放
  useEffect(() => {
    if (globeEngine.mode === 'fallback') return;
    const host = hostRef.current;
    if (!host) return;
    let dragging = false;
    let pointerId = -1;
    let lastX = 0;
    let lastY = 0;
    let lastTime = 0;
    let velPhi = 0;
    let velTheta = 0;
    let moved = false;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('.globe-label')) return;
      dragging = true;
      moved = false;
      pointerId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      lastTime = performance.now();
      velPhi = 0;
      velTheta = 0;
      host.setPointerCapture?.(pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pointerId) return;
      const now = performance.now();
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      const dt = Math.max(1, now - lastTime);
      if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
      const dPhi = dx * 0.006;
      const dTheta = dy * 0.005;
      phiRef.current += dPhi;
      thetaRef.current = clamp(thetaRef.current + dTheta, -1.25, 1.25);
      velPhi = dPhi / dt;
      velTheta = dTheta / dt;
      lastX = e.clientX;
      lastY = e.clientY;
      lastTime = now;
      applyGlobe();
    };
    const finishDrag = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pointerId) return;
      dragging = false;
      try {
        host.releasePointerCapture?.(pointerId);
      } catch {
        // ignore
      }
      if (moved && performance.now() - lastTime < 120) {
        const inertiaPhi = clamp(velPhi * 180, -0.55, 0.55);
        const inertiaTheta = clamp(velTheta * 140, -0.25, 0.25);
        const startPhi = phiRef.current;
        const startTheta = thetaRef.current;
        animate(
          460,
          (p) => {
            const e2 = easeOutCubic(p);
            phiRef.current = startPhi + inertiaPhi * e2;
            thetaRef.current = clamp(startTheta + inertiaTheta * e2, -1.25, 1.25);
            applyGlobe();
          },
          () => {
            // 惯性结束即停帧
          },
        );
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const next = clamp(zoomRef.current * Math.exp(-e.deltaY * 0.0011), 0.72, 2.0);
      zoomRef.current = next;
      applyGlobe();
    };

    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', finishDrag);
    host.addEventListener('pointercancel', finishDrag);
    host.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerup', finishDrag);
      host.removeEventListener('pointercancel', finishDrag);
      host.removeEventListener('wheel', onWheel);
      for (const id of rafIdsRef.current) cancelAnimationFrame(id);
      rafIdsRef.current.clear();
      pendingAnimsRef.current = 0;
      renderingFlagRef.current = false;
    };
  }, [animate, applyGlobe, globeEngine.mode]);

  // 悬浮卡跟随标签（轻量纸卡，无 backdrop-filter）
  const tipPayloadRef = useRef<{
    country: CountryRecord;
    x: number;
    y: number;
    value: number | null;
    color: string;
    included: boolean;
    membership: number | null;
  } | null>(null);

  function updateTip(payload: typeof tipPayloadRef.current) {
    tipPayloadRef.current = payload;
    const tip = tipRef.current;
    if (!tip) return;
    if (!payload) {
      tip.style.opacity = '0';
      tip.style.pointerEvents = 'none';
      return;
    }
    tip.innerHTML = buildTooltipHtml(
      payload.country,
      metricDef,
      activeMetricId,
      payload.value,
      payload.color,
      payload.included,
      payload.membership,
    );
    const maxX = window.innerWidth - 250;
    const maxY = window.innerHeight - 128;
    tip.style.left = `${Math.min(payload.x + 14, Math.max(8, maxX))}px`;
    tip.style.top = `${Math.min(payload.y + 14, Math.max(8, maxY))}px`;
    tip.style.opacity = '1';
  }

  useEffect(() => {
    if (!tipPayloadRef.current) return;
    updateTip(tipPayloadRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricDef, activeMetricId]);

  // 8) 点击标签：Fly-to + 打开抽屉
  const handleSelect = useCallback(
    (countryId: string) => {
      setHoveredId(null);
      updateTip(null);
      onSelectCountry(countryId);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onSelectCountry],
  );

  const onLabelEnter = (country: CountryRecord, e: ReactMouseEvent<HTMLButtonElement>) => {
    setHoveredId(country.id);
    const value = country.metrics[activeMetricId] ?? null;
    updateTip({
      country,
      x: e.clientX,
      y: e.clientY,
      value,
      color: fillColorOf(country),
      included: includedIds.has(country.id),
      membership: pathMode
        ? highlightMap.get(country.id)?.membership ?? null
        : calibrationOverlay
          ? calibrationOverlay.memberships[country.id] ?? null
          : null,
    });
  };
  const onLabelLeave = () => {
    setHoveredId(null);
    updateTip(null);
  };

  const selectableCountries = useMemo(
    () => countries.filter((c) => Boolean(c.coords)),
    [countries],
  );

  const hostClass = `absolute inset-0 ${flattened ? '' : ''}`;

  if (globeEngine.mode === 'fallback') {
    return (
      <div
        ref={hostRef}
        className={hostClass}
        data-globe-render-mode="fallback"
        data-globe-fallback-reason={globeEngine.reason ?? ''}
        data-globe-rendering="false"
        data-globe-frame="0"
        data-globe-flattened={flattened ? 'true' : 'false'}
        data-globe-view-step={String(viewStep)}
        data-globe-overlay={calibrationOverlay?.variable ?? ''}
        data-globe-path-cases={highlightPathCases?.length ?? 0}
        data-globe-focus-key={focusTarget?.key ?? ''}
        aria-label="2D Equal Earth 兼容地图（WebGL 降级）"
      >
        <GlobeFallbackMap
          countries={countries}
          includedIds={includedIds}
          selectedCountryId={selectedCountryId}
          activeMetricId={activeMetricId}
          metricDef={metricDef}
          width={width}
          height={height}
          offsetX={offsetX}
          flattened={flattened}
          viewStep={viewStep}
          highlightPathCases={highlightPathCases}
          calibrationOverlay={calibrationOverlay}
          onSelectCountry={onSelectCountry}
        />
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={hostClass}
      data-globe-render-mode="webgl"
      data-globe-rendering={rendering ? 'true' : 'false'}
      data-globe-frame="0"
      data-globe-flattened={flattened ? 'true' : 'false'}
      data-globe-view-step={String(viewStep)}
      data-globe-overlay={calibrationOverlay?.variable ?? ''}
      data-globe-path-cases={highlightPathCases?.length ?? 0}
      data-globe-focus-key={focusTarget?.key ?? ''}
      aria-label="COBE 3D 暖米白学术地球仪"
      style={{ touchAction: 'none', cursor: 'grab' }}
    >
      <div className="relative h-full w-full">
        <canvas
          ref={canvasRef}
          className="block h-full w-full"
          style={{ width: '100%', height: '100%' }}
        />
      </div>

      {/* 可点击国家定位标签（CSS Anchor Positioning，由 COBE marker 锚点驱动） */}
      <div ref={labelsRef} className="globe-label-layer">
        {selectableCountries.map((country) => {
          const selected = selectedCountryId === country.id;
          const hovered = hoveredId === country.id;
          return (
            <button
              key={country.id}
              ref={(node) => {
                if (node) labelElsRef.current.set(country.id, node);
                else labelElsRef.current.delete(country.id);
              }}
              type="button"
              className="globe-label"
              data-selected={selected}
              data-hovered={hovered}
              onClick={(e) => {
                e.stopPropagation();
                handleSelect(country.id);
              }}
              onMouseEnter={(e) => onLabelEnter(country, e)}
              onMouseMove={(e) => {
                if (!tipPayloadRef.current) return;
                tipPayloadRef.current.x = e.clientX;
                tipPayloadRef.current.y = e.clientY;
                updateTip(tipPayloadRef.current);
              }}
              onMouseLeave={onLabelLeave}
              title={`${country.nameZh} · 点击聚焦`}
            >
              <span className="tabular-nums">{country.iso3}</span>
              <span className="globe-label-name">{country.nameZh}</span>
            </button>
          );
        })}
      </div>

      {/* 悬浮指标卡 */}
      <div ref={tipRef} className="pointer-events-none absolute z-30" style={{ opacity: 0 }} />
    </div>
  );
}
