import type {
  AssetSourceType,
  CharacterAsset,
  CreationTask,
  RelayConfig,
  StylePresetId,
  VideoResolution,
} from '../types/asset';
import {
  DEFAULT_TURNTABLE_VIDEO_PROMPT,
  type TurntablePromptMode,
  buildPhotoToStudioPrompt,
  buildTextToPortraitPrompt,
} from '../lib/prompts';
import { detectLoop, motionResample, orderTurntableFrames } from '../lib/motionAnalyzer';
import { analyzeVideoMotion, extractResampledFrames } from '../lib/frameExtractor';
import { createAbortError } from '../lib/videoFramePump';
import {
  flattenPortraitToPureWhite,
  prepareStudioPortraitFromUpload,
} from '../lib/localMatting';
import {
  CorsVideoDownloadError,
  downloadVideoBlob,
  editPortrait,
  generatePortrait,
  pollTurntableVideo,
  submitTurntableVideo,
} from './relayClient';
import { loadRelayConfig } from './relayConfig';
import { saveAssetToVault, saveGeneratedPortrait } from './vaultStorage';

const ACTIVE_TASKS_STORAGE_KEY = 'spinatelier_active_video_tasks_v2';

interface PersistedRemoteVideoTask {
  id: string;
  name: string;
  style: StylePresetId;
  sourceType: AssetSourceType;
  remoteTaskId: string;
  videoPrompt: string;
  videoPromptMode: TurntablePromptMode;
  videoSeconds: 5 | 6 | 8 | 10;
  videoResolution?: VideoResolution;
  startedAt: number;
}

export interface TaskQueueCallbacks {
  onNotify?: (msg: string) => void;
  onAssetSaved?: (asset: CharacterAsset, taskId: string) => void;
}

export function isTaskRunning(task: CreationTask): boolean {
  return (
    task.phase === 'generating_portrait' ||
    task.phase === 'generating_video' ||
    task.phase === 'analyzing_video' ||
    task.phase === 'extracting_frames'
  );
}

export function isTaskActionNeeded(task: CreationTask): boolean {
  return (
    task.phase === 'portrait_ready' ||
    task.phase === 'ready_to_extract' ||
    task.phase === 'cors_blocked'
  );
}

class BackgroundTaskQueue {
  private tasks = new Map<string, CreationTask>();
  private controllers = new Map<string, AbortController>();
  private listeners = new Set<() => void>();
  private snapshot: CreationTask[] = [];
  private callbacks: TaskQueueCallbacks = {};
  private timerId: number | null = null;
  private videoDecoderTail: Promise<void> = Promise.resolve();
  private restored = false;

