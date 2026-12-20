# TRAE Day 2 启动 Prompt（会话 2：Google Earth 风格 3D 卫星地球、HUD 布局与数据清洗舱）

> **使用前提**：确认 Day 1（会话 1）已成功生成 `public/data/policy_snapshot.json` 且 `npx vitest run` 单元测试全部通过。请在 TRAE 中新建「会话 2」，复制下方提示词发送（记得记录本会话的 Session ID）。

```markdown
请先阅读 `docs/PROJECT_PLAN.md`（已更新第五章视觉规范与第四章组件结构），我们在会话 1 已经完成了 `public/data/policy_snapshot.json`、`public/data/lipset_benchmark.json` 和 `src/engine/` 全部纯 TS 算法内核。

今天是 Day 2（会话 2），你的目标是构建 **Google Earth 深空卫星观测台风格** 的前端视觉骨架、3D 卫星地球（含 2D 论文地图切换）、4 步呼吸式 HUD 悬浮布局，以及「步骤 ① 政策地球」和「步骤 ② 数据清洗」的完整交互。请严格按以下要求实现：

### 1. 安装依赖与离线地图资产（杜绝 CDN 断网黑球）
- 安装 `react-globe.gl`（或 `globe.gl` + `three`、`@types/three`）以及 `world-atlas`（从中提取低体积国家/海岸线 TopoJSON 放到 `public/data/`）。
- **离线地球纹理兜底**：下载或用轻量 Canvas 程序化生成一张深空卫星地形/夜间微光地球贴图保存到 `public/textures/earth-dark-blue.jpg`（体积控制在 300 KB 以内），确保断网时 3D 地球依然呈现深蓝海洋 + 柔和地形浮雕 + 蓝色大气层边缘辉光（`atmosphereColor="#38BDF8"`, `atmosphereAltitude={0.18}`），绝对不能依赖外部不稳定 CDN。

### 2. 深空科研视觉令牌（`src/index.css` & Tailwind 配置）
彻底区别于金融纯黑红绿风格，使用以下科研观测台色板：
- 宇宙底色：`#070D19`
- 悬浮磨砂玻璃面板：`bg-[#0D1627]/80 backdrop-blur-md border border-slate-400/15 shadow-2xl`（`@media (max-width: 768px)` 自动关闭 `backdrop-blur` 改用 `bg-[#0D1627]/95` 保性能）
- 语义强调色：生态翡翠绿 `#10B981`（H1 / 核心存在）、冰川青 `#38BDF8`（H2 / 选中高亮）、暖琥珀 `#F59E0B`（H3 / 缺失提示）
- 所有数据指标、年份、经纬度、缺失统计强制使用 `tabular-nums`（等宽数字）。

### 3. 全屏地球 + 呼吸式 4 步 HUD 布局（`src/App.tsx` & `FloatingHeader.tsx`）
- **底层（100vw × 100vh）**：3D 地球常驻底层画布，切换步骤时不销毁重渲染。
- **顶部悬浮导航栏**：
  - 左侧：`PoliQCA` 品牌标识 + 数据集切换下拉框（`全球 36 国绿色低碳转型` / `Lipset 校验集（18国）` / `导入自定义 CSV`）。
  - 正中：4 步流程胶囊切换器——`① 政策地球` → `② 清洗编码` → `③ QCA 组态` → `④ 路径反投`。
  - 右侧：「3D 卫星球 / 2D 论文地图」切换按钮 +「数据来源与合规说明」弹窗按钮。
- **呼吸式视口联动**：
  - 在步骤 ①：地球 100% 居中全屏，左侧悬浮可折叠窄栏 `SamplePoolSidebar.tsx`（280px），点击国家右侧滑出 `CountryDrawer.tsx`（360px）。
  - 在步骤 ②（以及为 Day 3 预留的步骤 ③）：地球容器平滑过渡左移并聚焦至左侧 32% 区域，右侧滑出 68% 宽度的半透明工作舱。

### 4. 核心交互组件实现
1. `src/components/PolicyGlobe3D.tsx`：
   - 在地球上渲染 36 个目标国家的发光点位与柔和的指标热力柱/多边形着色（顶部支持切换当前地球着色指标：默认「国家碳生产率 Y」，可切换任意 X1–X5）。
   - 悬停国家显示精简悬浮卡（国名、当前指标值、观测年份）；点击国家时调用 `pointOfView({ lat, lng, altitude: 1.6 }, 900)` 平滑飞跃聚焦并打开右侧 `CountryDrawer`。
   - 预留 `highlightPathCases` props（供 Day 3 接收 QCA 组态路径后暗化其他国家、升起高饱和 3D 隶属度光柱并绘制同组态弧线）。
2. `src/components/PolicyMap2D.tsx`：
   - 使用 `d3.geoEqualEarth()` + `topojson-client` 绘制极简浅色/深色可选的 2D 等积世界地图（仅绘海岸线与国家点位/色块，不绘争议国界线），与 3D 地球共享选中状态。
3. `src/components/SamplePoolSidebar.tsx` & `CountryDrawer.tsx`：
   - 左侧支持按大洲筛选、搜索国名、勾选/取消勾选纳入当前 QCA 分析样本，并实时显示「已选 N/36 国」。
   - 右侧抽屉展示选中国家的全部 6 项指标卡片（每个指标标明实际年份，缺失项显示琥珀色「未收录」徽章）+ 官方气候政策列表（每条可点击新窗口直达政府/国际组织官网原文，遵循 Link-only 合规）。
4. `src/components/DataCleaner.tsx`（步骤 ② 工作舱）：
   - 展示当前已选样本的完整数值矩阵表，自动高亮缺失单元格与 IQR 离群值。
   - 提供缺失值处理策略切换（默认 `MRV 原始快照`、可选 `中位数填补`、`剔除含缺失国家`），支持双击单元格手动修订数值（修改后标记「已人工修订」并可一键重置），支持通过 `papaparse` 导入本地 CSV 文件。
   - 预留右侧/底部「碳政策强度编码说明与 AI 辅助编码（Day 4 接入）」卡片位。

### 验收要求
完成后请启动开发服务器并用无头检查或 `npm run build` 验证零 TypeScript / Vite 编译错误，向我汇报：
1. 离线纹理与 `policy_snapshot.json` 是否 100% 本地加载无外网报错；
2. 3D 地球点击 Fly-to、2D 地图切换、样本池勾选与清洗表格联动是否全部跑通。
```
