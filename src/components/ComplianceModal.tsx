import { useEffect } from 'react';
import {
  AlertTriangle,
  Database,
  ExternalLink,
  Globe2,
  Link2,
  ShieldCheck,
  WifiOff,
  X,
} from 'lucide-react';
import type { Dataset } from '../utils/dataset';

interface ComplianceModalProps {
  open: boolean;
  onClose: () => void;
  dataset: Dataset;
}

const SOURCE_LINKS = [
  {
    label: 'World Bank Open Data — WDI',
    url: 'https://data.worldbank.org/indicator',
  },
  {
    label: 'World Bank Worldwide Governance Indicators (WGI)',
    url: 'https://www.worldbank.org/en/publication/worldwide-governance-indicators',
  },
  {
    label: 'World Bank Carbon Pricing Dashboard',
    url: 'https://carbonpricingdashboard.worldbank.org/',
  },
];

export default function ComplianceModal({ open, onClose, dataset }: ComplianceModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="animate-fade-in absolute inset-0 z-50 flex items-center justify-center bg-[#1E242B]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="数据来源与合规说明"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel animate-fade-in-up max-h-[86vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-5 scroll-thin md:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-pine/25 bg-pine/10 text-pine">
              <ShieldCheck size={20} />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-ink">
                数据来源与合规说明
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                PoliQCA · 透明化科研工作台 · 数据可追溯、边界中立、离线优先
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭合规说明"
            className="rounded-full border border-line bg-ivory p-2 text-muted transition-colors hover:border-coast hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <section className="rounded-xl border border-line bg-ivory p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-navy">
              <Database size={14} className="text-navy" />
              官方数据来源
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              宏观指标取自 World Bank WDI 与 WGI（source=75），主数据集采用 Data360 API 回退采集；碳政策强度依据 World Bank Carbon Pricing Dashboard 公开基准与各国官方气候法案索引编码。
            </p>
            <div className="mt-2 space-y-1">
              {SOURCE_LINKS.map((item) => (
                <a
                  key={item.url}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 text-[11px] text-navy/90 transition-colors hover:text-pine"
                >
                  <ExternalLink size={11} />
                  {item.label}
                </a>
              ))}
            </div>
          </section>

          <section className="rounded-xl border border-line bg-ivory p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-pine">
              <Link2 size={14} className="text-pine" />
              Link-only 合规溯源
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              官方气候政策仅索引「标题 + 发布机构 + 官网原文链接」，不转载、不缓存全文。每条政策卡片均在新窗口直达政府部委或国际组织官网，符合 Link-only 引用规范。
            </p>
            <div className="mt-2 flex items-center gap-2 rounded-lg border border-pine/20 bg-pine/[0.06] px-2.5 py-1.5 text-[11px] text-pine">
              <ShieldCheck size={12} />
              本研究不构成任何政策建议，仅供科研与教学使用
            </div>
          </section>

          <section className="rounded-xl border border-line bg-ivory p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-navy">
              <WifiOff size={14} className="text-navy" />
              离线优先 · 无外部 CDN
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              3D 地球基于极轻量 COBE WebGL 引擎，内置无国界线世界地图点阵，零贴图加载、零外部 CDN；数据快照与离线 TopoJSON 均打包在本地静态资源中，断网仍可完整渲染与计算。
            </p>
            <ul className="mt-2 space-y-1 text-[11px] text-muted/85">
              <li className="tabular-nums">COBE ~6 KB · devicePixelRatio ≤ 1.5 · 按需渲染</li>
              <li className="tabular-nums">public/data/policy_snapshot.json · 本地快照</li>
              <li className="tabular-nums">public/data/world-coastline.topo.json · 预留 Day 4 SVG 导出</li>
            </ul>
          </section>

          <section className="rounded-xl border border-line bg-ivory p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-clay">
              <AlertTriangle size={14} className="text-clay" />
              边界中立与缺失声明
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              3D 地球采用 COBE 无国界线世界地图点阵，2D 展平模式沿用同一底图；离线海岸线数据仅用于 Day 4 论文级高清 SVG 导出且不绘制争议边界。缺失指标明确标注「未收录」，绝不伪造或插补后冒充原始观测。
            </p>
          </section>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ivory px-3.5 py-2.5 text-[11px] text-muted">
          <div className="flex items-center gap-2">
            <Globe2 size={13} className="text-navy" />
            <span>当前数据集：{dataset.titleZh}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
            <span>{dataset.countries.length} 个国家 / 地区</span>
            <span>{dataset.variables.length} 个数值变量</span>
            {dataset.dateWindow && <span>观测窗口 {dataset.dateWindow}</span>}
            {dataset.generatedAt && <span>快照时间 {dataset.generatedAt.slice(0, 10)}</span>}
          </div>
        </div>
      </div>
    </div>
  );
}
