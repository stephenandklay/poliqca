import {
  ChevronDown,
  Database,
  FileSpreadsheet,
  Globe2,
  Map as MapIcon,
  ShieldCheck,
} from 'lucide-react';
import type { Dataset, DatasetKey } from '../utils/dataset';

export type StepId = 1 | 2 | 3 | 4;
export type ViewMode = '3d' | '2d';

interface FloatingHeaderProps {
  datasetKey: DatasetKey;
  datasets: { global: Dataset; lipset: Dataset; custom: Dataset | null };
  step: StepId;
  viewMode: ViewMode;
  globeFallback?: boolean;
  onDatasetChange: (key: DatasetKey) => void;
  onImportCsvClick: () => void;
  onStepChange: (step: StepId) => void;
  onViewModeChange: (mode: ViewMode) => void;
  onOpenCompliance: () => void;
}

const STEPS: Array<{ id: StepId; label: string; title: string }> = [
  { id: 1, label: '① 政策地球', title: '步骤 ①：全球政策地球与样本选择' },
  { id: 2, label: '② 清洗编码', title: '步骤 ②：数据清洗与政策编码' },
  { id: 3, label: '③ QCA 组态', title: '步骤 ③：QCA / NCA 透明分析舱' },
  { id: 4, label: '④ 路径反投', title: '步骤 ④：组态路径反投 COBE 地球' },
];

function BrandMark() {
  return (
    <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-ivory shadow-sm">
      <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
        <circle cx="16" cy="16" r="8.2" fill="none" stroke="#2B5B84" strokeWidth="1.4" />
        <ellipse
          cx="16"
          cy="16"
          rx="13"
          ry="4.6"
          fill="none"
          stroke="#1B6B56"
          strokeWidth="1.1"
          transform="rotate(-24 16 16)"
          opacity="0.8"
        />
        <circle cx="16" cy="16" r="2.6" fill="#1B6B56" />
        <circle cx="26.4" cy="10.4" r="1.7" fill="#2B5B84" />
      </svg>
    </div>
  );
}

export default function FloatingHeader({
  datasetKey,
  datasets,
  step,
  viewMode,
  globeFallback = false,
  onDatasetChange,
  onImportCsvClick,
  onStepChange,
  onViewModeChange,
  onOpenCompliance,
}: FloatingHeaderProps) {
  const effectiveViewMode: ViewMode = globeFallback ? '2d' : viewMode;

  const handleDatasetSelect = (value: string) => {
    if (value === 'import') {
      onImportCsvClick();
      return;
    }
    if (value === 'global' || value === 'lipset' || value === 'custom') {
      onDatasetChange(value);
    }
  };

  return (
    <header className="pointer-events-none absolute left-2 right-2 top-2 z-40 md:left-4 md:right-4 md:top-4">
      <div className="glass-panel pointer-events-auto flex h-14 items-center gap-2 overflow-x-auto rounded-2xl px-2.5 scroll-thin md:gap-3 md:rounded-full md:px-4">
        {/* 品牌 + 数据集切换 */}
        <div className="flex shrink-0 items-center gap-2">
          <BrandMark />
          <div className="text-[15px] font-semibold tracking-tight text-ink">
            Poli<span className="text-pine">QCA</span>
          </div>
          <div className="relative ml-1">
            <Database
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-navy/75"
            />
            <select
              aria-label="切换数据集"
              value={datasetKey}
              onChange={(e) => handleDatasetSelect(e.target.value)}
              className="h-9 max-w-[200px] appearance-none rounded-full border border-line bg-ivory pl-7 pr-7 text-[13px] font-medium text-ink outline-none transition-colors hover:border-navy/35 focus:border-navy/50 md:max-w-[240px]"
            >
              <option value="global" className="bg-paper text-ink">
                全球 36 国绿色低碳转型
              </option>
              <option value="lipset" className="bg-paper text-ink">
                Lipset 校验集（18 国）
              </option>
              {datasets.custom ? (
                <option value="custom" className="bg-paper text-ink">
                  自定义 CSV（{datasets.custom.countries.length} 行）
                </option>
              ) : (
                <option value="import" className="bg-paper text-ink">
                  导入自定义 CSV…
                </option>
              )}
            </select>
            {datasets.custom ? (
              <button
                type="button"
                onClick={onImportCsvClick}
                title="重新导入自定义 CSV"
                aria-label="重新导入自定义 CSV"
                className="absolute -right-0.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted transition-colors hover:text-navy"
              >
                <FileSpreadsheet size={11} />
              </button>
            ) : (
              <ChevronDown
                size={13}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-muted"
              />
            )}
          </div>
        </div>

        <div className="mx-0.5 h-6 w-px shrink-0 bg-divider" />

        {/* 4 步流程胶囊 */}
        <nav
          aria-label="分析流程"
          className="flex shrink-0 items-center gap-0.5 rounded-full border border-line bg-ivory p-1"
        >
          {STEPS.map((item) => {
            const active = step === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                onClick={() => onStepChange(item.id)}
                className={`whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-medium transition-all duration-300 md:px-3 ${
                  active
                    ? 'border border-pine/30 bg-pine text-paper shadow-sm'
                    : 'border border-transparent text-muted hover:bg-ivoryedge/70 hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex-1" />

        {/* 右侧：3D / 2D 切换 + 合规说明 */}
        <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
          <div
            className="flex items-center rounded-full border border-line bg-ivory p-1"
            title={
              globeFallback
                ? '当前环境未启用 WebGL，已自动切换为 2D 兼容视图'
                : '3D 地球 ↔ 2D 展平（COBE 原生 flatten 卷轴动画）'
            }
          >
            <button
              type="button"
              data-view-option="3d"
              title={
                globeFallback
                  ? '当前环境未启用 WebGL，已自动切换为 2D 兼容视图'
                  : '3D 地球'
              }
              disabled={globeFallback}
              onClick={() => onViewModeChange('3d')}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[13px] font-medium transition-all ${
                effectiveViewMode === '3d'
                  ? 'bg-navy text-paper shadow-sm'
                  : 'text-muted hover:text-ink'
              } ${globeFallback ? 'cursor-not-allowed opacity-40' : ''}`}
            >
              <Globe2 size={13} />
              <span>3D 地球</span>
            </button>
            <button
              type="button"
              data-view-option="2d"
              title={
                globeFallback
                  ? '2D 兼容视图（WebGL 降级自动切换）'
                  : '2D 展平（COBE flatten）'
              }
              onClick={() => onViewModeChange('2d')}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[13px] font-medium transition-all ${
                effectiveViewMode === '2d'
                  ? 'bg-navy text-paper shadow-sm'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <MapIcon size={13} />
              <span>2D 展平</span>
            </button>
          </div>
          {globeFallback && (
            <span
              data-globe-fallback-hint
              title="当前浏览器未启用 WebGL，已自动使用 2D Equal Earth 兼容地图"
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-pine/25 bg-pine/[0.07] px-2 py-1 text-[11px] font-medium text-pine"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-pine" />
              2D 兼容视图
            </span>
          )}

          <button
            type="button"
            onClick={onOpenCompliance}
            title="数据来源与合规说明"
            className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-ivory px-3 py-2 text-[13px] font-medium text-muted transition-colors hover:border-pine/35 hover:text-pine"
          >
            <ShieldCheck size={14} className="text-pine/85" />
            <span className="hidden lg:inline">数据来源与合规</span>
          </button>
        </div>
      </div>
    </header>
  );
}
