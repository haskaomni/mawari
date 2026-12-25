import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Film,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { CharacterAssetMeta, CreationTask } from '../types/asset';
import { isTaskActionNeeded, isTaskRunning } from '../services/taskQueue';
import { getLocalizedPresetName, getLocalizedStyleLabel, useI18n } from '../i18n';

interface AssetShelfRailProps {
  builtins: CharacterAssetMeta[];
  vaultItems: CharacterAssetMeta[];
  activeId: string;
  tasks?: CreationTask[];
  activeTaskId?: string | null;
  onSelect: (meta: CharacterAssetMeta) => void;
  onSelectTask?: (taskId: string) => void;
  onCancelTask?: (taskId: string) => void;
  onToggleFavorite: (meta: CharacterAssetMeta) => void;
  onOpenCreator: () => void;
}

export const AssetShelfRail: React.FC<AssetShelfRailProps> = ({
  builtins,
  vaultItems,
  activeId,
  tasks = [],
  activeTaskId = null,
  onSelect,
  onSelectTask,
  onCancelTask,
  onToggleFavorite,
  onOpenCreator,
}) => {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState('');

  const matchItem = (item: CharacterAssetMeta) => {
    const q = query.trim().toLowerCase();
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
  };

  const filteredVault = useMemo(() => vaultItems.filter(matchItem), [vaultItems, query, locale]);
  const filteredBuiltins = useMemo(() => builtins.filter(matchItem), [builtins, query, locale]);

  const renderCard = (item: CharacterAssetMeta) => {
    const isActive = item.id === activeId;
    const isBuiltin = item.sourceType === 'builtin';
    const styleLabel = getLocalizedStyleLabel(item.style, locale);
    const displayName = getLocalizedPresetName(item.id, item.name, locale);
    return (
      <div
        key={item.id}
        role="button"
        tabIndex={0}
        onClick={() => onSelect(item)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(item);
          }
        }}
        className={`group relative flex items-center gap-2.5 p-2 rounded-xl border transition cursor-pointer ${
          isActive
            ? 'border-[#1A7F74] bg-[#E5F4F1]/65 shadow-xs'
            : 'border-[#E5E0D6] bg-white hover:border-[#1A7F74]/50'
        }`}
      >
        <div className="relative w-11 h-14 rounded-lg overflow-hidden bg-white border border-[#EAE5DC] shrink-0">
          <img
            src={item.thumbnailUrl || item.frontImageUrl}
            alt={displayName}
            className="w-full h-full object-cover object-top"
            loading="lazy"
          />
          <span className="absolute bottom-0.5 right-0.5 px-1 py-0.2 rounded bg-[#1E2B4F]/75 text-white text-[8.5px] font-mono-num">
            {item.frameCount}f
          </span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-[#1E2B4F] truncate">{displayName}</span>
            {!isBuiltin && (
              <button
                type="button"
                title={item.favorite ? t('inspector.favRemove') : t('inspector.favAdd')}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(item);
                }}
                className={`p-0.5 rounded transition cursor-pointer ${
                  item.favorite
                    ? 'text-[#E85D2A]'
                    : 'text-[#C5BFAE] opacity-0 group-hover:opacity-100 hover:text-[#E85D2A]'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={item.favorite ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>
          <div className="flex items-center gap-1 mt-1">
            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-[#F3F0E8] text-[#5D5851]">
              {styleLabel}
            </span>
            {isBuiltin && (
              <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-[#E5F4F1] text-[#1A7F74]">
                {t('shelf.exampleBadge')}
              </span>
            )}
          </div>
          <div className="text-[10px] text-[#7A746C] mt-1 truncate">
            {item.loopEnd - item.loopStart > 0
              ? t('shelf.loopShort', { start: item.loopStart, end: item.loopEnd })
              : t('shelf.seamless')}
          </div>
        </div>
      </div>
    );
  };

  return (
    <aside className="w-full lg:w-60 xl:w-64 shrink-0 border-r border-[#E5E0D6] bg-[#FAF8F4] flex flex-col min-h-0 h-full">
      <div className="p-3 border-b border-[#E5E0D6]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#8C867D] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('shelf.searchPlaceholder')}
            className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-[#DCD6C9] bg-white text-xs text-[#1E2B4F] placeholder:text-[#9E978D] focus:border-[#1A7F74] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto studio-scroll p-3 space-y-4">
        {/* Background Creation Task Queue */}
        {tasks.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-[#1A7F74] uppercase tracking-wider flex items-center gap-1.5">
                <Loader2
                  className={`w-3 h-3 ${
                    tasks.some(isTaskRunning) ? 'animate-spin' : 'hidden'
                  }`}
                />
                {t('shelf.taskQueue')} ({tasks.length})
              </span>
            </div>
            <div className="space-y-2">
              {tasks.map((task) => {
                const running = isTaskRunning(task);
                const actionNeeded = isTaskActionNeeded(task);
                const isFailed = task.phase === 'failed';
                const isSelected = task.id === activeTaskId;
                const thumb = task.portraitUrl || task.uploadedUrl || task.previewSnapshots[0]?.dataUrl;
                const progressPct =
                  task.progress >= 0 ? Math.max(4, Math.min(100, task.progress)) : 35;

                return (
                  <div
                    key={task.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectTask?.(task.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectTask?.(task.id);
                      }
                    }}
                    className={`group relative rounded-xl border p-2 transition cursor-pointer ${
                      isSelected
                        ? 'border-[#1A7F74] bg-[#E5F4F1] shadow-xs'
                        : actionNeeded
                        ? 'border-[#D97706]/45 bg-[#FFFBEB] hover:border-[#D97706]'
                        : isFailed
                        ? 'border-[#DC2626]/35 bg-[#FEF2F2] hover:border-[#DC2626]'
                        : 'border-[#1A7F74]/30 bg-white hover:border-[#1A7F74]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="relative w-10 h-12 rounded-lg overflow-hidden bg-[#F4F1EA] border border-[#E5E0D6] shrink-0 flex items-center justify-center">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={task.name}
                            className="w-full h-full object-cover object-top"
                          />
                        ) : task.entryTab === 'video' ? (
                          <Film className="w-4 h-4 text-[#1A7F74]" />
                        ) : (
                          <Sparkles className="w-4 h-4 text-[#1A7F74]" />
                        )}
                        {running && (
                          <div className="absolute inset-0 bg-[#1E2B4F]/35 flex items-center justify-center">
                            <Loader2 className="w-3.5 h-3.5 text-white animate-spin" />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-[#1E2B4F] truncate">
                            {task.name}
                          </span>
                          <button
                            type="button"
                            title={t('shelf.cancelTaskTitle')}
                            onClick={(e) => {
                              e.stopPropagation();
                              onCancelTask?.(task.id);
                            }}
                            className="p-0.5 rounded text-[#9E978D] hover:text-[#DC2626] hover:bg-black/5 opacity-70 group-hover:opacity-100 cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>

                        <div
                          className={`mt-0.5 flex items-center gap-1 text-[10.5px] font-semibold ${
                            actionNeeded
                              ? 'text-[#B45309]'
                              : isFailed
                              ? 'text-[#B91C1C]'
                              : 'text-[#1A7F74]'
                          }`}
                        >
                          {actionNeeded && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] animate-pulse shrink-0" />
                          )}
                          {isFailed && <AlertCircle className="w-3 h-3 shrink-0" />}
                          <span className="truncate">
                            {task.statusText}
                            {task.phase === 'generating_video' && task.elapsedSec > 0
                              ? ` · ${task.elapsedSec}s`
                              : ''}
                          </span>
                          {actionNeeded && <ArrowRight className="w-2.5 h-2.5 shrink-0" />}
                        </div>

                        {running && (
                          <div className="mt-1.5 h-1.5 rounded-full bg-[#EAE5DA] overflow-hidden">
                            <div
                              className={`h-full rounded-full bg-[#1A7F74] transition-all duration-300 ${
                                task.progress < 0 ? 'animate-pulse w-2/3' : ''
                              }`}
                              style={task.progress >= 0 ? { width: `${progressPct}%` } : undefined}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Vault section */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#1E2B4F] uppercase tracking-wider">
              {t('shelf.myVault')} ({filteredVault.length})
            </span>
          </div>
          {filteredVault.length > 0 ? (
            <div className="space-y-2">{filteredVault.map(renderCard)}</div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#D6CFC2] bg-white/60 p-3 text-center">
              <Sparkles className="w-4 h-4 text-[#1A7F74] mx-auto mb-1" />
              <p className="text-[11px] text-[#6D675F] leading-relaxed">
                {vaultItems.length === 0 ? t('shelf.emptyVault') : t('shelf.noMatch')}
              </p>
            </div>
          )}
        </div>

        {/* Builtin Showcase */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold text-[#7A746C] uppercase tracking-wider">
              {t('shelf.builtins')} ({filteredBuiltins.length})
            </span>
          </div>
          <div className="space-y-2">{filteredBuiltins.map(renderCard)}</div>
        </div>
      </div>

      <div className="p-3 pb-safe border-t border-[#E5E0D6] bg-white/60">
        <button
          type="button"
          onClick={onOpenCreator}
          className="w-full h-9 rounded-xl bg-[#1A7F74] hover:bg-[#156960] text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t('shelf.createNew')}
        </button>
      </div>
    </aside>
  );
};
