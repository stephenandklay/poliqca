/**
 * BYOK（Bring Your Own Key）AI 客户端：
 *  - 兼容 OpenAI /chat/completions 协议（内置 DeepSeek / 豆包 / 通义千问 Base URL 预设）
 *  - API Key 仅保存在浏览器 localStorage，请求由浏览器直接发往所选服务商，不经过任何后端
 *  - 无 Key 时通过 OFFLINE_POLICY_EXAMPLES 提供完整的离线编码示例体验
 */

export interface AiSettings {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  hint: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    hint: 'DeepSeek 开放平台（OpenAI 兼容）',
  },
  {
    id: 'doubao',
    label: '豆包 · 火山方舟',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-1-5-pro-32k-250115',
    hint: '模型名称可替换为控制台推理接入点 ID',
  },
  {
    id: 'qwen',
    label: '通义千问 · DashScope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    hint: '阿里云百炼 OpenAI 兼容模式',
  },
];

const STORAGE_KEY = 'poliqca.ai.settings.v1';
export const AI_SETTINGS_EVENT = 'poliqca-ai-settings-changed';

export function getProviderPreset(providerId: string): AiProviderPreset {
  return (
    AI_PROVIDER_PRESETS.find((preset) => preset.id === providerId) ?? AI_PROVIDER_PRESETS[0]
  );
}

export function defaultAiSettings(): AiSettings {
  const preset = AI_PROVIDER_PRESETS[0];
  return {
    providerId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.defaultModel,
  };
}

export function loadAiSettings(): AiSettings {
  const fallback = defaultAiSettings();
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    const providerId =
      typeof parsed.providerId === 'string' ? parsed.providerId : fallback.providerId;
    const preset = getProviderPreset(providerId);
    return {
      providerId,
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim()
          : preset.baseUrl,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : preset.defaultModel,
    };
  } catch {
    return fallback;
  }
}

function dispatchSettingsEvent(settings: AiSettings): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<AiSettings>(AI_SETTINGS_EVENT, { detail: settings }));
}

export function saveAiSettings(settings: AiSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // localStorage 不可用（隐私模式等）时仍允许本次会话使用
  }
  dispatchSettingsEvent(settings);
}

export function clearAiSettings(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
  dispatchSettingsEvent(defaultAiSettings());
}

export function hasUsableApiKey(settings: AiSettings): boolean {
  return Boolean(
    settings.apiKey.trim() && settings.baseUrl.trim() && settings.model.trim(),
  );
}

/* ------------------------------------------------------------------ */
/* 5 档碳定价 / 气候政策强度量表（0–100）                                */
/* ------------------------------------------------------------------ */

export interface PolicyTier {
  index: number;
  min: number;
  max: number;
  label: string;
  desc: string;
}

export const POLICY_TIERS: PolicyTier[] = [
  {
    index: 1,
    min: 0,
    max: 20,
    label: '无 / 象征性',
    desc: '缺乏全国性碳定价或气候立法，仅有象征性表态或零散补贴',
  },
  {
    index: 2,
    min: 21,
    max: 40,
    label: '初步框架',
    desc: '出台气候战略或单一政策工具，碳定价覆盖有限、水平较低',
  },
  {
    index: 3,
    min: 41,
    max: 60,
    label: '体系构建',
    desc: '建立全国碳税或 ETS 并覆盖主要排放部门，或一揽子气候法案落地',
  },
  {
    index: 4,
    min: 61,
    max: 80,
    label: '较强约束',
    desc: '碳价水平与覆盖范围较高，配套法规与减排目标具有法律约束力',
  },
  {
    index: 5,
    min: 81,
    max: 100,
    label: '全面领先',
    desc: '高位碳价或全面 ETS + 法定净零目标 + 多部门政策组合与严格执法',
  },
];

function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function tierForScore(score: number): string {
  const value = clampScore(score);
  const tier = POLICY_TIERS.find((item) => value <= item.max) ?? POLICY_TIERS[POLICY_TIERS.length - 1];
  return `Tier ${tier.index} · ${tier.label}（${tier.min}–${tier.max}）`;
}

export interface PolicyCodingResult {
  score: number;
  tier: string;
  evidence: string;
  rationale: string;
}

export interface OfflinePolicyExample {
  countryId: string;
  label: string;
  sourceText: string;
  result: PolicyCodingResult;
}

/**
 * 离线演示示例：依据公开官方政策文本整理的依据摘要，
 * 分值与主数据快照 X5 基准编码保持一致（瑞典 98 / 中国 78 / 巴西 68）。
 */
