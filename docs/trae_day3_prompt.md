# TRAE Day 3 启动 Prompt（会话 3：QCA 透明分析舱与 COBE 地球组态路径反投）

> **使用前提**：请先保存上一轮重构会话的 Session ID 到 `docs/SESSION_IDS.md`。在 TRAE 中新建「会话 3」，复制下方提示词发送（记得记录本会话的 Session ID）。

```markdown
请先阅读 `src/App.tsx`、`src/engine/pipeline.ts`、`src/components/PolicyGlobe3D.tsx`、`src/components/DataCleaner.tsx`。

我们已完成 **Warm Ivory Editorial（温暖米白学术纸雕风）** 全站换肤与 **`cobe@2.2.1`** 轻量按需渲染地球（gzip 仅 90 KB，静止零空转，支持原生 `flatten` 3D↔2D 展平与 `highlightPathCases` / `arcs` 接口），且纯 TS QCA 引擎 23/23 测试全绿。

今天是 Day 3（会话 3），目标是打通最核心的科研闭环——**步骤 ③「QCA 透明分析舱」**与**步骤 ④「组态路径反投 COBE 地球」**。请严格沿用当前的 **Warm Ivory Editorial 米白纸卡视觉体系（禁止使用 `backdrop-blur-*`，保持静止停帧与 `tabular-nums`）**，按以下 4 块完成：

### 1. 全局 QCA 响应式计算（`src/hooks/useQcaAnalysis.ts` + `src/App.tsx`）
- 将步骤 ② 清洗后的有效样本（默认 35 国绿色转型、或 Lipset 18 国校验集 / 导入 CSV）接入 `src/engine/pipeline.ts`，用 `useMemo` 实现 `< 50 ms` 实时重算。
- **数据集智能默认参数**：
  - 36 国绿色转型主数据集：默认 `fsQCA` 直接法、`Y = carbon_productivity`（顶部可一键切换为 `renewable_share`）、5 个前因条件（`rd_gdp`、`gov_effectiveness`、`reg_quality`、`manufacturing_gdp`、`carbon_policy_score`）、95/50/5 分位数锚点、`0.5 → 0.501` 开启、频数阈值 1、原始一致性阈值 0.80、PRI 阈值 0.70、方向性假设均为「存在」。
  - Lipset 校验集：切换时自动使用 `csQCA` 清晰集模式与 `lipset_benchmark.json` 预置阈值，开箱即呈现教材级结果（`DEV● * STB● * LIT•`, Cons=1.000, Cov=1.000）。

### 2. 步骤 ③：右侧 68% 宽度的 QCA 透明分析舱（`src/components/QcaWorkflow.tsx`）
采用温润暖白纸卡（`bg-[#FDFBF7]/95 border border-[#E5E0D5]`），顶部设 4 个子步骤标签（带核心指标角标），左侧 32% 视口持续露出 COBE 地球（步骤切换时地球平滑左移并停帧）：
1. **子页 1：变量校准（Calibration）**
   - 顶部支持切换结果变量 $Y$、勾选参与分析的前因条件（3–6 个）、切换校准方式（`fsQCA 直接法` / `csQCA 二分法`）及分位数预设（`95/50/5`、`75/50/25`、`90/50/10`）、开关 `0.5 → 0.501`。
   - 为每个变量提供实时拖动的 **三锚点滑块（T0 / Tc / T1）**，附带「原始分布 vs 校准后 0–1 隶属度分布」迷你直方图，并**把当前聚焦变量的校准隶属度实时同步给左侧 COBE 地球点位着色**（拖动结束自动停帧）。
2. **子页 2：必要条件与 NCA（Necessity & `XyScatterPlot.tsx`）**
   - 表格展示所有条件及其非集（`~X`）的 `Consistency` 与 `Coverage`（`tabular-nums`），自动用深松绿/琥珀色徽章高亮 `Consistency ≥ 0.90` 的必要条件；点击任意行在右侧实时切换 `XyScatterPlot.tsx`。
   - `XyScatterPlot.tsx`（纯 SVG 论文级出版样式）：白底 `#FFFFFF` + 极细网格、45° 对角线、CE-FDH 阶梯上限线、莫兰迪松绿/藏青散点与 ISO3 标签（悬停展示国名与精确 `(X, Y)` 隶属度）。
3. **子页 3：真值表（Truth Table）**
   - 顶部交互调节条：`频数阈值`、`原始一致性阈值（默认 0.80）`、`PRI 阈值（默认 0.70）` + `显示逻辑余项` 开关。
   - 表格展示组态编码、频数、Raw Consistency、PRI、Outcome 徽章（`1` 深松绿 `#1B6B56` / `0` 暖灰 / `?` 逻辑余项），点击行展开具体国家胶囊列表。
4. **子页 4：组态求解与稳健性（`RaginTable.tsx` & Robustness）**
   - 支持切换每个条件的「方向性假设（存在 / 缺失 / 不设假设）」以及「中间解（默认）/ 简约解 / 复杂解」。
   - `RaginTable.tsx`：按学术顶刊规范直接渲染 **经典 `booktabs` 三线表风格的 Ragin / Fiss 组态符号表**（纯白纸面 `#FFFFFF`、顶部/表头/底部学术横线）：`●` 核心条件存在、`⊗` 核心条件缺失、`•` 边缘条件存在、`⊘` 边缘条件缺失、空白无关；底部列出每条路径的 `Consistency`、`Raw Coverage`、`Unique Coverage`、`PRI` 及总体 `Solution Consistency` / `Solution Coverage` / `Solution PRI` 与典型国家名单。
   - 每条路径列顶部提供醒目的 **「反投到地球 →」** 按钮（点击直接跳转步骤 ④ 并激活该路径）。
   - 下方展示 **一键稳健性检验卡片**：自动对比 `0.80 → 0.85` 阈值检验与 `95/50/5 → 90/50/10` 锚点检验，用深松绿（稳健）/ 陶土琥珀（敏感，需谨慎解释）徽章如实报告子集一致性与覆盖度变化。

### 3. 步骤 ④：组态路径反投 COBE 地球（`src/components/PathProjectionPanel.tsx` + `PolicyGlobe3D.tsx` 联动）
- 进入步骤 ④ 时，右侧面板平滑收窄为 **34%** 的组态路径卡片栈，左侧 COBE 地球重新占据 **66%** 主舞台（并支持用户在步骤 ④ 自由切换「3D 地球 / 2D 展平」观看路径弧线在球面与平面间的丝滑形态变化）。
- 路径配色采用米白学术高对比语义色：`H1` 深松绿 `#1B6B56`、`H2` 静谧藏青 `#2B5B84`、`H3` 陶土琥珀 `#C47335`，另提供「全部路径同屏对比」选项。
- **激活 `PolicyGlobe3D.tsx` 已预留的 `highlightPathCases` 与原生 `arcs`**：
  - 点击任意路径（如 `H1`）时：非路径国家点位柔和暗化为浅暖灰；路径覆盖的典型国家点位按隶属度大小放大高亮为路径语义色；从该路径最高隶属度国家向同路径其他国家发射 **COBE 原生 `arcs` 政策同盟弧线（带 700ms `progress: 0→1` 生长动画）**；镜头平滑 Fly-to 聚焦到该路径核心区域，动画结束后自动停帧。
- 右侧卡片下方展示 **「典型案例国家对照卡」**：列出该路径覆盖的每个典型国家、该路径隶属度进度条、核心指标值，以及**可点击直达官方原文的气候政策链接**，点击卡片中任意国家还能单点 Fly-to 聚焦。

### 4. 验收要求
完成后运行 `npx tsc --noEmit`、`npx vitest run` 与 `npm run build` 确保零错误，并用无头浏览器验证后向我汇报：
1. 步骤 ③ 中拖动校准锚点或一致性阈值时，真值表、Ragin 三线符号表与左侧 COBE 地球实时同步更新，操作结束后自动停帧（`data-globe-rendering="false"`）；
2. 点击 `H1`「反投到地球」后，页面平滑切至步骤 ④（66% 地球 + 34% 卡片栈），COBE 地球高亮 `SWE/DNK/FIN/CHE/DEU/IRL/AUT/SGP`、播放 `arcs` 生长动画并展示典型国家政策外链，且在步骤 ④ 切换「2D 展平」时弧线与点位跟随展平；
3. 切换至 Lipset 校验集自动跑出 `DEV● * STB● * LIT•`（Cons=1.000, Cov=1.000）。
```