# TRAE Day 1 启动 Prompt（会话 1：项目初始化、数据快照与 QCA 算法内核）

> **使用方式**：在本地新建空文件夹 `poliqca`，把 `PoliQCA_项目开发计划书.md` 放到 `docs/PROJECT_PLAN.md`，把 `fetch_worldbank.py` 放到 `pipeline/fetch_worldbank.py`，然后在 TRAE 中开启「会话 1」，直接复制下方提示词发送。**请务必记录并保留本会话的 Session ID，供参赛提交核验。**

```markdown
请你仔细阅读当前工作区中的 `docs/PROJECT_PLAN.md` 和 `pipeline/fetch_worldbank.py`，作为我们参加 2026 TRAE AI 全国大学生创造力大赛（学习科研赛道）的唯一设计基线。

今天是 Day 1（会话 1），你的任务只聚焦于「工程骨架初始化 + 数据底座生成 + 纯前端 TypeScript QCA 算法内核与单元测试验证」，**暂不开发复杂 UI 页面**。请严格按以下 4 个步骤依次完成：

### 步骤 1：初始化前端工程
- 在根目录初始化 `Vite + React 18 + TypeScript + Tailwind CSS` 项目，并安装 `d3-geo`、`topojson-client`、`@types/d3-geo`、`@types/topojson-client`、`papaparse`、`@types/papaparse`、`lucide-react`、`vitest`。
- 创建 `docs/PROJECT_PLAN.md` 中规划的 `src/engine/`、`src/components/`、`src/utils/`、`public/data/` 目录结构。

### 步骤 2：运行数据管道生成离线快照
- 创建 `pipeline/requirements.txt`（包含 `requests`），运行 `python pipeline/fetch_worldbank.py` 生成 `public/data/policy_snapshot.json`。
- 检查控制台输出的覆盖率报告：如果有某个国家在核心 6 个指标中出现缺失，记录在报告里，严禁伪造数值。
- 同时创建 `public/data/lipset_benchmark.json`，录入经典 QCA 教材中的 Lipset 欧洲 18 国民主化数据集（条件：`DEV`、`URB`、`LIT`、`IND`、`STB`，结果：`SURV`），用于算法精度校准。

### 步骤 3：实现纯前端 TypeScript QCA 引擎（`src/engine/`）
请严格按照 `docs/PROJECT_PLAN.md` 第四章 4.3 节的数学公式实现以下模块，并导出清晰 TypeScript 类型：
1. `src/engine/calibration.ts`：
   - 实现 fsQCA 直接法（Direct Method, Log-odds 分段插值）校准，支持分位数自动锚点（95/50/5、75/50/25）和手动三锚点输入；支持将恰好等于 `0.5` 的隶属度自动微调为 `0.501`（可配置开关）。
   - 实现 csQCA 清晰集二分校准。
2. `src/engine/necessity.ts`：
   - 计算每个条件及其非集（`~X`）的必要条件 `consistency` 与 `coverage`，标记 `consistency >= 0.90`。
   - 计算 XY 散点图坐标与 CE-FDH 阶梯上限线点集。
3. `src/engine/truthTable.ts`：
   - 构建完整 $2^k$ 真值表，计算每行的案例频数 `frequency`、归属国家列表 `cases`、原始一致性 `rawConsistency` 与 `priConsistency`，支持按 `freqThreshold`、`consistencyThreshold`（默认 0.80）、`priThreshold`（默认 0.70）判定输出 `outcome = 1 / 0 / ?`（逻辑余项）。
4. `src/engine/minimizer.ts`：
   - 实现 Quine-McCluskey 布尔最小化（合并质蕴涵项 + Petrick 最小覆盖），支持同时计算：
     - **复杂解（Complex Solution）**：不纳入逻辑余项；
     - **简约解（Parsimonious Solution）**：允许纳入所有逻辑余项；
     - **中间解（Intermediate Solution）**：结合用户设定的方向性假设（Directional Expectations）纳入简易反事实。
   - 自动比对简约解与中间解，为每条组态路径标注每个条件的角色：`core_present`（●）、`core_absent`（⊗）、`peripheral_present`（•）、`peripheral_absent`（⊘）或 `dont_care`（空白），并计算每条路径的 `rawCoverage`、`uniqueCoverage`、`consistency` 以及总体解的 `solutionCoverage`、`solutionConsistency`。
5. `src/engine/robustness.ts`：
   - 实现一键稳健性检验：自动对比将一致性阈值提高 `+0.05` 或将校准锚点切换为 `90/50/10` 后的组态解，输出子集关系与稳健性摘要。

### 步骤 4：单元测试与实证数据跑通验证
- 编写 `src/engine/qcaEngine.test.ts` 并运行 `npx vitest run`：
  1. 验证 Direct Calibration 边界值（锚点对应 0.95 / 0.501 / 0.05）与单调性；
  2. 用 `lipset_benchmark.json` 跑完必要条件、真值表与布尔最小化，输出完整结果并验证一致性/覆盖度数值合理性；
  3. 用刚刚生成的 `public/data/policy_snapshot.json` 跑一遍「国家碳生产率 (Y)」和「可再生能源占比 (备选Y)」的完整 fsQCA 流程，在终端打印出真值表与中间解/简约解符号表，确认能跑出 2–4 条高一致性（≥ 0.80）的清晰组态路径。

完成后请向我汇报：① 数据快照缺失情况；② Vitest 单元测试通过状态；③ 36 国绿色低碳主数据集跑出的具体组态路径与指标（Consistency / Coverage）。
```
