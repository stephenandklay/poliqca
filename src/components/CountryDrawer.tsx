import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Check,
  ExternalLink,
  MapPin,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { CountryRecord, Dataset } from '../utils/dataset';
import { getAltVariables, getCoreVariables, getRegionLabel } from '../utils/dataset';
import { formatCoords, formatMetricValue, hostnameOf } from '../utils/format';

interface CountryDrawerProps {
  country: CountryRecord;
  dataset: Dataset;
  activeMetricId: string;
  included: boolean;
  onClose: () => void;
  onToggleInclude: (countryId: string) => void;
}

export default function CountryDrawer({
  country,
  dataset,
  activeMetricId,
  included,
  onClose,
  onToggleInclude,
}: CountryDrawerProps) {
  const coreVariables = getCoreVariables(dataset);
  const altVariables = getAltVariables(dataset);
  const benchmarkNotes = dataset.variables.filter((v) => v.note && dataset.isBenchmark);

  return (
    <aside
      className="glass-panel animate-slide-in-right absolute bottom-4 right-4 top-[84px] z-30 flex w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl"
      aria-label={`${country.nameZh} 国家指标与政策详情`}
    >
      {/* 头部 */}
      <div className="relative shrink-0 border-b border-divider px-4 pb-3.5 pt-4">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-20 opacity-70"
          style={{
            background:
              'radial-gradient(ellipse at 18% 0%, rgba(27,107,86,0.12) 0%, rgba(43,91,132,0.05) 45%, transparent 75%)',
          }}
        />
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-full border border-navy/25 bg-navy/[0.08] px-2 py-0.5 text-[10px] font-medium text-navy">
                {getRegionLabel(country.region)}
              </span>
              <span className="rounded-full border border-line bg-ivory px-2 py-0.5 text-[10px] tracking-wider text-muted tabular-nums">
                {country.iso3}
              </span>
              <span className="flex items-center gap-1 text-[10px] text-muted tabular-nums">
                <MapPin size={10} className="text-muted/80" />
                {formatCoords(country.coords)}
              </span>
            </div>
            <h2 className="mt-2 break-words text-xl font-semibold leading-tight tracking-tight text-ink">
              {country.nameZh}
            </h2>
            <p className="mt-0.5 break-words text-xs leading-snug text-muted">
              {country.nameEn}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭国家详情"
            className="rounded-full border border-line bg-ivory p-2 text-muted transition-colors hover:border-coast hover:text-ink"
          >
            <X size={15} />
          </button>
        </div>

        <div className="relative mt-3 space-y-2">
          <button
            type="button"
            onClick={() => onToggleInclude(country.id)}
            className={`flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-all ${
              included
                ? 'border-pine/35 bg-pine/10 text-pine hover:bg-pine/[0.16]'
                : 'border-line bg-ivory text-muted hover:border-pine/40 hover:text-pine'
            }`}
          >
            {included ? <Check size={12} strokeWidth={3} /> : <Plus size={12} />}
            {included ? '已纳入 QCA 样本' : '纳入 QCA 样本'}
          </button>
          {country.policyInstrument && (
            <span
              className="block w-full whitespace-normal break-words rounded-xl border border-line bg-ivory px-2.5 py-1.5 text-[10px] leading-snug text-muted [text-wrap:balance]"
              style={{ overflowWrap: 'anywhere' }}
              title={country.policyInstrument}
            >
              {country.policyInstrument}
            </span>
          )}
        </div>
      </div>

      {/* 主体 */}
      <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-4 pb-4 pt-3.5">
        <section>
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              核心指标快照
            </h3>
            <span className="flex items-center gap-1 text-[10px] text-muted/80">
              <CalendarDays size={11} />
              逐项标注实际观测年份
            </span>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {coreVariables.map((variable) => {
              const value = country.metrics[variable.id] ?? null;
              const year = country.metricYears[variable.id] ?? null;
              const isActive = activeMetricId === variable.id;
              const isMissing = value == null;
              return (
                <div
                  key={variable.id}
                  title={variable.note ?? `${variable.nameZh}（${variable.unit}）`}
                  className={`rounded-xl border p-2.5 transition-colors ${
                    isActive
                      ? 'border-navy/40 bg-navy/[0.06]'
                      : 'border-line bg-ivory'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-[10px] font-bold tracking-wider ${
                        isActive ? 'text-navy' : 'text-pine'
                      }`}
                    >
                      {variable.code}
                    </span>
                    <span
                      className="rounded-md border border-line bg-paper px-1.5 py-0.5 text-[10px] text-muted tabular-nums"
                      title="实际观测年份"
                    >
                      {year != null ? `${year} 年` : '—'}
                    </span>
                  </div>
                  <div
                    className="mt-1 break-words text-[11px] leading-snug text-muted"
                    title={variable.nameZh}
                  >
                    {variable.nameZh}
                  </div>
                  <div className="mt-1.5 min-h-[24px]">
                    {isMissing ? (
                      <span className="inline-flex items-center gap-1 rounded-md border border-clay/40 bg-clay/10 px-1.5 py-0.5 text-[11px] font-medium text-clay">
                        <AlertTriangle size={11} />
                        未收录
                      </span>
                    ) : (
                      <span className="text-[19px] font-semibold leading-none tracking-tight text-ink tabular-nums">
                        {formatMetricValue(value, variable.decimals)}
                      </span>
                    )}
                  </div>
                  <div
                    className="mt-1 break-words text-[10px] leading-snug text-muted/80"
                    title={variable.unit}
                  >
                    {variable.unit}
                  </div>
                </div>
              );
            })}
          </div>

          {altVariables.length > 0 && (
            <div className="mt-2 rounded-xl border border-line bg-ivory px-3 py-2">
              <div className="text-[10px] font-medium uppercase tracking-wider text-muted/85">
                备选稳健性变量
              </div>
              <div className="mt-1.5 space-y-1.5">
                {altVariables.map((variable) => {
                  const value = country.metrics[variable.id] ?? null;
                  const year = country.metricYears[variable.id] ?? null;
                  return (
                    <div
                      key={variable.id}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="min-w-0 break-words leading-snug text-muted">
                        <span className="mr-1.5 font-semibold text-ink">
                          {variable.code}
                        </span>
                        {variable.nameZh}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 tabular-nums">
                        {value == null ? (
                          <span className="rounded border border-clay/35 bg-clay/10 px-1 text-[10px] text-clay">
                            未收录
                          </span>
                        ) : (
                          <span className="text-ink">
                            {formatMetricValue(value, variable.decimals)}
                            <span className="ml-1 text-[10px] text-muted/80">{variable.unit}</span>
                          </span>
                        )}
                        <span className="text-[10px] text-muted/80">
                          {year != null ? year : '—'}
                        </span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {country.policies.length > 0 ? (
          <section>
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
                官方气候政策原文
              </h3>
              <span className="text-[10px] text-muted/80 tabular-nums">
                {country.policies.length} 条 · Link-only
              </span>
            </div>
            <ul className="mt-2 space-y-2">
              {country.policies.map((policy) => (
                <li key={policy.url + policy.title}>
                  <a
                    href={policy.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block rounded-xl border border-line bg-ivory px-3 py-2.5 transition-all hover:border-navy/35 hover:bg-navy/[0.05]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-medium leading-snug text-ink group-hover:text-navy">
                        {policy.title}
                      </span>
                      <ExternalLink
                        size={13}
                        className="mt-0.5 shrink-0 text-muted/70 transition-colors group-hover:text-navy"
                      />
                    </div>
                    <div className="mt-1.5 flex items-start justify-between gap-2 text-[10px] text-muted">
                      <span className="flex min-w-0 items-start gap-1">
                        <Building2 size={11} className="mt-0.5 shrink-0" />
                        <span className="min-w-0 break-words leading-snug">{policy.agency}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-muted/70">
                        {hostnameOf(policy.url)}
                      </span>
                    </div>
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-2.5 flex items-start gap-1.5 pb-4 text-[10px] leading-relaxed text-muted">
              <ShieldCheck size={12} className="mt-0.5 shrink-0 text-pine" />
              <span>
                仅索引官方原文链接，不转载全文；点击将在新窗口直达政府 / 国际组织官网。
              </span>
            </div>
          </section>
        ) : (
          <section className="rounded-xl border border-line bg-ivory px-3 py-3 text-[11px] leading-relaxed text-muted">
            {dataset.isBenchmark
              ? 'Lipset 校验集为经典算法校验数据（1959），不包含气候政策原文条目；指标为原始观测值与清晰集阈值校验用数据。'
              : '当前数据集未收录官方政策原文链接。'}
          </section>
        )}

        {dataset.isBenchmark && benchmarkNotes.length > 0 && (
          <section>
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
              校验集清晰集阈值
            </h3>
            <ul className="mt-2 space-y-1 rounded-xl border border-line bg-ivory px-3 py-2">
              {benchmarkNotes.map((variable) => (
                <li key={variable.id} className="text-[10px] leading-relaxed text-muted">
                  <span className="mr-1 font-semibold text-ink">{variable.code}</span>
                  {variable.nameZh}：{variable.note}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
