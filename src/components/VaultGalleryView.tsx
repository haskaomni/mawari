import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Box,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Orbit,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CharacterAsset, CharacterAssetMeta } from '../types/asset';
import { computeScrubFrame } from '../lib/motionAnalyzer';
import { formatBytes, loadVaultCoverUrl } from '../services/vaultStorage';
import { isBuiltinAssetId } from '../lib/builtinPresets';
import { getLocalizedPresetName, getLocalizedStyleLabel, useI18n } from '../i18n';

interface VaultGalleryViewProps {
  builtins: CharacterAssetMeta[];
  vaultItems: CharacterAssetMeta[];
  activeId: string;
  onOpenInStage: (meta: CharacterAssetMeta) => void;
  onLoadAssetPreview: (meta: CharacterAssetMeta) => Promise<CharacterAsset | null>;
  onToggleFavorite: (meta: CharacterAssetMeta) => void;
  onDeleteAsset: (meta: CharacterAssetMeta) => void;
  onExportBackup: () => void;
  onImportClick: () => void;
  onOpenCreator: () => void;
}

/**
 * 藏馆卡片：鼠标在卡片上左右划动时实时预览 360° 旋转！
 */
const ScrubCard: React.FC<{
  meta: CharacterAssetMeta;
  isActive: boolean;
  onOpen: () => void;
  onToggleFav: () => void;
  onDelete: () => void;
  onLoadFrames: (meta: CharacterAssetMeta) => Promise<CharacterAsset | null>;
}> = ({ meta, isActive, onOpen, onToggleFav, onDelete, onLoadFrames }) => {
  const { locale, t } = useI18n();
  const [frames, setFrames] = useState<string[] | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [previewDeg, setPreviewDeg] = useState(0);
  const [hovering, setHovering] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const loadingRef = useRef(false);
  const isBuiltin = isBuiltinAssetId(meta.id);
  const displayName = getLocalizedPresetName(meta.id, meta.name, locale);

  useEffect(() => {
    if (isBuiltin) {
      setCoverUrl(null);
      return;
    }
    let cancelled = false;
    loadVaultCoverUrl(meta.id).then((url) => {
      if (!cancelled && url) setCoverUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [meta.id, isBuiltin]);

  const ensureFrames = async () => {
    if (frames || loadingRef.current) return;
    loadingRef.current = true;
    try {
      const asset = await onLoadFrames(meta);
      if (asset?.frames?.length) {
        setFrames(asset.frames);
      }
    } finally {
      loadingRef.current = false;
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!frames?.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const next = computeScrubFrame(ratio, frames.length, meta.invertSpin);
    setPreviewIdx(next.frameIdx);
    setPreviewDeg(next.angleDeg);
  };

  const displaySrc =
    hovering && frames?.length
      ? frames[previewIdx] || frames[0]
      : coverUrl || meta.thumbnailUrl || meta.frontImageUrl;

  const deg = frames?.length ? previewDeg : 0;
  const styleLabel = getLocalizedStyleLabel(meta.style, locale);

  return (
    <div
      className={`group rounded-2xl border bg-white overflow-hidden shadow-xs transition hover:shadow-md flex flex-col ${
        isActive ? 'border-[#1A7F74] ring-2 ring-[#1A7F74]/20' : 'border-[#E5E0D6]'
      }`}
    >
      <div
        onMouseEnter={() => {
          setHovering(true);
          ensureFrames();
        }}
        onMouseLeave={() => {
          setHovering(false);
          setPreviewIdx(0);
          setPreviewDeg(0);
        }}
        onMouseMove={handleMouseMove}
        onClick={onOpen}
        className="relative aspect-[3/4] bg-[#F7F5F0] overflow-hidden cursor-pointer select-none"
      >
        <img
          src={displaySrc}
          alt={displayName}
          className="w-full h-full object-contain bg-white"
          loading="lazy"
        />

        {/* Top badges */}
        <div className="absolute top-2 left-2 flex items-center gap-1 flex-wrap max-w-[calc(100%-36px)]">
          <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-[#1E2B4F]/80 text-white text-[9.5px] sm:text-[10px] font-semibold backdrop-blur-sm">
            {styleLabel}
          </span>
          {isBuiltin && (
            <span className="px-1.5 sm:px-2 py-0.5 rounded-full bg-[#E5F4F1]/95 text-[#1A7F74] text-[9.5px] sm:text-[10px] font-bold border border-[#1A7F74]/25">
              {t('shelf.exampleBadge')}
            </span>
          )}
        </div>

        {/* Favorite Star */}
        {!isBuiltin && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFav();
            }}
            className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-sm transition cursor-pointer ${
              meta.favorite
                ? 'bg-[#FFF4EE] text-[#E85D2A] border border-[#E85D2A]/30'
                : 'bg-white/80 text-[#8C867D] hover:text-[#E85D2A]'
            }`}
            title={meta.favorite ? t('inspector.favRemove') : t('inspector.favAdd')}
          >
            <Star className="w-3.5 h-3.5" fill={meta.favorite ? 'currentColor' : 'none'} />
          </button>
        )}

        {/* Scrub degree bar on hover */}
        <div
          className={`absolute inset-x-0 bottom-0 px-2.5 sm:px-3 py-1.5 sm:py-2 bg-gradient-to-t from-[#1E2B4F]/70 via-[#1E2B4F]/30 to-transparent flex items-center justify-between transition-opacity ${
            hovering ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <span className="text-[10px] sm:text-[10.5px] font-semibold text-white truncate">
            {frames ? t('vault.scrubPreview', { deg }) : t('vault.loadingFrames')}
          </span>
          <span className="text-[9.5px] sm:text-[10px] font-mono-num text-white/90 shrink-0">{meta.frameCount}f</span>
        </div>
      </div>

      {/* Footer Info */}
      <div className="p-2.5 sm:p-3 flex flex-col gap-1.5 sm:gap-2">
        <div className="flex items-start justify-between gap-1.5 sm:gap-2">
          <div className="min-w-0">
            <h3 className="text-[12px] sm:text-[13px] font-extrabold text-[#1E2B4F] truncate">
              {displayName}
            </h3>
            <p className="text-[10px] sm:text-[10.5px] text-[#7A746C] truncate mt-0.5">
              {t('shelf.loopShort', { start: meta.loopStart, end: meta.loopEnd })}
              {meta.sizeBytes ? ` · ${formatBytes(meta.sizeBytes)}` : ''}
            </p>
          </div>
          {!isBuiltin && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (confirmDel) {
                  setConfirmDel(false);
                  onDelete();
                } else {
                  setConfirmDel(true);
                  setTimeout(() => setConfirmDel(false), 3000);
                }
              }}
              className={`px-1.5 sm:px-2 py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer shrink-0 ${
                confirmDel
                  ? 'bg-[#DC2626] text-white'
                  : 'text-[#8C867D] hover:bg-[#FEE2E2]/60 hover:text-[#DC2626]'
              }`}
              title={t('vault.deleteTitle')}
            >
              {confirmDel ? t('vault.confirmShort') : <Trash2 className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onOpen}
          className="w-full h-7 sm:h-8 rounded-lg bg-[#F4F1EA] hover:bg-[#1A7F74] text-[#1E2B4F] hover:text-white text-[10.5px] sm:text-[11.5px] font-bold flex items-center justify-center gap-1 transition cursor-pointer"
        >
          <Box className="w-3.5 h-3.5" />
          <span className="truncate">{t('vault.enterStage')}</span>
        </button>
      </div>
    </div>
  );
};

export const VaultGalleryView: React.FC<VaultGalleryViewProps> = ({
  builtins,
  vaultItems,
  activeId,
  onOpenInStage,
  onLoadAssetPreview,
  onToggleFavorite,
  onDeleteAsset,
  onExportBackup,
  onImportClick,
  onOpenCreator,
}) => {
  const { locale, t } = useI18n();
  const [layout, setLayout] = useState<'grid' | 'carousel'>('grid');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'name'>('recent');
  const [carouselIdx, setCarouselIdx] = useState(0);
  const [coverUrlMap, setCoverUrlMap] = useState<Record<string, string>>({});
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const swipeStartXRef = useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      vaultItems.map(async (item) => {
        const url = await loadVaultCoverUrl(item.id);
        return url ? ([item.id, url] as const) : null;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const entry of entries) {
        if (entry) next[entry[0]] = entry[1];
      }
      setCoverUrlMap(next);
    });
    return () => {
      cancelled = true;
    };
  }, [vaultItems]);

  const allItems = useMemo(() => {
    const combined = [...vaultItems, ...builtins];
    const q = query.trim().toLowerCase();
    const filtered = combined.filter((item) => {
      const displayName = getLocalizedPresetName(item.id, item.name, locale);
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !displayName.toLowerCase().includes(q) &&
        !(item.note || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    if (sortBy === 'name') {
      return filtered.sort((a, b) =>
        getLocalizedPresetName(a.id, a.name, locale).localeCompare(
          getLocalizedPresetName(b.id, b.name, locale),
          locale === 'en' ? 'en' : locale === 'ja' ? 'ja' : 'zh-CN'
        )
      );
    }
    return filtered.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  }, [builtins, vaultItems, query, sortBy, locale]);

  useEffect(() => {
    if (carouselIdx >= allItems.length) {
      setCarouselIdx(Math.max(0, allItems.length - 1));
    }
  }, [allItems.length, carouselIdx]);

  const totalBytes = useMemo(
    () => vaultItems.reduce((s, r) => s + (r.sizeBytes || 0), 0),
    [vaultItems]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F4F1EA] overflow-hidden">
      {/* Toolbar */}
      <div className="shrink-0 border-b border-[#E5E0D6] bg-[#FAF8F4] px-3 sm:px-6 py-3 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div>
            <h1 className="text-sm sm:text-base font-extrabold text-[#1E2B4F] flex items-center gap-2 flex-wrap">
              {t('vault.title')}
              <span className="text-[10.5px] sm:text-[11px] font-mono-num px-2 py-0.5 rounded-full bg-[#E5F4F1] text-[#1A7F74] font-bold">
                {t('vault.counts', { custom: vaultItems.length, builtin: builtins.length })}
              </span>
            </h1>
            <p className="text-[11px] sm:text-[11.5px] text-[#7A746C] mt-0.5">
              {t('vault.subtitle')}
              {totalBytes > 0 ? ` ${t('vault.usage', { size: formatBytes(totalBytes) })}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
          {/* Search */}
          <div className="relative flex-1 sm:flex-none min-w-[130px]">
            <Search className="w-3.5 h-3.5 text-[#8C867D] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('vault.searchPlaceholder')}
              className="h-8 w-full sm:w-48 pl-8 pr-2.5 rounded-lg border border-[#DCD6C9] bg-white text-xs text-[#1E2B4F] focus:border-[#1A7F74] focus:outline-none"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'name')}
            className="h-8 px-2 rounded-lg border border-[#DCD6C9] bg-white text-xs font-semibold text-[#1E2B4F] focus:outline-none cursor-pointer"
          >
            <option value="recent">{t('vault.sortRecent')}</option>
            <option value="name">{t('vault.sortName')}</option>
          </select>

          {/* Layout Toggle */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#EFECE4] border border-[#E2DDD2]">
            <button
              type="button"
              onClick={() => setLayout('grid')}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition whitespace-nowrap ${
                layout === 'grid' ? 'bg-white text-[#1E2B4F] shadow-xs' : 'text-[#6D675F]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              {t('vault.layoutGrid')}
            </button>
            <button
              type="button"
              onClick={() => setLayout('carousel')}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition whitespace-nowrap ${
                layout === 'carousel' ? 'bg-white text-[#1E2B4F] shadow-xs' : 'text-[#6D675F]'
              }`}
            >
              <Orbit className="w-3.5 h-3.5" />
              {t('vault.layoutCarousel')}
            </button>
          </div>

          <button
            type="button"
            onClick={onImportClick}
            className="h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-xs font-semibold text-[#1E2B4F] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {t('vault.import')}
          </button>

          <button
            type="button"
            disabled={vaultItems.length === 0}
            onClick={onExportBackup}
            className="h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] disabled:opacity-40 text-xs font-semibold text-[#1E2B4F] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            {t('vault.backupAll')}
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto studio-scroll p-3 sm:p-6 pb-safe">
        {layout === 'grid' ? (
          <div className="max-w-7xl mx-auto grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4">
            {/* Add New Card */}
            <button
              type="button"
              onClick={onOpenCreator}
              className="rounded-2xl border-2 border-dashed border-[#D3CCBE] hover:border-[#1A7F74] bg-white/55 hover:bg-[#E5F4F1]/40 transition p-4 sm:p-6 flex flex-col items-center justify-center gap-2.5 sm:gap-3 min-h-[210px] sm:min-h-[280px] cursor-pointer group"
            >
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-[#E5F4F1] text-[#1A7F74] flex items-center justify-center group-hover:scale-110 transition">
                <Plus className="w-5 h-5 sm:w-6 sm:h-6" />
              </div>
              <div className="text-center">
                <div className="text-xs sm:text-sm font-extrabold text-[#1E2B4F]">
                  {t('vault.createTitle')}
                </div>
                <div className="text-[10px] sm:text-[11px] text-[#7A746C] mt-1 leading-relaxed">
                  {t('vault.createDescLine1')}
                  <br />
                  {t('vault.createDescLine2')}
                </div>
              </div>
            </button>

            {allItems.map((item) => (
              <ScrubCard
                key={item.id}
                meta={item}
                isActive={item.id === activeId}
                onOpen={() => onOpenInStage(item)}
                onToggleFav={() => onToggleFavorite(item)}
                onDelete={() => onDeleteAsset(item)}
                onLoadFrames={onLoadAssetPreview}
              />
            ))}
          </div>
        ) : (
          /* 3D Coverflow Showcase Carousel */
          <div className="h-full min-h-[420px] flex flex-col items-center justify-center gap-5 sm:gap-6">
            <div
              onTouchStart={(e) => {
                swipeStartXRef.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const startX = swipeStartXRef.current;
                swipeStartXRef.current = null;
                if (startX === null) return;
                const dx = (e.changedTouches[0]?.clientX ?? startX) - startX;
                if (dx < -40) setCarouselIdx((i) => Math.min(allItems.length - 1, i + 1));
                else if (dx > 40) setCarouselIdx((i) => Math.max(0, i - 1));
              }}
              className="relative w-full max-w-5xl h-[360px] sm:h-[440px] coverflow-perspective flex items-center justify-center overflow-hidden"
            >
              {allItems.length === 0 ? (
                <p className="text-sm text-[#7A746C]">{t('vault.emptyMatch')}</p>
              ) : (
                allItems.map((item, idx) => {
                  const offset = idx - carouselIdx;
                  const absOff = Math.abs(offset);
                  if (absOff > (isMobile ? 2 : 3)) return null;
                  const translateX = offset * (isMobile ? 115 : 170);
                  const translateZ = -absOff * (isMobile ? 110 : 130);
                  const rotateY = offset === 0 ? 0 : offset > 0 ? -34 : 34;
                  const opacity = absOff === 0 ? 1 : Math.max(0.25, 0.85 - absOff * 0.22);
                  const zIndex = 20 - absOff;
                  const displayName = getLocalizedPresetName(item.id, item.name, locale);

                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        if (offset === 0) onOpenInStage(item);
                        else setCarouselIdx(idx);
                      }}
                      style={{
                        transform: `translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg)`,
                        opacity,
                        zIndex,
                      }}
                      className={`coverflow-card absolute w-48 sm:w-64 rounded-3xl overflow-hidden bg-white border cursor-pointer ${
                        offset === 0
                          ? 'border-[#1A7F74] shadow-2xl'
                          : 'border-[#E5E0D6] shadow-lg'
                      }`}
                    >
                      <div className="aspect-[3/4] bg-white p-2 flex items-center justify-center">
                        <img
                          src={coverUrlMap[item.id] || item.thumbnailUrl || item.frontImageUrl}
                          alt={displayName}
                          className="w-full h-full object-contain"
                        />
                      </div>
                      <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-t border-[#EFECE4] bg-[#FAF8F4] flex items-center justify-between">
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-extrabold text-[#1E2B4F] truncate">
                            {displayName}
                          </div>
                          <div className="text-[10px] sm:text-[10.5px] text-[#7A746C]">
                            {getLocalizedStyleLabel(item.style, locale)} · {t('inspector.framesUnit', { count: item.frameCount })}
                          </div>
                        </div>
                        {offset === 0 && (
                          <span className="px-2 py-1 rounded-lg bg-[#1A7F74] text-white text-[10px] font-bold shrink-0">
                            {t('vault.openBadge')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {allItems.length > 0 && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={carouselIdx === 0}
                  onClick={() => setCarouselIdx((i) => Math.max(0, i - 1))}
                  className="w-10 h-10 rounded-full border border-[#DCD6C9] bg-white hover:border-[#1A7F74] disabled:opacity-35 flex items-center justify-center shadow-xs cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5 text-[#1E2B4F]" />
                </button>
                <span className="text-xs font-mono-num font-bold text-[#1E2B4F] px-3 py-1.5 rounded-full bg-white border border-[#E5E0D6]">
                  {carouselIdx + 1} / {allItems.length}
                </span>
                <button
                  type="button"
                  disabled={carouselIdx >= allItems.length - 1}
                  onClick={() => setCarouselIdx((i) => Math.min(allItems.length - 1, i + 1))}
                  className="w-10 h-10 rounded-full border border-[#DCD6C9] bg-white hover:border-[#1A7F74] disabled:opacity-35 flex items-center justify-center shadow-xs cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5 text-[#1E2B4F]" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