  private safeCreateObjectUrl(blob: Blob): string | undefined {
    try {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        return URL.createObjectURL(blob);
      }
    } catch {
      // ignore in non-browser test environments
    }
    return undefined;
  }

  private safeRevokeObjectUrl(url?: string) {
    if (!url || !url.startsWith('blob:')) return;
    try {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    } catch {
      // ignore
    }
  }

  private emit() {
    this.snapshot = Array.from(this.tasks.values()).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    this.syncTimer();
    this.persistRemoteVideoTasks();
    this.listeners.forEach((fn) => fn());
  }

  private syncTimer() {
    const hasRunningVideo = Array.from(this.tasks.values()).some(
      (t) => t.phase === 'generating_video' && t.startedAt
    );
    if (hasRunningVideo && this.timerId === null && typeof window !== 'undefined') {
      this.timerId = window.setInterval(() => {
        let changed = false;
        const now = Date.now();
        for (const [id, t] of this.tasks.entries()) {
          if (t.phase === 'generating_video' && t.startedAt) {
            const elapsedSec = Math.max(0, Math.round((now - t.startedAt) / 1000));
            if (elapsedSec !== t.elapsedSec) {
              this.tasks.set(id, { ...t, elapsedSec });
              changed = true;
            }
          }
        }
        if (changed) {
          this.snapshot = Array.from(this.tasks.values()).sort(
            (a, b) => b.createdAt - a.createdAt
          );
          this.listeners.forEach((fn) => fn());
        }
      }, 1000);
    } else if (!hasRunningVideo && this.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private persistRemoteVideoTasks() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      const list: PersistedRemoteVideoTask[] = [];
      for (const t of this.tasks.values()) {
        if (t.phase === 'generating_video' && t.remoteTaskId) {
          list.push({
            id: t.id,
            name: t.name,
            style: t.style,
            sourceType: t.sourceType,
            remoteTaskId: t.remoteTaskId,
            videoPrompt: t.videoPrompt,
            videoPromptMode: t.videoPromptMode,
            videoSeconds: t.videoSeconds,
            videoResolution: t.videoResolution,
            startedAt: t.startedAt || t.createdAt,
          });
        }
      }
      if (list.length > 0) {
        sessionStorage.setItem(ACTIVE_TASKS_STORAGE_KEY, JSON.stringify(list));
      } else {
        sessionStorage.removeItem(ACTIVE_TASKS_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  restoreFromSession() {
    if (this.restored) return;
    this.restored = true;
    try {
      if (typeof sessionStorage === 'undefined') return;
      const raw = sessionStorage.getItem(ACTIVE_TASKS_STORAGE_KEY);
      if (!raw) return;
      const list = JSON.parse(raw) as PersistedRemoteVideoTask[];
      if (!Array.isArray(list)) return;
      for (const item of list) {
        if (!item?.id || !item?.remoteTaskId || this.tasks.has(item.id)) continue;
        const now = Date.now();
        this.tasks.set(item.id, {
          id: item.id,
          name: item.name || '未完成视频任务',
          entryTab: 'text',
          sourceType: item.sourceType || 'text-to-3d',
          style: item.style || 'realistic',
          description: '',
          autoPureWhite: true,
          photoMode: 'fullbody-normalize',
          cutoutTolerance: 30,
          cutoutFeather: true,
          step: 2,
          phase: 'failed',
          progress: 0,
          statusText: '页面已刷新，点击恢复轮询',
          elapsedSec: Math.max(0, Math.round((now - (item.startedAt || now)) / 1000)),
          startedAt: item.startedAt || now,
          createdAt: item.startedAt || now,
          updatedAt: now,
          error: `检测到上次未完成的视频任务（${item.remoteTaskId}），点击「继续轮询」恢复进度。`,
          videoPromptMode: 'frozen-turntable',
          videoPrompt: item.videoPrompt || DEFAULT_TURNTABLE_VIDEO_PROMPT,
          videoSeconds: item.videoSeconds || 6,
          videoResolution: item.videoResolution === '1080p' ? '1080p' : '720p',
          remoteTaskId: item.remoteTaskId,
          manualStart: 0,
          manualEnd: 0,
          previewSnapshots: [],
          targetFrames: 120,
          webpQuality: 0.8,
          blendSubframes: false,
        });
      }
      if (list.length > 0) this.emit();
    } catch {
      // ignore
    }
  }

  setCallbacks(cbs: TaskQueueCallbacks) {
    this.callbacks = cbs;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getTasks = (): CreationTask[] => {
    return this.snapshot;
  };

  getTask(id: string): CreationTask | undefined {
    return this.tasks.get(id);
  }

  private newId(): string {
    return `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  private resetController(taskId: string): AbortController {
    const prev = this.controllers.get(taskId);
    prev?.abort();
    const ctrl = new AbortController();
    this.controllers.set(taskId, ctrl);
    return ctrl;
  }

  private patchTask(taskId: string, patch: Partial<CreationTask>): CreationTask | undefined {
    const existing = this.tasks.get(taskId);
    if (!existing) return undefined;
    const next: CreationTask = {
      ...existing,
      ...patch,
      updatedAt: Date.now(),
    };
    this.tasks.set(taskId, next);
    this.emit();
    return next;
  }

  private replacePortraitBlob(taskId: string, blob: Blob) {
    const existing = this.tasks.get(taskId);
    if (!existing) return;
    this.safeRevokeObjectUrl(existing.portraitUrl);
    const url = this.safeCreateObjectUrl(blob);
    this.patchTask(taskId, { portraitBlob: blob, portraitUrl: url });
  }

  private waitForPrevOrAbort(prev: Promise<void>, signal?: AbortSignal): Promise<void> {
    if (!signal) return prev.catch(() => {});
    if (signal.aborted) {
      return Promise.reject(createAbortError());
    }
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        reject(createAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      prev
        .catch(() => {})
        .then(() => {
          if (settled) return;
          settled = true;
          signal.removeEventListener('abort', onAbort);
          if (signal.aborted) {
            reject(createAbortError());
          } else {
            resolve();
          }
        });
    });
  }

  async withVideoDecoderLock<T>(
    taskId: string,
    fn: () => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    const effectiveSignal = signal ?? this.controllers.get(taskId)?.signal;
    if (effectiveSignal?.aborted) {
      throw createAbortError();
    }

    const prev = this.videoDecoderTail;
    let releaseCurrent!: () => void;
    const currentDone = new Promise<void>((res) => {
      releaseCurrent = res;
    });
    // Chain prev -> currentDone so an aborted waiter never lets later waiters bypass prev
    this.videoDecoderTail = prev.catch(() => {}).then(() => currentDone);

    let waited = false;
    const waitTimer = typeof window !== 'undefined'
      ? window.setTimeout(() => {
          if (effectiveSignal?.aborted) return;
          waited = true;
          const t = this.tasks.get(taskId);
          if (t && isTaskRunning(t)) {
            this.patchTask(taskId, { statusText: '排队等待本地解码...' });
          }
        }, 60)
      : null;

    try {
      await this.waitForPrevOrAbort(prev, effectiveSignal);
    } catch (err) {
      if (waitTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(waitTimer);
      }
      releaseCurrent();
      throw err;
    }

    if (waitTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(waitTimer);
    }

    if (effectiveSignal?.aborted) {
      releaseCurrent();
      throw createAbortError();
    }

    if (waited) {
      const t = this.tasks.get(taskId);
      if (t && !effectiveSignal?.aborted) {
        this.patchTask(taskId, { statusText: '正在本地解码...' });
      }
    }

    try {
      return await fn();
    } finally {
      releaseCurrent();
    }
  }

  createBaseTask(input: Partial<CreationTask> & { name: string }): CreationTask {
    const id = input.id || this.newId();
    const now = Date.now();
    const task: CreationTask = {
      id,
      entryTab: 'text',
      sourceType: 'text-to-3d',
      style: 'realistic',
      description: '',
      autoPureWhite: true,
      photoMode: 'fullbody-normalize',
      cutoutTolerance: 30,
      cutoutFeather: true,
      step: 1,
      phase: 'generating_portrait',
      progress: -1,
      statusText: '准备中...',
      elapsedSec: 0,
      createdAt: now,
      updatedAt: now,
      videoPromptMode: 'frozen-turntable',
      videoPrompt: DEFAULT_TURNTABLE_VIDEO_PROMPT,
      videoSeconds: 6,
      videoResolution: loadRelayConfig().videoResolution,
      manualStart: 0,
      manualEnd: 0,
      previewSnapshots: [],
      targetFrames: 120,
      webpQuality: 0.8,
      blendSubframes: false,
      reverseSpin: false,
      ...input,
      name: input.name.trim() || `新角色 ${new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`,
    };
    this.tasks.set(id, task);
    this.emit();
    return task;
  }

  updateTaskFields(taskId: string, patch: Partial<CreationTask>) {
    this.patchTask(taskId, patch);
  }

  setTaskPortraitBlob(taskId: string, blob: Blob) {
    this.replacePortraitBlob(taskId, blob);
  }

  createReadyPortraitTask(
    input: {
      name: string;
      description: string;
      style: StylePresetId;
      portraitBlob: Blob;
      uploadedBlob?: Blob;
      entryTab?: 'text' | 'photo';
      step?: 1 | 2;
      portraitSavedToHistory?: boolean;
    },
    existingTaskId?: string
  ): CreationTask {
    const existing = existingTaskId ? this.tasks.get(existingTaskId) : undefined;
    const uploadedUrl = input.uploadedBlob
      ? existing?.uploadedBlob === input.uploadedBlob && existing.uploadedUrl
        ? existing.uploadedUrl
        : this.safeCreateObjectUrl(input.uploadedBlob)
      : existing?.uploadedUrl;
    const task =
      existing ||
      this.createBaseTask({
        name: input.name || '历史角色',
        entryTab: input.entryTab || 'text',
        sourceType: input.entryTab === 'photo' ? 'photo-to-3d' : 'text-to-3d',
        style: input.style,
        description: input.description,
        uploadedBlob: input.uploadedBlob,
        uploadedUrl,
        step: input.step ?? 1,
        phase: 'portrait_ready',
        progress: 100,
        statusText: '正面图已就绪，点此确认',
        portraitSavedToHistory: Boolean(input.portraitSavedToHistory),
      });

    if (existing && input.uploadedBlob && existing.uploadedUrl && existing.uploadedUrl !== uploadedUrl) {
      this.safeRevokeObjectUrl(existing.uploadedUrl);
    }

    this.replacePortraitBlob(task.id, input.portraitBlob);
    this.patchTask(task.id, {
      name: input.name.trim() || task.name,
      entryTab: input.entryTab || 'text',
      sourceType: input.entryTab === 'photo' ? 'photo-to-3d' : 'text-to-3d',
      style: input.style,
      description: input.description,
      ...(input.uploadedBlob ? { uploadedBlob: input.uploadedBlob, uploadedUrl } : {}),
      ...(input.portraitSavedToHistory !== undefined
        ? { portraitSavedToHistory: input.portraitSavedToHistory }
        : {}),
      step: input.step ?? 1,
      phase: 'portrait_ready',
      progress: 100,
      statusText: '正面图已就绪，点此确认',
      error: undefined,
    });
    return this.tasks.get(task.id)!;
  }

  startTextPortraitTask(
    cfg: RelayConfig,
    input: {
      name: string;
      style: StylePresetId;
      description: string;
      autoPureWhite: boolean;
    },
    existingTaskId?: string
  ): CreationTask {
    const task =
      (existingTaskId && this.tasks.get(existingTaskId)) ||
      this.createBaseTask({
        name: input.name || '文生角色',
        entryTab: 'text',
        sourceType: 'text-to-3d',
        style: input.style,
        description: input.description,
        autoPureWhite: input.autoPureWhite,
        step: 1,
        phase: 'generating_portrait',
        progress: -1,
        statusText: '正在生成正面全身图...',
      });

    this.patchTask(task.id, {
      name: input.name.trim() || task.name,
      entryTab: 'text',
      sourceType: 'text-to-3d',
      style: input.style,
      description: input.description,
      autoPureWhite: input.autoPureWhite,
      step: 1,
      phase: 'generating_portrait',
      progress: -1,
      statusText: '正在生成正面全身图...',
      error: undefined,
    });

    const ctrl = this.resetController(task.id);
    const prompt = buildTextToPortraitPrompt(input.style, input.description);

    (async () => {
      try {
        const rawBlob = await generatePortrait(cfg, prompt, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const finalBlob = input.autoPureWhite
          ? await flattenPortraitToPureWhite(rawBlob, 24)
          : rawBlob;
        if (ctrl.signal.aborted || !this.tasks.has(task.id)) return;
        this.replacePortraitBlob(task.id, finalBlob);
        void saveGeneratedPortrait({
          blob: finalBlob,
          name: input.name.trim() || task.name,
          description: input.description,
          style: input.style,
          source: 'text',
        });
        const updated = this.patchTask(task.id, {
          phase: 'portrait_ready',
          progress: 100,
          statusText: '正面图已就绪，点此确认',
          error: undefined,
        });
        this.callbacks.onNotify?.(`「${updated?.name || task.name}」正面图已就绪，点击左侧任务继续`);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !this.tasks.has(task.id)) return;
        this.patchTask(task.id, {
          phase: 'failed',
          progress: 0,
          statusText: '正面图生成失败',
          error: err?.message || '文生图失败',
        });
      }
    })();

    return this.tasks.get(task.id)!;
  }

  startLocalCutoutTask(
    input: {
      name: string;
      style: StylePresetId;
      uploadedBlob: Blob;
      tolerance: number;
      feather: boolean;
      photoMode: 'cutout-studio' | 'fullbody-normalize';
      autoPureWhite: boolean;
    },
    existingTaskId?: string
  ): CreationTask {
    const existing = existingTaskId ? this.tasks.get(existingTaskId) : undefined;
    const uploadedUrl =
      existing?.uploadedBlob === input.uploadedBlob && existing.uploadedUrl
        ? existing.uploadedUrl
        : this.safeCreateObjectUrl(input.uploadedBlob);

    const task =
      existing ||
      this.createBaseTask({
        name: input.name || '抠图角色',
        entryTab: 'photo',
        sourceType: 'photo-to-3d',
        style: input.style,
        uploadedBlob: input.uploadedBlob,
        uploadedUrl,
        cutoutTolerance: input.tolerance,
        cutoutFeather: input.feather,
        photoMode: input.photoMode,
        autoPureWhite: input.autoPureWhite,
        step: 1,
        phase: 'generating_portrait',
        progress: -1,
        statusText: '正在本地极速抠图...',
      });

    if (existing && existing.uploadedUrl && existing.uploadedUrl !== uploadedUrl) {
      this.safeRevokeObjectUrl(existing.uploadedUrl);
    }

    this.patchTask(task.id, {
      name: input.name.trim() || task.name,
      entryTab: 'photo',
      sourceType: 'photo-to-3d',
      style: input.style,
      uploadedBlob: input.uploadedBlob,
      uploadedUrl,
      cutoutTolerance: input.tolerance,
      cutoutFeather: input.feather,
      photoMode: input.photoMode,
      autoPureWhite: input.autoPureWhite,
      step: 1,
      phase: 'generating_portrait',
      progress: -1,
      statusText: '正在本地极速抠图...',
      error: undefined,
    });

    const ctrl = this.resetController(task.id);
    (async () => {
      try {
        const res = await prepareStudioPortraitFromUpload(input.uploadedBlob, {
          tolerance: input.tolerance,
          feather: input.feather,
          targetWidth: 720,
          targetHeight: 1280,
          shadowOpacity: 0,
        });
        if (ctrl.signal.aborted || !this.tasks.has(task.id)) return;
        this.replacePortraitBlob(task.id, res.studioBlob);
        this.patchTask(task.id, {
          cutoutPreviewUrl: res.cutoutDataUrl,
          portraitSavedToHistory: false,
          phase: 'portrait_ready',
          progress: 100,
          statusText: '抠图已就绪，点此确认',
          error: undefined,
        });
      } catch (err: any) {
        if (err?.name === 'AbortError' || !this.tasks.has(task.id)) return;
        this.patchTask(task.id, {
          phase: 'failed',
          progress: 0,
          statusText: '本地抠图失败',
          error: err?.message || '本地抠图失败',
        });
      }
    })();

    return this.tasks.get(task.id)!;
  }

  startAiCutoutTask(
    cfg: RelayConfig,
    input: {
      name: string;
      style: StylePresetId;
      uploadedBlob: Blob;
      photoMode: 'cutout-studio' | 'fullbody-normalize';
      autoPureWhite: boolean;
    },
    existingTaskId?: string
  ): CreationTask {
    const existing = existingTaskId ? this.tasks.get(existingTaskId) : undefined;
    const uploadedUrl =
      existing?.uploadedBlob === input.uploadedBlob && existing.uploadedUrl
        ? existing.uploadedUrl
        : this.safeCreateObjectUrl(input.uploadedBlob);

    const task =
      existing ||
      this.createBaseTask({
        name: input.name || 'AI 抠图角色',
        entryTab: 'photo',
        sourceType: 'photo-to-3d',
        style: input.style,
        uploadedBlob: input.uploadedBlob,
        uploadedUrl,
        photoMode: input.photoMode,
        autoPureWhite: input.autoPureWhite,
        step: 1,
        phase: 'generating_portrait',
        progress: -1,
        statusText: '正在 AI 抠图影棚化...',
      });

    if (existing && existing.uploadedUrl && existing.uploadedUrl !== uploadedUrl) {
      this.safeRevokeObjectUrl(existing.uploadedUrl);
    }

    this.patchTask(task.id, {
      name: input.name.trim() || task.name,
      entryTab: 'photo',
      sourceType: 'photo-to-3d',
      style: input.style,
      uploadedBlob: input.uploadedBlob,
      uploadedUrl,
      photoMode: input.photoMode,
      autoPureWhite: input.autoPureWhite,
      step: 1,
      phase: 'generating_portrait',
      progress: -1,
      statusText: '正在 AI 抠图影棚化...',
      error: undefined,
    });

    const ctrl = this.resetController(task.id);
    const prompt = buildPhotoToStudioPrompt(input.photoMode, input.style);

    (async () => {
      try {
        const rawBlob = await editPortrait(cfg, input.uploadedBlob, prompt, ctrl.signal);
        if (ctrl.signal.aborted) return;
        const finalBlob = input.autoPureWhite
          ? await flattenPortraitToPureWhite(rawBlob, 24)
          : rawBlob;
        if (ctrl.signal.aborted || !this.tasks.has(task.id)) return;
        this.replacePortraitBlob(task.id, finalBlob);
        void saveGeneratedPortrait({
          blob: finalBlob,
          name: input.name.trim() || task.name,
          description: '',
          style: input.style,
          source: 'ai-cutout',
        });
        const updated = this.patchTask(task.id, {
          portraitSavedToHistory: true,
          phase: 'portrait_ready',
          progress: 100,
          statusText: '影棚图已就绪，点此确认',
          error: undefined,
        });
        this.callbacks.onNotify?.(`「${updated?.name || task.name}」AI 影棚图已就绪，点击左侧任务继续`);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !this.tasks.has(task.id)) return;
        this.patchTask(task.id, {
          phase: 'failed',
          progress: 0,
          statusText: 'AI 影棚化失败',
          error: err?.message || 'AI 影棚化失败',
        });
      }
    })();

    return this.tasks.get(task.id)!;
  }

  startVideoGeneration(taskId: string, cfg: RelayConfig) {
    const task = this.tasks.get(taskId);
    if (!task || !task.portraitBlob) return;

    const startedAt = Date.now();
    this.patchTask(taskId, {
      step: 2,
      phase: 'generating_video',
      progress: 5,
      statusText: '正在提交 360° 视频任务...',
      elapsedSec: 0,
      startedAt,
      corsFallbackUrl: undefined,
      error: undefined,
    });

    const ctrl = this.resetController(taskId);
    const portraitBlob = task.portraitBlob;
    const prompt = task.videoPrompt;
    const seconds = task.videoSeconds;
    const resolution: VideoResolution = task.videoResolution || cfg.videoResolution || '720p';

    (async () => {
      try {
        const submitted = await submitTurntableVideo(
          cfg,
          {
            prompt,
            firstFrame: portraitBlob,
            lastFrame: portraitBlob,
            seconds,
            resolution,
            aspectRatio: '9:16',
          },
          ctrl.signal
        );
        if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;

        if (submitted.immediateVideoUrl) {
          this.patchTask(taskId, {
            progress: 92,
            statusText: '正在下载 360° 视频...',
            remoteTaskId: submitted.taskId,
          });
          const mp4 = await downloadVideoBlob(
            cfg,
            { videoUrl: submitted.immediateVideoUrl },
            ctrl.signal
          );
          if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;
          await this.runAnalysisForTask(taskId, mp4, `${task.name}_360.mp4`, ctrl.signal);
          return;
        }

        this.patchTask(taskId, {
          remoteTaskId: submitted.taskId,
          progress: 12,
          statusText: '视频排队中...',
        });

        const mp4 = await pollTurntableVideo(
          cfg,
          submitted.taskId,
          startedAt,
          (st) => {
            if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;
            const statusText =
              st.phase === 'queued'
                ? '视频排队中...'
                : st.phase === 'downloading'
                ? '正在下载 MP4...'
                : '正在生成 360° 视频...';
            this.patchTask(taskId, {
              phase: 'generating_video',
              progress:
                st.phase === 'downloading'
                  ? 95
                  : st.progress !== undefined
                  ? Math.max(10, Math.min(92, st.progress))
                  : -1,
              statusText,
              elapsedSec: st.elapsedSec,
            });
          },
          ctrl.signal
        );

        if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;
        await this.runAnalysisForTask(taskId, mp4, `${task.name}_360.mp4`, ctrl.signal);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !this.tasks.has(taskId)) return;
        if (err instanceof CorsVideoDownloadError) {
          const updated = this.patchTask(taskId, {
            phase: 'cors_blocked',
            progress: 100,
            statusText: '需手动下载 MP4',
            corsFallbackUrl: err.directUrl,
            error: err.message,
          });
          this.callbacks.onNotify?.(`「${updated?.name || task.name}」视频已生成，但需手动下载 MP4`);
          return;
        }
        this.patchTask(taskId, {
          phase: 'failed',
          progress: 0,
          statusText: '360° 视频生成失败',
          error: err?.message || '视频生成失败',
        });
      }
    })();
  }

  resumeVideoTask(taskId: string, cfg: RelayConfig) {
    const task = this.tasks.get(taskId);
    if (!task || !task.remoteTaskId) return;

    const startedAt = task.startedAt || Date.now();
    this.patchTask(taskId, {
      step: 2,
      phase: 'generating_video',
      progress: -1,
      statusText: '正在恢复视频任务轮询...',
      startedAt,
      error: undefined,
    });
    const ctrl = this.resetController(taskId);
    const remoteTaskId = task.remoteTaskId;

    (async () => {
      try {
        const mp4 = await pollTurntableVideo(
          cfg,
          remoteTaskId,
          startedAt,
          (st) => {
            if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;
            this.patchTask(taskId, {
              phase: 'generating_video',
              progress:
                st.phase === 'downloading'
                  ? 95
                  : st.progress !== undefined
                  ? Math.max(10, Math.min(92, st.progress))
                  : -1,
              statusText:
                st.phase === 'downloading'
                  ? '正在下载 MP4...'
                  : '正在生成 360° 视频...',
              elapsedSec: st.elapsedSec,
            });
          },
          ctrl.signal
        );
        if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;
        await this.runAnalysisForTask(taskId, mp4, `${task.name}_360.mp4`, ctrl.signal);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !this.tasks.has(taskId)) return;
        if (err instanceof CorsVideoDownloadError) {
          this.patchTask(taskId, {
            phase: 'cors_blocked',
            progress: 100,
            statusText: '需手动下载 MP4',
            corsFallbackUrl: err.directUrl,
            error: err.message,
          });
          return;
        }
        this.patchTask(taskId, {
          phase: 'failed',
          progress: 0,
          statusText: '恢复轮询失败',
          error: err?.message || '恢复轮询失败',
        });
      }
    })();
  }

  private async runAnalysisForTask(
    taskId: string,
    videoBlob: Blob,
    videoName: string,
    signal: AbortSignal
  ) {
    this.patchTask(taskId, {
      step: 3,
      phase: 'analyzing_video',
      progress: 0,
      statusText: '正在扫描视频运动...',
      videoBlob,
      videoName,
      motionStats: undefined,
      loopInfo: undefined,
      previewSnapshots: [],
      remoteTaskId: undefined,
      corsFallbackUrl: undefined,
      error: undefined,
    });

    try {
      const res = await this.withVideoDecoderLock(
        taskId,
        () =>
          analyzeVideoMotion(
            videoBlob,
            24,
            (ratio) => {
              if (signal.aborted || !this.tasks.has(taskId)) return;
              this.patchTask(taskId, {
                progress: Math.round(ratio * 100),
                statusText: `分析画面 ${Math.round(ratio * 100)}%`,
              });
            },
            signal
          ),
        signal
      );
      if (signal.aborted || !this.tasks.has(taskId)) return;
      const detected = detectLoop(res.stats);
      const shouldReverse = (res.stats.meanHorizontalShift ?? 0) > 0.08;
      const updated = this.patchTask(taskId, {
        phase: 'ready_to_extract',
        progress: 100,
        statusText: '视频就绪，点此确认入库',
        motionStats: res.stats,
        loopInfo: detected,
        manualStart: detected.start,
        manualEnd: detected.end,
        reverseSpin: shouldReverse,
        previewSnapshots: res.previewSnapshots,
        error: undefined,
      });
      this.callbacks.onNotify?.(`「${updated?.name || '角色'}」360° 视频已分析完成，点击左侧任务确认入库`);
    } catch (err: any) {
      if (err?.name === 'AbortError' || !this.tasks.has(taskId)) return;
      this.patchTask(taskId, {
        phase: 'failed',
        progress: 0,
        statusText: '视频分析失败',
        error: err?.message || '分析视频失败',
      });
    }
  }

  startVideoImportTask(
    videoBlob: Blob,
    fileName: string,
    opts?: {
      existingTaskId?: string;
      name?: string;
      style?: StylePresetId;
      sourceType?: AssetSourceType;
    }
  ): CreationTask {
    const cleanName =
      opts?.name?.trim() ||
      fileName.replace(/\.[^.]+$/, '').replace(/_360$/i, '') ||
      '导入视频角色';

    const existing = opts?.existingTaskId ? this.tasks.get(opts.existingTaskId) : undefined;
    const task =
      existing ||
      this.createBaseTask({
        name: cleanName,
        entryTab: 'video',
        sourceType: opts?.sourceType || 'video-import',
        style: opts?.style || 'custom',
        step: 3,
        phase: 'analyzing_video',
        progress: 0,
        statusText: '正在准备扫描视频...',
        videoBlob,
        videoName: fileName,
      });

    if (existing) {
      this.patchTask(task.id, {
        name: opts?.name?.trim() || existing.name,
        style: opts?.style || existing.style,
        sourceType: opts?.sourceType || existing.sourceType,
      });
    }

    const ctrl = this.resetController(task.id);
    void this.runAnalysisForTask(task.id, videoBlob, fileName, ctrl.signal);
    return this.tasks.get(task.id)!;
  }

  startExtractAndSave(taskId: string) {
    const task = this.tasks.get(taskId);
    if (!task || !task.videoBlob || !task.motionStats) return;

    const loopInfo = detectLoop(task.motionStats, task.manualStart, task.manualEnd);
    this.patchTask(taskId, {
      step: 3,
      phase: 'extracting_frames',
      progress: 0,
      statusText: `正在抽取 ${task.targetFrames} 帧...`,
      loopInfo,
      error: undefined,
    });

    const ctrl = this.resetController(taskId);
    const snapshotTask = this.tasks.get(taskId)!;

    (async () => {
      try {
        const rawFrameFloats = motionResample(
          snapshotTask.motionStats!,
          loopInfo.start,
          loopInfo.end,
          snapshotTask.targetFrames
        );
        const frameFloats = orderTurntableFrames(
          rawFrameFloats,
          Boolean(snapshotTask.reverseSpin)
        );
        const extracted = await this.withVideoDecoderLock(
          taskId,
          () =>
            extractResampledFrames(
              snapshotTask.videoBlob!,
              snapshotTask.motionStats!.fps,
              frameFloats,
              {
                width: 540,
                quality: snapshotTask.webpQuality,
                blend: snapshotTask.blendSubframes,
              },
              (ratio) => {
                if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;
                this.patchTask(taskId, {
                  progress: Math.round(ratio * 100),
                  statusText: `抽取帧 ${Math.round(ratio * 100)}%`,
                });
              },
              ctrl.signal
            ),
          ctrl.signal
        );
        if (ctrl.signal.aborted || !this.tasks.has(taskId)) return;

        const saved = await saveAssetToVault({
          name: snapshotTask.name || '新角色',
          style: snapshotTask.style,
          sourceType: snapshotTask.sourceType,
          prompt:
            snapshotTask.entryTab === 'text'
              ? buildTextToPortraitPrompt(snapshotTask.style, snapshotTask.description)
              : undefined,
          frames: extracted.frames,
          frontBlob: snapshotTask.portraitBlob || extracted.frames[0],
          videoBlob: snapshotTask.videoBlob,
          width: extracted.width,
          height: extracted.height,
          loopStart: loopInfo.start,
          loopEnd: loopInfo.end,
          totalFrames: snapshotTask.motionStats!.frameCount,
          tailStatic: loopInfo.tailStatic,
          closureGap: loopInfo.closureGap,
          closureQuality: loopInfo.closureQuality,
        });

        this.removeTaskCleanup(taskId);
        this.callbacks.onAssetSaved?.(saved, taskId);
      } catch (err: any) {
        if (err?.name === 'AbortError' || !this.tasks.has(taskId)) return;
        this.patchTask(taskId, {
          phase: 'failed',
          progress: 0,
          statusText: '抽帧入库失败',
          error: err?.message || '抽帧保存失败',
        });
      }
    })();
  }

  private removeTaskCleanup(taskId: string) {
    const existing = this.tasks.get(taskId);
    if (existing) {
      this.safeRevokeObjectUrl(existing.portraitUrl);
      this.safeRevokeObjectUrl(existing.uploadedUrl);
    }
    this.controllers.delete(taskId);
    this.tasks.delete(taskId);
    this.emit();
  }

  cancelAndRemoveTask(taskId: string) {
    const ctrl = this.controllers.get(taskId);
    ctrl?.abort();
    this.removeTaskCleanup(taskId);
  }
}

export const taskQueue = new BackgroundTaskQueue();
