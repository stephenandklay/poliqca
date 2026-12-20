import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import ComplianceModal from './components/ComplianceModal';
import CountryDrawer from './components/CountryDrawer';
import DataCleaner from './components/DataCleaner';
import FloatingHeader, { type StepId, type ViewMode } from './components/FloatingHeader';
import GlobeToolbar from './components/GlobeToolbar';
import PathProjectionPanel from './components/PathProjectionPanel';
import PolicyGlobe3D, { type PathHighlightCase } from './components/PolicyGlobe3D';
import QcaWorkflow from './components/QcaWorkflow';
import SamplePoolSidebar from './components/SamplePoolSidebar';
import { useQcaAnalysis } from './hooks/useQcaAnalysis';
import type { MissingStrategy } from './utils/cleaning';
import {
  getCoreVariables,
  loadBaseDatasets,
  parseCsvDataset,
  setGlobalCountryCache,
  type Dataset,
  type DatasetKey,
} from './utils/dataset';
import {
  buildProjectedCases,
  computeFocusTarget,
  inferPathTitle,
  pathColor,
  type FocusTarget,
  type PathSelection,
} from './utils/pathProjection';

type LoadStatus = 'loading' | 'ready' | 'error';

interface Toast {
  message: string;
  tone: 'success' | 'error';
}

