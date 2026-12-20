import Papa from 'papaparse';

export type DatasetKey = 'global' | 'lipset' | 'custom';

export type VariableRole = 'outcome' | 'outcome_alt' | 'condition' | 'condition_alt';

export interface VariableDef {
  id: string;
  code: string;
  nameZh: string;
  nameEn?: string;
  role: VariableRole;
  unit: string;
  decimals?: number;
  note?: string;
  /** 内置清晰集校验数据的默认二分阈值（仅 csQCA 元数据） */
  crispThreshold?: number;
  /** 清晰集判定规则：ge = x >= threshold 记 1；gt = x > threshold 记 1 */
  crispRule?: 'ge' | 'gt';
  /** 清晰集反向编码（如 STB 内阁数越少越稳定） */
  crispReverse?: boolean;
}

export interface PolicyLink {
  title: string;
  agency: string;
  url: string;
}

export interface CountryRecord {
  id: string;
  iso3: string;
  nameZh: string;
  nameEn: string;
  region: string;
  /** [lng, lat] */
  coords: [number, number] | null;
  policyInstrument?: string;
  policies: PolicyLink[];
  metrics: Record<string, number | null>;
  metricYears: Record<string, number | null>;
}

export interface Dataset {
  key: DatasetKey;
  id: string;
  titleZh: string;
  subtitleZh: string;
  variables: VariableDef[];
  countries: CountryRecord[];
  isBenchmark?: boolean;
  generatedAt?: string;
  dateWindow?: string;
  description?: string;
}

export const REGION_LABELS: Record<string, string> = {
  Europe: '欧洲',
  'Asia-Pacific': '亚太',
  Americas: '美洲',
  'Africa & Middle East': '非洲与中东',
  Custom: '自定义',
};

export function getRegionLabel(region: string): string {
  return REGION_LABELS[region] ?? region;
}

