import React, { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Disc3,
  Download,
  FileCode2,
  Film,
  FolderArchive,
  Pencil,
  RotateCcw,
  Scissors,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { CharacterAsset, StageSettings, StageThemeId } from '../types/asset';
import {
  STAGE_MAX_ZOOM,
  STAGE_MIN_ZOOM,
  STAGE_SHOT_PRESETS,
  detectActiveShot,
  getPanBounds,
  getShotPresetCamera,
  zoomStageFromSlider,
} from '../lib/stageCamera';
import { isBuiltinAssetId } from '../lib/builtinPresets';
import { STAGE_THEME_SWATCHES } from './TopNav';
import { type MessageKey, getLocalizedPresetName, getLocalizedStyleLabel, useI18n } from '../i18n';

const DIR_KEYS: MessageKey[] = [
  'dirLong.0',
  'dirLong.45',
  'dirLong.90',
  'dirLong.135',
  'dirLong.180',
  'dirLong.225',
  'dirLong.270',
  'dirLong.315',
];

function getDirKey(deg: number): MessageKey {
  const norm = ((deg % 360) + 360) % 360;
  return DIR_KEYS[Math.round(norm / 45) % 8];
}

interface StageInspectorRailProps {
  asset: CharacterAsset;
  angle: number;
  frameA: number;
  frameB: number;
  blendFrac: number;
  settings: StageSettings;
  onAngleChange: (deg: number) => void;
  onSettingsChange: (patch: Partial<StageSettings>) => void;
  onThemeChange: (theme: StageThemeId) => void;
  onResetCamera: () => void;
  onRenameAsset: (nextName: string) => void;
  onToggleFavorite: () => void;
  onToggleInvertSpin?: () => void;
  onExportHtml: () => void;
  onExportZip: () => void;
  onDownloadVideo?: () => void;
  onDeleteAsset?: () => void;
}

export const StageInspectorRail: React.FC<StageInspectorRailProps> = ({
  asset,
  angle,
  frameA,
  frameB,
  blendFrac,
  settings,
  onAngleChange,
  onSettingsChange,
  onThemeChange,
  onResetCamera,
  onRenameAsset,
  onToggleFavorite,
  onToggleInvertSpin,
  onExportHtml,
  onExportZip,
  onDownloadVideo,
  onDeleteAsset,
}) => {
  const { locale, t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(asset.name);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isBuiltin = isBuiltinAssetId(asset.id);
  const normAngle = ((angle % 360) + 360) % 360;
  const displayName = getLocalizedPresetName(asset.id, asset.name, locale);
  const styleLabel = getLocalizedStyleLabel(asset.style, locale);
  const panBounds = getPanBounds(settings.zoom, settings.pedestalEnabled);
  const activeShot = detectActiveShot(
    { zoom: settings.zoom, panX: settings.panX, panY: settings.panY },
    settings.pedestalEnabled
  );
  const panYStatus =
    settings.panY > 0.04 ? 'head' : settings.panY < -0.04 ? 'feet' : 'center';
  const panYLabel =
    panYStatus === 'head'
      ? t('inspector.panHead')
      : panYStatus === 'feet'
      ? t('inspector.panFeet')
      : t('inspector.panCenter');

  const commitName = () => {
    setEditing(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== asset.name) {
      onRenameAsset(trimmed);
    }
  };

  return (
    <aside className="w-full lg:w-72 xl:w-[300px] shrink-0 border-l border-[#E5E0D6] bg-[#FAF8F4] flex flex-col min-h-0 h-full">
      <div className="flex-1 overflow-y-auto studio-scroll p-3.5 pb-safe space-y-4">
        {/* Live Compass & Angle Readout */}
        <div className="rounded-2xl border border-[#E5E0D6] bg-white p-3.5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <svg className="w-11 h-11 shrink-0" viewBox="0 0 44 44" aria-hidden="true">
                <circle cx="22" cy="22" r="19" fill="#FAF8F4" stroke="#E2DDD2" strokeWidth="1.5" />
                <line x1="22" y1="4.5" x2="22" y2="8" stroke="#B8B1A2" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="22" y1="36" x2="22" y2="39.5" stroke="#B8B1A2" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="4.5" y1="22" x2="8" y2="22" stroke="#B8B1A2" strokeWidth="1.6" strokeLinecap="round" />
                <line x1="36" y1="22" x2="39.5" y2="22" stroke="#B8B1A2" strokeWidth="1.6" strokeLinecap="round" />
                <g transform={`rotate(${normAngle.toFixed(1)} 22 22)`}>
                  <path d="M22 9 L27 23.5 A5.5 5.5 0 1 1 17 23.5 Z" fill="#1A7F74" />
                  <circle cx="22" cy="22" r="2.2" fill="#FFFFFF" />
                </g>
              </svg>
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold font-mono-num leading-none text-[#1E2B4F]">
                    {normAngle.toFixed(1)}°
                  </span>
                  <span className="text-xs font-bold text-[#1A7F74]">{t(getDirKey(normAngle))}</span>
                </div>
                <div className="text-[11px] font-mono-num text-[#7A746C] mt-1 truncate">
                  {settings.interpEnabled && frameA !== frameB && blendFrac > 0
                    ? t('inspector.interpReadout', { a: frameA, b: frameB, pct: Math.round(blendFrac * 100) })
                    : t('inspector.rawFrameReadout', { a: frameA })}
                </div>
              </div>
            </div>
          </div>

          <input
            type="range"
            className="studio-slider"
            min={0}
            max={360}
            step={0.1}
            value={normAngle}
            onChange={(e) => onAngleChange(parseFloat(e.target.value) || 0)}
            aria-label={t('inspector.angleAria')}
          />
        </div>

        {/* 3D Showcase Controls */}
        <div className="rounded-2xl border border-[#E5E0D6] bg-white p-3.5 shadow-xs space-y-3.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-[#1E2B4F] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#1A7F74]" />
              {t('inspector.showcaseEffects')}
            </h3>
            <button
              type="button"
              onClick={onResetCamera}
              className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#6D675F] hover:text-[#1A7F74] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              {t('inspector.resetView')}
            </button>
          </div>

          {/* Theme Swatches */}
          <div>
            <div className="text-[11px] font-semibold text-[#6D675F] mb-2">
              {t('inspector.ambient')}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {STAGE_THEME_SWATCHES.map((sw) => {
                const active = settings.theme === sw.id;
                const themeName = t(`theme.${sw.id}`);
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => onThemeChange(sw.id)}
                    title={themeName}
                    className={`flex flex-col items-center gap-1 p-1 rounded-lg border transition cursor-pointer ${
                      active
                        ? 'border-[#1A7F74] bg-[#E5F4F1]/60'
                        : 'border-transparent hover:bg-[#F4F1EA]'
                    }`}
                  >
                    <span
                      className="w-5 h-5 rounded-full block"
                      style={{
                        background: sw.dot,
                        border: `1.5px solid ${active ? '#1A7F74' : sw.ring}`,
                      }}
                    />
                    <span className="text-[9.5px] text-[#5D5851] truncate w-full text-center">
                      {themeName}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => onSettingsChange({ pedestalEnabled: !settings.pedestalEnabled })}
              className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl border text-[10.5px] font-bold transition cursor-pointer ${
                settings.pedestalEnabled
                  ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                  : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#6D675F]'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              {t('inspector.pedestal')}
            </button>
            <button
              type="button"
              onClick={() => onSettingsChange({ cutoutEnabled: !settings.cutoutEnabled })}
              className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl border text-[10.5px] font-bold transition cursor-pointer ${
                settings.cutoutEnabled
                  ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                  : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#6D675F]'
              }`}
            >
              <Scissors className="w-3.5 h-3.5" />
              {t('inspector.cutout')}
            </button>
            <button
              type="button"
              onClick={() =>
                onSettingsChange({ acrylicCaseEnabled: !settings.acrylicCaseEnabled })
              }
              className={`flex flex-col items-center justify-center gap-1 py-2 px-1 rounded-xl border text-[10.5px] font-bold transition cursor-pointer ${
                settings.acrylicCaseEnabled
                  ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                  : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#6D675F]'
              }`}
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="4" y="3" width="16" height="18" rx="2" />
                <line x1="4" y1="8" x2="20" y2="8" />
              </svg>
              {t('inspector.acrylicCase')}
            </button>
          </div>

          {onToggleInvertSpin && (
            <button
              type="button"
              onClick={onToggleInvertSpin}
              className={`w-full h-8 px-2.5 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                asset.invertSpin
                  ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                  : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#5D5851] hover:border-[#1A7F74]/50 hover:text-[#1E2B4F]'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              <span>{asset.invertSpin ? t('inspector.invertSpinActive') : t('inspector.invertSpin')}</span>
            </button>
          )}

          {settings.cutoutEnabled && (
            <div className="space-y-1.5 pt-1 border-t border-[#F0ECE3]">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#5D5851]">{t('inspector.cutoutTolerance')}</span>
                <span className="font-mono-num text-[#1A7F74] font-bold">
                  {settings.cutoutTolerance}
                </span>
              </div>
              <input
                type="range"
                className="studio-slider studio-slider-warm"
                min={5}
                max={48}
                step={1}
                value={settings.cutoutTolerance}
                onChange={(e) =>
                  onSettingsChange({ cutoutTolerance: Number(e.target.value) })
                }
              />
              <p className="text-[10px] text-[#8C867D] leading-snug">
                {t('inspector.cutoutTip')}
              </p>
            </div>
          )}

          {/* Camera Shot, Zoom & Vertical Pan */}
          <div className="space-y-3 pt-1 border-t border-[#F0ECE3]">
            <div>
              <div className="text-[11px] font-semibold text-[#6D675F] mb-1.5">
                {t('inspector.quickShot')}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {STAGE_SHOT_PRESETS.map((shot) => {
                  const active = activeShot === shot.id;
                  const label =
                    shot.id === 'full'
                      ? t('stage.shot.full')
                      : shot.id === 'upper'
                      ? t('stage.shot.upper')
                      : t('stage.shot.faceLong');
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      onClick={() =>
                        onSettingsChange(getShotPresetCamera(shot.id, settings.pedestalEnabled))
                      }
                      className={`h-7 rounded-lg border text-[10.5px] font-bold transition cursor-pointer ${
                        active
                          ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                          : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#5D5851] hover:border-[#1A7F74]/50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#5D5851]">{t('inspector.zoom')}</span>
                <span className="font-mono-num text-[#1E2B4F] font-semibold">
                  {settings.zoom.toFixed(2)}×
                </span>
              </div>
              <input
                type="range"
                className="studio-slider"
                min={STAGE_MIN_ZOOM}
                max={STAGE_MAX_ZOOM}
                step={0.05}
                value={settings.zoom}
                onChange={(e) => {
                  const nextZoom = Number(e.target.value);
                  onSettingsChange(
                    zoomStageFromSlider(
                      { zoom: settings.zoom, panX: settings.panX, panY: settings.panY },
                      nextZoom,
                      settings.pedestalEnabled
                    )
                  );
                }}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#5D5851]">{t('inspector.verticalPan')}</span>
                <button
                  type="button"
                  onClick={() => onSettingsChange({ panX: 0, panY: 0 })}
                  title={t('inspector.panCenterTitle')}
                  className={`font-semibold text-[10.5px] px-1.5 py-0.5 rounded transition cursor-pointer ${
                    panYStatus === 'center'
                      ? 'text-[#7A746C] bg-[#F3F0E8]'
                      : 'text-[#1A7F74] bg-[#E5F4F1] hover:bg-[#D4ECE7]'
                  }`}
                >
                  {panYLabel}
                </button>
              </div>
              <input
                type="range"
                className="studio-slider"
                min={panBounds.minPanY}
                max={panBounds.maxPanY}
                step={0.01}
                value={Math.max(panBounds.minPanY, Math.min(panBounds.maxPanY, settings.panY))}
                onChange={(e) => onSettingsChange({ panY: Number(e.target.value) })}
                aria-label={t('inspector.verticalPan')}
              />
              <p className="text-[10px] text-[#8C867D] leading-snug">
                {t('inspector.panTip')}
              </p>
            </div>
          </div>
        </div>

        {/* Asset Info Card */}
        <div className="rounded-2xl border border-[#E5E0D6] bg-white p-3.5 shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              {editing && !isBuiltin ? (
                <div className="flex items-center gap-1">
                  <input
                    autoFocus
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitName();
                      if (e.key === 'Escape') setEditing(false);
                    }}
                    className="w-full h-7 px-2 rounded-lg border border-[#1A7F74] text-xs font-bold text-[#1E2B4F] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={commitName}
                    className="p-1 rounded bg-[#1A7F74] text-white cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <h4 className="text-sm font-extrabold text-[#1E2B4F] truncate">
                    {displayName}
                  </h4>
                  {!isBuiltin && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftName(asset.name);
                        setEditing(true);
                      }}
                      className="p-0.5 text-[#8C867D] hover:text-[#1A7F74] cursor-pointer"
                      title={t('inspector.renameTitle')}
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F3F0E8] text-[#5D5851]">
                  {styleLabel}
                </span>
                <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[#F3F0E8] text-[#5D5851]">
                  {t('inspector.framesUnit', { count: asset.frameCount })}
                </span>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                    asset.closureQuality === 'jump'
                      ? 'bg-[#FEE2E2] text-[#B91C1C]'
                      : asset.closureQuality === 'fair'
                      ? 'bg-[#FEF3C7] text-[#B45309]'
                      : 'bg-[#E5F4F1] text-[#1A7F74]'
                  }`}
                >
                  {asset.closureQuality === 'jump'
                    ? t('inspector.closureJump')
                    : asset.closureQuality === 'fair'
                    ? t('inspector.closureFair')
                    : t('inspector.closureGood')}
                </span>
              </div>
            </div>
            {!isBuiltin && (
              <button
                type="button"
                onClick={onToggleFavorite}
                className={`p-1.5 rounded-lg border transition cursor-pointer ${
                  asset.favorite
                    ? 'border-[#E85D2A]/30 bg-[#FFF4EE] text-[#E85D2A]'
                    : 'border-[#E5E0D6] text-[#8C867D] hover:text-[#E85D2A]'
                }`}
                title={asset.favorite ? t('inspector.favRemove') : t('inspector.favAdd')}
              >
                <Star className="w-3.5 h-3.5" fill={asset.favorite ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>

          <div className="text-[11px] text-[#6D675F] leading-relaxed bg-[#FAF8F4] rounded-xl p-2.5 border border-[#EFECE4]">
            {t('inspector.loopRange')}
            <span className="font-mono-num font-semibold text-[#1E2B4F]">{asset.loopStart}..{asset.loopEnd}</span>
            {asset.tailStatic ? t('inspector.tailTrimmed') : t('inspector.tailContinuous')}
            {asset.note && locale === 'zh' && <div className="mt-1 text-[10.5px] text-[#7A746C]">{asset.note}</div>}
          </div>

          {/* Export Actions */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onExportHtml}
              className="w-full h-8 rounded-lg bg-[#1E2B4F] hover:bg-[#16213D] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              {t('inspector.exportHtmlBtn')}
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={onExportZip}
                className="h-8 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-[#1E2B4F] text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
              >
                <FolderArchive className="w-3.5 h-3.5 text-[#1A7F74]" />
                {t('inspector.exportZipBtn')}
              </button>
              {asset.videoUrl && onDownloadVideo ? (
                <button
                  type="button"
                  onClick={onDownloadVideo}
                  className="h-8 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-[#1E2B4F] text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                >
                  <Film className="w-3.5 h-3.5 text-[#1A7F74]" />
                  {t('inspector.sourceVideoBtn')}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onExportHtml}
                  className="h-8 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-[#1E2B4F] text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#1A7F74]" />
                  {t('inspector.offlinePackBtn')}
                </button>
              )}
            </div>

            {!isBuiltin && onDeleteAsset && (
              <div className="pt-1">
                {confirmDelete ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDelete(false);
                        onDeleteAsset();
                      }}
                      className="flex-1 h-7 rounded-lg bg-[#DC2626] text-white text-[11px] font-bold cursor-pointer"
                    >
                      {t('inspector.confirmDelete')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 h-7 rounded-lg border border-[#DCD6C9] bg-white text-[11px] text-[#5D5851] cursor-pointer"
                    >
                      {t('inspector.cancel')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="w-full h-7 rounded-lg text-[11px] font-semibold text-[#8C867D] hover:text-[#DC2626] hover:bg-[#FEE2E2]/50 flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    {t('inspector.removeFromVault')}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
};
