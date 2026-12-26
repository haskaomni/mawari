import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Dices,
  Download,
  ExternalLink,
  Film,
  ImagePlus,
  KeyRound,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  CreationTask,
  GeneratedPortraitRecord,
  MotionStats,
  RelayConfig,
  StylePresetId,
} from '../types/asset';
import {
  CHARACTER_ARCHETYPE_PRESETS,
  buildTextToPortraitPrompt,
  generateRandomCharacterIdea,
} from '../lib/prompts';
import {
  BUILTIN_PORTRAIT_PRESETS,
  type BuiltinPortraitPreset,
} from '../lib/builtinPresets';
import { detectLoop, smooth } from '../lib/motionAnalyzer';
import { flattenPortraitToPureWhite } from '../lib/localMatting';
import {
  doesConfigSupportLastFrame,
  hasRelayCredentials,
} from '../services/relayConfig';
import {
  deleteGeneratedPortrait,
  listGeneratedPortraits,
  saveGeneratedPortrait,
} from '../services/vaultStorage';
import {
  isTaskRunning,
  taskQueue,
} from '../services/taskQueue';
import { getLocalizedPresetName, useI18n } from '../i18n';

export type CreatorEntryTab = 'text' | 'photo' | 'video';

interface CreatorModalProps {
  open: boolean;
  relayConfig: RelayConfig;
  taskId: string | null;
  tasks: CreationTask[];
  initialTab?: CreatorEntryTab;
  initialVideoFile?: File | null;
  initialImageFile?: File | null;
  disableEsc?: boolean;
  onBindTaskId: (taskId: string | null) => void;
  onClose: () => void;
  onOpenSettings: () => void;
}

const MotionSparkline: React.FC<{
  stats: MotionStats;
  loopStart: number;
  loopEnd: number;
}> = ({ stats, loopStart, loopEnd }) => {
  const width = 460;
  const height = 96;
  const padX = 8;
  const padY = 10;

  const { speedPath, distPath, xStart, xEnd } = useMemo(() => {
    const ds = smooth(stats.diffPrev, 5);
    const maxS = Math.max(0.5, ...ds);
    const maxD = Math.max(1, ...stats.diffTo0);
    const n = Math.max(1, stats.frameCount - 1);
    const sx = (i: number) => padX + (i / n) * (width - padX * 2);
    const sySpeed = (v: number) => height - padY - (v / maxS) * (height - padY * 2);
    const syDist = (v: number) => height - padY - (v / maxD) * (height - padY * 2);

    const sp = ds
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${sySpeed(v).toFixed(1)}`)
      .join(' ');
    const dp = stats.diffTo0
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${sx(i).toFixed(1)},${syDist(v).toFixed(1)}`)
      .join(' ');

    return { speedPath: sp, distPath: dp, xStart: sx(loopStart), xEnd: sx(loopEnd) };
  }, [stats, loopStart, loopEnd]);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full h-24 rounded-xl bg-[#FAF8F4] border border-[#E5E0D6]"
    >
      <rect
        x={xStart}
        y={padY - 4}
        width={Math.max(2, xEnd - xStart)}
        height={height - padY * 2 + 8}
        fill="rgba(26, 127, 116, 0.12)"
      />
      <path d={distPath} fill="none" stroke="#94A3B8" strokeWidth="1.4" strokeDasharray="4 3" />
      <path d={speedPath} fill="none" stroke="#1A7F74" strokeWidth="2" />
      <line x1={xStart} y1={4} x2={xStart} y2={height - 4} stroke="#1A7F74" strokeWidth="2" />
      <line x1={xEnd} y1={4} x2={xEnd} y2={height - 4} stroke="#E85D2A" strokeWidth="2" />
    </svg>
  );
};