export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.replace(/\/$/, '')}/${relativePath.replace(/^\//, '')}`;
}

export function getCoreVariables(dataset: Dataset): VariableDef[] {
  const core = dataset.variables.filter((v) => v.role === 'outcome' || v.role === 'condition');
  return core.length > 0 ? core : dataset.variables;
}

export function getAltVariables(dataset: Dataset): VariableDef[] {
  return dataset.variables.filter((v) => v.role === 'outcome_alt' || v.role === 'condition_alt');
}

/** 表格表头使用的简洁无截断短名（与全站口径一致） */
const SHORT_VARIABLE_NAMES: Record<string, string> = {
  carbon_productivity: '碳生产率',
  rd_gdp: '研发投入',
  gov_effectiveness: '治理效能',
  reg_quality: '监管质量',
  gdp_per_capita: '经济水平',
  carbon_policy_score: '碳政策强度',
  renewable_share: '再生能源占比',
  manufacturing_gdp: '制造业占比',
};

export function getShortVariableName(variable: Pick<VariableDef, 'id' | 'nameZh'>): string {
  return (
    SHORT_VARIABLE_NAMES[variable.id] ??
    variable.nameZh.replace(/（原始值）$/, '')
  );
}

export const GLOBAL_CORE_VARIABLES: VariableDef[] = [
  {
    id: 'carbon_productivity',
    code: 'Y',
    nameZh: '国家碳生产率',
    nameEn: 'Carbon productivity',
    role: 'outcome',
    unit: 'PPP $ / kg CO₂e',
    decimals: 2,
    note: 'World Bank WDI：EN.GHG.CO2.RT.GDP.PP.KD 取倒数，单位 CO₂ 排放对应的不变价 PPP GDP',
  },
  {
    id: 'rd_gdp',
    code: 'X1',
    nameZh: '研发创新投入',
    nameEn: 'R&D expenditure',
    role: 'condition',
    unit: '% of GDP',
    decimals: 2,
    note: 'World Bank WDI：GB.XPD.RSDV.GD.ZS',
  },
  {
    id: 'gov_effectiveness',
    code: 'X2',
    nameZh: '政府治理效能',
    nameEn: 'Government effectiveness',
    role: 'condition',
    unit: 'WGI (-2.5 ~ +2.5)',
    decimals: 2,
    note: 'World Bank WGI：GE.EST (source=75)',
  },
  {
    id: 'reg_quality',
    code: 'X3',
    nameZh: '监管政策质量',
    nameEn: 'Regulatory quality',
    role: 'condition',
    unit: 'WGI (-2.5 ~ +2.5)',
    decimals: 2,
    note: 'World Bank WGI：RQ.EST (source=75)',
  },
  {
    id: 'gdp_per_capita',
    code: 'X4',
    nameZh: '经济发展水平',
    nameEn: 'GDP per capita (PPP)',
    role: 'condition',
    unit: 'PPP $',
    decimals: 0,
    note: 'World Bank WDI：NY.GDP.PCAP.PP.CD',
  },
  {
    id: 'carbon_policy_score',
    code: 'X5',
    nameZh: '碳定价与气候政策强度',
    nameEn: 'Carbon policy strength',
    role: 'condition',
    unit: '0–100 index',
    decimals: 0,
    note: 'World Bank Carbon Pricing Dashboard 基准 + 官方气候法案索引（0–100 编码）',
  },
];

export const GLOBAL_ALT_VARIABLES: VariableDef[] = [
  {
    id: 'renewable_share',
    code: 'Y2',
    nameZh: '可再生能源消费占比',
    nameEn: 'Renewable energy share',
    role: 'outcome_alt',
    unit: '%',
    decimals: 1,
    note: 'World Bank WDI：EG.FEC.RNEW.ZS',
  },
  {
    id: 'manufacturing_gdp',
    code: 'X6',
    nameZh: '制造业占比',
    nameEn: 'Manufacturing value added',
    role: 'condition_alt',
    unit: '% of GDP',
    decimals: 1,
    note: 'World Bank WDI：NV.IND.MANF.ZS',
  },
];

const GLOBAL_VARIABLES: VariableDef[] = [...GLOBAL_CORE_VARIABLES, ...GLOBAL_ALT_VARIABLES];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RawJson = Record<string, any>;

function toFiniteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeMetrics(metrics: unknown): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!metrics || typeof metrics !== 'object') return out;
  for (const [key, value] of Object.entries(metrics as Record<string, unknown>)) {
    out[key] = toFiniteOrNull(value);
  }
  return out;
}

function normalizeYears(years: unknown): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  if (!years || typeof years !== 'object') return out;
  for (const [key, value] of Object.entries(years as Record<string, unknown>)) {
    out[key] = typeof value === 'number' && Number.isFinite(value) ? value : null;
  }
  return out;
}

function normalizeCoords(coords: unknown): [number, number] | null {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return [lng, lat];
}

function normalizePolicies(policies: unknown): PolicyLink[] {
  if (!Array.isArray(policies)) return [];
  const out: PolicyLink[] = [];
  for (const item of policies) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (typeof p.title !== 'string' || typeof p.url !== 'string') continue;
    out.push({
      title: p.title,
      agency: typeof p.agency === 'string' ? p.agency : '官方来源',
      url: p.url,
    });
  }
  return out;
}

export function adaptGlobalDataset(raw: RawJson): Dataset {
  const countries: CountryRecord[] = (Array.isArray(raw.countries) ? raw.countries : []).map(
    (item: RawJson) => ({
      id: String(item.iso3),
      iso3: String(item.iso3),
      nameZh: String(item.name_zh ?? item.name_en ?? item.iso3),
      nameEn: String(item.name_en ?? item.iso3),
      region: String(item.region ?? 'Custom'),
      coords: normalizeCoords(item.coords),
      policyInstrument:
        typeof item.policy_instrument === 'string' ? item.policy_instrument : undefined,
      policies: normalizePolicies(item.policies),
      metrics: normalizeMetrics(item.metrics),
      metricYears: normalizeYears(item.metric_years),
    }),
  );

  return {
    key: 'global',
    id: String(raw.dataset_id ?? 'global_green_transition'),
    titleZh: '全球 36 国绿色低碳转型',
    subtitleZh: String(raw.title_zh ?? '全球绿色低碳转型政策组态数据集'),
    variables: GLOBAL_VARIABLES,
    countries,
    generatedAt: typeof raw.generated_at_utc === 'string' ? raw.generated_at_utc : undefined,
    dateWindow: typeof raw.date_window === 'string' ? raw.date_window : undefined,
    description: typeof raw.cleaning_method === 'string' ? raw.cleaning_method : undefined,
  };
}

