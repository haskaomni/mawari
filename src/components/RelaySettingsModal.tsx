import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plug,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { ImageApiMode, RelayConfig, VideoAdapterPreset, VideoResolution } from '../types/asset';
import {
  RELAY_CHANNEL_PRESETS,
  VIDEO_ADAPTER_PRESETS,
  VIDEO_MODEL_SUGGESTIONS,
  applyVideoAdapterPreset,
  doesConfigSupportLastFrame,
  getDefaultRelayConfig,
  saveRelayConfig,
} from '../services/relayConfig';
import {
  type RelayModelOption,
  fetchRelayModels,
  testRelayConnection,
} from '../services/relayClient';
import { useI18n } from '../i18n';

interface RelaySettingsModalProps {
  open: boolean;
  config: RelayConfig;
  onClose: () => void;
  onSave: (cfg: RelayConfig) => void;
}

export const RelaySettingsModal: React.FC<RelaySettingsModalProps> = ({
  open,
  config,
  onClose,
  onSave,
}) => {
  const { t } = useI18n();
  const [draft, setDraft] = useState<RelayConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isFetchingModels, setIsFetchingModels] = useState(false);
  const [models, setModels] = useState<RelayModelOption[]>([]);
  const [modelFilter, setModelFilter] = useState('');
  const [modelPickTarget, setModelPickTarget] = useState<'image' | 'edit' | 'video'>('video');

  useEffect(() => {
    if (open) {
      setDraft(config);
      setTestResult(null);
    }
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const supportsLastFrame = doesConfigSupportLastFrame(draft);

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testRelayConnection(draft);
      setTestResult({ ok: true, msg: res.message });
    } catch (err: any) {
      setTestResult({ ok: false, msg: err?.message || t('relay.testFailed') });
    } finally {
      setIsTesting(false);
    }
  };

  const handleFetchModels = async () => {
    setIsFetchingModels(true);
    setTestResult(null);
    try {
      const list = await fetchRelayModels(draft);
      setModels(list);
      if (list.length === 0) {
        setTestResult({ ok: false, msg: t('relay.fetchEmpty') });
      }
    } catch (err: any) {
      setTestResult({ ok: false, msg: err?.message || t('relay.fetchFailed') });
    } finally {
      setIsFetchingModels(false);
    }
  };

  const handleSave = () => {
    saveRelayConfig(draft);
    onSave(draft);
    onClose();
  };

  const handleReset = () => {
    const def = getDefaultRelayConfig();
    setDraft(def);
    setTestResult(null);
  };

  const filteredModels = modelFilter.trim()
    ? models.filter((m) => m.id.toLowerCase().includes(modelFilter.trim().toLowerCase()))
    : models;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#1E2B4F]/45 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl h-[94dvh] sm:h-auto sm:max-h-[92dvh] rounded-t-2xl sm:rounded-2xl border border-[#DFD9CE] bg-[#FAF8F4] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#E5E0D6] bg-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#E5F4F1] text-[#1A7F74] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-[#1E2B4F] truncate">
                {t('relay.title')}
              </h2>
              <p className="text-[11px] text-[#7A746C] truncate">
                {t('relay.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('creator.closeBtn')}
            className="p-1.5 rounded-lg text-[#7A746C] hover:bg-[#EFECE4] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scroll Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-4 sm:p-5 space-y-4">
          {/* Quick Presets */}
          <div>
            <div className="text-xs font-bold text-[#1E2B4F] mb-2">{t('relay.templatesTitle')}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {RELAY_CHANNEL_PRESETS.map((preset) => {
                const active =
                  preset.baseUrl &&
                  draft.baseUrl.replace(/\/+$/, '') === preset.baseUrl.replace(/\/+$/, '');
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      if (preset.id === 'custom') {
                        setDraft((d) => ({ ...d, baseUrl: '' }));
                      } else {
                        setDraft((d) =>
                          applyVideoAdapterPreset(
                            {
                              ...d,
                              baseUrl: preset.baseUrl,
                              imageModel: preset.imageModel,
                              imageEditModel: preset.imageEditModel,
                              videoModel: preset.videoModel,
                            },
                            preset.videoAdapterPreset
                          )
                        );
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? 'border-[#1A7F74] bg-[#E5F4F1]/60'
                        : 'border-[#E5E0D6] bg-white hover:border-[#1A7F74]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-[#1E2B4F]">{preset.label}</span>
                      <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-[#F3F0E8] text-[#1A7F74]">
                        {preset.badge}
                      </span>
                    </div>
                    <p className="text-[10px] text-[#7A746C] mt-1 leading-snug">{preset.hint}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Credentials */}
          <div className="rounded-2xl border border-[#E5E0D6] bg-white p-4 space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[#1E2B4F]">{t('relay.baseUrlLabel')}</label>
              <input
                type="url"
                value={draft.baseUrl}
                onChange={(e) => setDraft((d) => ({ ...d, baseUrl: e.target.value }))}
                placeholder="https://your-relay.example.com/v1"
                className="w-full h-9 px-3 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] text-xs font-mono-num text-[#1E2B4F] focus:border-[#1A7F74] focus:bg-white focus:outline-none"
              />
              <p className="text-[10px] text-[#8C867D]">{t('relay.baseUrlHint')}</p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-xs font-bold text-[#1E2B4F]">{t('relay.apiKeyLabel')}</label>
                <a
                  href="https://vibeshell.ai/relay/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#1A7F74]/25 bg-[#E5F4F1] hover:bg-[#1A7F74]/15 px-2 py-0.5 text-[11px] font-semibold text-[#1A7F74] transition"
                >
                  {t('relay.freeQuota')}
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="relative">
                <input
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  value={draft.apiKey}
                  onChange={(e) => setDraft((d) => ({ ...d, apiKey: e.target.value }))}
                  placeholder="sk-..."
                  className="w-full h-9 pl-3 pr-9 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] text-xs font-mono-num text-[#1E2B4F] focus:border-[#1A7F74] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8C867D] hover:text-[#1E2B4F] cursor-pointer"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <p className="text-[10px] text-[#8C867D]">{t('relay.apiKeyHint')}</p>
            </div>
          </div>

          {/* Models Section */}
          <div className="rounded-2xl border border-[#E5E0D6] bg-white p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-xs font-extrabold text-[#1E2B4F]">{t('relay.modelsTitle')}</h3>
              <button
                type="button"
                disabled={isFetchingModels}
                onClick={handleFetchModels}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] hover:border-[#1A7F74] text-[11px] font-semibold text-[#1E2B4F] cursor-pointer disabled:opacity-50"
              >
                {isFetchingModels ? (
                  <Loader2 className="w-3 h-3 animate-spin text-[#1A7F74]" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                {t('relay.fetchModels')}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#4C4843]">{t('relay.imageModel')}</label>
                <input
                  type="text"
                  value={draft.imageModel}
                  onChange={(e) => setDraft((d) => ({ ...d, imageModel: e.target.value }))}
                  placeholder="google/gemini-nano-banana-3"
                  className="w-full h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-xs font-mono-num focus:border-[#1A7F74] focus:bg-white focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-[#4C4843]">
                  {t('relay.imageEditModel')}
                </label>
                <input
                  type="text"
                  value={draft.imageEditModel}
                  onChange={(e) => setDraft((d) => ({ ...d, imageEditModel: e.target.value }))}
                  placeholder={t('relay.imageEditPlaceholder')}
                  className="w-full h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-xs font-mono-num focus:border-[#1A7F74] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-[#6D675F]">{t('relay.imageProtocol')}</span>
              {(
                [
                  { id: 'auto', label: t('relay.protocolAuto') },
                  { id: 'images', label: '/images/*' },
                  { id: 'chat', label: '/chat/completions' },
                ] as Array<{ id: ImageApiMode; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraft((d) => ({ ...d, imageApiMode: opt.id }))}
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold border cursor-pointer transition ${
                    draft.imageApiMode === opt.id
                      ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                      : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#6D675F]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-[#F0ECE3] space-y-2">
              <label className="text-[11px] font-bold text-[#4C4843] block">
                {t('relay.videoModelLabel')}
              </label>
              <input
                type="text"
                value={draft.videoModel}
                onChange={(e) => setDraft((d) => ({ ...d, videoModel: e.target.value }))}
                placeholder="muse/muse-video-2.0"
                className="w-full h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-xs font-mono-num focus:border-[#1A7F74] focus:bg-white focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {VIDEO_MODEL_SUGGESTIONS.map((m) => {
                  const active = draft.videoModel === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, videoModel: m.id }))}
                      title={m.priceHint}
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-mono-num transition cursor-pointer ${
                        active
                          ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74] font-bold'
                          : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#5D5851] hover:border-[#1A7F74]/40'
                      }`}
                    >
                      {m.label}
                      {m.lastFrameHint === 'yes' && ' ★'}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-[#8C867D]">{t('relay.videoModelStarHint')}</p>

              <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-[#6D675F]">{t('relay.defaultResolution')}</span>
                  {(['720p', '1080p'] as VideoResolution[]).map((res) => (
                    <button
                      key={res}
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, videoResolution: res }))}
                      className={`px-2.5 py-0.5 rounded-md text-[10.5px] font-bold border cursor-pointer transition ${
                        draft.videoResolution === res
                          ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                          : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#6D675F]'
                      }`}
                    >
                      {res}
                    </button>
                  ))}
                </div>
                <span className="text-[10px] text-[#8C867D]">{t('relay.resolutionHint')}</span>
              </div>
            </div>

            {/* Video Adapter Preset */}
            <div className="pt-2 border-t border-[#F0ECE3] space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="text-[11px] font-bold text-[#4C4843]">{t('relay.adapterFormat')}</label>
                {!supportsLastFrame && (
                  <span className="text-[10px] font-semibold text-[#B45309] bg-[#FEF3C7] px-2 py-0.5 rounded">
                    {t('relay.noLastFrameWarn')}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'json-first-last', label: t('relay.adapterJsonFirstLast') },
                    { id: 'json-images-array', label: t('relay.adapterJsonArray') },
                    { id: 'openai-multipart', label: t('relay.adapterMultipart') },
                    { id: 'custom', label: t('relay.adapterCustom') },
                  ] as Array<{ id: VideoAdapterPreset; label: string }>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDraft((d) => applyVideoAdapterPreset(d, item.id));
                      if (item.id === 'custom') setShowAdvanced(true);
                    }}
                    className={`py-1.5 px-2 rounded-lg border text-[10.5px] font-bold cursor-pointer transition ${
                      draft.videoAdapterPreset === item.id
                        ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                        : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#5D5851]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {draft.videoAdapterPreset !== 'custom' && (
                <p className="text-[10px] text-[#7A746C]">
                  {VIDEO_ADAPTER_PRESETS[draft.videoAdapterPreset].desc}
                </p>
              )}
            </div>

            {/* Fetched Model Picker */}
            {models.length > 0 && (
              <div className="rounded-xl border border-[#E5E0D6] bg-[#FAF8F4] p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-[10.5px] text-[#6D675F] mr-1">{t('relay.fillInto')}</span>
                    {(
                      [
                        { id: 'image', label: t('relay.targetImage') },
                        { id: 'edit', label: t('relay.targetEdit') },
                        { id: 'video', label: t('relay.targetVideo') },
                      ] as const
                    ).map((tgt) => (
                      <button
                        key={tgt.id}
                        type="button"
                        onClick={() => setModelPickTarget(tgt.id)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                          modelPickTarget === tgt.id
                            ? 'bg-[#1E2B4F] text-white'
                            : 'bg-white border border-[#E5E0D6] text-[#5D5851]'
                        }`}
                      >
                        {tgt.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={modelFilter}
                    onChange={(e) => setModelFilter(e.target.value)}
                    placeholder={t('relay.filterModelsPlaceholder')}
                    className="h-6 px-2 rounded-md border border-[#DCD6C9] bg-white text-[10.5px] w-36 focus:outline-none"
                  />
                </div>
                <div className="max-h-32 overflow-y-auto studio-scroll flex flex-wrap gap-1">
                  {filteredModels.slice(0, 120).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setDraft((d) => ({
                          ...d,
                          imageModel: modelPickTarget === 'image' ? m.id : d.imageModel,
                          imageEditModel: modelPickTarget === 'edit' ? m.id : d.imageEditModel,
                          videoModel: modelPickTarget === 'video' ? m.id : d.videoModel,
                        }));
                      }}
                      className="px-2 py-0.5 rounded bg-white border border-[#E5E0D6] hover:border-[#1A7F74] text-[10px] font-mono-num text-[#1E2B4F] cursor-pointer"
                    >
                      {m.id}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Collapsible Advanced */}
          <div className="rounded-2xl border border-[#E5E0D6] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-bold text-[#4C4843] hover:text-[#1E2B4F] cursor-pointer text-left gap-2"
            >
              <span>{t('relay.advancedToggle')}</span>
              {showAdvanced ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
            </button>
            {showAdvanced && (
              <div className="px-4 pb-4 pt-1 border-t border-[#F0ECE3] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-[#5D5851]">{t('relay.submitPath')}</label>
                    <input
                      type="text"
                      value={draft.videoSubmitPath}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          videoAdapterPreset: 'custom',
                          videoSubmitPath: e.target.value,
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-[#5D5851]">{t('relay.statusPath')}</label>
                    <input
                      type="text"
                      value={draft.videoStatusPath}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          videoAdapterPreset: 'custom',
                          videoStatusPath: e.target.value,
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-[#5D5851]">{t('relay.contentPath')}</label>
                    <input
                      type="text"
                      value={draft.videoContentPath}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          videoAdapterPreset: 'custom',
                          videoContentPath: e.target.value,
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-[#5D5851]">{t('relay.firstFrameField')}</label>
                    <input
                      type="text"
                      value={draft.firstFrameField}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          videoAdapterPreset: 'custom',
                          firstFrameField: e.target.value,
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-[#5D5851]">{t('relay.lastFrameField')}</label>
                    <input
                      type="text"
                      value={draft.lastFrameField}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          videoAdapterPreset: 'custom',
                          lastFrameField: e.target.value,
                        }))
                      }
                      placeholder={t('relay.lastFramePlaceholder')}
                      className="w-full h-8 px-2 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10.5px] font-semibold text-[#5D5851]">{t('relay.requestFormat')}</label>
                    <select
                      value={draft.videoRequestFormat}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          videoAdapterPreset: 'custom',
                          videoRequestFormat: e.target.value as 'multipart' | 'json',
                        }))
                      }
                      className="w-full h-8 px-2 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px]"
                    >
                      <option value="json">JSON (data URI)</option>
                      <option value="multipart">Multipart FormData</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10.5px] font-semibold text-[#5D5851]">
                    {t('relay.corsProxyLabel')}
                  </label>
                  <input
                    type="text"
                    value={draft.corsProxyUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, corsProxyUrl: e.target.value }))}
                    placeholder="https://my-cors-proxy.workers.dev/?url={url}"
                    className="w-full h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-start gap-2 text-[11px] text-[#6D675F] px-1">
            <ShieldCheck className="w-4 h-4 text-[#1A7F74] shrink-0 mt-0.5" />
            <span>{t('relay.privacyNote')}</span>
          </div>

          {testResult && (
            <div
              className={`rounded-xl border p-3 flex items-start gap-2 text-xs ${
                testResult.ok
                  ? 'border-[#1A7F74]/35 bg-[#E5F4F1] text-[#115E59]'
                  : 'border-[#DC2626]/30 bg-[#FEE2E2]/70 text-[#991B1B]'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="break-words leading-relaxed">{testResult.msg}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#E5E0D6] bg-white pb-safe flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isTesting}
              onClick={handleTest}
              className="inline-flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] hover:border-[#1A7F74] text-xs font-bold text-[#1E2B4F] cursor-pointer disabled:opacity-50"
            >
              {isTesting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A7F74]" />
              ) : (
                <Plug className="w-3.5 h-3.5" />
              )}
              {t('relay.testConnection')}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#DCD6C9] bg-white hover:border-[#E85D2A]/50 text-xs font-semibold text-[#6D675F] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('relay.resetDefault')}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 sm:px-4 rounded-xl border border-[#DCD6C9] bg-white text-xs font-semibold text-[#5D5851] cursor-pointer"
            >
              {t('relay.cancel')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-9 px-4 sm:px-5 rounded-xl bg-[#1A7F74] hover:bg-[#156960] text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              {t('relay.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
