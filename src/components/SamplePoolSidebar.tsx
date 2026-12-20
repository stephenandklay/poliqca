import { useMemo, useState } from 'react';
import { Check, ChevronLeft, PanelLeftOpen, Search } from 'lucide-react';
import type { Dataset, VariableDef } from '../utils/dataset';
import { getRegionLabel } from '../utils/dataset';
import { formatMetricValue } from '../utils/format';

interface SamplePoolSidebarProps {
  dataset: Dataset;
  includedIds: Set<string>;
  selectedCountryId: string | null;
  activeMetricId: string;
  metricDef: VariableDef;
  onToggleInclude: (countryId: string) => void;
  onToggleAll: (include: boolean) => void;
  onSelectCountry: (countryId: string) => void;
}

export default function SamplePoolSidebar({
  dataset,
  includedIds,
  selectedCountryId,
  activeMetricId,
  metricDef,
  onToggleInclude,
  onToggleAll,
  onSelectCountry,
}: SamplePoolSidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState<string>('all');

  const regions = useMemo(() => {
    const seen: string[] = [];
    for (const c of dataset.countries) {
      if (!seen.includes(c.region)) seen.push(c.region);
    }
    return seen;
  }, [dataset.countries]);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return dataset.countries.filter((c) => {
      if (regionFilter !== 'all' && c.region !== regionFilter) return false;
      if (!keyword) return true;
      return (
        c.nameZh.toLowerCase().includes(keyword) ||
        c.nameEn.toLowerCase().includes(keyword) ||
        c.iso3.toLowerCase().includes(keyword)
      );
    });
  }, [dataset.countries, regionFilter, search]);

  const total = dataset.countries.length;
  const selectedCount = dataset.countries.filter((c) => includedIds.has(c.id)).length;
  const ratio = total > 0 ? selectedCount / total : 0;

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        title="展开样本池"
        className="glass-panel animate-slide-in-left absolute left-4 top-[84px] z-30 flex items-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-ink transition-colors hover:border-pine/35 hover:text-pine"
      >
        <PanelLeftOpen size={14} className="text-navy" />
        样本池
        <span className="tabular-nums text-pine">
          {selectedCount}/{total}
        </span>
      </button>
    );
  }

  return (
    <aside className="glass-panel animate-slide-in-left absolute bottom-4 left-4 top-[84px] z-30 flex w-[280px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl">
      {/* 标题与折叠 */}
      <div className="flex items-start justify-between gap-2 px-3.5 pb-2.5 pt-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-ink">样本池</h2>
            <span className="rounded-full border border-pine/25 bg-pine/10 px-2 py-0.5 text-[10px] font-medium text-pine tabular-nums">
              已选 {selectedCount}/{total} 国
            </span>
          </div>
          <p className="mt-1 break-words text-[11px] leading-snug text-muted" title={dataset.titleZh}>
            {dataset.titleZh}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          title="折叠样本池"
          aria-label="折叠样本池"
          className="rounded-lg border border-line bg-ivory p-1.5 text-muted transition-colors hover:border-navy/35 hover:text-navy"
        >
          <ChevronLeft size={14} />
        </button>
      </div>

      {/* 选择进度 */}
      <div className="px-3.5 pb-3">
        <div className="h-1 w-full overflow-hidden rounded-full bg-ivoryedge">
          <div
            className="h-full rounded-full bg-pine transition-all duration-500"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        </div>
        <div className="mt-2 flex items-center justify-between text-[11px]">
          <span className="text-muted">纳入当前 QCA 分析样本</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleAll(true)}
              disabled={selectedCount === total}
              className="rounded-md px-1.5 py-0.5 text-navy transition-colors hover:bg-navy/10 disabled:cursor-default disabled:text-coast"
            >
              全选
            </button>
            <span className="text-coast">|</span>
            <button
              type="button"
              onClick={() => onToggleAll(false)}
              disabled={selectedCount === 0}
              className="rounded-md px-1.5 py-0.5 text-muted transition-colors hover:bg-ivoryedge hover:text-ink disabled:cursor-default disabled:text-coast"
            >
              清空
            </button>
          </div>
        </div>
      </div>

      {/* 搜索 */}
      <div className="px-3.5 pb-2.5">
        <div className="relative">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted/70"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索国名 / ISO3"
            aria-label="搜索国家"
            className="h-8 w-full rounded-lg border border-line bg-ivory pl-8 pr-2.5 text-xs text-ink placeholder:text-muted/60 outline-none transition-colors focus:border-navy/45"
          />
        </div>
      </div>

      {/* 大洲筛选 */}
      <div className="flex flex-wrap gap-1 px-3.5 pb-2.5">
        <button
          type="button"
          onClick={() => setRegionFilter('all')}
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
            regionFilter === 'all'
              ? 'border border-navy/30 bg-navy/10 text-navy'
              : 'border border-line bg-ivory text-muted hover:text-ink'
          }`}
        >
          全部
        </button>
        {regions.map((region) => (
          <button
            key={region}
            type="button"
            onClick={() => setRegionFilter(region)}
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors ${
              regionFilter === region
                ? 'border border-navy/30 bg-navy/10 text-navy'
                : 'border border-line bg-ivory text-muted hover:text-ink'
            }`}
          >
            {getRegionLabel(region)}
          </button>
        ))}
      </div>

      {/* 国家列表 */}
      <ul className="scroll-thin min-h-0 flex-1 space-y-1 overflow-y-auto px-2.5 pb-2">
        {filtered.map((country) => {
          const included = includedIds.has(country.id);
          const selected = selectedCountryId === country.id;
          const value = country.metrics[activeMetricId];
          return (
            <li key={country.id}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelectCountry(country.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectCountry(country.id);
                  }
                }}
                className={`group flex cursor-pointer items-center gap-2 rounded-xl border px-2 py-2 transition-all ${
                  selected
                    ? 'border-navy/35 bg-navy/[0.07]'
                    : 'border-transparent hover:border-line hover:bg-ivory'
                }`}
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={included}
                  aria-label={`${included ? '移出' : '纳入'}样本：${country.nameZh}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleInclude(country.id);
                  }}
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-all ${
                    included
                      ? 'border-pine bg-pine text-paper'
                      : 'border-coast bg-paper text-transparent hover:border-pine'
                  }`}
                >
                  <Check size={11} strokeWidth={3.2} />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`min-w-0 break-words text-[13px] font-medium leading-snug ${
                        included ? 'text-ink' : 'text-muted/70'
                      }`}
                    >
                      {country.nameZh}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted/80 tabular-nums">
                      {country.iso3}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words text-[10px] leading-snug text-muted/75">
                      {country.nameEn}
                    </span>
                    <span
                      className={`shrink-0 text-[10px] tabular-nums ${
                        value == null
                          ? 'rounded border border-clay/35 bg-clay/10 px-1 text-clay'
                          : included
                            ? 'text-pine'
                            : 'text-muted/55'
                      }`}
                      title={`${metricDef.code} · ${metricDef.nameZh}`}
                    >
                      {value == null ? '未收录' : formatMetricValue(value, metricDef.decimals)}
                    </span>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
        {filtered.length === 0 && (
          <li className="px-2 py-8 text-center text-xs text-muted">无匹配国家</li>
        )}
      </ul>

      <div className="border-t border-divider px-3.5 py-2 text-[10px] leading-relaxed text-muted/85">
        点击国家飞跃定位并查看指标卡片；勾选决定是否纳入清洗与 QCA 分析。
      </div>
    </aside>
  );
}
