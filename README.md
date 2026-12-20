# PoliQCA — 全球政策组态地球

> 把「全球官方政策地图采集」与「透明化 QCA（定性比较分析）组态引擎」融合在一个纯前端科研工作台里：**选国取数 → 清洗编码 → 校准/真值表/组态求解 → 路径反投地球 → 论文级一键导出**，全流程零后端、断网可复现。

[![Tests](https://img.shields.io/badge/tests-32%20passed-brightgreen)](#测试与构建)
[![Engine](https://img.shields.io/badge/QCA%20engine-pure%20TypeScript-2B5B84)](#技术栈)
[![Globe](https://img.shields.io/badge/globe-COBE%202.2.1-1B6B56)](#技术栈)

---

## 一、项目定位

PoliQCA 面向社会科学、公共管理与经济管理领域的研究者与竞赛评审，解决三个真实科研痛点：

1. **跨国政策与宏观指标割裂**：无需在世界银行与各国部委官网之间手工拼表，内置 36 国绿色低碳转型离线数据快照与官方政策原文链接。
2. **传统 QCA 软件黑箱且割裂**：校准锚点、必要条件、真值表阈值、方向性假设与解类型任意调整均在浏览器内实时重算（通常 < 50 ms），结果透明可追溯。
3. **论文图表与复现门槛高**：算出组态路径后，一键导出 LaTeX `booktabs` 三线表、纯白底 SVG / 2× PNG 图表、2D 等积投影组态世界地图、Markdown 实证草稿与完整复现数据包。

视觉上采用 **Warm Ivory Editorial 暖白纸卡** 风格（无 `backdrop-blur-*` 合成开销），所有数值强制 `tabular-nums`；地球使用 **COBE v2.2.1** 渲染米白学术地球仪，支持 3D / 2D 展平与组态路径弧线反投。

---

## 二、核心四步闭环

| 步骤 | 模块 | 关键能力 |
| :--- | :--- | :--- |
| **① 政策地球** | 全球样本池与政策抽屉 | COBE 3D 地球 / 2D 展平切换；36 国样本池按大洲筛选与勾选入组；点击国家展示指标快照（明示观测年份）与官方政策原文链接；支持本地 CSV 导入。 |
| **② 清洗编码** | 数据清洗与 AI 辅助编码 | MRV 原始快照 / 中位数填补 / 剔除缺失三策略；IQR 离群值提示；双击单元格人工修订；**BYOK AI 政策文本量化编码**（5 档 0–100 量表，输出分值 / 分档 / 原文依据 / 理由），无 Key 时可使用**离线编码示例（瑞典 / 中国 / 巴西）**并一键写入样本表与重置。 |
| **③ QCA 组态** | 透明分析舱 | fsQCA 直接法（95/50/5、90/50/10、75/50/25 及手动三锚点）与 csQCA 清晰集；必要条件 + NCA CE-FDH 上限线；2^k 真值表与 PRI 判定；Quine-McCluskey + Petrick 求解复杂 / 中间 / 简约解；一键稳健性检验；LaTeX / SVG / PNG 导出。 |
| **④ 路径反投** | 组态反投与论文导出 | 点击 H1/H2… 路径高亮对应典型国家，展示高亮节点与原生弧线；本地规则引擎即时生成学术机制摘要（配置 Key 可 AI 深度润色）；导出 2D 论文组态地图（SVG / PNG）、Markdown 实证草稿与复现数据包 JSON。 |

---

## 三、在线体验与本地运行

### 在线体验

部署后直接访问公开链接即可（无后端、无登录、无外部 CDN 依赖，断网也可完整运行）。所有数据与计算均发生在浏览器本地。

### 本地运行

环境要求：Node.js ≥ 18、npm ≥ 9。

```bash
cd poliqca
npm install
npm run dev        # 本地开发：http://localhost:5173
npm run build      # 生产构建：tsc -b && vite build -> dist/
npm run preview    # 预览生产构建
npm run test       # 运行 Vitest 单元测试（23 个 QCA 引擎测试 + 7 个导出引擎测试）
```

数据管道（可选，日常无需运行；快照已内置）：

```bash
pip install -r pipeline/requirements.txt
python pipeline/fetch_worldbank.py   # 重新抓取 WDI / WGI 并生成 public/data/policy_snapshot.json
```

GitHub Actions 工作流 [`.github/workflows/update-data.yml`](.github/workflows/update-data.yml) 每日 UTC 23:00（北京时间 07:00）自动运行数据管道并提交快照变更，也支持 `workflow_dispatch` 手动触发。

### 使用 AI 辅助功能（BYOK，可选）

- 在步骤 ②「AI 设置」或步骤 ④「配置 API Key 启用 AI 润色」中填写 OpenAI 兼容接口的 Base URL、模型名称与 API Key。
- 内置 **DeepSeek / 豆包（火山方舟）/ 通义千问（DashScope）** 快捷预设，也可填写任意 OpenAI 兼容端点。
- API Key **仅保存在当前浏览器 `localStorage`**（`poliqca.ai.settings.v1`），请求由浏览器直接发往所选服务商，不经过任何 PoliQCA 后端。
- 不填写 Key 也可完整使用离线编码示例与本地规则机制摘要。

---

## 四、Lipset 基准校验结果

内置经典 **Lipset 欧洲 18 国民主化数据集**（R 包 `QCA` 数据集 `LR`，18 案例 × 6 变量，csQCA 清晰集），用于验证校准、必要条件、真值表与布尔最小化算法精度。单元测试断言与基准结果一致（数值误差 < 1e-10，显示为三位小数）：

| 检验项 | 引擎结果 | 校验说明 |
| :--- | :--- | :--- |
| 清晰集校准 | 18/18 案例与基准 JSON 预计算 `crisp` 列完全一致 | 阈值与反向 STB 规则完全匹配 |
| 必要条件（Consistency ≥ 0.900） | `DEV` = 1.000（Cov 0.800）、`LIT` = 1.000（Cov 0.615）、`STB` = 1.000（Cov 0.727） | 三者均判定为必要条件；`IND` = 0.750、`URB` = 0.500 |
| 真值表 | 32 行全枚举；9 个观测组态、3 个正向组态（`10101` / `10111` / `11111`）、23 个逻辑余项 | 正向案例共 8 国：BE、CZ、FI、FR、IE、NL、SE、UK |
| 复杂解（Complex） | 2 条路径：`DEV*LIT*IND*STB` + `DEV*~URB*LIT*STB`；Solution Cons = 1.000，Cov = 1.000，PRI = 1.000 | 路径指标与 R `QCA` 包一致 |
| 简约解（Parsimonious） | 1 条路径：`DEV*STB`；Cons = 1.000，Cov = 1.000，PRI = 1.000 | 覆盖全部 8 个正向案例 |
| 中间解（Intermediate） | 1 条路径：`DEV*LIT*STB`；Cons = 1.000，Cov = 1.000，PRI = 1.000 | `DEV` / `STB` 为核心存在条件，`LIT` 为边缘存在条件，`URB` / `IND` 为无关条件 |

---

## 五、35 国绿色低碳转型实证摘要

主数据集为 **全球 36 国绿色低碳转型政策组态数据集**（`global_green_transition_2026`，观测窗口 2018–2025，MRV 最近非空值口径）。其中摩洛哥（MAR）缺少研发投入 `rd_gdp`，经清单删除后 **有效样本 35 国**，未做任何合成填补。

**模型设定**：结果变量 `Y` = 国家碳生产率（PPP $ / kg CO₂e）；前因条件 `X1` 研发创新投入、`X2` 政府治理效能、`X3` 监管质量、`X5` 碳定价与气候政策强度、`X6` 制造业占比；fsQCA 直接法 95/50/5 分位锚点；频数阈值 1、原始一致性 0.80、PRI 0.70；方向性假设均为「存在」。

| 结果项 | 实证发现（引擎真实输出） |
| :--- | :--- |
| 必要条件 | 未检出 Consistency ≥ 0.900 的必要条件；最高为 `carbon_policy_score`（Cons 0.880，Cov 0.770），其次 `gov_effectiveness` 0.784、`reg_quality` 0.761、`rd_gdp` 0.730 |
| 真值表 | 32 行全枚举；观测组态 14 个，正向组态 3 个（按 UI 条件顺序 `X1 X2 X3 X5 X6` 编码为 `00010` / `01111` / `11111`），逻辑余项 18 个 |
| 中间解总体 | Solution Consistency = **0.894**，Solution Coverage = **0.655**，Solution PRI = **0.793**（2 条等效路径） |

**中间解两条路径（Ragin / Fiss 符号）**：

| 路径 | 组态表达式 | 核心 / 边缘条件 | Cons | Raw Cov | Unique Cov | PRI | 典型案例（ISO3） |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: | :--- |
| H1 制度与政策协同型 | `gov_effectiveness*reg_quality*manufacturing_gdp*carbon_policy_score` | 核心存在：`reg_quality`、`manufacturing_gdp`、`carbon_policy_score`；边缘存在：`gov_effectiveness` | 0.885 | 0.514 | 0.303 | 0.773 | SWE, DNK, FIN, CHE, DEU, IRL, AUT, SGP |
| H2 政策引领追赶型 | `~gov_effectiveness*~reg_quality*~manufacturing_gdp*carbon_policy_score` | 核心存在：`carbon_policy_score`；核心缺失：`gov_effectiveness`；边缘缺失：`reg_quality`、`manufacturing_gdp` | 0.929 | 0.352 | 0.141 | 0.741 | ESP, PRT, URY |

**稳健性检验**（基准中间解）：

- 一致性阈值 0.80 → 0.85：2 → 2 条路径（解集合等价，替代⊆基准 = 1.000），ΔCons = +0.000，ΔCov = +0.000 → **稳健**。
- 校准锚点 95/50/5 → 90/50/10：2 → 3 条路径（基准解为替代解子集，替代⊆基准 = 0.766），ΔCons = −0.047，ΔCov = +0.111 → **存在敏感项，需谨慎解释**。
- 备选结果变量「可再生能源占比」：中间解 Cons = 0.887，Cov = 0.519，PRI = 0.735；两项稳健性检验（阈值 +0.05、锚点 90/50/10）均通过。

> 以上数值均可通过 `npm run test` 的控制台输出或步骤 ④ 导出的复现数据包核对；未在本文档中编造任何未计算结果。

---

## 六、技术栈

| 层次 | 选型 | 说明 |
| :--- | :--- | :--- |
| 前端框架 | React 18 + TypeScript 5.6 + Vite 5 + Tailwind CSS 3 | 纯前端静态站点，零后端 |
| 地球渲染 | **`cobe@2.2.1`** | 米白学术地球仪、3D / 2D flatten 动画、高亮节点与原生弧线反投 |
| 2D 地图与导出 | `d3-geo` + `topojson-client` + `world-atlas` | Equal Earth 等积投影；离线海岸线 TopoJSON，仅绘陆地海岸线 |
| QCA 引擎 | **纯 TypeScript**（`src/engine/`） | 直接法 / 清晰集校准、必要条件与 NCA CE-FDH、2^k 真值表与 PRI、Quine-McCluskey + Petrick 最小化、核心 / 边缘条件判定、稳健性检验 |
| 图表 | 手写 SVG | XY 散点图、三线表、组态地图，导出纯白底 SVG / 2× PNG |
| 数据与工具 | `papaparse`、`lucide-react` | 本地 CSV 导入、图标 |
| 数据管道 | Python 3.11 + `requests` + GitHub Actions | World Bank WDI / WGI（`source=75`）抓取，Data360 回退 |
| 测试 | Vitest | `src/engine/qcaEngine.test.ts`（23 项）+ `src/utils/exporters.test.ts`（7 项） |

### 项目结构

```text
poliqca/
├── .github/workflows/update-data.yml   # 每日定时数据刷新（UTC 23:00 / 北京时间 07:00）
├── pipeline/fetch_worldbank.py         # World Bank WDI/WGI 抓取与 MRV 清洗
├── public/data/
│   ├── policy_snapshot.json            # 36 国离线主数据快照（含观测年份与政策链接）
│   ├── lipset_benchmark.json           # Lipset 18 国算法校验集
│   └── world-coastline.topo.json       # Natural Earth 离线陆地海岸线拓扑
├── src/
│   ├── engine/                         # 纯 TS QCA / NCA 引擎（含 23 项单元测试）
│   ├── components/                     # 地球、工作流、导出工具栏、AI 设置弹窗等
│   └── utils/
│       ├── exporters.ts                # LaTeX / SVG / PNG / 2D 地图 / Markdown / 复现包
│       ├── aiClient.ts                 # BYOK OpenAI 兼容客户端 + 离线编码示例
│       └── ...
└── docs/                               # 项目计划书与开发会话记录
```

---

## 七、数据合规与 Link-only 声明

- **官方来源**：宏观指标取自 World Bank Open Data 的 WDI 与 WGI（`source=75`）；当 v2 API 不可用时自动回退至 World Bank Data360 API（`policy_snapshot.json` 的 `data_access` 字段逐项记录指标代码与访问端点）。
- **Link-only 政策索引**：各国碳税 / ETS / 气候法案信息仅存储标题、发布机构与官方原文链接，**不抓取、不复制、不转存受版权保护的全文**；研究者点击链接前往官方来源核验原文。
- **口径透明**：所有指标明示实际观测年份；缺失值保留为「未收录」，默认 MRV 策略不合成、不补造；中位数填补与人工修订均显式标记并纳入复现包。
- **边界中立**：2D 地图与离线海岸线仅绘制陆地轮廓与海岸线，**不绘制任何内部国界与争议边界**；3D 地球仅展示高亮节点与原生弧线。
- **AI 编码合规**：BYOK 模式下 API Key 仅存于浏览器 `localStorage`；离线示例依据公开官方政策文本要点整理，AI 建议分值与原文依据均需研究者人工复核后方可用于正式研究。
- **离线优先**：数据快照、海岸线与全部计算逻辑本地打包，无外部 CDN、无追踪脚本、无后端数据上传。

---

## 八、测试与构建

```bash
npx tsc --noEmit    # TypeScript 全量类型检查
npx vitest run      # 单元测试（QCA 引擎 23 项 + 导出引擎 9 项，共 32 项）
npm run build       # 生产构建
```

构建产物位于 `dist/`。所有 23 项 QCA 引擎测试（校准、必要性、PRI、Quine-McCluskey、Petrick、简易反事实、Lipset 基准、35 国主数据集与稳健性）及导出引擎测试均应通过。