const LIPSET_COORDS: Record<string, [number, number]> = {
  AU: [16.37, 48.21],
  BE: [4.35, 50.85],
  CZ: [14.42, 50.08],
  EE: [24.75, 59.44],
  FI: [24.94, 60.17],
  FR: [2.35, 48.86],
  DE: [13.4, 52.52],
  GR: [23.73, 37.98],
  HU: [19.04, 47.5],
  IE: [-6.26, 53.35],
  IT: [12.5, 41.9],
  NL: [4.9, 52.37],
  PL: [21.01, 52.23],
  PT: [-9.14, 38.72],
  RO: [26.1, 44.43],
  ES: [-3.7, 40.42],
  SE: [18.06, 59.33],
  UK: [-0.13, 51.51],
};

const LIPSET_UNITS: Record<string, { unit: string; decimals: number }> = {
  DEV: { unit: 'USD (per capita)', decimals: 0 },
  URB: { unit: '% in towns ≥ 20k', decimals: 1 },
  LIT: { unit: '%', decimals: 1 },
  IND: { unit: '% labour force', decimals: 1 },
  STB: { unit: 'cabinets', decimals: 0 },
  SURV: { unit: 'raw score', decimals: 0 },
};

export function adaptLipsetDataset(raw: RawJson): Dataset {
  const meta = (raw.variable_meta ?? {}) as Record<string, RawJson>;
  const outcomeId = String(raw.outcome ?? 'SURV');
  const conditionIds: string[] = Array.isArray(raw.conditions) ? raw.conditions.map(String) : [];

  const buildVar = (id: string, index: number, isOutcome: boolean): VariableDef => {
    const m = meta[id] ?? {};
    const unitMeta = LIPSET_UNITS[id] ?? { unit: '', decimals: 1 };
    const ruleText = typeof m.crisp_rule === 'string' ? m.crisp_rule : '';
    const thresholdNote =
      m.crisp_rule != null
        ? `csQCA 清晰集规则：${String(m.crisp_rule)}${
            m.crisp_threshold != null ? `（阈值 ${String(m.crisp_threshold)}）` : ''
          }`
        : undefined;
    const crispThreshold =
      typeof m.crisp_threshold === 'number'
        ? m.crisp_threshold
        : /raw\s*>\s*0/.test(ruleText)
          ? 0
          : undefined;
    const hasLessThan = /<\s*\d/.test(ruleText) && !/<=/.test(ruleText);
    const hasStrictGreater = />\s*\d/.test(ruleText) && !/>=/.test(ruleText);
    const crispReverse = m.direction === 'negative' || hasLessThan;
    const crispRule: 'ge' | 'gt' = !crispReverse && hasStrictGreater ? 'gt' : 'ge';
    return {
      id,
      code: isOutcome ? 'Y' : `X${index + 1}`,
      nameZh: isOutcome ? `${String(m.name_zh ?? id)}（原始值）` : String(m.name_zh ?? id),
      nameEn: typeof m.name_en === 'string' ? m.name_en : undefined,
      role: isOutcome ? 'outcome' : 'condition',
      unit: unitMeta.unit,
      decimals: unitMeta.decimals,
      note: thresholdNote,
      crispThreshold,
      crispRule,
      crispReverse,
    };
  };

  const variables: VariableDef[] = [
    buildVar(outcomeId, 0, true),
    ...conditionIds.map((id, i) => buildVar(id, i, false)),
  ];

  const countries: CountryRecord[] = (Array.isArray(raw.cases) ? raw.cases : []).map(
    (item: RawJson) => {
      const id = String(item.id);
      const rawMetrics = normalizeMetrics(item.raw);
      const years: Record<string, number | null> = {};
      for (const key of Object.keys(rawMetrics)) years[key] = null;
      return {
        id,
        iso3: String(item.iso2 ?? id),
        nameZh: String(item.name_zh ?? id),
        nameEn: String(item.name_en ?? id),
        region: 'Europe',
        coords: LIPSET_COORDS[id] ?? null,
        policies: [],
        metrics: rawMetrics,
        metricYears: years,
      };
    },
  );

  return {
    key: 'lipset',
    id: String(raw.dataset_id ?? 'lipset_europe_18'),
    titleZh: 'Lipset 校验集（18 国）',
    subtitleZh: String(raw.title_zh ?? 'Lipset 欧洲 18 国民主化数据集'),
    variables,
    countries,
    isBenchmark: true,
    description: typeof raw.description === 'string' ? raw.description : undefined,
  };
}