export const CreatorModal: React.FC<CreatorModalProps> = ({
  open,
  relayConfig,
  taskId,
  tasks,
  initialTab = 'text',
  initialVideoFile,
  initialImageFile,
  disableEsc = false,
  onBindTaskId,
  onClose,
  onOpenSettings,
}) => {
  const { t, locale } = useI18n();
  const activeTask = useMemo(
    () => (taskId ? tasks.find((t) => t.id === taskId) || null : null),
    [taskId, tasks]
  );

  // Local draft state (used when creating a brand-new task before submission)
  const [draftTab, setDraftTab] = useState<CreatorEntryTab>(initialTab);
  const [draftStyle, setDraftStyle] = useState<StylePresetId>(CHARACTER_ARCHETYPE_PRESETS[0].style);
  const [draftName, setDraftName] = useState(CHARACTER_ARCHETYPE_PRESETS[0].name);
  const [draftDescription, setDraftDescription] = useState(
    CHARACTER_ARCHETYPE_PRESETS[0].description
  );
  const [draftAutoPureWhite, setDraftAutoPureWhite] = useState(true);
  const [draftPhotoMode, setDraftPhotoMode] = useState<'cutout-studio' | 'fullbody-normalize'>('fullbody-normalize');
  const [draftTolerance, setDraftTolerance] = useState(30);
  const [draftFeather, setDraftFeather] = useState(true);
  const [draftUploadedBlob, setDraftUploadedBlob] = useState<Blob | null>(null);
  const [draftUploadedUrl, setDraftUploadedUrl] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [showPreprocessPanel, setShowPreprocessPanel] = useState(false);
  const [showAdvancedExtract, setShowAdvancedExtract] = useState(false);
  const [generatedHistory, setGeneratedHistory] = useState<GeneratedPortraitRecord[]>([]);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const corsVideoInputRef = useRef<HTMLInputElement>(null);
  const lastHandledDropVideoRef = useRef<File | null>(null);
  const lastHandledDropImageRef = useRef<File | null>(null);

  const hasKey = hasRelayCredentials(relayConfig);
  const supportsLastFrame = doesConfigSupportLastFrame(relayConfig);

  // Unified view values: read from activeTask when bound, otherwise from fresh draft
  const step: 1 | 2 | 3 = activeTask ? activeTask.step : 1;
  const tab: CreatorEntryTab = activeTask ? activeTask.entryTab : draftTab;
  const style: StylePresetId = activeTask ? activeTask.style : draftStyle;
  const assetName = activeTask ? activeTask.name : draftName;
  const description = activeTask ? activeTask.description : draftDescription;
  const autoPureWhite = activeTask ? activeTask.autoPureWhite : draftAutoPureWhite;
  const photoMode = activeTask ? activeTask.photoMode : draftPhotoMode;
  const cutoutTolerance = activeTask ? activeTask.cutoutTolerance : draftTolerance;
  const cutoutFeather = activeTask ? activeTask.cutoutFeather : draftFeather;
  const uploadedBlob = activeTask ? activeTask.uploadedBlob : draftUploadedBlob;
  const uploadedUrl = activeTask ? activeTask.uploadedUrl : draftUploadedUrl;
  const portraitBlob = activeTask?.portraitBlob || null;
  const portraitUrl = activeTask?.portraitUrl || null;
  const cutoutPreviewUrl = activeTask?.cutoutPreviewUrl || null;
  const running = activeTask ? isTaskRunning(activeTask) : false;
  const errorMsg = activeTask?.phase === 'failed' ? activeTask.error || activeTask.statusText : draftError;

  const fullPortraitPrompt = useMemo(
    () => buildTextToPortraitPrompt(style, description),
    [style, description]
  );

  const resetLocalDraft = useCallback((nextTab: CreatorEntryTab = 'text') => {
    setDraftTab(nextTab);
    setDraftStyle(CHARACTER_ARCHETYPE_PRESETS[0].style);
    setDraftName(CHARACTER_ARCHETYPE_PRESETS[0].name);
    setDraftDescription(CHARACTER_ARCHETYPE_PRESETS[0].description);
    setDraftAutoPureWhite(true);
    setDraftPhotoMode('fullbody-normalize');
    setDraftTolerance(30);
    setDraftFeather(true);
    setDraftUploadedBlob(null);
    setDraftUploadedUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return null;
    });
    setDraftError(null);
    setShowPromptPreview(false);
    setShowPreprocessPanel(false);
    setShowAdvancedExtract(false);
    if (nextTab === 'photo') {
      setDraftName('');
    }
  }, []);

  // Load generated portrait & used photo history on open
  useEffect(() => {
    if (open) {
      listGeneratedPortraits().then(setGeneratedHistory).catch(() => {});
      if (!taskId) {
        resetLocalDraft(initialTab);
      } else {
        setDraftError(null);
        setShowPreprocessPanel(false);
        setShowAdvancedExtract(false);
      }
    }
  }, [open, taskId, initialTab, resetLocalDraft]);

  // Refresh generated history whenever an active portrait or AI cutout task completes
  const readyPortraitCount = useMemo(
    () => tasks.filter((t) => t.phase === 'portrait_ready').length,
    [tasks]
  );
  const textGeneratedHistory = useMemo(
    () => generatedHistory.filter((r) => (r.source || 'text') === 'text'),
    [generatedHistory]
  );
  const aiCutoutHistory = useMemo(
    () => generatedHistory.filter((r) => r.source === 'ai-cutout'),
    [generatedHistory]
  );
  useEffect(() => {
    if (open && readyPortraitCount > 0) {
      const timer = window.setTimeout(() => {
        listGeneratedPortraits().then(setGeneratedHistory).catch(() => {});
      }, 300);
      return () => window.clearTimeout(timer);
    }
  }, [open, readyPortraitCount]);

  // Escape key closes lightbox first, then modal (NEVER aborts running background tasks!)
  useEffect(() => {
    if (!open || disableEsc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightbox) {
          e.preventDefault();
          setLightbox(null);
          setLightboxZoom(1);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, disableEsc, lightbox, onClose]);

  const handleSetField = (patch: Partial<CreationTask>) => {
    if (activeTask) {
      taskQueue.updateTaskFields(activeTask.id, patch);
    } else {
      if (patch.entryTab !== undefined) setDraftTab(patch.entryTab);
      if (patch.style !== undefined) setDraftStyle(patch.style);
      if (patch.name !== undefined) setDraftName(patch.name);
      if (patch.description !== undefined) setDraftDescription(patch.description);
      if (patch.autoPureWhite !== undefined) setDraftAutoPureWhite(patch.autoPureWhite);
      if (patch.photoMode !== undefined) setDraftPhotoMode(patch.photoMode);
      if (patch.cutoutTolerance !== undefined) setDraftTolerance(patch.cutoutTolerance);
      if (patch.cutoutFeather !== undefined) setDraftFeather(patch.cutoutFeather);
    }
  };

  const handleSelectImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        setDraftError(t('creator.errImageType'));
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setDraftError(t('creator.errImageSize'));
        return;
      }
      setDraftError(null);
      const rawBase = file.name.replace(/\.[^.]+$/, '').trim();
      const isClipboardGeneric = !rawBase || /^image(\s*\(\d+\))?$/i.test(rawBase);
      const suggestedName = isClipboardGeneric ? '' : rawBase;
      const url = URL.createObjectURL(file);
      setShowPreprocessPanel(false);

      if (activeTask) {
        const isArchetypeName = CHARACTER_ARCHETYPE_PRESETS.some((p) => p.name === activeTask.name);
        taskQueue.updateTaskFields(activeTask.id, {
          entryTab: 'photo',
          sourceType: 'photo-to-3d',
          name: !activeTask.name || isArchetypeName ? suggestedName : activeTask.name,
          uploadedBlob: file,
          uploadedUrl: url,
          cutoutPreviewUrl: undefined,
          portraitBlob: undefined,
          portraitUrl: undefined,
          portraitSavedToHistory: false,
          step: 1,
          phase: 'portrait_ready',
          error: undefined,
        });
      } else {
        setDraftTab('photo');
        setDraftName((n) => {
          const isArchetypeName = CHARACTER_ARCHETYPE_PRESETS.some((p) => p.name === n);
          return !n || isArchetypeName ? suggestedName : n;
        });
        setDraftUploadedBlob(file);
        setDraftUploadedUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return url;
        });
      }
    },
    [activeTask]
  );

  // Accept dropped video/image files passed from App
  useEffect(() => {
    if (open && initialVideoFile && initialVideoFile !== lastHandledDropVideoRef.current) {
      lastHandledDropVideoRef.current = initialVideoFile;
      const t = taskQueue.startVideoImportTask(initialVideoFile, initialVideoFile.name, {
        sourceType: 'video-import',
      });
      onBindTaskId(t.id);
    }
    if (!initialVideoFile) lastHandledDropVideoRef.current = null;
  }, [open, initialVideoFile, onBindTaskId]);

  useEffect(() => {
    if (open && initialImageFile && initialImageFile !== lastHandledDropImageRef.current) {
      lastHandledDropImageRef.current = initialImageFile;
      onBindTaskId(null);
      setDraftTab('photo');
      void handleSelectImageFile(initialImageFile);
    }
    if (!initialImageFile) lastHandledDropImageRef.current = null;
  }, [open, initialImageFile, onBindTaskId, handleSelectImageFile]);

  // Paste image support on Photo tab
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const f = items[i].getAsFile();
          if (f) {
            e.preventDefault();
            if (activeTask && activeTask.step !== 1) {
              taskQueue.updateTaskFields(activeTask.id, { step: 1, entryTab: 'photo' });
            } else {
              setDraftTab('photo');
            }
            void handleSelectImageFile(f);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, activeTask, handleSelectImageFile]);

  const handleSelectGeneratedHistory = async (rec: GeneratedPortraitRecord) => {
    setDraftError(null);
    try {
      const res = await fetch(rec.imageUrl);
      const blob = await res.blob();
      const t = taskQueue.createReadyPortraitTask(
        {
          name: rec.name,
          description: rec.description,
          style: rec.style,
          portraitBlob: blob,
          entryTab: 'text',
        },
        activeTask?.id
      );
      onBindTaskId(t.id);
    } catch {
      setDraftError(t('creator.errReadHistory'));
    }
  };

  const handleSelectPhotoHistory = async (rec: GeneratedPortraitRecord) => {
    setDraftError(null);
    setShowPreprocessPanel(false);
    try {
      const res = await fetch(rec.imageUrl);
      const blob = await res.blob();
      const t = taskQueue.createReadyPortraitTask(
        {
          name: rec.name,
          description: '',
          style: rec.style,
          portraitBlob: blob,
          uploadedBlob: blob,
          entryTab: 'photo',
          step: 1,
          portraitSavedToHistory: true,
        },
        activeTask?.id
      );
      onBindTaskId(t.id);
    } catch {
      setDraftError(t('creator.errReadHistory'));
    }
  };

  const handleSelectBuiltinPortrait = async (
    preset: BuiltinPortraitPreset,
    targetTab: 'text' | 'photo'
  ) => {
    setDraftError(null);
    setShowPreprocessPanel(false);
    try {
      const res = await fetch(preset.imageUrl);
      if (!res.ok) throw new Error('load failed');
      const blob = await res.blob();
      const matchedPrompt =
        targetTab === 'text'
          ? CHARACTER_ARCHETYPE_PRESETS.find((p) => p.name === preset.name)?.description || ''
          : '';
      const t = taskQueue.createReadyPortraitTask(
        {
          name: preset.name,
          description: matchedPrompt,
          style: preset.style,
          portraitBlob: blob,
          uploadedBlob: targetTab === 'photo' ? blob : undefined,
          entryTab: targetTab,
          step: 1,
          portraitSavedToHistory: true,
        },
        activeTask?.id
      );
      onBindTaskId(t.id);
    } catch {
      setDraftError(t('creator.errReadPreset'));
    }
  };

  const handleProceedPhotoToStep2 = async () => {
    const chosenBlob = portraitBlob || uploadedBlob;
    if (!chosenBlob) return;
    setDraftError(null);
    const cleanName =
      assetName.trim() ||
      `上传角色 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
    const alreadySaved = Boolean(activeTask?.portraitSavedToHistory && portraitBlob);
    if (!alreadySaved) {
      await saveGeneratedPortrait({
        blob: chosenBlob,
        name: cleanName,
        description: '',
        style,
        source: 'ai-cutout',
      });
      listGeneratedPortraits().then(setGeneratedHistory).catch(() => {});
    }
    const t = taskQueue.createReadyPortraitTask(
      {
        name: cleanName,
        description: '',
        style,
        portraitBlob: chosenBlob,
        uploadedBlob: uploadedBlob || chosenBlob,
        entryTab: 'photo',
        step: 2,
        portraitSavedToHistory: true,
      },
      activeTask?.id
    );
    onBindTaskId(t.id);
  };

  const handleRevertPhotoToOriginal = () => {
    if (!activeTask || !activeTask.uploadedBlob) return;
    taskQueue.updateTaskFields(activeTask.id, {
      portraitBlob: undefined,
      portraitUrl: undefined,
      cutoutPreviewUrl: undefined,
      portraitSavedToHistory: false,
      error: undefined,
    });
  };

  // Actions that spawn or advance background tasks in taskQueue
  const handleGenerateTextPortrait = () => {
    if (!hasKey) {
      onOpenSettings();
      return;
    }
    setDraftError(null);
    const t = taskQueue.startTextPortraitTask(
      relayConfig,
      {
        name: assetName.trim() || '文生角色',
        style,
        description,
        autoPureWhite,
      },
      activeTask?.id
    );
    onBindTaskId(t.id);
  };

  const handleRunLocalCutout = () => {
    if (!uploadedBlob) return;
    setDraftError(null);
    setShowPreprocessPanel(false);
    const t = taskQueue.startLocalCutoutTask(
      {
        name: assetName.trim() || '抠图角色',
        style,
        uploadedBlob,
        tolerance: cutoutTolerance,
        feather: cutoutFeather,
        photoMode,
        autoPureWhite,
      },
      activeTask?.id
    );
    onBindTaskId(t.id);
  };

  const handleRunAiCutout = () => {
    if (!uploadedBlob) return;
    if (!hasKey) {
      onOpenSettings();
      return;
    }
    setDraftError(null);
    setShowPreprocessPanel(false);
    const t = taskQueue.startAiCutoutTask(
      relayConfig,
      {
        name: assetName.trim() || 'AI 抠图角色',
        style,
        uploadedBlob,
        photoMode,
        autoPureWhite,
      },
      activeTask?.id
    );
    onBindTaskId(t.id);
  };

  const handleStartVideoGeneration = () => {
    if (!activeTask || !activeTask.portraitBlob) {
      setDraftError(t('creator.errNeedPortrait'));
      return;
    }
    if (!hasKey) {
      onOpenSettings();
      return;
    }
    setDraftError(null);
    taskQueue.startVideoGeneration(activeTask.id, relayConfig);
  };

  const handleResumeVideo = () => {
    if (!activeTask?.remoteTaskId) return;
    if (!hasKey) {
      onOpenSettings();
      return;
    }
    taskQueue.resumeVideoTask(activeTask.id, relayConfig);
  };

  const handleImportVideoFile = (file: File, targetTaskId?: string) => {
    const t = taskQueue.startVideoImportTask(file, file.name, {
      existingTaskId: targetTaskId,
      name: assetName.trim() || undefined,
      style,
      sourceType: targetTaskId ? activeTask?.sourceType : 'video-import',
    });
    onBindTaskId(t.id);
  };

  const handleLoadSampleVideo = async (slug: 'anime' | 'realistic') => {
    setDraftError(null);
    const url =
      slug === 'anime'
        ? './samples/anime_turntable_360.mp4'
        : './samples/realistic_woman_360.mp4';
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(t('creator.errReadSample'));
      const blob = await res.blob();
      const created = taskQueue.startVideoImportTask(blob, `${slug}_turntable_360.mp4`, {
        name:
          slug === 'anime'
            ? getLocalizedPresetName('builtin-anime-01', 'Silver-Hair Anime Girl', locale)
            : getLocalizedPresetName('builtin-realistic-01', 'Studio Woman', locale),
        style: slug,
        sourceType: 'video-import',
      });
      onBindTaskId(created.id);
    } catch (err: any) {
      setDraftError(err?.message || t('creator.errReadSample'));
    }
  };

  const handleStartExtract = () => {
    if (!activeTask) return;
    taskQueue.startExtractAndSave(activeTask.id);
  };

  const handleDownloadTaskVideo = useCallback(() => {
    if (!activeTask?.videoBlob) return;
    const rawName = (activeTask.videoName || `${activeTask.name || 'mawari'}_360.mp4`).trim();
    const filename = rawName.toLowerCase().endsWith('.mp4') ? rawName : `${rawName}.mp4`;
    const url = URL.createObjectURL(activeTask.videoBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [activeTask?.videoBlob, activeTask?.videoName, activeTask?.name]);

  const handleCancelActiveTask = () => {
    if (!activeTask) return;
    taskQueue.cancelAndRemoveTask(activeTask.id);
    onBindTaskId(null);
    resetLocalDraft('text');
  };

  const activeLoopInfo = useMemo(() => {
    if (!activeTask?.motionStats) return activeTask?.loopInfo || null;
    return detectLoop(activeTask.motionStats, activeTask.manualStart, activeTask.manualEnd);
  }, [activeTask?.motionStats, activeTask?.manualStart, activeTask?.manualEnd, activeTask?.loopInfo]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1E2B4F]/45 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-[94dvh] sm:h-auto sm:max-h-[93dvh] rounded-t-2xl sm:rounded-2xl border border-[#DFD9CE] bg-[#FAF8F4] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3 sm:py-3.5 border-b border-[#E5E0D6] bg-white flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#1A7F74] text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-extrabold text-[#1E2B4F] truncate">
                  {t('creator.title')}
                </h2>
                {activeTask && (
                  <span className="hidden sm:inline-flex text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E5F4F1] text-[#1A7F74] max-w-[160px] truncate">
                    {activeTask.name}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 sm:gap-1.5 mt-0.5 text-[10px] sm:text-[10.5px] overflow-x-auto no-scrollbar">
                {[
                  { n: 1 as const, label: t('creator.step1') },
                  { n: 2 as const, label: t('creator.step2') },
                  { n: 3 as const, label: t('creator.step3') },
                ].map((s, idx) => (
                  <React.Fragment key={s.n}>
                    <button
                      type="button"
                      onClick={() => {
                        if (!activeTask) return;
                        if (s.n === 1) taskQueue.updateTaskFields(activeTask.id, { step: 1 });
                        if (s.n === 2 && activeTask.portraitBlob)
                          taskQueue.updateTaskFields(activeTask.id, { step: 2 });
                        if (s.n === 3 && activeTask.videoBlob)
                          taskQueue.updateTaskFields(activeTask.id, { step: 3 });
                      }}
                      className={`font-bold cursor-pointer whitespace-nowrap ${
                        step === s.n
                          ? 'text-[#1A7F74]'
                          : step > s.n
                          ? 'text-[#1E2B4F]'
                          : 'text-[#A69F92]'
                      }`}
                    >
                      {s.label}
                    </button>
                    {idx < 2 && <span className="text-[#CBC4B7]">→</span>}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {activeTask && (
              <button
                type="button"
                onClick={() => {
                  onBindTaskId(null);
                  resetLocalDraft('text');
                }}
                title={t('creator.newTaskTitle')}
                className="hidden sm:inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] hover:border-[#1A7F74] text-xs font-bold text-[#1E2B4F] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#1A7F74]" />
                {t('creator.newTask')}
              </button>
            )}
            {running && (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 h-8 px-2.5 sm:px-3 rounded-lg bg-[#E5F4F1] hover:bg-[#D1EFE9] border border-[#1A7F74]/30 text-xs font-bold text-[#115E59] cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('creator.backgroundBtn')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('creator.closeBtn')}
              title={running ? t('creator.closeBgTitle') : t('creator.closeBtn')}
              className="p-1.5 rounded-lg text-[#7A746C] hover:bg-[#EFECE4] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto studio-scroll p-3.5 sm:p-6 pb-safe space-y-4">
          {errorMsg && (
            <div className="rounded-xl border border-[#DC2626]/30 bg-[#FEE2E2]/70 p-3 space-y-2 text-xs text-[#991B1B]">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1 leading-relaxed break-words">{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => {
                    setDraftError(null);
                    if (activeTask && activeTask.phase === 'failed') {
                      taskQueue.updateTaskFields(activeTask.id, {
                        phase:
                          activeTask.step === 3 && activeTask.motionStats
                            ? 'ready_to_extract'
                            : activeTask.portraitBlob
                            ? 'portrait_ready'
                            : activeTask.motionStats
                            ? 'ready_to_extract'
                            : 'portrait_ready',
                        error: undefined,
                      });
                    }
                  }}
                  className="text-current opacity-70 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              {activeTask &&
                (activeTask.videoBlob || (!activeTask.videoBlob && activeTask.remoteTaskId && step === 3)) && (
                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    {activeTask.videoBlob && (
                      <button
                        type="button"
                        onClick={handleDownloadTaskVideo}
                        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-[#991B1B] hover:bg-[#7F1D1D] text-white font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t('creator.downloadRawMp4')}
                      </button>
                    )}
                    {activeTask.videoBlob && activeTask.motionStats && (
                      <button
                        type="button"
                        onClick={handleStartExtract}
                        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg border border-[#991B1B]/40 bg-white hover:bg-[#FEF2F2] text-[#991B1B] font-bold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {t('creator.retryExtractBtn')}
                      </button>
                    )}
                    {!activeTask.videoBlob && activeTask.remoteTaskId && step === 3 && (
                      <button
                        type="button"
                        onClick={handleResumeVideo}
                        className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg bg-[#1A7F74] hover:bg-[#156960] text-white font-bold cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {t('creator.resumePolling')}
                      </button>
                    )}
                  </div>
                )}
            </div>
          )}

          {/* ==================== STEP 1 ==================== */}
          {step === 1 && (
            <div className="space-y-4">
              {/* Entry Tab Switcher */}
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2 p-1 rounded-2xl bg-[#EFECE4] border border-[#E2DDD2]">
                {(
                  [
                    { id: 'text', label: t('creator.tabText'), Icon: Wand2 },
                    { id: 'photo', label: t('creator.tabPhoto'), Icon: ImagePlus },
                    { id: 'video', label: t('creator.tabVideo'), Icon: Film },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (id === 'photo' && !activeTask && !draftUploadedBlob) {
                        const isArchetypeName = CHARACTER_ARCHETYPE_PRESETS.some(
                          (p) => p.name === draftName
                        );
                        if (isArchetypeName) setDraftName('');
                      } else if (id === 'text' && !activeTask && !draftName) {
                        setDraftName(CHARACTER_ARCHETYPE_PRESETS[0].name);
                      }
                      handleSetField({ entryTab: id });
                      setDraftError(null);
                    }}
                    className={`py-2 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
                      tab === id
                        ? 'bg-white text-[#1E2B4F] shadow-xs'
                        : 'text-[#6D675F] hover:text-[#1E2B4F]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 text-[#1A7F74] shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>

              {/* Tab A: Text to Portrait */}
              {tab === 'text' && (
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-7 space-y-3.5 bg-white rounded-2xl border border-[#E5E0D6] p-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-[#4C4843]">{t('creator.nameOptional')}</label>
                        <input
                          type="text"
                          value={assetName}
                          onChange={(e) => handleSetField({ name: e.target.value })}
                          placeholder={t('creator.namePlaceholderText')}
                          className="w-full h-9 px-3 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] text-xs text-[#1E2B4F] focus:border-[#1A7F74] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => {
                            const idea = generateRandomCharacterIdea(assetName);
                            handleSetField({
                              style: idea.style,
                              name: idea.name,
                              description: idea.description,
                            });
                          }}
                          className="w-full h-9 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] hover:border-[#1A7F74] text-xs font-bold text-[#1E2B4F] flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Dices className="w-4 h-4 text-[#E85D2A]" />
                          {t('creator.randomIdea')}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-[#4C4843]">{t('creator.promptTemplates')}</label>
                        <span className="text-[10px] text-[#8C867D]">{t('creator.promptTemplatesSub')}</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {CHARACTER_ARCHETYPE_PRESETS.map((preset) => {
                          const active = assetName === preset.name && description === preset.description;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                handleSetField({
                                  style: preset.style,
                                  name: preset.name,
                                  description: preset.description,
                                })
                              }
                              className={`px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                                active
                                  ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                                  : 'border-[#E5E0D6] bg-[#FAF8F4] text-[#5D5851] hover:border-[#1A7F74]/40'
                              }`}
                            >
                              {preset.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-[11px] font-bold text-[#4C4843]">{t('creator.descriptionLabel')}</label>
                      <textarea
                        rows={6}
                        value={description}
                        onChange={(e) => handleSetField({ description: e.target.value })}
                        placeholder={t('creator.descriptionPlaceholder')}
                        className="w-full p-3 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] text-xs text-[#1E2B4F] leading-relaxed focus:border-[#1A7F74] focus:bg-white focus:outline-none resize-none"
                      />
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-[#F0ECE3]">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="font-bold text-[#7A746C]">
                          {t('creator.historyAndPresets', {
                            count: textGeneratedHistory.length + BUILTIN_PORTRAIT_PRESETS.length,
                          })}
                        </span>
                        <span className="text-[#9E978D]">{t('creator.historyReuseText')}</span>
                      </div>
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                        {textGeneratedHistory.slice(0, 12).map((rec) => (
                          <div
                            key={rec.id}
                            className="relative group shrink-0 w-14 flex flex-col items-center gap-0.5"
                          >
                            <img
                              src={rec.thumbnailUrl}
                              alt={rec.name}
                              title={rec.name}
                              onClick={() => void handleSelectGeneratedHistory(rec)}
                              className="w-14 h-[76px] object-cover object-top rounded-lg border border-[#DCD6C9] hover:border-[#1A7F74] cursor-pointer bg-white"
                            />
                            <span className="text-[9.5px] text-[#5D5851] truncate w-full text-center">
                              {rec.name}
                            </span>
                            <button
                              type="button"
                              title={t('creator.deleteHistoryTitle')}
                              onClick={async (e) => {
                                e.stopPropagation();
                                await deleteGeneratedPortrait(rec.id);
                                setGeneratedHistory(await listGeneratedPortraits());
                              }}
                              className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#1E2B4F] text-white text-[9px] hidden group-hover:flex items-center justify-center cursor-pointer"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                        {BUILTIN_PORTRAIT_PRESETS.map((preset) => {
                          const displayName = getLocalizedPresetName(preset.id, preset.name, locale);
                          const selected =
                            Boolean(portraitBlob) &&
                            assetName === preset.name &&
                            Boolean(activeTask?.portraitSavedToHistory);
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              title={displayName}
                              onClick={() => void handleSelectBuiltinPortrait(preset, 'text')}
                              className="relative group shrink-0 w-14 flex flex-col items-center gap-0.5 cursor-pointer"
                            >
                              <div
                                className={`relative w-14 h-[76px] rounded-lg overflow-hidden border bg-white transition ${
                                  selected
                                    ? 'border-[#1A7F74] ring-2 ring-[#1A7F74]/25'
                                    : 'border-[#DCD6C9] group-hover:border-[#1A7F74]'
                                }`}
                              >
                                <img
                                  src={preset.imageUrl}
                                  alt={displayName}
                                  className="w-full h-full object-cover object-top"
                                />
                                <span className="absolute top-0.5 left-0.5 px-1 rounded bg-[#1E2B4F]/75 text-white text-[8px] font-bold leading-tight">
                                  {t('creator.presetBadge')}
                                </span>
                              </div>
                              <span
                                className={`text-[9.5px] truncate w-full text-center ${
                                  selected
                                    ? 'font-bold text-[#1A7F74]'
                                    : 'text-[#5D5851] group-hover:text-[#1E2B4F]'
                                }`}
                              >
                                {displayName}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPromptPreview((v) => !v)}
                        className="text-[11px] font-semibold text-[#1A7F74] hover:underline cursor-pointer"
                      >
                        {showPromptPreview ? t('creator.hideFullPrompt') : t('creator.showFullPrompt')}
                      </button>
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5D5851] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={autoPureWhite}
                          onChange={(e) => handleSetField({ autoPureWhite: e.target.checked })}
                          className="accent-[#1A7F74]"
                        />
                        {t('creator.autoPureWhite')}
                      </label>
                    </div>
                    {showPromptPreview && (
                      <pre className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#E5E0D6] text-[10.5px] font-mono-num text-[#4C4843] whitespace-pre-wrap leading-relaxed max-h-32 overflow-y-auto studio-scroll">
                        {fullPortraitPrompt}
                      </pre>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {!hasKey && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="h-10 px-3.5 rounded-xl border border-[#D97706]/40 bg-[#FEF3C7] text-[#92400E] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          {t('creator.configKeyFirst')}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={running}
                        onClick={handleGenerateTextPortrait}
                        className="flex-1 h-10 rounded-xl bg-[#1A7F74] hover:bg-[#156960] disabled:opacity-55 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                      >
                        {running ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Wand2 className="w-4 h-4" />
                        )}
                        {portraitUrl ? t('creator.regeneratePortrait') : t('creator.generatePortrait')}
                      </button>
                    </div>
                  </div>

                  {/* Confirmation Preview */}
                  <div className="md:col-span-5 flex flex-col bg-white rounded-2xl border border-[#E5E0D6] p-4">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-bold text-[#1E2B4F] truncate">{t('creator.previewTitleText')}</span>
                      {portraitUrl && portraitBlob && activeTask && (
                        <div className="flex items-center gap-2.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              const cleaned = await flattenPortraitToPureWhite(portraitBlob, 26);
                              taskQueue.setTaskPortraitBlob(activeTask.id, cleaned);
                            }}
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#5D5851] hover:text-[#1A7F74] cursor-pointer"
                          >
                            <Scissors className="w-3 h-3" />
                            {t('creator.flattenWhite')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setLightboxZoom(1);
                              setLightbox({ src: portraitUrl, title: assetName || t('creator.defaultPortraitName') });
                            }}
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#1A7F74] hover:underline cursor-pointer"
                          >
                            <Maximize2 className="w-3 h-3" />
                            {t('creator.zoomInView')}
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="relative group flex-1 min-h-[240px] sm:min-h-[360px] rounded-xl bg-[#F4F1EA] border border-dashed border-[#D3CCBE] flex items-center justify-center overflow-hidden p-2">
                      {running && activeTask?.phase === 'generating_portrait' ? (
                        <div className="text-center space-y-2.5 p-4">
                          <Loader2 className="w-7 h-7 animate-spin text-[#1A7F74] mx-auto" />
                          <p className="text-xs font-bold text-[#1E2B4F]">{t('creator.submittingBg')}</p>
                          <p className="text-[10.5px] text-[#7A746C]">
                            {t('creator.bgHintClose')}
                          </p>
                          <button
                            type="button"
                            onClick={handleCancelActiveTask}
                            className="text-[11px] font-semibold text-[#DC2626] hover:underline cursor-pointer"
                          >
                            {t('creator.cancelTask')}
                          </button>
                        </div>
                      ) : portraitUrl ? (
                        <>
                          <img
                            src={portraitUrl}
                            alt={assetName || t('creator.defaultPortraitName')}
                            onClick={() => {
                              setLightboxZoom(1);
                              setLightbox({ src: portraitUrl, title: assetName || t('creator.defaultPortraitName') });
                            }}
                            className="w-full h-full max-h-[460px] object-contain bg-white rounded-lg shadow-xs cursor-zoom-in"
                          />
                          <div className="pointer-events-none absolute bottom-3 right-3 px-2 py-1 rounded-full bg-[#1E2B4F]/70 text-white text-[10px] font-semibold flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
                            <ZoomIn className="w-3 h-3" />
                            {t('creator.zoomInView')}
                          </div>
                        </>
                      ) : (
                        <div className="text-center text-[#8C867D] p-5 space-y-1.5">
                          <ImagePlus className="w-8 h-8 mx-auto opacity-55" />
                          <p className="text-xs font-semibold leading-relaxed">{t('creator.emptyTextPreview')}</p>
                        </div>
                      )}
                    </div>
                    {portraitBlob && activeTask && !running && (
                      <button
                        type="button"
                        onClick={() => taskQueue.updateTaskFields(activeTask.id, { step: 2 })}
                        className="mt-3 w-full h-10 rounded-xl bg-[#1E2B4F] hover:bg-[#16213D] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        {t('creator.confirmEnterStep2')}
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Tab B: Simplified Upload Photo Flow */}
              {tab === 'photo' && (() => {
                const activePhotoUrl = portraitUrl || uploadedUrl;
                const isBuiltinSelected =
                  Boolean(activeTask?.portraitSavedToHistory) &&
                  BUILTIN_PORTRAIT_PRESETS.some((p) => p.name === assetName);
                const hasProcessed =
                  !isBuiltinSelected &&
                  Boolean(portraitBlob && uploadedBlob && portraitUrl !== uploadedUrl);
                const statusBadge = portraitBlob
                  ? cutoutPreviewUrl
                    ? t('creator.statusLocalCutout')
                    : isBuiltinSelected
                    ? t('creator.statusPreset')
                    : activeTask?.portraitSavedToHistory && !uploadedBlob
                    ? t('creator.statusHistory')
                    : t('creator.statusAiProcessed')
                  : uploadedUrl
                  ? t('creator.statusOriginal')
                  : '';

                return (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                    {/* Left Column: Name, Upload/Replace, History */}
                    <div className="md:col-span-5 bg-white rounded-2xl border border-[#E5E0D6] p-4 flex flex-col gap-3.5">
                      <input
                        ref={photoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleSelectImageFile(f);
                        }}
                      />

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-[#4C4843]">
                          {t('creator.nameOptional')}
                        </label>
                        <input
                          type="text"
                          value={assetName}
                          onChange={(e) => handleSetField({ name: e.target.value })}
                          placeholder={t('creator.namePlaceholderPhoto')}
                          className="w-full h-9 px-3 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] text-xs text-[#1E2B4F] focus:border-[#1A7F74] focus:bg-white focus:outline-none"
                        />
                      </div>

                      {!activePhotoUrl ? (
                        <div
                          onClick={() => photoInputRef.current?.click()}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            const f = e.dataTransfer.files?.[0];
                            if (f) void handleSelectImageFile(f);
                          }}
                          className="min-h-[150px] rounded-xl border-2 border-dashed border-[#D3CCBE] hover:border-[#1A7F74] bg-[#FAF8F4] flex flex-col items-center justify-center p-4 cursor-pointer transition"
                        >
                          <div className="text-center space-y-1.5 text-[#7A746C]">
                            <Upload className="w-7 h-7 mx-auto text-[#1A7F74]" />
                            <div className="text-xs font-bold text-[#1E2B4F]">
                              {t('creator.uploadTitle')}
                            </div>
                            <div className="text-[10.5px] flex items-center justify-center gap-1">
                              <ClipboardPaste className="w-3 h-3" />
                              {t('creator.uploadSub')}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          className="h-9 px-3 rounded-xl border border-dashed border-[#CFC8B9] hover:border-[#1A7F74] bg-[#FAF8F4] hover:bg-[#E5F4F1]/40 text-xs font-semibold text-[#5D5851] hover:text-[#1A7F74] flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {t('creator.replaceImage')}
                        </button>
                      )}

                      {/* Unified History & Built-in Presets */}
                      <div className="flex-1 flex flex-col gap-2 pt-2 border-t border-[#F0ECE3] min-h-0">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-[#4C4843]">
                            {t('creator.historyAndPresets', {
                              count: aiCutoutHistory.length + BUILTIN_PORTRAIT_PRESETS.length,
                            })}
                          </span>
                          <span className="text-[10px] text-[#9E978D]">
                            {t('creator.historyReusePhoto')}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 overflow-y-auto studio-scroll max-h-[360px] pr-0.5">
                          {aiCutoutHistory.slice(0, 24).map((rec) => (
                            <div
                              key={rec.id}
                              className="relative group flex flex-col items-center gap-0.5"
                            >
                              <img
                                src={rec.thumbnailUrl}
                                alt={rec.name}
                                title={rec.name}
                                onClick={() => void handleSelectPhotoHistory(rec)}
                                className="w-full aspect-[2/3] object-cover object-top rounded-lg border border-[#DCD6C9] hover:border-[#1A7F74] cursor-pointer bg-white"
                              />
                              <span className="text-[9.5px] text-[#5D5851] truncate w-full text-center">
                                {rec.name}
                              </span>
                              <button
                                type="button"
                                title={t('creator.deleteHistoryTitle')}
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  await deleteGeneratedPortrait(rec.id);
                                  setGeneratedHistory(await listGeneratedPortraits());
                                }}
                                className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#1E2B4F] text-white text-[9px] hidden group-hover:flex items-center justify-center cursor-pointer"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                          {BUILTIN_PORTRAIT_PRESETS.map((preset) => {
                            const displayName = getLocalizedPresetName(preset.id, preset.name, locale);
                            const selected = isBuiltinSelected && assetName === preset.name;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => void handleSelectBuiltinPortrait(preset, 'photo')}
                                className="group flex flex-col items-center gap-0.5 cursor-pointer"
                              >
                                <div
                                  className={`relative w-full aspect-[2/3] rounded-lg overflow-hidden border bg-white transition ${
                                    selected
                                      ? 'border-[#1A7F74] ring-2 ring-[#1A7F74]/25'
                                      : 'border-[#DCD6C9] group-hover:border-[#1A7F74]'
                                  }`}
                                >
                                  <img
                                    src={preset.imageUrl}
                                    alt={displayName}
                                    className="w-full h-full object-cover object-top"
                                  />
                                  <span className="absolute top-1 left-1 px-1 py-0.2 rounded bg-[#1E2B4F]/75 text-white text-[8px] font-bold leading-tight">
                                    {t('creator.presetBadge')}
                                  </span>
                                </div>
                                <span
                                  className={`text-[9.5px] truncate w-full text-center ${
                                    selected
                                      ? 'font-bold text-[#1A7F74]'
                                      : 'text-[#5D5851] group-hover:text-[#1E2B4F]'
                                  }`}
                                >
                                  {displayName}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Right Column: Single Clean Preview + Optional Preprocess + Next */}
                    <div className="md:col-span-7 bg-white rounded-2xl border border-[#E5E0D6] p-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-bold text-[#1E2B4F] truncate">
                            {t('creator.previewTitlePhoto')}
                          </span>
                          {statusBadge && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E5F4F1] text-[#1A7F74] shrink-0">
                              {statusBadge}
                            </span>
                          )}
                        </div>
                        {activePhotoUrl && (
                          <div className="flex items-center gap-2.5 shrink-0">
                            {hasProcessed && (
                              <button
                                type="button"
                                onClick={handleRevertPhotoToOriginal}
                                className="text-[10.5px] font-semibold text-[#5D5851] hover:text-[#E85D2A] cursor-pointer"
                              >
                                {t('creator.revertOriginal')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setLightboxZoom(1);
                                setLightbox({ src: activePhotoUrl, title: assetName || t('creator.defaultPortraitName') });
                              }}
                              className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#1A7F74] hover:underline cursor-pointer"
                            >
                              <Maximize2 className="w-3 h-3" />
                              {t('creator.zoomInView')}
                            </button>
                          </div>
                        )}
                      </div>

                      <div
                        onClick={() => {
                          if (!activePhotoUrl) photoInputRef.current?.click();
                        }}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const f = e.dataTransfer.files?.[0];
                          if (f) void handleSelectImageFile(f);
                        }}
                        className={`flex-1 min-h-[240px] sm:min-h-[340px] max-h-[440px] rounded-xl bg-[#F4F1EA] border border-[#E5E0D6] p-2 flex flex-col items-center justify-center overflow-hidden ${
                          !activePhotoUrl ? 'cursor-pointer hover:border-[#1A7F74]' : ''
                        }`}
                      >
                        {running && activeTask?.phase === 'generating_portrait' ? (
                          <div className="text-center space-y-2 p-4">
                            <Loader2 className="w-6 h-6 animate-spin text-[#1A7F74] mx-auto" />
                            <p className="text-xs font-bold text-[#1E2B4F]">
                              {activeTask.statusText}
                            </p>
                            <p className="text-[10.5px] text-[#7A746C]">
                              {t('creator.bgHintClose')}
                            </p>
                          </div>
                        ) : activePhotoUrl ? (
                          <img
                            src={activePhotoUrl}
                            alt={t('creator.defaultPortraitName')}
                            onClick={() => {
                              setLightboxZoom(1);
                              setLightbox({ src: activePhotoUrl, title: assetName || t('creator.defaultPortraitName') });
                            }}
                            className="w-full h-full max-h-[420px] object-contain bg-white rounded-lg shadow-xs cursor-zoom-in"
                          />
                        ) : (
                          <div className="text-center space-y-1.5 text-[#8C867D] px-6">
                            <ImagePlus className="w-8 h-8 mx-auto text-[#B5AEA1]" />
                            <p className="text-xs font-semibold text-[#5D5851]">
                              {t('creator.emptyPhotoPreview')}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Collapsible Preprocess Options */}
                      {showPreprocessPanel && (uploadedBlob || portraitBlob) && !running && (
                        <div className="rounded-xl border border-[#1A7F74]/25 bg-[#FAF8F4] p-3 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <button
                              type="button"
                              disabled={!uploadedBlob}
                              onClick={handleRunAiCutout}
                              className="h-9 px-3 rounded-lg bg-[#1A7F74] hover:bg-[#156960] disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Wand2 className="w-3.5 h-3.5" />
                              {t('creator.aiPreprocess')}
                            </button>
                            <button
                              type="button"
                              disabled={!uploadedBlob}
                              onClick={handleRunLocalCutout}
                              className="h-9 px-3 rounded-lg border border-[#1E2B4F] bg-white hover:bg-[#1E2B4F] hover:text-white disabled:opacity-45 text-[#1E2B4F] text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                            >
                              <Scissors className="w-3.5 h-3.5" />
                              {t('creator.localCutout')}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#6D675F]">
                            <div className="flex items-center gap-1 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleSetField({ photoMode: 'fullbody-normalize' })}
                                className={`px-2 py-0.5 rounded cursor-pointer ${
                                  photoMode === 'fullbody-normalize'
                                    ? 'bg-[#E5F4F1] text-[#1A7F74] font-bold'
                                    : 'hover:bg-[#EFECE4]'
                                }`}
                              >
                                {t('creator.modeNormalize')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetField({ photoMode: 'cutout-studio' })}
                                className={`px-2 py-0.5 rounded cursor-pointer ${
                                  photoMode === 'cutout-studio'
                                    ? 'bg-[#E5F4F1] text-[#1A7F74] font-bold'
                                    : 'hover:bg-[#EFECE4]'
                                }`}
                              >
                                {t('creator.modeWhiteOnly')}
                              </button>
                              <label className="inline-flex items-center gap-1 ml-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={autoPureWhite}
                                  onChange={(e) => handleSetField({ autoPureWhite: e.target.checked })}
                                  className="accent-[#1A7F74]"
                                />
                                {t('creator.flattenWhite')}
                              </label>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span>{t('creator.localTolerance')}</span>
                              <input
                                type="range"
                                className="studio-slider studio-slider-warm w-20"
                                min={8}
                                max={65}
                                value={cutoutTolerance}
                                onChange={(e) =>
                                  handleSetField({ cutoutTolerance: Number(e.target.value) })
                                }
                              />
                              <span className="font-mono-num font-bold text-[#1A7F74] w-5 text-right">
                                {cutoutTolerance}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Two Primary Actions */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                        <button
                          type="button"
                          disabled={!(uploadedBlob || portraitBlob) || running}
                          onClick={() => setShowPreprocessPanel((v) => !v)}
                          className={`sm:col-span-4 h-10 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 ${
                            showPreprocessPanel
                              ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                              : 'border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-[#1E2B4F]'
                          }`}
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>{t('creator.preprocess')}</span>
                          {showPreprocessPanel ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={!(portraitBlob || uploadedBlob) || running}
                          onClick={() => void handleProceedPhotoToStep2()}
                          className="sm:col-span-8 h-10 px-4 rounded-xl bg-[#1E2B4F] hover:bg-[#16213D] disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          <span>{t('creator.nextToVideo')}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Tab C: Direct Video Import */}
              {tab === 'video' && (
                <div className="bg-white rounded-2xl border border-[#E5E0D6] p-6 space-y-4">
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleImportVideoFile(f, activeTask?.id);
                    }}
                  />
                  <div
                    onClick={() => videoInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files?.[0];
                      if (f) handleImportVideoFile(f, activeTask?.id);
                    }}
                    className="rounded-2xl border-2 border-dashed border-[#D3CCBE] hover:border-[#1A7F74] bg-[#FAF8F4] p-7 sm:p-10 text-center cursor-pointer transition space-y-2"
                  >
                    <Film className="w-10 h-10 text-[#1A7F74] mx-auto" />
                    <div className="text-sm font-extrabold text-[#1E2B4F]">
                      {t('creator.videoDropTitle')}
                    </div>
                    <p className="text-xs text-[#7A746C]">
                      {t('creator.videoDropSub')}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-[#F0ECE3] flex flex-wrap items-center justify-center gap-2">
                    <span className="text-xs text-[#7A746C]">{t('creator.loadBuiltinSample')}</span>
                    <button
                      type="button"
                      onClick={() => void handleLoadSampleVideo('anime')}
                      className="px-3 py-1.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-xs font-bold text-[#1E2B4F] cursor-pointer"
                    >
                      {t('creator.sampleAnime')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLoadSampleVideo('realistic')}
                      className="px-3 py-1.5 rounded-lg border border-[#DCD6C9] bg-white hover:border-[#1A7F74] text-xs font-bold text-[#1E2B4F] cursor-pointer"
                    >
                      {t('creator.sampleRealistic')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== STEP 2: Video Generation ==================== */}
          {step === 2 && activeTask && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5 bg-white rounded-2xl border border-[#E5E0D6] p-4 space-y-3">
                <div className="text-xs font-bold text-[#1E2B4F]">{t('creator.firstLastLockTitle')}</div>
                <div className="flex items-center justify-center gap-2">
                  <div className="text-center">
                    <div className="w-24 h-32 rounded-xl overflow-hidden border-2 border-[#1A7F74] bg-white">
                      {portraitUrl && (
                        <img
                          src={portraitUrl}
                          alt={t('creator.firstFrameLabel')}
                          onClick={() => {
                            setLightboxZoom(1);
                            setLightbox({ src: portraitUrl, title: t('creator.firstFrameLabel') });
                          }}
                          className="w-full h-full object-contain cursor-zoom-in"
                        />
                      )}
                    </div>
                    <span className="text-[10px] font-bold text-[#1A7F74] mt-1 block">{t('creator.firstFrameLabel')}</span>
                  </div>
                  <div className="flex flex-col items-center text-[#7A746C]">
                    <span className="text-[10px] font-bold">360°</span>
                    <ArrowRight className="w-4 h-4 text-[#1A7F74]" />
                  </div>
                  <div className="text-center">
                    <div className="w-24 h-32 rounded-xl overflow-hidden border-2 border-[#E85D2A] bg-white">
                      {portraitUrl && (
                        <img
                          src={portraitUrl}
                          alt={t('creator.lastFrameLabel')}
                          onClick={() => {
                            setLightboxZoom(1);
                            setLightbox({ src: portraitUrl, title: t('creator.lastFrameLabel') });
                          }}
                          className="w-full h-full object-contain cursor-zoom-in"
                        />
                      )}
                    </div>
                    <span className="text-[10px] font-bold text-[#E85D2A] mt-1 block">{t('creator.lastFrameLabel')}</span>
                  </div>
                </div>
                {!supportsLastFrame && (
                  <div className="rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/30 p-2.5 text-[11px] text-[#92400E] leading-relaxed">
                    {t('creator.firstLastWarn')}
                  </div>
                )}
                <p className="text-[11px] text-[#6D675F] leading-relaxed">
                  {t('creator.firstLastHint')}
                </p>
              </div>

              <div className="md:col-span-7 bg-white rounded-2xl border border-[#E5E0D6] p-4 space-y-3.5">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#1E2B4F]">{t('creator.videoPromptHeading')}</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {([5, 6, 8, 10] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => taskQueue.updateTaskFields(activeTask.id, { videoSeconds: sec })}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold border cursor-pointer ${
                            activeTask.videoSeconds === sec
                              ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                              : 'border-[#E5E0D6] text-[#6D675F]'
                          }`}
                        >
                          {t('creator.secondsUnit', { sec })}
                        </button>
                      ))}
                      <span className="w-px h-3.5 bg-[#E5E0D6] mx-0.5" />
                      {(['720p', '1080p'] as const).map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => taskQueue.updateTaskFields(activeTask.id, { videoResolution: res })}
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold border cursor-pointer ${
                            (activeTask.videoResolution || relayConfig.videoResolution) === res
                              ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                              : 'border-[#E5E0D6] text-[#6D675F]'
                          }`}
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[10.5px] text-[#7A746C] leading-snug">
                    {t('creator.videoPromptHint')}
                  </p>
                </div>

                <textarea
                  rows={6}
                  value={activeTask.videoPrompt}
                  onChange={(e) =>
                    taskQueue.updateTaskFields(activeTask.id, { videoPrompt: e.target.value })
                  }
                  className="w-full p-2.5 rounded-xl border border-[#DCD6C9] bg-[#FAF8F4] text-[11px] font-mono-num leading-relaxed text-[#1E2B4F] focus:border-[#1A7F74] focus:bg-white focus:outline-none resize-none"
                />

                {/* Video running progress */}
                {activeTask.phase === 'generating_video' && (
                  <div className="rounded-xl border border-[#1A7F74]/30 bg-[#E5F4F1]/60 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-[#115E59]">
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {activeTask.statusText}
                        {activeTask.elapsedSec > 0 ? ` · ${activeTask.elapsedSec}s` : ''}
                      </span>
                      {activeTask.progress >= 0 && (
                        <span className="font-mono-num">{activeTask.progress}%</span>
                      )}
                    </div>
                    <div className="h-2 rounded-full bg-white overflow-hidden">
                      <div
                        className={`h-full bg-[#1A7F74] transition-all duration-300 ${
                          activeTask.progress < 0 ? 'animate-pulse w-2/3' : ''
                        }`}
                        style={
                          activeTask.progress >= 0
                            ? { width: `${Math.max(8, activeTask.progress)}%` }
                            : undefined
                        }
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#115E59]/85">
                      <span>{t('creator.videoRunningNote')}</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={onClose}
                          className="font-bold text-[#1A7F74] hover:underline cursor-pointer"
                        >
                          {t('creator.backgroundBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={handleCancelActiveTask}
                          className="font-bold text-[#DC2626] hover:underline cursor-pointer"
                        >
                          {t('creator.cancelTask')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Resumable after page refresh */}
                {activeTask.phase === 'failed' && activeTask.remoteTaskId && (
                  <div className="rounded-xl border border-[#1A7F74]/30 bg-[#E5F4F1] p-3 flex items-center justify-between gap-2 text-xs text-[#115E59]">
                    <span>ID: <code className="font-mono-num">{activeTask.remoteTaskId}</code></span>
                    <button
                      type="button"
                      onClick={handleResumeVideo}
                      className="px-3 py-1 rounded-lg bg-[#1A7F74] text-white font-bold cursor-pointer"
                    >
                      {t('creator.resumePolling')}
                    </button>
                  </div>
                )}

                {/* CORS download fallback */}
                {activeTask.phase === 'cors_blocked' && activeTask.corsFallbackUrl && (
                  <div className="rounded-xl border border-[#D97706]/40 bg-[#FEF3C7] p-3 space-y-2 text-xs text-[#92400E]">
                    <p>{activeTask.error || t('creator.corsBlockedTitle')}</p>
                    <input
                      ref={corsVideoInputRef}
                      type="file"
                      accept="video/mp4,video/webm,video/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) handleImportVideoFile(f, activeTask.id);
                      }}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={activeTask.corsFallbackUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D97706] text-white font-bold"
                      >
                        {t('creator.corsDownloadBtn')}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => corsVideoInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg border border-[#D97706]/40 bg-white font-bold cursor-pointer"
                      >
                        {t('creator.corsReuploadBtn')}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => taskQueue.updateTaskFields(activeTask.id, { step: 1 })}
                    className="h-10 px-4 rounded-xl border border-[#DCD6C9] bg-white text-xs font-bold text-[#5D5851] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {t('creator.backStep')}
                  </button>
                  <button
                    type="button"
                    disabled={activeTask.phase === 'generating_video'}
                    onClick={handleStartVideoGeneration}
                    className="flex-1 h-10 rounded-xl bg-[#1A7F74] hover:bg-[#156960] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    {activeTask.phase === 'generating_video'
                      ? t('creator.submittingBg')
                      : t('creator.submitVideo')}
                  </button>
                </div>

                <div className="text-[10.5px] text-[#7A746C] text-right">
                  {t('creator.currentModel')}<code className="font-mono-num">{relayConfig.videoModel || t('creator.defaultUnsetModel')}</code> ·{' '}
                  <span className="font-mono-num">{activeTask.videoResolution || relayConfig.videoResolution || '720p'}</span>
                </div>
              </div>
            </div>
          )}

          {/* ==================== STEP 3: Analyze & Extract ==================== */}
          {step === 3 && activeTask && (
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-[#E5E0D6] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#1E2B4F]">
                      {t('creator.step3Title')}
                    </h3>
                    <p className="text-[11px] text-[#7A746C] mt-0.5">
                      {t('creator.step3Sub')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeTask.videoBlob && (
                      <button
                        type="button"
                        onClick={handleDownloadTaskVideo}
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] hover:bg-[#EFECE4] text-xs font-bold text-[#4C4843] cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {t('creator.downloadRawMp4')}
                      </button>
                    )}
                    <input
                      type="text"
                      value={activeTask.name}
                      onChange={(e) =>
                        taskQueue.updateTaskFields(activeTask.id, { name: e.target.value })
                      }
                      placeholder={t('creator.step3NamePlaceholder')}
                      className="h-8 px-3 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4] text-xs font-semibold text-[#1E2B4F] focus:border-[#1A7F74] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {activeTask.phase === 'analyzing_video' && (
                  <div className="rounded-xl bg-[#E5F4F1]/60 border border-[#1A7F74]/25 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-[#115E59]">
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {activeTask.statusText}
                      </span>
                      {activeTask.progress >= 0 && (
                        <span className="font-mono-num">{activeTask.progress}%</span>
                      )}
                    </div>
                    <div className="h-2 rounded-full bg-white overflow-hidden">
                      <div
                        className="h-full bg-[#1A7F74] transition-all"
                        style={{ width: `${Math.max(5, activeTask.progress)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-[#115E59]/80">
                      <span>{t('creator.bgAnalyzeHint')}</span>
                      <button
                        type="button"
                        onClick={handleCancelActiveTask}
                        className="font-bold text-[#DC2626] hover:underline cursor-pointer"
                      >
                        {t('creator.cancelTask')}
                      </button>
                    </div>
                  </div>
                )}

                {activeTask.motionStats && activeLoopInfo && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF8F4] border border-[#E5E0D6] px-3.5 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2 text-[#4C4843]">
                        <span className="font-semibold text-[#1E2B4F]">
                          {t('creator.sourceLabel', { name: activeTask.videoName || t('creator.defaultVideoName') })}
                        </span>
                        <span className="text-[#CBC4B7]">·</span>
                        <span>
                          {t('creator.selectedFramesRange', { start: activeLoopInfo.start, end: activeLoopInfo.end })}
                          {activeLoopInfo.tailStatic ? t('creator.tailStaticHint') : t('creator.tailFullLoopHint')}
                        </span>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          activeLoopInfo.closureQuality === 'good'
                            ? 'bg-[#E5F4F1] text-[#1A7F74]'
                            : activeLoopInfo.closureQuality === 'fair'
                            ? 'bg-[#FEF3C7] text-[#B45309]'
                            : 'bg-[#FEE2E2] text-[#B91C1C]'
                        }`}
                      >
                        {activeLoopInfo.closureQuality === 'good'
                          ? t('creator.closureGoodBadge')
                          : activeLoopInfo.closureQuality === 'fair'
                          ? t('creator.closureFairBadge')
                          : t('creator.closureJumpBadge')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-[#E5E0D6] px-3.5 py-2 text-[11px]">
                      <span className="text-[#5D5851]">
                        {(activeTask.motionStats.meanHorizontalShift ?? 0) > 0.08 ? (
                          <span className="font-semibold text-[#115E59]">
                            {t('creator.spinReversedAuto')}
                          </span>
                        ) : (
                          <span>{t('creator.spinNormalAuto')}</span>
                        )}
                      </span>
                      <label className="inline-flex items-center gap-1.5 font-semibold text-[#1E2B4F] cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={Boolean(activeTask.reverseSpin)}
                          onChange={(e) =>
                            taskQueue.updateTaskFields(activeTask.id, {
                              reverseSpin: e.target.checked,
                            })
                          }
                          className="accent-[#1A7F74]"
                        />
                        {t('creator.reverseSpinLabel')}
                      </label>
                    </div>

                    {activeTask.previewSnapshots.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-[#6D675F]">
                          <span className="font-bold text-[#1E2B4F]">{t('creator.keyframesTitle')}</span>
                          <span>{t('creator.keyframesSub')}</span>
                        </div>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                          {activeTask.previewSnapshots.map((snap, idx) => {
                            const label =
                              idx === 0
                                ? t('creator.keyframeStart')
                                : idx === activeTask.previewSnapshots.length - 1
                                ? t('creator.keyframeEnd')
                                : `${Math.round((idx / (activeTask.previewSnapshots.length - 1)) * 360)}°`;
                            return (
                              <div
                                key={`${snap.frameIdx}-${idx}`}
                                className="relative rounded-xl overflow-hidden border border-[#E5E0D6] bg-white aspect-[9/16]"
                              >
                                <img
                                  src={snap.dataUrl}
                                  alt={label}
                                  onClick={() => {
                                    setLightboxZoom(1);
                                    setLightbox({
                                      src: snap.dataUrl,
                                      title: `${label} (#${snap.frameIdx})`,
                                    });
                                  }}
                                  className="w-full h-full object-contain bg-white cursor-zoom-in"
                                />
                                <div className="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-[#1E2B4F]/75 to-transparent flex items-center justify-between text-[9.5px] font-bold text-white pointer-events-none">
                                  <span>{label}</span>
                                  <span className="font-mono-num opacity-85">#{snap.frameIdx}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Collapsible Advanced Tuning */}
                    <div className="rounded-xl border border-[#E5E0D6] bg-[#FAF8F4]/70 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedExtract((v) => !v)}
                        className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-[#4C4843] hover:text-[#1E2B4F] cursor-pointer text-left"
                      >
                        <span>{t('creator.advancedExtract')}</span>
                        {showAdvancedExtract ? (
                          <ChevronUp className="w-4 h-4 shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 shrink-0" />
                        )}
                      </button>

                      {showAdvancedExtract && (
                        <div className="px-3.5 pb-4 pt-2 border-t border-[#E5E0D6] space-y-3.5 bg-white">
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-3 text-[10.5px] text-[#6D675F]">
                              <span className="inline-flex items-center gap-1 text-[#1A7F74] font-semibold">
                                <span className="w-3 h-0.5 bg-[#1A7F74] inline-block" />
                                {t('creator.motionSpeedLegend')}
                              </span>
                              <span className="inline-flex items-center gap-1 text-[#64748B] font-semibold">
                                <span className="w-3 h-0.5 bg-[#94A3B8] inline-block" />
                                {t('creator.diffTo0Legend')}
                              </span>
                            </div>
                            <MotionSparkline
                              stats={activeTask.motionStats}
                              loopStart={activeLoopInfo.start}
                              loopEnd={activeLoopInfo.end}
                            />
                            <p className="text-[10.5px] text-[#7A746C]">
                              {t('creator.trimHint')}
                            </p>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div className="space-y-1">
                              <div className="flex justify-between text-[11px]">
                                <span className="font-bold text-[#1A7F74]">{t('creator.startFrame')}</span>
                                <span className="font-mono-num font-bold">
                                  {activeTask.manualStart} / {activeTask.motionStats.frameCount - 1}
                                </span>
                              </div>
                              <input
                                type="range"
                                className="studio-slider"
                                min={0}
                                max={Math.max(0, activeTask.manualEnd - 2)}
                                value={activeTask.manualStart}
                                onChange={(e) =>
                                  taskQueue.updateTaskFields(activeTask.id, {
                                    manualStart: Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex justify-between text-[11px]">
                                <span className="font-bold text-[#E85D2A]">{t('creator.endFrame')}</span>
                                <span className="font-mono-num font-bold">
                                  {activeTask.manualEnd} / {activeTask.motionStats.frameCount - 1}
                                </span>
                              </div>
                              <input
                                type="range"
                                className="studio-slider studio-slider-warm"
                                min={Math.min(activeTask.motionStats.frameCount - 1, activeTask.manualStart + 2)}
                                max={activeTask.motionStats.frameCount - 1}
                                value={activeTask.manualEnd}
                                onChange={(e) =>
                                  taskQueue.updateTaskFields(activeTask.id, {
                                    manualEnd: Number(e.target.value),
                                  })
                                }
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#F0ECE3] text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#5D5851]">{t('creator.frameCountLabel')}</span>
                              {([60, 90, 120] as const).map((cnt) => (
                                <button
                                  key={cnt}
                                  type="button"
                                  onClick={() =>
                                    taskQueue.updateTaskFields(activeTask.id, { targetFrames: cnt })
                                  }
                                  className={`px-2.5 py-1 rounded-lg border font-mono-num font-bold cursor-pointer ${
                                    activeTask.targetFrames === cnt
                                      ? 'border-[#1A7F74] bg-[#E5F4F1] text-[#1A7F74]'
                                      : 'border-[#E5E0D6] text-[#6D675F]'
                                  }`}
                                >
                                  {t('creator.framesUnit', { count: cnt })}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-3 flex-wrap">
                              <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#5D5851]">
                                {t('creator.qualityLabel')}
                                <select
                                  value={activeTask.webpQuality}
                                  onChange={(e) =>
                                    taskQueue.updateTaskFields(activeTask.id, {
                                      webpQuality: Number(e.target.value),
                                    })
                                  }
                                  className="h-7 px-1.5 rounded-lg border border-[#DCD6C9] bg-[#FAF8F4]"
                                >
                                  <option value={0.72}>{t('creator.qualityEco')}</option>
                                  <option value={0.8}>{t('creator.qualityBalanced')}</option>
                                  <option value={0.88}>{t('creator.qualityHigh')}</option>
                                </select>
                              </label>
                              <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#5D5851] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={activeTask.blendSubframes}
                                  onChange={(e) =>
                                    taskQueue.updateTaskFields(activeTask.id, {
                                      blendSubframes: e.target.checked,
                                    })
                                  }
                                  className="accent-[#1A7F74]"
                                />
                                {t('creator.blendSubframes')}
                              </label>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {activeTask.phase === 'extracting_frames' && (
                      <div className="rounded-xl bg-[#E5F4F1]/60 border border-[#1A7F74]/25 p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold text-[#115E59]">
                          <span className="inline-flex items-center gap-1.5">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            {activeTask.statusText}
                          </span>
                          <span className="font-mono-num">{activeTask.progress}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-white overflow-hidden">
                          <div
                            className="h-full bg-[#1A7F74] transition-all"
                            style={{ width: `${Math.max(5, activeTask.progress)}%` }}
                          />
                        </div>
                        <div className="text-[10.5px] text-[#115E59]/80">
                          {t('creator.tailNote')}
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    disabled={activeTask.phase === 'extracting_frames'}
                    onClick={() => taskQueue.updateTaskFields(activeTask.id, { step: 1 })}
                    className="h-10 px-4 rounded-xl border border-[#DCD6C9] bg-white text-xs font-bold text-[#5D5851] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    {t('creator.reuploadVideo')}
                  </button>
                  <button
                    type="button"
                    disabled={
                      !activeTask.motionStats ||
                      !activeLoopInfo ||
                      activeTask.phase === 'analyzing_video' ||
                      activeTask.phase === 'extracting_frames'
                    }
                    onClick={handleStartExtract}
                    className="flex-1 h-10 rounded-xl bg-[#1A7F74] hover:bg-[#156960] disabled:opacity-45 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {activeTask.phase === 'extracting_frames' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    {activeTask.phase === 'extracting_frames'
                      ? t('creator.extractingBtn')
                      : t('creator.extractBtn')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Full-Screen Image Lightbox */}
      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.title}
          onClick={(e) => {
            e.stopPropagation();
            setLightbox(null);
            setLightboxZoom(1);
          }}
          className="fixed inset-0 z-[70] bg-[#0F172A]/88 backdrop-blur-sm flex flex-col"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 h-14 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-white/10 text-white"
          >
            <span className="text-sm font-bold truncate">{lightbox.title}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                title={t('creator.zoomOut')}
                onClick={() => setLightboxZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                title={t('creator.zoomReset')}
                onClick={() => setLightboxZoom(1)}
                className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-mono-num font-bold cursor-pointer"
              >
                {Math.round(lightboxZoom * 100)}%
              </button>
              <button
                type="button"
                title={t('creator.zoomIn')}
                onClick={() => setLightboxZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <a
                href={lightbox.src}
                download={`${(assetName || 'portrait').replace(/\s+/g, '_')}.png`}
                title={t('creator.lightboxSave')}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <Download className="w-4 h-4" />
              </a>
              <button
                type="button"
                title={t('creator.lightboxClose')}
                onClick={() => {
                  setLightbox(null);
                  setLightboxZoom(1);
                }}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            onWheel={(e) => {
              e.stopPropagation();
              const delta = e.deltaY < 0 ? 0.2 : -0.2;
              setLightboxZoom((z) => Math.max(0.5, Math.min(3, Math.round((z + delta) * 100) / 100)));
            }}
            className="flex-1 overflow-auto flex items-center justify-center p-4 sm:p-8"
          >
            <img
              src={lightbox.src}
              alt={lightbox.title}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxZoom((z) => (z > 1.05 ? 1 : 2));
              }}
              style={{
                transform: `scale(${lightboxZoom})`,
                transformOrigin: 'center center',
              }}
              className={`max-h-[82vh] max-w-[90vw] object-contain rounded-xl shadow-2xl bg-white transition-transform duration-150 ${
                lightboxZoom > 1.05 ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