export default function App() {
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [loadError, setLoadError] = useState('');

  const [globalDataset, setGlobalDataset] = useState<Dataset | null>(null);
  const [lipsetDataset, setLipsetDataset] = useState<Dataset | null>(null);
  const [customDataset, setCustomDataset] = useState<Dataset | null>(null);
  const [datasetKey, setDatasetKey] = useState<DatasetKey>('global');

  const [includedIds, setIncludedIds] = useState<Set<string>>(new Set());
  const [selectedCountryId, setSelectedCountryId] = useState<string | null>(null);
  const [globeMetricId, setGlobeMetricId] = useState('carbon_productivity');
  const [step, setStep] = useState<StepId>(1);
  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [globeRendering, setGlobeRendering] = useState(false);
  const [globeFallback, setGlobeFallback] = useState(false);
  const [complianceOpen, setComplianceOpen] = useState(false);
  const [selectedPath, setSelectedPath] = useState<PathSelection>('all');
  const [pathFocusNonce, setPathFocusNonce] = useState(0);

  const [strategy, setStrategy] = useState<MissingStrategy>('mrv');
  const [manualEdits, setManualEdits] = useState<Record<string, Record<string, number>>>({});
  const [toast, setToast] = useState<Toast | null>(null);

  const [viewport, setViewport] = useState({
    width: typeof window === 'undefined' ? 1440 : window.innerWidth,
    height: typeof window === 'undefined' ? 900 : window.innerHeight,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 载入本地离线数据快照（同源 fetch，无任何外部 CDN / 贴图）
  useEffect(() => {
    let cancelled = false;
    loadBaseDatasets()
      .then(({ global, lipset }) => {
        if (cancelled) return;
        setGlobalCountryCache(global.countries);
        setGlobalDataset(global);
        setLipsetDataset(lipset);
        setIncludedIds(new Set(global.countries.map((c) => c.id)));
        setGlobeMetricId(getCoreVariables(global)[0]?.id ?? global.variables[0]?.id ?? '');
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : '离线数据快照加载失败');
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeDataset: Dataset | null =
    datasetKey === 'global'
      ? globalDataset
      : datasetKey === 'lipset'
        ? lipsetDataset
        : customDataset ?? globalDataset;

  const coreVariables = useMemo(
    () => (activeDataset ? getCoreVariables(activeDataset) : []),
    [activeDataset],
  );

  const activeMetricDef = useMemo(() => {
    if (!activeDataset) return null;
    return (
      activeDataset.variables.find((v) => v.id === globeMetricId) ??
      coreVariables[0] ??
      activeDataset.variables[0] ??
      null
    );
  }, [activeDataset, globeMetricId, coreVariables]);

  const selectedCountry = useMemo(() => {
    if (!activeDataset || !selectedCountryId) return null;
    return activeDataset.countries.find((c) => c.id === selectedCountryId) ?? null;
  }, [activeDataset, selectedCountryId]);

  // 全局 QCA 响应式计算（步骤 ② 清洗样本 → 校准 → 必要条件 → 真值表 → 组态解）
  const qca = useQcaAnalysis({
    dataset: activeDataset,
    includedIds,
    strategy,
    manualEdits,
  });

  // 步骤③切换结果变量（如 Y ↔ Y2）时，步骤④底栏地图着色指标默认同步到对应结果变量
  const outcomeVariableId = qca.config?.outcome;
  useEffect(() => {
    if (!activeDataset || !outcomeVariableId) return;
    if (!activeDataset.variables.some((v) => v.id === outcomeVariableId)) return;
    setGlobeMetricId(outcomeVariableId);
  }, [activeDataset, outcomeVariableId]);

  const resetDatasetScopedState = useCallback((dataset: Dataset) => {
    setIncludedIds(new Set(dataset.countries.map((c) => c.id)));
    setSelectedCountryId(null);
    setGlobeMetricId(getCoreVariables(dataset)[0]?.id ?? dataset.variables[0]?.id ?? '');
    setManualEdits({});
    setStrategy('mrv');
    setSelectedPath('all');
    setPathFocusNonce((n) => n + 1);
  }, []);

  const handleDatasetChange = useCallback(
    (key: DatasetKey) => {
      const next =
        key === 'global' ? globalDataset : key === 'lipset' ? lipsetDataset : customDataset;
      if (!next) return;
      setDatasetKey(key);
      resetDatasetScopedState(next);
    },
    [globalDataset, lipsetDataset, customDataset, resetDatasetScopedState],
  );

  const handleStepChange = useCallback((next: StepId) => {
    setStep(next);
    // 进入分析工作舱时自动收回 3D 地球，保证工作台完整可见
    if (next !== 1) setViewMode('3d');
    if (next === 4) {
      setSelectedCountryId(null);
      setPathFocusNonce((n) => n + 1);
    }
  }, []);

  const handleViewModeChange = useCallback(
    (mode: ViewMode) => {
      setViewMode(mode);
      // 步骤 ④ 支持自由切换 3D / 2D 展平观看路径弧线；步骤 ②③ 展平回到全屏步骤 ①
      if (mode === '2d' && (step === 2 || step === 3)) setStep(1);
    },
    [step],
  );

  const handleProjectPath = useCallback((pathIndex: number) => {
    setSelectedPath(pathIndex);
    setPathFocusNonce((n) => n + 1);
    setSelectedCountryId(null);
    setViewMode('3d');
    setStep(4);
  }, []);

  const handleSelectPath = useCallback((selection: PathSelection) => {
    setSelectedPath(selection);
    setPathFocusNonce((n) => n + 1);
    setSelectedCountryId(null);
  }, []);

  const handleFocusCountry = useCallback((countryId: string) => {
    setSelectedCountryId(countryId);
  }, []);

  const qcaSolution = qca.selectedSolution;

  const effectivePathSelection = useMemo<PathSelection>(() => {
    if (selectedPath === 'all') return 'all';
    if (!qcaSolution) return 'all';
    if (selectedPath >= 0 && selectedPath < qcaSolution.paths.length) return selectedPath;
    return qcaSolution.paths.length > 0 ? 0 : 'all';
  }, [selectedPath, qcaSolution]);

  const highlightPathCases = useMemo<PathHighlightCase[]>(() => {
    if (step !== 4 || !qcaSolution || !qca.result || !qca.config) return [];
    const projected = buildProjectedCases(
      qcaSolution,
      effectivePathSelection,
      qca.result.calibratedCases,
      qca.config.conditions,
    );
    return projected.map((item) => ({
      countryId: item.countryId,
      membership: item.membership,
      color: item.color,
    }));
  }, [step, qcaSolution, qca.result, qca.config, effectivePathSelection]);

  const pathFocusTarget = useMemo<FocusTarget | null>(() => {
    if (step !== 4 || highlightPathCases.length === 0 || !activeDataset || !qcaSolution) {
      return null;
    }
    const key = `${effectivePathSelection}:${qcaSolution.type}:${qcaSolution.paths
      .map((p) => p.term)
      .join('|')}:${pathFocusNonce}`;
    return computeFocusTarget(
      highlightPathCases.map((c) => c.countryId),
      activeDataset.countries,
      key,
    );
  }, [
    step,
    highlightPathCases,
    activeDataset,
    qcaSolution,
    effectivePathSelection,
    pathFocusNonce,
  ]);

  // 步骤 ④ 底栏路径图例：圆点 + H1 / H2 文字
  const pathLegend = useMemo(() => {
    if (step !== 4 || !qcaSolution) return [];
    const indices =
      effectivePathSelection === 'all'
        ? qcaSolution.paths.map((_, index) => index)
        : [effectivePathSelection];
    return indices
      .filter((index) => qcaSolution.paths[index])
      .map((index) => ({
        code: `H${index + 1}`,
        color: pathColor(index),
        title: inferPathTitle(qcaSolution.paths[index], index),
      }));
  }, [step, qcaSolution, effectivePathSelection]);

  const triggerCsvImport = useCallback(() => {
    const el = fileInputRef.current;
    if (!el) return;
    el.value = '';
    el.click();
  }, []);

  const handleCsvFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const dataset = parseCsvDataset(text, file.name);
        setCustomDataset(dataset);
        setDatasetKey('custom');
        resetDatasetScopedState(dataset);
        setToast({
          message: `已导入 ${file.name}：${dataset.countries.length} 行 · ${dataset.variables.length} 个数值变量`,
          tone: 'success',
        });
      } catch (err) {
        setToast({
          message: `CSV 导入失败：${err instanceof Error ? err.message : '格式无法解析'}`,
          tone: 'error',
        });
      }
    },
    [resetDatasetScopedState],
  );

  const handleToggleInclude = useCallback((countryId: string) => {
    setIncludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(countryId)) next.delete(countryId);
      else next.add(countryId);
      return next;
    });
  }, []);

  const handleToggleAll = useCallback(
    (include: boolean) => {
      if (!activeDataset) return;
      setIncludedIds(include ? new Set(activeDataset.countries.map((c) => c.id)) : new Set());
    },
    [activeDataset],
  );

  const handleEditCell = useCallback((countryId: string, variableId: string, value: number) => {
    setManualEdits((prev) => ({
      ...prev,
      [countryId]: { ...(prev[countryId] ?? {}), [variableId]: value },
    }));
  }, []);

  const handleResetEdits = useCallback(() => {
    setManualEdits({});
  }, []);

  const handleClearEdit = useCallback((countryId: string, variableId: string) => {
    setManualEdits((prev) => {
      const row = prev[countryId];
      if (!row || !(variableId in row)) return prev;
      const nextRow = { ...row };
      delete nextRow[variableId];
      const next = { ...prev };
      if (Object.keys(nextRow).length === 0) delete next[countryId];
      else next[countryId] = nextRow;
      return next;
    });
  }, []);

  if (status === 'loading') {
    return (
      <div className="flex h-screen w-screen items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_50%_45%,#FAF8F3_0%,#F1EDE4_100%)] text-ink">
        <div className="glass-panel animate-fade-in flex flex-col items-center gap-3 rounded-2xl px-8 py-7 text-center">
          <div className="relative h-12 w-12">
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-pine/20 border-t-pine" />
            <div className="absolute inset-2 rounded-full border border-navy/30 bg-navy/[0.06]" />
          </div>
          <div>
            <div className="text-base font-semibold tracking-tight">
              Poli<span className="text-pine">QCA</span>
            </div>
            <p className="mt-1 text-xs text-muted">正在载入本地离线数据快照与 COBE 地球引擎…</p>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'error' || !activeDataset || !activeMetricDef) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[radial-gradient(circle_at_50%_45%,#FAF8F3_0%,#F1EDE4_100%)] p-6 text-ink">
        <div className="glass-panel max-w-md rounded-2xl p-6 text-center">
          <AlertTriangle size={26} className="mx-auto text-clay" />
          <h1 className="mt-3 text-base font-semibold">离线数据加载失败</h1>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            {loadError || '未能读取 public/data/policy_snapshot.json，请检查本地静态资源是否存在。'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-full border border-pine/35 bg-pine/10 px-4 py-1.5 text-xs font-medium text-pine transition-colors hover:bg-pine/15"
          >
            重新载入
          </button>
        </div>
      </div>
    );
  }

  // 呼吸式视口：步骤 ① 100% 居中；步骤 ④ 地球占左侧 64%，右侧路径面板 36%
  const centerVw = step === 4 ? 32 : 50;
  const globeOffsetX = -((50 - centerVw) / 100) * viewport.width;
  const showGlobe = step === 1 || step === 4;
  // 底部指标栏：位于地球可用视口底部居中（右侧抽屉 / 分屏面板展开时自动跟随避让）
  const toolbarCenterPx =
    step === 1
      ? selectedCountry
        ? Math.max(220, (16 + 280 + (viewport.width - 16 - 360)) / 2)
        : viewport.width / 2
      : (centerVw / 100) * viewport.width;
  const activeDatasetKey = `${activeDataset.key}:${activeDataset.id}`;

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[radial-gradient(circle_at_50%_45%,#FAF8F3_0%,#F1EDE4_100%)] text-ink">
      {/* 底层：仅在步骤 ①（全屏）与步骤 ④（左侧 64%）展示 COBE 地球 */}
      {showGlobe && (
        <PolicyGlobe3D
          countries={activeDataset.countries}
          includedIds={includedIds}
          selectedCountryId={selectedCountryId}
          activeMetricId={activeMetricDef.id}
          metricDef={activeMetricDef}
          width={viewport.width}
          height={viewport.height}
          offsetX={globeOffsetX}
          flattened={viewMode === '2d'}
          viewStep={step}
          highlightPathCases={step === 4 ? highlightPathCases : null}
          focusTarget={step === 4 ? pathFocusTarget : null}
          onSelectCountry={setSelectedCountryId}
          onRenderingChange={setGlobeRendering}
          onFallbackChange={setGlobeFallback}
        />
      )}

      {/* 底部悬浮着色指标栏 + 渲染状态 */}
      {showGlobe && (
        <div
          className="pointer-events-none absolute bottom-4 z-20 -translate-x-1/2 transition-[left] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          data-globe-toolbar
          style={{ left: `${toolbarCenterPx}px` }}
        >
          <GlobeToolbar
            dataset={activeDataset}
            activeMetricId={activeMetricDef.id}
            onChangeMetric={setGlobeMetricId}
            compact={step !== 1}
            rendering={globeRendering}
            pathLegend={step === 4 ? pathLegend : []}
          />
        </div>
      )}

      <FloatingHeader
        datasetKey={datasetKey}
        datasets={{
          global: globalDataset as Dataset,
          lipset: lipsetDataset as Dataset,
          custom: customDataset,
        }}
        step={step}
        viewMode={viewMode}
        globeFallback={globeFallback}
        onDatasetChange={handleDatasetChange}
        onImportCsvClick={triggerCsvImport}
        onStepChange={handleStepChange}
        onViewModeChange={handleViewModeChange}
        onOpenCompliance={() => setComplianceOpen(true)}
      />

      {/* 步骤 ①：左侧样本池 + 右侧国家抽屉 */}
      {step === 1 && (
        <SamplePoolSidebar
          key={`sidebar-${activeDatasetKey}`}
          dataset={activeDataset}
          includedIds={includedIds}
          selectedCountryId={selectedCountryId}
          activeMetricId={activeMetricDef.id}
          metricDef={activeMetricDef}
          onToggleInclude={handleToggleInclude}
          onToggleAll={handleToggleAll}
          onSelectCountry={setSelectedCountryId}
        />
      )}

      {step === 1 && selectedCountry && (
        <CountryDrawer
          key={`drawer-${selectedCountry.id}`}
          country={selectedCountry}
          dataset={activeDataset}
          activeMetricId={activeMetricDef.id}
          included={includedIds.has(selectedCountry.id)}
          onClose={() => setSelectedCountryId(null)}
          onToggleInclude={handleToggleInclude}
        />
      )}

      {/* 步骤 ②：居中宽敞清洗编码工作台（底层保留柔和淡化米白画布） */}
      {step === 2 && (
        <div className="absolute inset-x-0 bottom-5 top-[84px] z-30 flex justify-center px-4">
          <div className="h-full w-[92%] max-w-[1280px] animate-slide-in-right">
            <DataCleaner
              dataset={activeDataset}
              includedIds={includedIds}
              selectedCountryId={selectedCountryId}
              activeMetricId={activeMetricDef.id}
              strategy={strategy}
              manualEdits={manualEdits}
              onStrategyChange={setStrategy}
              onEditCell={handleEditCell}
              onClearEdit={handleClearEdit}
              onResetEdits={handleResetEdits}
              onSelectCountry={setSelectedCountryId}
              onImportCsvClick={triggerCsvImport}
            />
          </div>
        </div>
      )}

      {/* 步骤 ③：居中宽敞 QCA 透明分析工作台 */}
      {step === 3 && (
        <div className="absolute inset-x-0 bottom-5 top-[84px] z-30 flex justify-center px-4">
          <div className="h-full w-[92%] max-w-[1280px] animate-slide-in-right">
            <QcaWorkflow
              key={`qca-${activeDatasetKey}`}
              analysis={qca}
              onProjectPath={handleProjectPath}
            />
          </div>
        </div>
      )}

      {/* 步骤 ④：右侧 36% 组态路径卡片栈（左侧 64% COBE 地球主舞台） */}
      {step === 4 && (
        <div className="absolute bottom-4 right-4 top-[84px] z-30 w-[36%] min-w-[400px] max-w-[560px] animate-slide-in-right max-md:left-3 max-md:w-auto max-md:min-w-0">
          <PathProjectionPanel
            analysis={qca}
            selectedPath={effectivePathSelection}
            onSelectPath={handleSelectPath}
            onFocusCountry={handleFocusCountry}
            focusedCountryId={selectedCountryId}
          />
        </div>
      )}

      <ComplianceModal
        open={complianceOpen}
        onClose={() => setComplianceOpen(false)}
        dataset={activeDataset}
      />

      {/* 导入 / 操作反馈 */}
      {toast && (
        <div className="animate-fade-in-up absolute left-1/2 top-[84px] z-[60] flex -translate-x-1/2 items-center gap-2 rounded-full border border-line bg-[#FDFBF7]/95 px-3.5 py-2 text-xs text-ink shadow-[0_8px_28px_rgba(30,36,43,0.08)]">
          {toast.tone === 'success' ? (
            <CheckCircle2 size={14} className="text-pine" />
          ) : (
            <AlertTriangle size={14} className="text-clay" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="关闭提示"
            className="ml-1 text-muted transition-colors hover:text-ink"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={handleCsvFile}
      />
    </div>
  );
}
