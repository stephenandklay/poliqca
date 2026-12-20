import type { CountryRecord } from './dataset';

/** Warm Ivory Cartography 学术色板 */
export const SEMANTIC = {
  abyss: '#FAF8F3',
  panel: '#FDFBF7',
  emerald: '#1B6B56', // 深松绿（主高亮 / H1 / 核心存在）
  glacier: '#2B5B84', // 静谧藏青（选中 / H2）
  amber: '#C47335', // 陶土琥珀（缺失 / H3）
  ink: '#1E242B',
  muted: '#646E7A',
  line: '#E4DFD3',
  divider: '#EAE5DA',
  sea: '#DCE7EE',
  coast: '#C9C2B4',
} as const;

type RGB = [number, number, number];

const COLOR_STOPS: Array<{ t: number; rgb: RGB }> = [
  { t: 0, rgb: [213, 230, 223] }, // #D5E6DF 浅青灰（低值）
  { t: 0.5, rgb: [112, 166, 150] }, // 柔和过渡
  { t: 1, rgb: [27, 107, 86] }, // #1B6B56 深松绿（高值）
];

function rgbToHex([r, g, b]: RGB): string {
  const toHex = (v: number) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** 将 0–1 归一化指标映射为「浅青灰 #D5E6DF → 深松绿 #1B6B56」连续色带 */
export function metricColor(t: number): string {
  const clamped = Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
  for (let i = 0; i < COLOR_STOPS.length - 1; i += 1) {
    const a = COLOR_STOPS[i];
    const b = COLOR_STOPS[i + 1];
    if (clamped <= b.t) {
      const span = b.t - a.t || 1;
      const u = (clamped - a.t) / span;
      return rgbToHex([
        a.rgb[0] + (b.rgb[0] - a.rgb[0]) * u,
        a.rgb[1] + (b.rgb[1] - a.rgb[1]) * u,
        a.rgb[2] + (b.rgb[2] - a.rgb[2]) * u,
      ]);
    }
  }
  return rgbToHex(COLOR_STOPS[COLOR_STOPS.length - 1].rgb);
}

export const METRIC_GRADIENT_CSS =
  'linear-gradient(90deg, #D5E6DF 0%, #70A696 50%, #1B6B56 100%)';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return `rgba(100,110,122,${alpha})`;
  return `rgba(${r},${g},${b},${alpha})`;
}

function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[Math.min(sorted.length - 1, base + 1)];
  return sorted[base] + (next - sorted[base]) * rest;
}

export interface MetricScale {
  min: number;
  max: number;
  domainMin: number;
  domainMax: number;
  count: number;
  normalize: (value: number | null | undefined) => number | null;
  color: (value: number | null | undefined) => string;
}

/** 使用 5%–95% 分位裁剪色域，避免极端值压扁其余国家色彩层次 */
export function buildMetricScale(countries: CountryRecord[], metricId: string): MetricScale {
  const values = countries
    .map((c) => c.metrics[metricId])
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);

  if (values.length === 0) {
    return {
      min: 0,
      max: 0,
      domainMin: 0,
      domainMax: 0,
      count: 0,
      normalize: () => null,
      color: () => SEMANTIC.amber,
    };
  }

  const min = values[0];
  const max = values[values.length - 1];
  const domainMin = values.length >= 6 ? quantileSorted(values, 0.05) : min;
  const domainMax = values.length >= 6 ? quantileSorted(values, 0.95) : max;
  const spread = domainMax - domainMin;

  const normalize = (value: number | null | undefined): number | null => {
    if (value == null || !Number.isFinite(value)) return null;
    if (spread <= 1e-12) return 0.55;
    return Math.max(0, Math.min(1, (value - domainMin) / spread));
  };

  return {
    min,
    max,
    domainMin,
    domainMax,
    count: values.length,
    normalize,
    color: (value) => {
      const t = normalize(value);
      return t == null ? SEMANTIC.amber : metricColor(t);
    },
  };
}
