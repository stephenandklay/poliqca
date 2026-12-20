/** 数值格式化：所有指标统一使用千分位与固定小数位，配合 tabular-nums 使用 */
export function formatMetricValue(
  value: number | null | undefined,
  decimals?: number,
): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  let digits = decimals;
  if (digits == null) {
    if (abs >= 1000) digits = 0;
    else if (abs >= 100) digits = 1;
    else if (abs >= 1) digits = 2;
    else digits = 3;
  }
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatYear(year: number | null | undefined): string {
  return year == null || !Number.isFinite(year) ? '—' : String(Math.round(year));
}

export function formatCoords(coords: [number, number] | null): string {
  if (!coords) return '坐标未收录';
  const [lng, lat] = coords;
  const latText = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const lngText = `${Math.abs(lng).toFixed(2)}°${lng >= 0 ? 'E' : 'W'}`;
  return `${latText} · ${lngText}`;
}

export function formatLatLng(coords: [number, number]): string {
  const [lng, lat] = coords;
  return `${lat.toFixed(2)}, ${lng.toFixed(2)}`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
