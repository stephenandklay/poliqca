/**
 * 轻量 BYOK AI 设置弹窗：
 * 仅保存到浏览器 localStorage，内置 DeepSeek / 豆包 / 通义千问 OpenAI 兼容 Base URL 预设。
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, KeyRound, Lock, Trash2, X } from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  clearAiSettings,
  defaultAiSettings,
  loadAiSettings,
  saveAiSettings,
  type AiSettings,
} from '../utils/aiClient';

interface AiSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (settings: AiSettings) => void;
}

export default function AiSettingsModal({ open, onClose, onSaved }: AiSettingsModalProps) {
  const [draft, setDraft] = useState<AiSettings>(() => loadAiSettings());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(loadAiSettings());
    setError(null);
    setNotice(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const applyPreset = (providerId: string) => {
    const preset = AI_PROVIDER_PRESETS.find((item) => item.id === providerId);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      providerId: preset.id,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
    }));
    setError(null);
  };

  const handleSave = () => {
    const baseUrl = draft.baseUrl.trim();
    const model = draft.model.trim();
    const apiKey = draft.apiKey.trim();
    if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
      setError('请填写以 http:// 或 https:// 开头的 OpenAI 兼容 Base URL。');
      return;
    }
    if (!model) {
      setError('请填写模型名称（如 deepseek-chat / qwen-plus）。');
      return;
    }
    const next: AiSettings = {
      providerId: draft.providerId,
      baseUrl,
      apiKey,
      model,
    };
    saveAiSettings(next);
    onSaved?.(next);
    onClose();
  };

  const handleClear = () => {
    clearAiSettings();
    const fallback = defaultAiSettings();
    setDraft(fallback);
    setError(null);
    setNotice('已清除本地保存的 AI 配置；离线编码示例仍可继续使用。');
    onSaved?.(fallback);
  };

  const modal = (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#1E242B]/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI 辅助设置（BYOK）"
      data-ai-settings-modal
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="animate-fade-in-up flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-[#FDFBF7] shadow-[0_24px_64px_rgba(30,36,43,0.18)]">
        <div className="flex items-start justify-between gap-3 border-b border-[#EAE5DA] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-pine/25 bg-pine/10 text-pine">
              <KeyRound size={17} />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight text-ink">
                AI 辅助设置（BYOK）
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                兼容 OpenAI /chat/completions 协议 · 可选配置
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭 AI 设置"
            className="rounded-full border border-line bg-ivory p-1.5 text-muted transition-colors hover:border-coast hover:text-ink"
          >
            <X size={14} />
          </button>
        </div>

        <div className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="flex items-start gap-2 rounded-lg border border-pine/25 bg-pine/[0.06] px-3 py-2.5 text-[12px] leading-relaxed text-pine">
            <Lock size={13} className="mt-0.5 shrink-0" />
            <span>
              API Key 仅保存在当前浏览器的 localStorage，不会上传至任何 PoliQCA 后端；AI
              请求由浏览器直接发往您选择的服务商。不填写 Key 也可使用离线编码示例与本地机制摘要。
            </span>
          </div>

          <div>
            <div className="text-[12px] font-semibold uppercase tracking-wider text-muted">
              服务商快捷预设
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {AI_PROVIDER_PRESETS.map((preset) => {
                const active = draft.providerId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-ai-preset={preset.id}
                    onClick={() => applyPreset(preset.id)}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-all ${
                      active
                        ? 'border-pine/40 bg-pine/[0.08] shadow-[0_0_0_2px_rgba(27,107,86,0.08)]'
                        : 'border-[#E5E0D5] bg-[#FFFFFF] hover:border-pine/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-ink">{preset.label}</span>
                      {active && <Check size={13} className="text-pine" />}
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-muted">{preset.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="text-[12px] font-medium text-muted">Base URL</span>
            <input
              type="url"
              data-ai-base-url
              value={draft.baseUrl}
              onChange={(event) => setDraft((prev) => ({ ...prev, baseUrl: event.target.value }))}
              placeholder="https://api.deepseek.com/v1"
              spellCheck={false}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 text-[13px] text-ink outline-none transition-colors focus:border-pine/50"
            />
          </label>

          <label className="block">
            <span className="text-[12px] font-medium text-muted">模型名称</span>
            <input
              type="text"
              data-ai-model
              value={draft.model}
              onChange={(event) => setDraft((prev) => ({ ...prev, model: event.target.value }))}
              placeholder="deepseek-chat / qwen-plus / 推理接入点 ID"
              spellCheck={false}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 text-[13px] text-ink outline-none transition-colors focus:border-pine/50"
            />
          </label>

          <label className="block">
            <span className="text-[12px] font-medium text-muted">API Key</span>
            <input
              type="password"
              data-ai-key
              value={draft.apiKey}
              onChange={(event) => setDraft((prev) => ({ ...prev, apiKey: event.target.value }))}
              placeholder="sk-...（仅存本机浏览器）"
              autoComplete="off"
              spellCheck={false}
              className="mt-1.5 h-10 w-full rounded-lg border border-[#E5E0D5] bg-[#FFFFFF] px-3 text-[13px] text-ink outline-none transition-colors focus:border-pine/50"
            />
            <span className="mt-1 block text-[11px] leading-relaxed text-muted">
              支持任意 OpenAI 兼容接口；若遇到浏览器 CORS 限制，请改用支持浏览器直连的服务商。
            </span>
          </label>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-clay/30 bg-clay/[0.07] px-3 py-2 text-[12px] leading-relaxed text-clay"
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              role="status"
              className="rounded-lg border border-pine/25 bg-pine/[0.06] px-3 py-2 text-[12px] leading-relaxed text-pine"
            >
              {notice}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE5DA] bg-[#FAF8F3] px-5 py-3">
          <button
            type="button"
            data-ai-clear
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#FFFFFF] px-3 py-1.5 text-[12px] font-medium text-muted transition-colors hover:border-clay/40 hover:text-clay"
          >
            <Trash2 size={12} />
            清除本地配置
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-line bg-[#FFFFFF] px-3.5 py-1.5 text-[13px] font-medium text-muted transition-colors hover:border-coast hover:text-ink"
            >
              取消
            </button>
            <button
              type="button"
              data-ai-save
              onClick={handleSave}
              className="rounded-full border border-pine/35 bg-pine px-4 py-1.5 text-[13px] font-semibold text-paper shadow-sm transition-colors hover:brightness-110"
            >
              保存设置
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