export const OFFLINE_POLICY_EXAMPLES: OfflinePolicyExample[] = [
  {
    countryId: 'SWE',
    label: '瑞典 · SWE',
    sourceText:
      '瑞典《气候政策框架》（2017）设定 2045 年净零排放目标并建立气候法案约束；国家碳税自 1991 年实施，与欧盟碳排放交易体系（EU ETS）并行覆盖电力、工业与交通部门。',
    result: {
      score: 98,
      tier: tierForScore(98),
      evidence:
        '《气候政策框架》确立 2045 年净零目标与气候法案约束；国家碳税与 EU ETS 双重工具并行，覆盖电力、工业与交通部门。',
      rationale:
        '法定净零目标、长期高位的国家碳税与 EU ETS 多重工具叠加，覆盖范围与法律约束力均处全球前列，判定为全面领先。',
    },
  },
  {
    countryId: 'CHN',
    label: '中国 · CHN',
    sourceText:
      '中国于 2020 年提出 2030 年前碳达峰、2060 年前碳中和目标；2021 年构建碳达峰碳中和「1+N」政策体系，全国碳排放权交易市场于 2021 年 7 月上线，首批纳入发电行业。',
    result: {
      score: 78,
      tier: tierForScore(78),
      evidence:
        '提出 2030 碳达峰、2060 碳中和目标并构建「1+N」政策体系；全国碳排放权交易市场 2021 年 7 月上线，首批纳入发电行业。',
      rationale:
        '具备法定减排目标与全国性 ETS，但碳市场当前覆盖行业与碳价水平仍处扩展阶段，尚未叠加高价位碳税工具，故评为较强约束。',
    },
  },
  {
    countryId: 'BRA',
    label: '巴西 · BRA',
    sourceText:
      '巴西在 NDC 中承诺 2030 年温室气体排放较 2005 年下降 43%；2024 年通过碳市场法案（SBCE）建立全国排放交易体系，并配套生态转型计划与生物燃料政策。',
    result: {
      score: 68,
      tier: tierForScore(68),
      evidence:
        'NDC 承诺 2030 年排放较 2005 年下降 43%；2024 年通过碳市场法案（SBCE）建立全国排放交易体系并配套生态转型计划。',
      rationale:
        '拥有明确 NDC 目标与新建全国碳市场法律框架，叠加生物燃料政策，但碳市场尚处制度落地阶段、约束力度有限，评为较强约束。',
    },
  },
];

/* ------------------------------------------------------------------ */
/* OpenAI 兼容 Chat Completions 调用                                    */
/* ------------------------------------------------------------------ */

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

function resolveEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  return `${trimmed}/chat/completions`;
}

function truncate(text: string, max = 180): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

async function chatCompletion(
  settings: AiSettings,
  messages: ChatMessage[],
  options: { json?: boolean; timeoutMs?: number } = {},
): Promise<string> {
  if (!hasUsableApiKey(settings)) {
    throw new Error('尚未配置可用的 API Key：请先打开「AI 设置」填写 Base URL、模型与 Key。');
  }
  const endpoint = resolveEndpoint(settings.baseUrl);
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 60000);
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify({
        model: settings.model.trim(),
        messages,
        temperature: 0.2,
        stream: false,
        ...(options.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: controller.signal,
    });
  } catch (err) {
    window.clearTimeout(timeout);
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('AI 请求超时（60 秒），请检查网络或稍后重试。');
    }
    throw new Error(
      '无法连接 AI 服务：可能是网络不可达或浏览器跨域（CORS）限制。请更换支持浏览器直连的服务商，或先使用离线编码示例体验完整流程。',
    );
  }
  window.clearTimeout(timeout);

  if (!response.ok) {
    let detail = '';
    try {
      const data = (await response.json()) as {
        error?: { message?: string };
        message?: string;
      };
      detail = data?.error?.message ?? data?.message ?? '';
    } catch {
      try {
        detail = await response.text();
      } catch {
        detail = '';
      }
    }
    const suffix = detail ? `（${truncate(detail)}）` : '';
    if (response.status === 401 || response.status === 403) {
      throw new Error(`API 认证失败（${response.status}）：请检查 API Key 是否正确${suffix}`);
    }
    if (response.status === 404) {
      throw new Error(`接口或模型不存在（404）：请检查 Base URL 与模型名称${suffix}`);
    }
    if (response.status === 429) {
      throw new Error(`请求频率或额度受限（429），请稍后重试或更换 API Key${suffix}`);
    }
    throw new Error(
      `AI 服务返回错误（${response.status}）：${detail ? truncate(detail) : '请检查 Base URL、模型名称与 Key'}`,
    );
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new Error('AI 服务返回了无法解析的响应内容。');
  }
  const content = (data as {
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
  })?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) {
    const joined = content.map((part) => part.text ?? '').join('');
    if (joined.trim()) return joined.trim();
  } else if (typeof content === 'string' && content.trim()) {
    return content.trim();
  }
  throw new Error('AI 响应中缺少 message.content 字段，请更换模型或稍后重试。');
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function buildCodingSystemPrompt(): string {
  return [
    '你是比较气候政策与 QCA（定性比较分析）方法学者，负责把国家碳定价与气候政策文本编码为 0–100 的政策强度分值。',
    '量表共 5 档：',
    ...POLICY_TIERS.map(
      (tier) => `- Tier ${tier.index}（${tier.min}–${tier.max}）${tier.label}：${tier.desc}`,
    ),
    '编码规则：',
    '1. 仅依据用户提供的政策文本摘要，不得臆造法案名称、碳价数值或年份。',
    '2. evidence 必须摘录或紧贴用户提供文本中的依据片段（不超过 120 个汉字），不得编造原文。',
    '3. rationale 用 1–2 句说明打分理由（不超过 100 个汉字），需综合考虑碳定价覆盖范围、价格水平、法律约束力与政策组合完整性。',
    '4. 严格只输出一个 JSON 对象，字段为：{"score": 整数, "tier": "Tier N · 标签（范围）", "evidence": "原文依据片段", "rationale": "简要理由"}，不要输出 Markdown 代码块或任何额外说明。',
  ].join('\n');
}

