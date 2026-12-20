/**
 * 顶刊复合边际分布图预览与下载弹窗：
 * 预览 1680 × 780 纯白画布 SVG，并支持一键下载 SVG 矢量与 3× 出版级 PNG。
 */

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Image as ImageIcon, Loader2, X } from 'lucide-react';
import {
  buildCompositeFigureSvg,
  type CompositeFigureParams,
} from '../utils/compositeFigureExporter';
import { downloadBlob, downloadText, svgToPngBlob } from '../utils/exporters';

interface CompositeFigureModalProps {
  open: boolean;
  onClose: () => void;
  params: CompositeFigureParams;
  filenameStem?: string;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

export default function CompositeFigureModal({
  open,
  onClose,
  params,
  filenameStem = 'poliqca_composite_figure',
  onNotify,
}: CompositeFigureModalProps) {
  const [busy, setBusy] = useState<'svg' | 'png' | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');

  const built = useMemo(() => {
    if (!open) return null;
    try {
      return buildCompositeFigureSvg(params);
    } catch {
      return null;
    }
  }, [open, params]);

  useEffect(() => {
    if (!open || !built) {
      setPreviewUrl('');
      return;
    }
    const blob = new Blob([built.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [open, built]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleDownloadSvg = () => {
    if (!built) return;
    try {
      downloadText(`${filenameStem}.svg`, built.svg, 'image/svg+xml;charset=utf-8');
      onNotify?.(
        `顶刊复合图 SVG 已导出（${Math.round(built.width)}×${Math.round(built.height)}）`,
        'success',
      );
    } catch (err) {
      onNotify?.(
        `复合图 SVG 导出失败：${err instanceof Error ? err.message : '未知错误'}`,
        'error',
      );
    }
  };

  const handleDownloadPng = async () => {
    if (!built || busy) return;
    setBusy('png');
    try {
      const blob = await svgToPngBlob(built.svg, built.width, built.height, 3);
      downloadBlob(blob, `${filenameStem}.png`);
      onNotify?.(
        `顶刊复合图 3× 出版级 PNG 已导出（${Math.round(built.width * 3)}×${Math.round(built.height * 3)}）`,
        'success',
      );
    } catch (err) {
      onNotify?.(
        `复合图 PNG 导出失败：${err instanceof Error ? err.message : '未知错误'}`,
        'error',
      );
    } finally {
      setBusy(null);
    }
  };

  const actionBtn =
    'inline-flex items-center gap-1.5 rounded-full border border-[#E5E0D5] bg-[#FAF8F3] px-3 py-1.5 text-[12px] font-medium text-[#4E5A64] transition-colors hover:border-pine/40 hover:text-pine disabled:cursor-not-allowed disabled:opacity-50';

  return createPortal(
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-[#1E242B]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="顶刊复合图预览"
      data-composite-preview
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="animate-fade-in-up flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-[#FDFBF7] shadow-[0_24px_64px_rgba(30,36,43,0.18)]">
        <div className="flex items-start justify-between gap-3 border-b border-[#EAE5DA] px-5 py-4">
          <div>
            <h3 className="text-[15px] font-semibold tracking-tight text-ink">
              顶刊复合边际分布图预览
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              Elsevier / DSS 风格双子图 · 1680 × 780 纯白画布 · 学术衬线体 · SVG 矢量 / 3×
              出版级 PNG（5040 × 2340）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭复合图预览"
            className="rounded-full border border-line bg-ivory p-1.5 text-muted transition-colors hover:border-coast hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-auto border-b border-[#EAE5DA] bg-[#FFFFFF] p-4">
          {built && previewUrl ? (
            <img
              src={previewUrl}
              alt="顶刊双子图复合边际分布预览"
              data-composite-preview-img
              className="block w-full min-w-[960px]"
            />
          ) : (
            <div className="px-4 py-16 text-center text-sm text-muted">
              当前参数下暂无法生成复合边际分布图，请检查有效案例与路径结果。
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAF8F3] px-5 py-3">
          <span className="text-[11px] leading-relaxed text-muted">
            所有统计量、KDE 曲线与 CE-FDH 上限线均基于当前真实校准案例实时计算。
          </span>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              data-composite-download-svg
              onClick={handleDownloadSvg}
              disabled={!built || busy === 'png'}
              className={actionBtn}
            >
              <Download size={12} />
              下载 SVG
            </button>
            <button
              type="button"
              data-composite-download-png
              onClick={handleDownloadPng}
              disabled={!built || busy !== null}
              className={actionBtn}
            >
              {busy === 'png' ? <Loader2 size={12} className="animate-spin" /> : <ImageIcon size={12} />}
              {busy === 'png' ? '生成 3× PNG…' : '下载 3× PNG'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-pine/35 bg-pine px-3.5 py-1.5 text-[12px] font-semibold text-paper shadow-sm transition-colors hover:brightness-110"
            >
              关闭
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
