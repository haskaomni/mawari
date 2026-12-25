import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Layers, Loader2, SlidersHorizontal, Upload, X } from 'lucide-react';
import type {
  CharacterAsset,
  CharacterAssetMeta,
  RelayConfig,
  StageSettings,
  StageThemeId,
} from './types/asset';
import {
  BUILTIN_ASSET_METAS,
  DEFAULT_BUILTIN_ASSET_ID,
  isBuiltinAssetId,
  loadBuiltinPreset,
} from './lib/builtinPresets';
import {
  hasRelayCredentials,
  loadRelayConfig,
} from './services/relayConfig';
import {
  deleteAssetFromVault,
  getActiveAssetId,
  listAssetsMeta,
  loadAssetFromVault,
  setActiveAssetId,
  updateAssetMeta,
} from './services/vaultStorage';
import { exportAssetAsSingleHtml } from './utils/exportHtml';
import {
  exportAssetBundleZip,
  exportVaultBackupZip,
  importArchiveZip,
} from './utils/assetArchive';
import { TopNav } from './components/TopNav';
import { AssetShelfRail } from './components/AssetShelfRail';
import {
  Stage3DViewport,
  type Stage3DViewportHandle,
} from './components/Stage3DViewport';
import { StageInspectorRail } from './components/StageInspectorRail';
import { VaultGalleryView } from './components/VaultGalleryView';
import { RelaySettingsModal } from './components/RelaySettingsModal';
import {
  isTaskActionNeeded,
  isTaskRunning,
  taskQueue,
} from './services/taskQueue';
import {
  type CreatorEntryTab,
  CreatorModal,
} from './components/CreatorModal';
import { useI18n } from './i18n';

const DEFAULT_STAGE_SETTINGS: StageSettings = {
  theme: 'paper',
  pedestalEnabled: true,
  cutoutEnabled: true,
  cutoutTolerance: 14,
  acrylicCaseEnabled: false,
  interpEnabled: false,
  autoRotate: false,
  speed: 1,
  zoom: 1,
  panX: 0,
  panY: 0,
};