export interface PolicyCodingInput {
  countryName: string;
  policyTitle?: string;
  policyText: string;
}

export async function encodePolicyWithAi(
  settings: AiSettings,
  input: PolicyCodingInput,
): Promise<PolicyCodingResult> {
  const userContent = [
    `国家/经济体：${input.countryName}`,
    input.policyTitle ? `政策条目标题：${input.policyTitle}` : null,
    '政策文本摘要（研究者提供）：',
    '"""',
    input.policyText.slice(0, 6000),
    '"""',
    '请按系统提示的 5 档量表输出 JSON。',
  ]
    .filter(Boolean)
    .join('\n');

  const content = await chatCompletion(
    settings,
    [
      { role: 'system', content: buildCodingSystemPrompt() },
      { role: 'user', content: userContent },
    ],
    { json: true },
  );
  const json = extractJsonObject(content);
  if (!json) {
    throw new Error('AI 返回内容无法解析为结构化 JSON，请重试或更换模型。');
  }
  const scoreRaw = Number(json.score);
  if (!Number.isFinite(scoreRaw)) {
    throw new Error('AI 返回缺少有效的 score 字段，请重试。');
  }
  const score = clampScore(scoreRaw);
  const tier =
    typeof json.tier === 'string' && json.tier.trim() ? json.tier.trim() : tierForScore(score);
  const evidence = typeof json.evidence === 'string' ? json.evidence.trim() : '';
  const rationale = typeof json.rationale === 'string' ? json.rationale.trim() : '';
  if (!evidence) {
    throw new Error('AI 返回缺少 evidence 原文依据片段，请重试。');
  }
  return {
    score,
    tier,
    evidence,
    rationale: rationale || '（模型未返回评分理由，请结合原文人工复核）',
  };
}

export interface PolishMechanismInput {
  pathLabel: string;
  draft: string;
  stats: {
    pathCount: number;
    solutionConsistency: number;
    solutionCoverage: number;
    solutionPRI: number;
  };
}

export async function polishMechanismWithAi(
  settings: AiSettings,
  input: PolishMechanismInput,
): Promise<string> {
  const system = [
    '你是一位 QCA（定性比较分析）与公共政策领域的中文学术写作助手。',
    '任务：将给定的组态路径机制摘要润色为期刊风格的讨论段落。',
    '硬性约束：',
    '1. 不得改变、增删任何数值、路径编号（H1/H2…）、条件代码与方向（存在/缺失、核心/边缘）。',
    '2. 不得编造新的数据、国家案例、文献引用或因果结论。',
    '3. 使用严谨、克制的学术中文，约 180–280 字，一个自然段。',
    '4. 只输出润色后的正文，不要标题、不要 Markdown 代码块、不要解释。',
  ].join('\n');
  const user = [
    `解读对象：${input.pathLabel}`,
    `解统计：路径数 ${input.stats.pathCount}，Solution Consistency ${input.stats.solutionConsistency.toFixed(3)}，Solution Coverage ${input.stats.solutionCoverage.toFixed(3)}，Solution PRI ${input.stats.solutionPRI.toFixed(3)}`,
    '待润色草稿：',
    '"""',
    input.draft,
    '"""',
    '请输出润色后的学术机制阐释段落。',
  ].join('\n');
  const content = await chatCompletion(
    settings,
    [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    { json: false },
  );
  const cleaned = content
    .replace(/^```[a-zA-Z]*\s*/, '')
    .replace(/```\s*$/, '')
    .trim();
  if (!cleaned) throw new Error('AI 未返回有效的润色文本，请重试。');
  return cleaned;
}