interface BaseDatasets {
  global: Dataset;
  lipset: Dataset;
}

async function fetchJson(url: string): Promise<RawJson> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`加载失败 (${res.status})：${url}`);
  return (await res.json()) as RawJson;
}

export async function loadBaseDatasets(): Promise<BaseDatasets> {
  const [snapshot, lipset] = await Promise.all([
    fetchJson(assetUrl('data/policy_snapshot.json')),
    fetchJson(assetUrl('data/lipset_benchmark.json')),
  ]);
  return {
    global: adaptGlobalDataset(snapshot),
    lipset: adaptLipsetDataset(lipset),
  };
}

// ---------------------------------------------------------------------------
// 本地 CSV 导入（papaparse）
// ---------------------------------------------------------------------------

const CSV_ALIASES: Record<string, string> = {
  y: 'carbon_productivity',
  y_alt: 'renewable_share',
  'y′': 'renewable_share',
  carbon_productivity: 'carbon_productivity',
  carbonproductivity: 'carbon_productivity',
  x1: 'rd_gdp',
  rd_gdp: 'rd_gdp',
  rdgdp: 'rd_gdp',
  rnd: 'rd_gdp',
  x2: 'gov_effectiveness',
  gov_effectiveness: 'gov_effectiveness',
  government_effectiveness: 'gov_effectiveness',
  x3: 'reg_quality',
  reg_quality: 'reg_quality',
  regulatory_quality: 'reg_quality',
  x4: 'gdp_per_capita',
  gdp_per_capita: 'gdp_per_capita',
  gdppercapita: 'gdp_per_capita',
  x5: 'carbon_policy_score',
  carbon_policy_score: 'carbon_policy_score',
  x_alt: 'manufacturing_gdp',
  'x′': 'manufacturing_gdp',
  manufacturing_gdp: 'manufacturing_gdp',
  renewable_share: 'renewable_share',
};

const GLOBAL_VAR_BY_ID = new Map(GLOBAL_VARIABLES.map((v) => [v.id, v]));

