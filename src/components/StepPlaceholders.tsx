import {
  Activity,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  Layers,
  Route,
  Sparkles,
} from 'lucide-react';
import { SEMANTIC } from '../utils/color';

const ENGINE_MODULES = [
  {
    file: 'calibration.ts',
    title: '变量校准',
    desc: 'fsQCA 直接法 Log-odds 三锚点（95/50/5）与 csQCA 二分，自动处理 0.5 隶属度偏移。',
  },
  {
    file: 'necessity.ts',
    title: '必要条件与 NCA',
    desc: '输出 Consistency / Coverage，并绘制 45° 对角线与 CE-FDH 上限阶梯线。',
  },
  {
    file: 'truthTable.ts',
    title: '真值表构建',
    desc: '2^k 组态、频数阈值、Raw Consistency 与 PRI 一致性阈值联动重算。',
  },
  {
    file: 'minimizer.ts',
    title: '布尔最小化',
    desc: 'Quine-McCluskey 求解复杂解 / 中间解 / 简约解，区分核心与边缘条件。',
  },
  {
    file: 'robustness.ts',
    title: '稳健性检验',
    desc: '一键对比一致性阈值与校准锚点调整前后的组态子集关系。',
  },
];

export function Step3Workspace() {
  return (
    <section className="glass-panel flex h-full min-h-0 flex-col overflow-hidden rounded-2xl">
      <div className="shrink-0 border-b border-divider px-4 pb-3.5 pt-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-pine/25 bg-pine/10 text-pine">
            <FlaskConical size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-ink">QCA 透明分析舱</h2>
              <span className="rounded-full border border-clay/35 bg-clay/10 px-2 py-0.5 text-[10px] font-medium text-clay">
                Day 3 接入
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted">
              校准 · 必要条件 · 真值表 · 组态解 · 稳健性 —— 左侧 COBE 地球已为分屏联动让出 32% 视口
            </p>
          </div>
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="grid gap-3 xl:grid-cols-[1.15fr_1fr]">
          <div className="rounded-xl border border-line bg-ivory p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-pine">
              <CheckCircle2 size={14} className="text-pine" />
              纯 TypeScript 算法内核已就绪（Day 1 完成）
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              全部 QCA 计算均在浏览器端完成，无后端依赖；Lipset 经典校验集与 R QCA 包基准结果一致（误差 &lt; 0.001），主数据集 22 项单元测试全部通过。
            </p>
            <div className="mt-3 space-y-2">
              {ENGINE_MODULES.map((mod) => (
                <div
                  key={mod.file}
                  className="flex items-start gap-2.5 rounded-lg border border-line bg-paper px-2.5 py-2"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-pine/25 bg-pine/10 text-pine">
                    <CheckCircle2 size={11} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-ink">{mod.title}</span>
                      <code className="rounded bg-navy/[0.07] px-1 py-0.5 text-[9px] text-navy">
                        {mod.file}
                      </code>
                    </div>
                    <p className="mt-0.5 text-[10px] leading-relaxed text-muted">{mod.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-dashed border-navy/25 bg-navy/[0.04] p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-navy">
                <Layers size={14} className="text-navy" />
                即将在 Day 3 展开
              </div>
              <ul className="mt-2.5 space-y-2 text-[11px] leading-relaxed text-muted">
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-navy" />
                  校准三锚点滑块与分布直方图，参数改动 &lt; 50 ms 实时重算
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-navy" />
                  必要条件 XY 散点图（45° 对角线 + 案例国名标注 + CE-FDH 阶梯线）
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-navy" />
                  可展开真值表：直接查看每个组态落入的具体国家名单
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-navy" />
                  Ragin / Fiss 组态符号表与学术白纸预览模式
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-line bg-ivory p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                <Activity size={14} className="text-pine" />
                与左侧 COBE 地球的呼吸联动
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                当前步骤已启用分屏布局：COBE 地球停驻左侧 32% 视口并保持常驻不销毁，右侧 68% 工作舱接管分析流程。Day 3 完成后，阈值或锚点变化将同步刷新左侧地球点位颜色与路径反投。
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const PATH_SLOTS = [
  {
    code: 'H1',
    label: '高饱和深松绿路径',
    desc: '核心条件存在路径：路径案例点位放大高亮并串联同组态弧线',
    color: SEMANTIC.emerald,
  },
  {
    code: 'H2',
    label: '静谧藏青高亮路径',
    desc: '边缘条件组合路径：暗化非相关国家，仅保留路径案例',
    color: SEMANTIC.glacier,
  },
  {
    code: 'H3',
    label: '陶土琥珀缺失警示路径',
    desc: '条件缺失路径：标识低隶属度案例与边界反例',
    color: SEMANTIC.amber,
  },
];

export function Step4Workspace() {
  return (
    <section className="glass-panel flex h-full min-h-0 flex-col overflow-hidden rounded-2xl">
      <div className="shrink-0 border-b border-divider px-4 pb-3.5 pt-3.5">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-navy/20 bg-navy/[0.07] text-navy">
            <Route size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-ink">组态路径反投</h2>
              <span className="rounded-full border border-clay/35 bg-clay/10 px-2 py-0.5 text-[10px] font-medium text-clay">
                Day 3 接入
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted">
              点击任意组态路径 → COBE 点位放大高亮 · 同组态弧线生长 · 镜头平滑飞跃
            </p>
          </div>
        </div>
      </div>

      <div className="scroll-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <div className="rounded-xl border border-dashed border-navy/25 bg-navy/[0.04] p-3.5 text-[11px] leading-relaxed text-muted">
          <div className="flex items-center gap-2 text-xs font-semibold text-navy">
            <Sparkles size={14} className="text-navy" />
            COBE 反投接口已预留
          </div>
          <p className="mt-1.5">
            <code className="rounded bg-navy/[0.07] px-1 py-0.5 text-[10px] text-navy">
              PolicyGlobe3D.highlightPathCases
            </code>{' '}
            已就绪：传入国家与隶属度后，非路径点位自动暗化，目标案例放大为语义色（深松绿 / 藏青 / 陶土琥珀），并通过 COBE 原生 arcs 绘制同组态弧线（含 progress 生长动画）。
          </p>
        </div>

        <div className="space-y-2.5">
          {PATH_SLOTS.map((slot) => (
            <div
              key={slot.code}
              className="rounded-xl border border-line bg-ivory p-3 transition-colors hover:border-coast"
            >
              <div className="flex items-center gap-2">
                <span
                  className="flex h-6 w-8 items-center justify-center rounded-md border text-[11px] font-bold tabular-nums"
                  style={{
                    borderColor: `${slot.color}66`,
                    backgroundColor: `${slot.color}1A`,
                    color: slot.color,
                  }}
                >
                  {slot.code}
                </span>
                <span className="text-xs font-semibold text-ink">{slot.label}</span>
                <span className="ml-auto rounded-full border border-line bg-paper px-2 py-0.5 text-[9px] text-muted">
                  待 Day 3 求解填充
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted">{slot.desc}</p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ivoryedge">
                <div
                  className="h-full w-1/3 rounded-full opacity-55"
                  style={{ backgroundColor: slot.color }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-line bg-ivory p-3 text-[10px] leading-relaxed text-muted">
          <GitBranch size={13} className="mt-0.5 shrink-0 text-pine" />
          <span>
            当前步骤保持 66% 地球主舞台 + 34% 路径卡片栈的呼吸式布局；在 Day 3 完成前，你可以继续在步骤 ① / ② 中调整样本与清洗策略，所有状态在步骤切换时保持不变。
          </span>
        </div>
      </div>
    </section>
  );
}