export default function App() {
  const { t } = useI18n();
  const [mode, setMode] = useState<'stage' | 'vault'>('stage');
  const [relayConfig, setRelayConfig] = useState<RelayConfig>(() => loadRelayConfig());
  const [settings, setSettings] = useState<StageSettings>(DEFAULT_STAGE_SETTINGS);

  const [vaultMetas, setVaultMetas] = useState<CharacterAssetMeta[]>([]);
  const [activeAsset, setActiveAsset] = useState<CharacterAsset | null>(null);
  const [isLoadingAsset, setIsLoadingAsset] = useState(true);

  const [telemetry, setTelemetry] = useState({ angle: 0, frameA: 0, frameB: 1, frac: 0 });

  // Background task queue subscription
  const tasks = useSyncExternalStore(taskQueue.subscribe, taskQueue.getTasks);
  const runningTaskCount = tasks.filter(isTaskRunning).length;
  const actionNeededTaskCount = tasks.filter(isTaskActionNeeded).length;

  // Modals & Drawers
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [activeCreatorTaskId, setActiveCreatorTaskId] = useState<string | null>(null);
  const [creatorInitialTab, setCreatorInitialTab] = useState<CreatorEntryTab>('text');
  const [droppedVideo, setDroppedVideo] = useState<File | null>(null);
  const [droppedImage, setDroppedImage] = useState<File | null>(null);
  const [mobileSheet, setMobileSheet] = useState<'none' | 'shelf' | 'inspector'>('none');

  const creatorOpenRef = useRef(creatorOpen);
  creatorOpenRef.current = creatorOpen;
  const activeCreatorTaskIdRef = useRef(activeCreatorTaskId);
  activeCreatorTaskIdRef.current = activeCreatorTaskId;

  const [isExporting, setIsExporting] = useState(false);
  const [isDragOverWindow, setIsDragOverWindow] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const stageRef = useRef<Stage3DViewportHandle>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const refreshVaultMetas = useCallback(async () => {
    const list = await listAssetsMeta();
    setVaultMetas(list);
    return list;
  }, []);

  // Initial hydration: load vault list + restore last active asset (or default anime preset)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setIsLoadingAsset(true);
      await refreshVaultMetas();
      const savedId = getActiveAssetId();
      try {
        let loaded: CharacterAsset | null = null;
        if (savedId && !isBuiltinAssetId(savedId)) {
          loaded = await loadAssetFromVault(savedId);
        }
        if (!loaded) {
          loaded = await loadBuiltinPreset(savedId || DEFAULT_BUILTIN_ASSET_ID);
        }
        if (!cancelled) {
          setActiveAsset(loaded);
          setActiveAssetId(loaded.id);
        }
      } catch {
        const fallback = await loadBuiltinPreset(DEFAULT_BUILTIN_ASSET_ID);
        if (!cancelled) setActiveAsset(fallback);
      } finally {
        if (!cancelled) setIsLoadingAsset(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshVaultMetas]);

  const handleSettingsChange = useCallback((patch: Partial<StageSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  // Automatically enable smart border flood-fill cutout when switching to dark/transparent stage
  const handleThemeChange = useCallback(
    (theme: StageThemeId) => {
      setSettings((prev) => {
        const isDarkOrAlpha =
          theme === 'obsidian' || theme === 'cyber' || theme === 'transparent';
        const nextCutout = isDarkOrAlpha ? true : prev.cutoutEnabled;
        if (isDarkOrAlpha && !prev.cutoutEnabled) {
          showToast(t('app.autoCutoutEnabled'));
        }
        return { ...prev, theme, cutoutEnabled: nextCutout };
      });
    },
    [showToast, t]
  );

  const loadAssetByMeta = useCallback(async (meta: CharacterAssetMeta): Promise<CharacterAsset | null> => {
    if (isBuiltinAssetId(meta.id)) {
      return loadBuiltinPreset(meta.id);
    }
    return loadAssetFromVault(meta.id);
  }, []);

  const handleSelectAsset = useCallback(
    async (meta: CharacterAssetMeta) => {
      if (activeAsset?.id === meta.id) {
        setMode('stage');
        setMobileSheet('none');
        return;
      }
      setIsLoadingAsset(true);
      try {
        const loaded = await loadAssetByMeta(meta);
        if (loaded) {
          setActiveAsset(loaded);
          setActiveAssetId(loaded.id);
          setSettings((prev) => ({ ...prev, zoom: 1, panX: 0, panY: 0 }));
          setMode('stage');
          setMobileSheet('none');
        } else {
          showToast(t('app.cannotLoadAsset'));
        }
      } finally {
        setIsLoadingAsset(false);
      }
    },
    [activeAsset?.id, loadAssetByMeta, showToast, t]
  );

  const handleToggleFavorite = useCallback(
    async (meta: CharacterAssetMeta) => {
      if (isBuiltinAssetId(meta.id)) return;
      const updated = await updateAssetMeta(meta.id, { favorite: !meta.favorite });
      if (updated) {
        await refreshVaultMetas();
        if (activeAsset?.id === meta.id) {
          setActiveAsset((prev) => (prev ? { ...prev, favorite: updated.favorite } : prev));
        }
      }
    },
    [activeAsset?.id, refreshVaultMetas]
  );

  const handleRenameActiveAsset = useCallback(
    async (nextName: string) => {
      if (!activeAsset || isBuiltinAssetId(activeAsset.id)) return;
      const updated = await updateAssetMeta(activeAsset.id, { name: nextName });
      if (updated) {
        await refreshVaultMetas();
        setActiveAsset((prev) => (prev ? { ...prev, name: updated.name } : prev));
        showToast(t('app.renamed', { name: updated.name }));
      }
    },
    [activeAsset, refreshVaultMetas, showToast, t]
  );

  const handleToggleInvertSpin = useCallback(async () => {
    if (!activeAsset) return;
    const next = !activeAsset.invertSpin;
    setActiveAsset((prev) => (prev ? { ...prev, invertSpin: next } : prev));
    if (!isBuiltinAssetId(activeAsset.id)) {
      const updated = await updateAssetMeta(activeAsset.id, { invertSpin: next });
      if (updated) {
        await refreshVaultMetas();
      }
    }
    showToast(next ? t('app.invertOn') : t('app.invertOff'));
  }, [activeAsset, refreshVaultMetas, showToast, t]);

  const handleDeleteAsset = useCallback(
    async (meta: CharacterAssetMeta) => {
      if (isBuiltinAssetId(meta.id)) return;
      await deleteAssetFromVault(meta.id);
      const remaining = await refreshVaultMetas();
      showToast(t('app.deleted', { name: meta.name }));
      if (activeAsset?.id === meta.id) {
        if (remaining.length > 0) {
          const next = await loadAssetFromVault(remaining[0].id);
          if (next) {
            setActiveAsset(next);
            setActiveAssetId(next.id);
            return;
          }
        }
        const fallback = await loadBuiltinPreset(DEFAULT_BUILTIN_ASSET_ID);
        setActiveAsset(fallback);
        setActiveAssetId(fallback.id);
      }
    },
    [activeAsset?.id, refreshVaultMetas, showToast, t]
  );

  // Wire background task queue callbacks & restore any resumable video tasks
  useEffect(() => {
    taskQueue.restoreFromSession();
    taskQueue.setCallbacks({
      onNotify: showToast,
      onAssetSaved: async (saved, taskId) => {
        await refreshVaultMetas();
        const isWatchingThis =
          creatorOpenRef.current && activeCreatorTaskIdRef.current === taskId;
        if (isWatchingThis) {
          setCreatorOpen(false);
          setActiveCreatorTaskId(null);
          setActiveAsset(saved);
          setActiveAssetId(saved.id);
          setMode('stage');
        }
        showToast(t('app.assetSaved', { name: saved.name }));
      },
    });
  }, [refreshVaultMetas, showToast, t]);

  const openNewCreator = useCallback((initialTab: CreatorEntryTab = 'text') => {
    setDroppedVideo(null);
    setDroppedImage(null);
    setActiveCreatorTaskId(null);
    setCreatorInitialTab(initialTab);
    setCreatorOpen(true);
    setMobileSheet('none');
  }, []);

  const openTaskInCreator = useCallback((taskId: string) => {
    setDroppedVideo(null);
    setDroppedImage(null);
    setActiveCreatorTaskId(taskId);
    setCreatorOpen(true);
    setMobileSheet('none');
  }, []);

  const handleCancelTask = useCallback(
    (taskId: string) => {
      taskQueue.cancelAndRemoveTask(taskId);
      if (activeCreatorTaskIdRef.current === taskId) {
        setActiveCreatorTaskId(null);
      }
      showToast(t('app.taskCancelled'));
    },
    [showToast, t]
  );

  const handleCloseCreator = useCallback(() => {
    const tid = activeCreatorTaskIdRef.current;
    if (tid) {
      const task = taskQueue.getTask(tid);
      if (task && isTaskRunning(task)) {
        showToast(t('app.taskBackgrounded', { name: task.name }));
      }
    }
    setCreatorOpen(false);
    setDroppedVideo(null);
    setDroppedImage(null);
  }, [showToast, t]);

  const handleOpenTaskQueueFromNav = useCallback(() => {
    const priority =
      tasks.find(isTaskActionNeeded) ||
      tasks.find((t) => t.phase === 'failed') ||
      tasks[0];
    if (priority) {
      openTaskInCreator(priority.id);
    }
  }, [tasks, openTaskInCreator]);

  const handleAssetCreated = useCallback(
    async (asset: CharacterAsset) => {
      await refreshVaultMetas();
      setActiveAsset(asset);
      setActiveAssetId(asset.id);
      setMode('stage');
      showToast(t('app.assetCreated', { name: asset.name }));
    },
    [refreshVaultMetas, showToast, t]
  );

  const handleImportFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip')) {
        try {
          showToast(t('app.importingZip'));
          const imported = await importArchiveZip(file);
          await refreshVaultMetas();
          if (imported.length > 0) {
            setActiveAsset(imported[0]);
            setActiveAssetId(imported[0].id);
            setMode('stage');
            showToast(
              imported.length === 1
                ? t('app.importedSingle', { name: imported[0].name })
                : t('app.importedZipCount', { count: imported.length })
            );
          }
        } catch (err: any) {
          showToast(t('app.importFailed', { msg: err?.message || 'Error' }));
        }
        return;
      }

      if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(lower)) {
        setDroppedImage(null);
        setDroppedVideo(file);
        setActiveCreatorTaskId(null);
        setCreatorInitialTab('video');
        setCreatorOpen(true);
        return;
      }

      if (file.type.startsWith('image/')) {
        setDroppedVideo(null);
        setDroppedImage(file);
        setActiveCreatorTaskId(null);
        setCreatorInitialTab('photo');
        setCreatorOpen(true);
        return;
      }

      showToast(t('app.importUnsupported'));
    },
    [refreshVaultMetas, showToast, t]
  );

  const handleExportHtml = useCallback(async () => {
    if (!activeAsset || isExporting) return;
    setIsExporting(true);
    try {
      showToast(t('app.exportingHtml'));
      await exportAssetAsSingleHtml(activeAsset);
      showToast(t('app.exportedHtml', { name: activeAsset.name.replace(/\s+/g, '_') }));
    } catch (err: any) {
      showToast(t('app.exportHtmlFailed', { msg: err?.message || 'Error' }));
    } finally {
      setIsExporting(false);
    }
  }, [activeAsset, isExporting, showToast, t]);

  const handleExportZip = useCallback(async () => {
    if (!activeAsset || isExporting) return;
    setIsExporting(true);
    try {
      showToast(t('app.exportingZip'));
      await exportAssetBundleZip(activeAsset);
      showToast(t('app.exportedZip', { name: activeAsset.name.replace(/\s+/g, '_') }));
    } catch (err: any) {
      showToast(t('app.exportZipFailed', { msg: err?.message || 'Error' }));
    } finally {
      setIsExporting(false);
    }
  }, [activeAsset, isExporting, showToast, t]);

  const handleExportBackup = useCallback(async () => {
    try {
      const count = await exportVaultBackupZip();
      if (count === 0) showToast(t('app.noBackupItems'));
      else showToast(t('app.exportedBackup'));
    } catch (err: any) {
      showToast(t('app.exportBackupFailed', { msg: err?.message || 'Error' }));
    }
  }, [showToast, t]);

  const handleDownloadVideo = useCallback(() => {
    if (!activeAsset?.videoUrl) return;
    const a = document.createElement('a');
    a.href = activeAsset.videoUrl;
    a.download = `${activeAsset.name.replace(/\s+/g, '_')}_360.mp4`;
    a.click();
  }, [activeAsset]);

  const handleTelemetry = useCallback((angle: number, frameA: number, frameB: number, frac: number) => {
    setTelemetry({ angle, frameA, frameB, frac });
  }, []);

  return (
    <div
      className="h-dvh w-screen flex flex-col overflow-hidden bg-[#F4F1EA]"
      onDragEnter={(e) => {
        if (creatorOpen || settingsOpen) return;
        e.preventDefault();
        dragDepthRef.current++;
        setIsDragOverWindow(true);
      }}
      onDragOver={(e) => {
        if (creatorOpen || settingsOpen) return;
        e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragOverWindow(false);
      }}
      onDrop={(e) => {
        if (creatorOpen || settingsOpen) return;
        e.preventDefault();
        dragDepthRef.current = 0;
        setIsDragOverWindow(false);
        const f = e.dataTransfer.files?.[0];
        if (f) handleImportFile(f);
      }}
    >
      {/* Hidden global file import input */}
      <input
        ref={importInputRef}
        type="file"
        accept=".zip,video/*,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) handleImportFile(f);
        }}
      />

      {/* Global Drag Overlay */}
      {isDragOverWindow && (
        <div className="pointer-events-none fixed inset-4 z-50 rounded-3xl border-2 border-dashed border-[#1A7F74] bg-[#E5F4F1]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-3 text-center px-6">
          <div className="w-14 h-14 rounded-2xl bg-[#1A7F74] text-white flex items-center justify-center shadow-lg">
            <Upload className="w-7 h-7" />
          </div>
          <div className="text-lg font-extrabold text-[#1E2B4F]">{t('app.dropOverlayTitle')}</div>
          <p className="text-xs text-[#115E59]">{t('app.dropOverlayDesc')}</p>
        </div>
      )}

      {/* Top Navigation */}
      <TopNav
        mode={mode}
        onModeChange={setMode}
        vaultCount={vaultMetas.length + BUILTIN_ASSET_METAS.length}
        stageTheme={settings.theme}
        onThemeChange={handleThemeChange}
        hasRelayKey={hasRelayCredentials(relayConfig)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenCreator={() => openNewCreator('text')}
        onImportClick={() => importInputRef.current?.click()}
        onExportHtml={handleExportHtml}
        onExportZip={handleExportZip}
        onDownloadVideo={activeAsset?.videoUrl ? handleDownloadVideo : undefined}
        canExportVideo={Boolean(activeAsset?.videoUrl)}
        isExporting={isExporting}
        runningTaskCount={runningTaskCount}
        actionNeededTaskCount={actionNeededTaskCount}
        totalTaskCount={tasks.length}
        onOpenTaskQueue={handleOpenTaskQueueFromNav}
      />

      {/* Main Content */}
      {mode === 'vault' ? (
        <VaultGalleryView
          builtins={BUILTIN_ASSET_METAS}
          vaultItems={vaultMetas}
          activeId={activeAsset?.id || ''}
          onOpenInStage={handleSelectAsset}
          onLoadAssetPreview={loadAssetByMeta}
          onToggleFavorite={handleToggleFavorite}
          onDeleteAsset={handleDeleteAsset}
          onExportBackup={handleExportBackup}
          onImportClick={() => importInputRef.current?.click()}
          onOpenCreator={() => openNewCreator('text')}
        />
      ) : (
        <div className="flex-1 min-h-0 flex relative overflow-hidden">
          {/* Desktop Left Shelf Rail */}
          <div className="hidden lg:flex min-h-0">
            <AssetShelfRail
              builtins={BUILTIN_ASSET_METAS}
              vaultItems={vaultMetas}
              activeId={activeAsset?.id || ''}
              tasks={tasks}
              activeTaskId={creatorOpen ? activeCreatorTaskId : null}
              onSelect={handleSelectAsset}
              onSelectTask={openTaskInCreator}
              onCancelTask={handleCancelTask}
              onToggleFavorite={handleToggleFavorite}
              onOpenCreator={() => openNewCreator('text')}
            />
          </div>

          {/* Center Web3D Stage */}
          <main className="flex-1 min-w-0 min-h-0 flex flex-col relative">
            {!activeAsset ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-[#F3F0E8]">
                <Loader2 className="w-7 h-7 animate-spin text-[#1A7F74]" />
                <span className="text-xs font-bold text-[#1E2B4F]">{t('app.loadingAsset')}</span>
              </div>
            ) : (
              <>
                <Stage3DViewport
                  ref={stageRef}
                  asset={activeAsset}
                  settings={settings}
                  onSettingsChange={handleSettingsChange}
                  onTelemetry={handleTelemetry}
                  onToast={showToast}
                />
                {isLoadingAsset && (
                  <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2.5 bg-[#F3F0E8]/60 backdrop-blur-[1px] pointer-events-none">
                    <Loader2 className="w-6 h-6 animate-spin text-[#1A7F74]" />
                    <span className="text-xs font-bold text-[#1E2B4F]">{t('app.loadingAsset')}</span>
                  </div>
                )}
              </>
            )}

            {/* Mobile Drawer Trigger Pills (left side so top-right shot/fullscreen stays clear) */}
            <div className="lg:hidden absolute top-14 left-2.5 flex flex-col gap-1.5 z-20">
              <button
                type="button"
                onClick={() => setMobileSheet('shelf')}
                className="w-9 h-9 rounded-xl bg-white/90 border border-[#DCD6C9] shadow-sm flex items-center justify-center text-[#1E2B4F] cursor-pointer active:scale-95 transition"
                title={t('stage.drawerShelfTitle')}
                aria-label={t('stage.drawerShelfTitle')}
              >
                <Layers className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMobileSheet('inspector')}
                className="w-9 h-9 rounded-xl bg-white/90 border border-[#DCD6C9] shadow-sm flex items-center justify-center text-[#1E2B4F] cursor-pointer active:scale-95 transition"
                title={t('stage.drawerInspectorTitle')}
                aria-label={t('stage.drawerInspectorTitle')}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            </div>
          </main>

          {/* Desktop Right Inspector Rail */}
          {activeAsset && (
            <div className="hidden lg:flex min-h-0">
              <StageInspectorRail
                asset={activeAsset}
                angle={telemetry.angle}
                frameA={telemetry.frameA}
                frameB={telemetry.frameB}
                blendFrac={telemetry.frac}
                settings={settings}
                onAngleChange={(deg) => stageRef.current?.setAngleImmediate(deg)}
                onSettingsChange={handleSettingsChange}
                onThemeChange={handleThemeChange}
                onResetCamera={() => stageRef.current?.resetCamera()}
                onRenameAsset={handleRenameActiveAsset}
                onToggleFavorite={() => handleToggleFavorite(activeAsset)}
                onToggleInvertSpin={handleToggleInvertSpin}
                onExportHtml={handleExportHtml}
                onExportZip={handleExportZip}
                onDownloadVideo={activeAsset.videoUrl ? handleDownloadVideo : undefined}
                onDeleteAsset={
                  !isBuiltinAssetId(activeAsset.id)
                    ? () => handleDeleteAsset(activeAsset)
                    : undefined
                }
              />
            </div>
          )}

          {/* Mobile Drawer Overlay */}
          {mobileSheet !== 'none' && (
            <div
              className="lg:hidden fixed inset-0 z-40 bg-[#1E2B4F]/40 backdrop-blur-xs flex"
              onClick={() => setMobileSheet('none')}
            >
              <div
                className={`relative h-full w-[84vw] max-w-[320px] bg-[#FAF8F4] shadow-2xl flex flex-col ${
                  mobileSheet === 'inspector' ? 'ml-auto' : ''
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setMobileSheet('none')}
                  aria-label={t('creator.closeBtn')}
                  className="absolute top-2 right-2 z-10 w-7 h-7 rounded-lg bg-white border border-[#DCD6C9] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
                {mobileSheet === 'shelf' ? (
                  <AssetShelfRail
                    builtins={BUILTIN_ASSET_METAS}
                    vaultItems={vaultMetas}
                    activeId={activeAsset?.id || ''}
                    tasks={tasks}
                    activeTaskId={creatorOpen ? activeCreatorTaskId : null}
                    onSelect={handleSelectAsset}
                    onSelectTask={openTaskInCreator}
                    onCancelTask={handleCancelTask}
                    onToggleFavorite={handleToggleFavorite}
                    onOpenCreator={() => openNewCreator('text')}
                  />
                ) : (
                  activeAsset && (
                    <StageInspectorRail
                      asset={activeAsset}
                      angle={telemetry.angle}
                      frameA={telemetry.frameA}
                      frameB={telemetry.frameB}
                      blendFrac={telemetry.frac}
                      settings={settings}
                      onAngleChange={(deg) => stageRef.current?.setAngleImmediate(deg)}
                      onSettingsChange={handleSettingsChange}
                      onThemeChange={handleThemeChange}
                      onResetCamera={() => stageRef.current?.resetCamera()}
                      onRenameAsset={handleRenameActiveAsset}
                      onToggleFavorite={() => handleToggleFavorite(activeAsset)}
                      onToggleInvertSpin={handleToggleInvertSpin}
                      onExportHtml={handleExportHtml}
                      onExportZip={handleExportZip}
                      onDownloadVideo={activeAsset.videoUrl ? handleDownloadVideo : undefined}
                      onDeleteAsset={
                        !isBuiltinAssetId(activeAsset.id)
                          ? () => handleDeleteAsset(activeAsset)
                          : undefined
                      }
                    />
                  )
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <CreatorModal
        open={creatorOpen}
        relayConfig={relayConfig}
        taskId={activeCreatorTaskId}
        tasks={tasks}
        initialTab={creatorInitialTab}
        initialVideoFile={droppedVideo}
        initialImageFile={droppedImage}
        disableEsc={settingsOpen}
        onBindTaskId={setActiveCreatorTaskId}
        onClose={handleCloseCreator}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <RelaySettingsModal
        open={settingsOpen}
        config={relayConfig}
        onClose={() => setSettingsOpen(false)}
        onSave={(next) => {
          setRelayConfig(next);
          showToast(t('app.relaySaved'));
        }}
      />

      {/* Toast Notification (positioned below top bar so it never blocks bottom dock) */}
      {toast && (
        <div className="fixed top-[60px] sm:top-[68px] left-1/2 -translate-x-1/2 z-[70] max-w-[92vw] px-4 py-2 rounded-full bg-[#1E2B4F]/95 text-white text-xs font-semibold shadow-xl border border-white/10 backdrop-blur-sm pointer-events-none truncate">
          {toast}
        </div>
      )}
    </div>
  );
}