function parseCsvNumber(raw: unknown): number | null {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (text === '' || /^(na|n\/a|null|nan|—|-)$/i.test(text)) return null;
  const cleaned = text.replace(/,/g, '').replace(/%$/, '').replace(/^"|"$/g, '').trim();
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function detectColumn(headers: string[], patterns: RegExp[]): string | null {
  for (const pattern of patterns) {
    const hit = headers.find((h) => pattern.test(h.trim()));
    if (hit) return hit;
  }
  return null;
}

/**
 * 解析本地 CSV 为可分析数据集：
 * - 识别 iso3 / 国名 / 经纬度列，与内置 36 国元数据（坐标、区域、政策链接）自动匹配
 * - 识别 Y、X1–X5 及备选变量别名；无法识别的数值列自动作为附加条件列
 */
export function parseCsvDataset(csvText: string, fileName?: string): Dataset {
  const parsed = Papa.parse<Record<string, string>>(csvText.trim(), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
  });
  if (parsed.errors.length > 0 && parsed.data.length === 0) {
    throw new Error(parsed.errors[0]?.message ?? 'CSV 解析失败');
  }
  const rows = parsed.data.filter((row) => Object.values(row).some((v) => String(v ?? '').trim() !== ''));
  if (rows.length === 0) throw new Error('CSV 中没有有效数据行');

  const headers = (parsed.meta.fields ?? Object.keys(rows[0] ?? {})).filter(Boolean);
  if (headers.length === 0) throw new Error('CSV 缺少表头');

  const idColumns = new Set(
    [
      detectColumn(headers, [/^iso3$/i, /^iso_?3$/i, /iso3/i]),
      detectColumn(headers, [/^id$/i, /^code$/i, /^iso2$/i]),
      detectColumn(headers, [/name_zh/i, /^country$/i, /^country_name$/i, /^countryname$/i, /^economy$/i, /^name$/i, /^国家$/i, /^经济体$/i]),
      detectColumn(headers, [/name_en/i]),
      detectColumn(headers, [/^lat(itude)?$/i]),
      detectColumn(headers, [/^lng$/i, /^lon$/i, /^long$/i, /^longitude$/i]),
    ].filter((v): v is string => Boolean(v)),
  );

  const isoCol = detectColumn(headers, [/^iso3$/i, /^iso_?3$/i, /iso3/i]);
  const idCol = detectColumn(headers, [/^id$/i, /^code$/i, /^iso2$/i]);
  const nameZhCol = detectColumn(headers, [/name_zh/i, /^国家$/i]);
  const nameEnCol = detectColumn(headers, [/name_en/i]);
  const genericNameCol = detectColumn(headers, [/^country$/i, /^country_name$/i, /^countryname$/i, /^economy$/i, /^name$/i, /^经济体$/i]);
  const latCol = detectColumn(headers, [/^lat(itude)?$/i]);
  const lngCol = detectColumn(headers, [/^lng$/i, /^lon$/i, /^long$/i, /^longitude$/i]);

  // 识别指标列：先匹配内置变量别名，再吸收未知数值列
  const recognized: Array<{ header: string; def: VariableDef }> = [];
  const recognizedIds = new Set<string>();
  const unknownNumericHeaders: string[] = [];

  for (const header of headers) {
    if (idColumns.has(header)) continue;
    const alias = CSV_ALIASES[header.toLowerCase().trim()];
    const def = alias ? GLOBAL_VAR_BY_ID.get(alias) : undefined;
    if (def) {
      if (!recognizedIds.has(def.id)) {
        recognized.push({ header, def });
        recognizedIds.add(def.id);
      }
      continue;
    }
    // 该列是否至少含一个可解析数值
    const hasNumeric = rows.some((row) => parseCsvNumber(row[header]) != null);
    if (hasNumeric) unknownNumericHeaders.push(header);
  }

  const orderedRecognized = GLOBAL_VARIABLES.filter((v) => recognizedIds.has(v.id)).map((def) => ({
    header: recognized.find((r) => r.def.id === def.id)?.header ?? def.id,
    def,
  }));

  const variables: VariableDef[] = [...orderedRecognized.map((r) => r.def)];
  const columnForVar = new Map<string, string>();
  for (const r of orderedRecognized) columnForVar.set(r.def.id, r.header);

  unknownNumericHeaders.forEach((header, index) => {
    const id = `custom_${index + 1}`;
    const isFirst = variables.length === 0 && index === 0;
    variables.push({
      id,
      code: isFirst ? 'Y' : `C${index + 1}`,
      nameZh: header,
      role: isFirst ? 'outcome' : 'condition',
      unit: '',
      decimals: undefined,
    });
    columnForVar.set(id, header);
  });

  if (variables.length === 0) {
    throw new Error('未在 CSV 中识别到数值列（请包含 Y / X1–X5 或任意数值指标列）');
  }
  const hasOutcome = variables.some((v) => v.role === 'outcome');
  if (!hasOutcome) {
    variables[0] = { ...variables[0], role: 'outcome', code: 'Y' };
  }

  // 用内置 36 国元数据补全坐标 / 区域 / 政策链接
  const lookup = new Map<string, CountryRecord>();
  for (const c of getCachedGlobalCountries()) {
    lookup.set(c.iso3.toLowerCase(), c);
    lookup.set(c.nameEn.toLowerCase(), c);
    lookup.set(c.nameZh.toLowerCase(), c);
  }

  const seenIds = new Map<string, number>();
  const countries: CountryRecord[] = rows.map((row, index) => {
    const isoRaw = String(row[isoCol ?? ''] ?? '').trim();
    const idRaw = String(row[idCol ?? ''] ?? '').trim();
    const nameZhRaw = String(row[nameZhCol ?? ''] ?? '').trim();
    const nameEnRaw = String(row[nameEnCol ?? ''] ?? '').trim();
    const genericName = String(row[genericNameCol ?? ''] ?? '').trim();

    const candidates = [isoRaw, nameEnRaw, nameZhRaw, genericName, idRaw]
      .map((s) => s.toLowerCase())
      .filter(Boolean);
    let matched: CountryRecord | undefined;
    for (const candidate of candidates) {
      const hit = lookup.get(candidate);
      if (hit) {
        matched = hit;
        break;
      }
    }

    const lat = parseCsvNumber(row[latCol ?? '']);
    const lng = parseCsvNumber(row[lngCol ?? '']);
    const csvCoords: [number, number] | null =
      lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lng, lat] : null;

    const metrics: Record<string, number | null> = {};
    const metricYears: Record<string, number | null> = {};
    for (const variable of variables) {
      const header = columnForVar.get(variable.id);
      metrics[variable.id] = header ? parseCsvNumber(row[header]) : null;
      metricYears[variable.id] = matched?.metricYears[variable.id] ?? null;
    }

    const fallbackId = isoRaw || idRaw || `row_${index + 1}`;
    const baseId = matched?.id ?? fallbackId;
    const dupCount = seenIds.get(baseId) ?? 0;
    seenIds.set(baseId, dupCount + 1);
    const id = dupCount === 0 ? baseId : `${baseId}_${dupCount + 1}`;

    return {
      id,
      iso3: matched?.iso3 ?? (isoRaw || idRaw || `R${String(index + 1).padStart(2, '0')}`),
      nameZh: matched?.nameZh ?? (nameZhRaw || genericName || nameEnRaw || isoRaw || `案例 ${index + 1}`),
      nameEn: matched?.nameEn ?? (nameEnRaw || genericName || isoRaw || id),
      region: matched?.region ?? 'Custom',
      coords: csvCoords ?? matched?.coords ?? null,
      policyInstrument: matched?.policyInstrument,
      policies: matched?.policies ?? [],
      metrics,
      metricYears,
    };
  });

  const label = fileName ? ` · ${fileName}` : '';
  return {
    key: 'custom',
    id: 'custom_csv',
    titleZh: `自定义 CSV（${countries.length} 行）${label}`,
    subtitleZh: '本地导入数据 · 仅在浏览器内存中处理，不会上传',
    variables,
    countries,
    generatedAt: new Date().toISOString(),
  };
}

// 由 App 在加载基础数据后注入，供 CSV 匹配使用
let cachedGlobalCountries: CountryRecord[] | null = null;
export function setGlobalCountryCache(countries: CountryRecord[]): void {
  cachedGlobalCountries = countries;
}
function getCachedGlobalCountries(): CountryRecord[] {
  return cachedGlobalCountries ?? [];
}
