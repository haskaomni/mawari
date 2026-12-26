import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  ChevronDown,
  Download,
  FileCode2,
  Film,
  FolderArchive,
  Globe,
  KeyRound,
  LayoutGrid,
  Loader2,
  Sparkles,
  Star,
  Upload,
} from 'lucide-react';
import type { StageThemeId } from '../types/asset';
import { LOCALE_OPTIONS, useI18n } from '../i18n';

export const STAGE_THEME_SWATCHES: Array<{
  id: StageThemeId;
  label: string;
  dot: string;
  ring: string;
}> = [
  { id: 'paper', label: '暖画纸', dot: '#F3F0E8', ring: '#C9C2B3' },
  { id: 'white', label: '纯白影棚', dot: '#FFFFFF', ring: '#D5D1C8' },
  { id: 'obsidian', label: '黑曜展柜', dot: '#131926', ring: '#2F3C54' },
  { id: 'cyber', label: '霓虹赛博', dot: 'linear-gradient(135deg,#6D28D9,#0D9488)', ring: '#4C1D95' },
  { id: 'transparent', label: '透明棋盘', dot: 'repeating-conic-gradient(#d8d3c8 0% 25%, #f5f2ec 0% 50%) 0 0 / 8px 8px', ring: '#B4AEA1' },
];

