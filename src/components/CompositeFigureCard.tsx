/**
 * 步骤 ③「组态求解与稳健性」内嵌卡片：
 * 纯白纸面实时渲染 Elsevier / DSS 风格双子图复合边际分布 SVG，
 * 右上角提供放大预览、下载 SVG 与下载 3× PNG 三个轻量按钮。
 */

import { useEffect, useMemo, useState } from 'react';
import { Download, Image as ImageIcon, Layers, Loader2, Maximize2 } from 'lucide-react';
import {
  buildCompositeFigureSvg,
  type CompositeFigureParams,
} from '../utils/compositeFigureExporter';
import { downloadBlob, downloadText, svgToPngBlob } from '../utils/exporters';
import CompositeFigureModal from './CompositeFigureModal';

interface CompositeFigureCardProps {
  params: CompositeFigureParams;
  filenameStem?: string;
}

export default function CompositeFigureCard({
  params,
  filenameStem = 'poliqca_composite_figure',
}: CompositeFigureCardProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busyPng, setBusyPng] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const built = useMemo(() => {
    try {
      return buildCompositeFigureSvg(params);
    } catch {
      return null;
    }
  }, [params]);

  const inlineSvg = useMemo(
    () => (built ? built.svg.replace(/^<\?xml[^>]*\?>\s*/, '') : ''),
    [built],
  );

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const handleDownloadSvg = () => {
    if (!built) return;
    try {
      downloadText(`${filenameStem}.svg`, built.svg, 'image/svg+xml;charset=utf-8');
      setNotice({
        message: `SVG 已导出（${Math.round(built.width)}×${Math.round(built.height)}）`,
        tone: 'success',
      });
    } catch (err) {
      setNotice({
        message: `SVG 导出失败：${err instanceof Error ? err.message : '未知错误'}`,
        tone: 'error',
      });
    }
  };

  const handleDownloadPng = async () => {
    if (!built || busyPng) return;
    setBusyPng(true);
    try {
      const blob = await svgToPngBlob(built.svg, built.width, built.height, 3);
      downloadBlob(blob, `${filenameStem}.png`);
      setNotice({
        message: `3× PNG 已导出（${Math.round(built.width * 3)}×${Math.round(built.height * 3)}）`,
        tone: 'success',
      });
    } catch (err) {
      setNotice({
        message: `PNG 导出失败：${err instanceof Error ? err.message : '未知错误'}`,
        tone: 'error',
      });
    } finally {
      setBusyPng(false);
    }
  };

  const actionBtn =
    'inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-[#FAF8F3] px-3 py-1.5 text-[12px] font-medium text-[#4E5A64] transition-colors hover:border-pine/40 hover:text-pine disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <>
      <div
        className="rounded-xl border border-[#E5E0D5] bg-[#FFFFFF] shadow-[0_8px_24px_rgba(30,36,43,0.05)]"
        data-composite-figure-card
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE4] px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-2 text-[15px] font-semibold text-ink">
              <Layers size={15} className="text-pine" />
              组态充分性与边际分布复合图
            </span>
            <span className="rounded-full border border-[#EAE5DA] bg-[#FAF8F3] px-2.5 py-1 text-xs text-muted">
              Elsevier / DSS 风格 · 1680 × 780 · 随参数实时更新
            </span>
            {notice && (
              <span
                data-composite-notice
                className={`rounded-full px-2.5 py-1 text-xs ${
                  notice.tone === 'success'
                    ? 'border border-pine/25 bg-pine/5 text-pine'
                    : 'border border-[#C47335]/30 bg-[#C47335]/5 text-[#9A5A29]'
                }`}
              >
                {notice.message}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-composite-open-modal
              onClick={() => setPreviewOpen(true)}
              disabled={!built}
              className={actionBtn}
            >
              <Maximize2 size={12} />
              放大预览
            </button>
            <button
              type="button"
              data-composite-card-download-svg
              onClick={handleDownloadSvg}
              disabled={!built}
              className={actionBtn}
            >
              <Download size={12} />
              下载 SVG
            </button>
            <button
              type="button"
              data-composite-card-download-png
              onClick={handleDownloadPng}
              disabled={!built || busyPng}
              className={actionBtn}
            >
              {busyPng ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />}
              {busyPng ? '生成 3× PNG…' : '下载 3× PNG'}
            </button>
          </div>
        </div>
        <div className="bg-[#FFFFFF] px-4 py-4 sm:px-5 sm:py-5">
          {built ? (
            <div
              data-composite-inline-svg
              className="bg-white [&_svg]:block [&_svg]:h-auto [&_svg]:w-full"
              dangerouslySetInnerHTML={{ __html: inlineSvg }}
            />
          ) : (
            <div className="px-4 py-14 text-center text-sm text-muted">
              当前参数下暂无法生成复合边际分布图，请检查有效案例与路径结果。
            </div>
          )}
        </div>
      </div>

      <CompositeFigureModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        params={params}
        filenameStem={filenameStem}
        onNotify={(message, tone) => setNotice({ message, tone: tone ?? 'success' })}
      />
    </>
  );
}
