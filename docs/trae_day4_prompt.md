# TRAE Day 4 启动 Prompt（会话 4：论文级一键导出、BYOK AI 政策编码与开源交付打磨）

> **使用前提**：请先保存会话 3 的 Session ID 到 `docs/SESSION_IDS.md`。在 TRAE 中新建「会话 4」，复制下方提示词发送（记得记录本会话的 Session ID）。

```markdown
请先阅读 `src/App.tsx`、`src/components/QcaWorkflow.tsx`、`src/components/RaginTable.tsx`、`src/components/XyScatterPlot.tsx`、`src/components/PathProjectionPanel.tsx`、`src/components/DataCleaner.tsx` 和 `src/components/PolicyMap2D.tsx`。

我们已完成 Day 1–3 的全部核心功能（纯 TS QCA 引擎 23/23 通过、COBE v2.2.1 米白学术地球仪、步骤 ①–④ 全闭环与弧线反投）。

今天是 Day 4（会话 4），目标是补齐让科研评委拍案叫绝的「最后一公里」——**论文级一键导出套件、可选 BYOK AI 政策编码/机制解读（无 Key 优雅降级）、以及 GitHub 开源交付文件与响应式细节打磨**。请严格保持 Warm Ivory Editorial 暖白纸卡风格（无 `backdrop-blur-*`，`tabular-nums`），按以下 4 块完成：

### 1. 论文级一键导出引擎（`src/utils/exporters.ts`）
在步骤 ③ 的 `RaginTable`、`XyScatterPlot` 以及步骤 ④ 的 `PathProjectionPanel` 顶部/底部接入清晰的导出操作栏（所有导出均在浏览器本地完成，零后端依赖）：
1. **LaTeX `booktabs` 三线表一键复制 & `.tex` 下载**：
   - 将当前 Ragin/Fiss 组态符号表转换为可直接编译的 LaTeX 代码（使用 `\toprule` / `\midrule` / `\bottomrule`、`tabular` 环境、核心存在 `\Large$\bullet$`、核心缺失 `\Large$\otimes$`、边缘存在 `$\bullet$`、边缘缺失 `$\otimes$`，底部附 Consistency / Raw Coverage / Unique Coverage / PRI、Solution 总体指标与表注说明）。
   - 点击「复制 LaTeX」给出柔和 Toast 提示，同时提供预览弹窗与 `.tex` 下载。
2. **高清 SVG / PNG 矢量图表导出**：
   - `XyScatterPlot.tsx`：一键导出纯白底论文级 `.svg` 和 2× 高清 `.png`。
   - `RaginTable.tsx`：一键导出纯白底三线表 `.svg`（或高分辨率 PNG）。
   - **2D 论文级组态世界地图导出（复用已保留的 `PolicyMap2D.tsx` + `d3.geoEqualEarth()`）**：在步骤 ④ 新增「导出 2D 论文组态地图 (SVG / PNG)」按钮——根据当前选中的路径（H1 / H2 / 全部路径）离屏渲染一张纯白底、等积投影、仅绘陆地海岸线、高亮对应国家与图例/一致性标注的矢量 SVG 世界地图并触发下载，解决「3D 地球好看但论文插图需要 2D 矢量图」的真实科研痛点。
3. **Markdown 实证结果草稿（`.md`）与复现数据包（`.json`）导出**：
   - 自动基于当前真实计算结果生成一份结构化 Markdown 实证草稿（含样本说明、校准锚点表、必要条件结论、Ragin 符号表、路径覆盖典型国家列表、官方政策链接及稳健性检验结论，绝不编造未计算的数值）。
   - 一键下载完整复现包 `.json`（含当前清洗后的样本、人工修订记录、校准参数、真值表与解集合）。

### 2. AI 辅助政策文本编码 & 组态机制解读（BYOK，无 Key 优雅降级）
新建 `src/utils/aiClient.ts` 与轻量 API 设置弹窗（仅存 `localStorage`，支持 OpenAI 兼容格式，内置 DeepSeek / 豆包 / 通义千问 Base URL 快捷预设，明确提示 Key 仅留存本地浏览器）：
1. **步骤 ② `DataCleaner.tsx` — AI 政策文本量化编码面板**（接入此前预留的卡片位）：
   - 用户可选择某个国家或粘贴任意政策原文摘要，AI 按预设 5 档碳定价/气候政策强度量表（0–100）返回结构化 JSON：`score`（建议分值）、`tier`（分档）、`evidence`（摘录的原文依据片段）、`rationale`（简要理由），点击「应用到样本表」即可直接修订该国 `carbon_policy_score` 并同步重算 QCA。
   - **无 API Key 时的离线演示体验**：提供「体验离线编码示例（瑞典 / 中国 / 巴西）」按钮，立即展示预置的真实政策原文依据片段与打分拆解，并允许一键试用写入与重置，确保评委不填 Key 也能零障碍体验完整交互。
2. **步骤 ④ `PathProjectionPanel.tsx` — 组态路径机制解读卡片**：
   - 默认通过纯本地规则引擎即时生成一段严谨的学术机制摘要（基于当前路径的核心/边缘条件、覆盖度与典型国家）；若用户配置了 API Key，可点击「AI 深度润色学术阐释」生成更流畅的期刊风格讨论段落。

### 3. 开源工程完善（GitHub Actions + README）
- 创建 `.github/workflows/update-data.yml`（参考 FinGlobe 的定时数据管道：每日 UTC 23:00 / 北京时间 07:00 运行 `pipeline/fetch_worldbank.py` 更新 `public/data/policy_snapshot.json`，支持 `workflow_dispatch` 手动触发）。
- 更新项目根目录 `README.md`：包含项目定位、核心四步闭环、在线体验与本地运行命令、Lipset 基准校验结果表、35 国绿色低碳实证摘要、技术栈（`cobe@2.2.1` + 纯 TS QCA 引擎）以及透明的数据合规与 Link-only 声明。

### 4. 验收与响应式细节打磨
完成后运行 `npx tsc --noEmit`、`npx vitest run`、`npm run build`，并用无头浏览器验证以下 4 项后向我汇报：
1. 复制/下载 LaTeX 三线表、导出 2D 论文组态地图 SVG、导出 Markdown 报告与复现 JSON 均正常生成且内容非空、格式正确；
2. 步骤 ② 的「离线编码示例」可一键展示原文依据并写入样本表，且重置恢复正常；
3. 在 `1440×900`、`1280×800` 和 `390×844` 视口下无横向溢出、按钮不遮挡、无控制台 error/warning；
4. 确认最终构建产物体积与所有 23+ 单元测试全部通过。
```