interface TopNavProps {
  mode: 'stage' | 'vault';
  onModeChange: (mode: 'stage' | 'vault') => void;
  vaultCount: number;
  stageTheme: StageThemeId;
  onThemeChange: (theme: StageThemeId) => void;
  hasRelayKey: boolean;
  onOpenSettings: () => void;
  onOpenCreator: () => void;
  onImportClick: () => void;
  onExportHtml: () => void;
  onExportZip: () => void;
  onDownloadVideo?: () => void;
  isExporting?: boolean;
  canExportVideo?: boolean;
  runningTaskCount?: number;
  actionNeededTaskCount?: number;
  totalTaskCount?: number;
  onOpenTaskQueue?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  mode,
  onModeChange,
  vaultCount,
  stageTheme,
  onThemeChange,
  hasRelayKey,
  onOpenSettings,
  onOpenCreator,
  onImportClick,
  onExportHtml,
  onExportZip,
  onDownloadVideo,
  isExporting,
  canExportVideo,
  runningTaskCount = 0,
  actionNeededTaskCount = 0,
  totalTaskCount = 0,
  onOpenTaskQueue,
}) => {
  const { locale, setLocale, t } = useI18n();
  const [exportOpen, setExportOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportOpen && !langOpen) return;
    const onDown = (e: PointerEvent) => {
      if (exportOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
      if (langOpen && langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [exportOpen, langOpen]);

  const currentLang = LOCALE_OPTIONS.find((o) => o.id === locale) || LOCALE_OPTIONS[0];

  return (
    <header className="h-12 sm:h-14 shrink-0 border-b border-[#E5E0D6] bg-[#FAF8F4]/95 backdrop-blur-sm px-2 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-2 z-30">
      {/* Left: Brand + Mode Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-[#1E2B4F] text-white flex items-center justify-center shadow-xs shrink-0">
            <Box className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#6EE7B7]" />
          </div>
          <div className="hidden sm:flex flex-col leading-tight min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[14px] font-extrabold tracking-tight text-[#1E2B4F]">
                Mawari
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#E5F4F1] text-[#1A7F74] border border-[#1A7F74]/20">
                {t('app.badge')}
              </span>
            </div>
            <span className="text-[10.5px] text-[#7A746C] truncate">
              {t('app.subtitle')}
            </span>
          </div>
        </div>

        <div className="hidden sm:block w-px h-5 bg-[#E2DDD2] shrink-0" />

        {/* Mode Switcher (left-anchored so it never jumps when right-side controls change) */}
        <div className="flex items-center p-0.5 sm:p-1 rounded-xl bg-[#EFECE4] border border-[#E2DDD2] shrink-0">
          <button
            type="button"
            onClick={() => onModeChange('stage')}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              mode === 'stage'
                ? 'bg-white text-[#1E2B4F] shadow-xs'
                : 'text-[#6D675F] hover:text-[#1E2B4F]'
            }`}
          >
            <Box className="w-3.5 h-3.5 text-[#1A7F74]" />
            <span>{t('nav.stage')}</span>
          </button>
          <button
            type="button"
            onClick={() => onModeChange('vault')}
            className={`inline-flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3.5 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              mode === 'vault'
                ? 'bg-white text-[#1E2B4F] shadow-xs'
                : 'text-[#6D675F] hover:text-[#1E2B4F]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#1A7F74]" />
            <span>{t('nav.vault')}</span>
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-[#E5F4F1] text-[#1A7F74] text-[10px] font-mono-num">
              {vaultCount}
            </span>
          </button>
        </div>
      </div>

      {/* Right Actions */}
      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {/* Stage Swatches (desktop) */}
        {mode === 'stage' && (
          <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white border border-[#E5E0D6]">
            <span className="text-[10.5px] font-semibold text-[#7A746C] mr-0.5">
              {t('nav.stageTheme')}
            </span>
            {STAGE_THEME_SWATCHES.map((sw) => {
              const active = stageTheme === sw.id;
              return (
                <button
                  key={sw.id}
                  type="button"
                  title={t(`theme.${sw.id}`)}
                  onClick={() => onThemeChange(sw.id)}
                  className={`w-4 h-4 rounded-full transition cursor-pointer ${
                    active ? 'ring-2 ring-[#1A7F74] ring-offset-1 scale-110' : 'hover:scale-110'
                  }`}
                  style={{
                    background: sw.dot,
                    border: `1px solid ${sw.ring}`,
                  }}
                />
              );
            })}
          </div>
        )}

        {/* GitHub Star Link */}
        <a
          href="https://github.com/haskaomni/mawari"
          target="_blank"
          rel="noopener noreferrer"
          title={t('nav.githubStarTitle')}
          aria-label={t('nav.githubStarTitle')}
          className="inline-flex items-center justify-center gap-1.5 h-8 w-8 md:w-auto md:px-2.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-xs font-bold text-[#1E2B4F] transition whitespace-nowrap shrink-0"
        >
          <svg
            viewBox="0 0 16 16"
            aria-hidden="true"
            className="w-3.5 h-3.5 fill-current shrink-0"
          >
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
          </svg>
          <span className="hidden md:inline-flex items-center gap-1">
            <Star className="w-3 h-3 text-[#D97706] fill-[#F59E0B]" />
            <span>{t('nav.githubStar')}</span>
          </span>
        </a>

        {/* Language Switcher */}
        <div className="relative" ref={langRef}>
          <button
            type="button"
            onClick={() => setLangOpen((v) => !v)}
            title={t('nav.language')}
            aria-label={t('nav.language')}
            className="inline-flex items-center gap-1 h-8 px-1.5 sm:px-2 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-[11px] font-bold text-[#1E2B4F] transition cursor-pointer whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5 text-[#5D5851]" />
            <span>{currentLang.short}</span>
          </button>
          {langOpen && (
            <div className="absolute right-0 mt-1.5 w-32 rounded-xl border border-[#DFD9CE] bg-white shadow-xl p-1 z-50">
              {LOCALE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setLocale(opt.id);
                    setLangOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
                    locale === opt.id
                      ? 'bg-[#E5F4F1] text-[#1A7F74]'
                      : 'text-[#1E2B4F] hover:bg-[#F4F1EA]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="text-[10px] opacity-70">{opt.short}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* API Settings */}
        <button
          type="button"
          onClick={onOpenSettings}
          title={t('nav.relayTitle')}
          aria-label={t('nav.relay')}
          className="inline-flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-xs font-semibold text-[#1E2B4F] transition cursor-pointer whitespace-nowrap"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              hasRelayKey ? 'bg-[#1A7F74]' : 'bg-[#D97706]'
            }`}
          />
          <KeyRound className="w-3.5 h-3.5 text-[#5D5851]" />
          <span className="hidden md:inline">{t('nav.relay')}</span>
        </button>

        {/* Import */}
        <button
          type="button"
          onClick={onImportClick}
          title={t('nav.importTitle')}
          aria-label={t('nav.import')}
          className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-xs font-semibold text-[#1E2B4F] transition cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5 text-[#5D5851]" />
          <span className="hidden lg:inline">{t('nav.import')}</span>
        </button>

        {/* Export Dropdown */}
        <div className="relative hidden sm:block" ref={menuRef}>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => setExportOpen((v) => !v)}
            aria-label={t('nav.export')}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] disabled:opacity-60 text-xs font-semibold text-[#1E2B4F] transition cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#5D5851]" />
            <span className="hidden lg:inline">{t('nav.export')}</span>
            <ChevronDown className="w-3 h-3 text-[#7A746C]" />
          </button>
          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-56 rounded-xl border border-[#DFD9CE] bg-white shadow-xl p-1.5 z-50">
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportHtml();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#1E2B4F] hover:bg-[#E5F4F1] hover:text-[#1A7F74] transition cursor-pointer text-left"
              >
                <FileCode2 className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">{t('nav.exportHtml')}</div>
                  <div className="text-[10px] text-[#7A746C]">{t('nav.exportHtmlDesc')}</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false);
                  onExportZip();
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#1E2B4F] hover:bg-[#E5F4F1] hover:text-[#1A7F74] transition cursor-pointer text-left"
              >
                <FolderArchive className="w-4 h-4 shrink-0" />
                <div>
                  <div className="font-semibold">{t('nav.exportZip')}</div>
                  <div className="text-[10px] text-[#7A746C]">{t('nav.exportZipDesc')}</div>
                </div>
              </button>
              {canExportVideo && onDownloadVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setExportOpen(false);
                    onDownloadVideo();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#1E2B4F] hover:bg-[#E5F4F1] hover:text-[#1A7F74] transition cursor-pointer text-left"
                >
                  <Film className="w-4 h-4 shrink-0" />
                  <div>
                    <div className="font-semibold">{t('nav.downloadVideo')}</div>
                    <div className="text-[10px] text-[#7A746C]">{t('nav.downloadVideoDesc')}</div>
                  </div>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live Background Task Queue Pill */}
        {totalTaskCount > 0 && onOpenTaskQueue && (
          <button
            type="button"
            onClick={onOpenTaskQueue}
            title={t('nav.tasksTitle')}
            aria-label={t('nav.tasksTitle')}
            className={`inline-flex items-center gap-1 sm:gap-1.5 h-8 px-2 sm:px-2.5 rounded-lg border text-xs font-bold transition cursor-pointer whitespace-nowrap ${
              actionNeededTaskCount > 0
                ? 'border-[#D97706]/45 bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]'
                : 'border-[#1A7F74]/35 bg-[#E5F4F1] text-[#115E59] hover:bg-[#D1EFE9]'
            }`}
          >
            {runningTaskCount > 0 ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#1A7F74]" />
            ) : (
              <span className="w-2 h-2 rounded-full bg-[#D97706] animate-pulse" />
            )}
            <span className="hidden sm:inline">
              {actionNeededTaskCount > 0
                ? t('nav.tasksPending', { count: actionNeededTaskCount })
                : t('nav.tasksRunning', { count: runningTaskCount })}
            </span>
            <span className="sm:hidden font-mono-num">{totalTaskCount}</span>
          </button>
        )}

        {/* Primary CTA */}
        <button
          type="button"
          onClick={onOpenCreator}
          aria-label={t('nav.create')}
          title={t('nav.create')}
          className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3.5 rounded-lg bg-[#1A7F74] hover:bg-[#156960] text-white text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t('nav.create')}</span>
        </button>
      </div>
    </header>
  );
};
