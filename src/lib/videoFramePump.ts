export interface DecodePlanStep {
  /** Deduplicated target presentation timestamp in seconds (ascending) */
  time: number;
  /** Original indices in targetTimesSeconds that map to this timestamp */
  indices: number[];
}

export interface VideoFrameCallbackMetadataLike {
  mediaTime: number;
  presentedFrames?: number;
  width?: number;
  height?: number;
}

export interface PumpableVideoElement {
  currentTime: number;
  duration: number;
  playbackRate: number;
  readyState: number;
  paused?: boolean;
  ended?: boolean;
  play(): Promise<void> | void;
  pause(): void;
  load?: () => void;
  removeAttribute?: (qualifiedName: string) => void;
  addEventListener(
    type: string,
    listener: (...args: any[]) => void,
    options?: boolean | AddEventListenerOptions
  ): void;
  removeEventListener(
    type: string,
    listener: (...args: any[]) => void,
    options?: boolean | EventListenerOptions
  ): void;
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: VideoFrameCallbackMetadataLike) => void
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
}

export interface PumpFrameHit {
  mediaTime: number;
  steps: DecodePlanStep[];
  indices: number[];
}

export type PumpFallbackReason =
  | 'no-rvfc'
  | 'play-rejected'
  | 'timeout'
  | 'non-monotonic'
  | 'missed-target'
  | 'ended-incomplete'
  | 'video-error';

export type PumpResult =
  | {
      ok: true;
      drawCount: number;
      matchedSteps: number;
      /** 播放中被跳过、需要调用方精确 seek 补齐的原始目标下标 */
      missing: number[];
      /** 本次播放实测到的第 0 帧 PTS（秒），供精确 seek 补齐复用 */
      pts0?: number;
    }
  | {
      ok: false;
      reason: PumpFallbackReason;
    };

export interface PumpFramesOptions {
  fps: number;
  duration?: number;
  /** Clamped to <= 1 / (2 * fps) */
  tolerance?: number;
  /** Defaults to 1.5 * duration (in ms) */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class VideoPumpFallbackError extends Error {
  readonly reason: PumpFallbackReason;

  constructor(reason: PumpFallbackReason, message?: string) {
    super(message || `Video pump fallback: ${reason}`);
    this.name = 'VideoPumpFallbackError';
    this.reason = reason;
  }
}

export function createAbortError(): DOMException {
  return new DOMException('操作已取消', 'AbortError');
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

/**
 * 将任意顺序（含重复与 reverseSpin 降序）的目标时间戳整理为升序去重计划，
 * 并保留每个时间戳对应的全部原始下标用于回填结果。
 */
export function buildDecodePlan(
  targetTimesSeconds: number[],
  dedupeEpsilon = 1e-5
): DecodePlanStep[] {
  if (targetTimesSeconds.length === 0) return [];

  const entries = targetTimesSeconds.map((rawTime, index) => ({
    time: Number.isFinite(rawTime) ? Math.max(0, rawTime) : 0,
    index,
  }));

  entries.sort((a, b) => {
    if (a.time !== b.time) return a.time - b.time;
    return a.index - b.index;
  });

  const steps: DecodePlanStep[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const last = steps[steps.length - 1];
    if (last && Math.abs(entry.time - last.time) <= dedupeEpsilon) {
      last.indices.push(entry.index);
    } else {
      steps.push({
        time: entry.time,
        indices: [entry.index],
      });
    }
  }

  return steps;
}

/**
 * 将离屏解码用 <video> 挂载到 1×1 透明隐藏容器中（iOS Safari rVFC 与 autoplay 兼容必需），
 * 返回卸载函数。
 */
export function mountHiddenVideo(video: HTMLVideoElement): () => void {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.createElement !== 'function'
  ) {
    return () => {};
  }

  try {
    const container = document.createElement('div');
    container.setAttribute?.('data-mawari-video-host', 'true');
    if (container.style) {
      container.style.position = 'fixed';
      container.style.left = '0';
      container.style.top = '0';
      container.style.opacity = '0';
      container.style.pointerEvents = 'none';
      container.style.width = '1px';
      container.style.height = '1px';
      container.style.overflow = 'hidden';
    }
    container.appendChild(video);
    document.body.appendChild(container);
    return () => {
      try {
        if (container.parentNode) {
          container.parentNode.removeChild(container);
        }
      } catch {
        // ignore DOM cleanup failure
      }
    };
  } catch {
    // Allow plain mock objects in unit tests without DOM Node inheritance
    return () => {};
  }
}

/**
 * 彻底释放 <video> 与关联的硬件解码器资源（pause → removeAttribute('src') → load → 移除 DOM → revoke URL）。
 */
export function releaseVideoResource(
  video: PumpableVideoElement | HTMLVideoElement,
  url?: string,
  unmount?: () => void
): void {
  try {
    video.pause?.();
  } catch {
    // ignore
  }
  try {
    video.removeAttribute?.('src');
  } catch {
    // ignore
  }
  try {
    video.load?.();
  } catch {
    // ignore
  }
  try {
    unmount?.();
  } catch {
    // ignore
  }
  if (url) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }
}

/**
 * 精确跳转至目标时间戳并等待 seeked；超时不再静默 resolve，而是抛错避免采入黑帧。
 */
export function seekTo(
  video: PumpableVideoElement,
  targetTime: number,
  signal?: AbortSignal,
  timeoutMs = 3500
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const safeDuration = Number.isFinite(video.duration) ? video.duration : targetTime + 0.001;
    const clamped = Math.max(0, Math.min(Math.max(0, safeDuration - 0.001), targetTime));
    if (Math.abs(video.currentTime - clamped) < 0.0005 && video.readyState >= 2) {
      resolve();
      return;
    }

    let settled = false;
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      globalThis.clearTimeout(timer);
    };
    const onSeeked = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('视频解码失败'));
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };
    const timer = globalThis.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(`视频帧定位超时（${clamped.toFixed(3)}s）`));
    }, timeoutMs);

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = clamped;
  });
}

/**
 * 读取视频第 0 帧的 PTS（秒）。MP4 的首帧 PTS 不一定为 0（常见为 1/fps），
 * 精确 seek 必须用 pts0 + (k + 0.5) / fps 才能落在第 k 帧。
 * 不支持 rVFC 或探测超时则回退 0。
 */
export function probeFirstFramePts(
  video: PumpableVideoElement,
  signal?: AbortSignal,
  timeoutMs = 1200
): Promise<number> {
  return new Promise((resolve, reject) => {
    if (typeof video.requestVideoFrameCallback !== 'function') {
      resolve(0);
      return;
    }
    let settled = false;
    let handle: number | null = null;
    const finish = (pts: number) => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      try {
        video.pause();
      } catch {
        // ignore
      }
      resolve(pts);
    };
    const timer = globalThis.setTimeout(() => finish(0), Math.max(100, timeoutMs));
    const onAbort = () => {
      if (settled) return;
      settled = true;
      globalThis.clearTimeout(timer);
      try {
        video.pause();
      } catch {
        // ignore
      }
      reject(createAbortError());
    };

    signal?.addEventListener('abort', onAbort, { once: true });
    handle = video.requestVideoFrameCallback!((_now, metadata) => {
      finish(
        typeof metadata?.mediaTime === 'number' && Number.isFinite(metadata.mediaTime)
          ? metadata.mediaTime
          : 0
      );
    });

    // rVFC 只在有帧被呈现时回调：播放极短时间即可拿到第 0 帧 PTS
    try {
      const ret = video.play();
      if (ret && typeof (ret as Promise<void>).then === 'function') {
        (ret as Promise<void>).then(
          () => {
            globalThis.setTimeout(() => finish(0), 250);
          },
          () => finish(0)
        );
      } else {
        globalThis.setTimeout(() => finish(0), 250);
      }
    } catch {
      finish(0);
    }
  });
}

/**
 * 单遍顺序解码泵：使用 1x 正常播放 + requestVideoFrameCallback 捕获命中目标的帧。
 * 任一不满足条件（无 rVFC / play reject / 1.5x 时长超时 / 时间戳非单调 / 漏帧）返回 { ok: false, reason }，
 * 由调用方整批回退至精确 seekTo 路径；signal 中止则直接抛 AbortError。
 */
export function pumpFrames(
  video: PumpableVideoElement,
  plan: DecodePlanStep[],
  onFrame: (hit: PumpFrameHit, video: PumpableVideoElement) => void | Promise<void>,
  opts: PumpFramesOptions
): Promise<PumpResult> {
  if (opts.signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  if (plan.length === 0) {
    return Promise.resolve({ ok: true, drawCount: 0, matchedSteps: 0, missing: [] });
  }
  if (typeof video.requestVideoFrameCallback !== 'function') {
    return Promise.resolve({ ok: false, reason: 'no-rvfc' });
  }

  const fps = Math.max(1, Number.isFinite(opts.fps) ? opts.fps : 24);
  const duration =
    opts.duration !== undefined && Number.isFinite(opts.duration) && opts.duration > 0
      ? opts.duration
      : Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : 10;
  // 播放一遍的物理上限 + 余量；超时不再整批失败，而是把未命中的帧交给调用方精确补齐
  const timeoutMs =
    opts.timeoutMs !== undefined && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? opts.timeoutMs
      : Math.max(1500, Math.round(duration * 2000) + 2000);

  // 以「视频帧号」为单位合并计划（同一帧的多个目标共用一次解码）
  const framePlan: Array<{ frame: number; indices: number[] }> = [];
  for (let i = 0; i < plan.length; i++) {
    const step = plan[i];
    const frame = Math.round(step.time * fps);
    const last = framePlan[framePlan.length - 1];
    if (last && last.frame === frame) {
      for (let k = 0; k < step.indices.length; k++) last.indices.push(step.indices[k]);
    } else {
      framePlan.push({ frame, indices: step.indices.slice() });
    }
  }

  return (async (): Promise<PumpResult> => {
    // 先归零：保证第一次 rVFC 回调对应第 0 帧，锚点才有意义
    if (video.currentTime > 0.001 || (video.readyState ?? 0) < 2) {
      try {
        await seekTo(video, 0, opts.signal, 2500);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          try {
            video.pause();
          } catch {
            // ignore
          }
          throw err;
        }
        // 归零失败时仍尝试播放（锚点以第一帧回调为准）
      }
    }
    if (opts.signal?.aborted) throw createAbortError();

    return new Promise<PumpResult>((resolve, reject) => {
      let settled = false;
      let cursor = 0;
      let drawCount = 0;
      let anchorMediaTime: number | null = null;
      let lastMediaTime = Number.NEGATIVE_INFINITY;
      let rvfcHandle: number | null = null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;
      let rafId: number | null = null;
      let awaitingOnFrame = false;
      const missing: number[] = [];
      const startMs = nowMs();

      const cleanup = () => {
        if (timeoutId !== null) {
          globalThis.clearTimeout(timeoutId);
          timeoutId = null;
        }
        if (rafId !== null && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (rvfcHandle !== null && typeof video.cancelVideoFrameCallback === 'function') {
          try {
            video.cancelVideoFrameCallback(rvfcHandle);
          } catch {
            // ignore
          }
          rvfcHandle = null;
        }
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('error', onError);
        opts.signal?.removeEventListener('abort', onAbort);
        try {
          video.pause();
        } catch {
          // ignore
        }
      };

      const collectRemainingAsMissing = () => {
        while (cursor < framePlan.length) {
          missing.push(...framePlan[cursor].indices);
          cursor++;
        }
      };

      const finishOk = () => {
        if (settled) return;
        settled = true;
        collectRemainingAsMissing();
        cleanup();
        resolve({
          ok: true,
          drawCount,
          matchedSteps: framePlan.length - missing.length,
          missing,
          pts0: anchorMediaTime ?? undefined,
        });
      };

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      const onAbort = () => fail(createAbortError());
      const onError = () => finishOk();
      const onEnded = () => {
        if (settled || awaitingOnFrame) return;
        finishOk();
      };

      const scheduleRafWatchdog = () => {
        if (settled || typeof requestAnimationFrame !== 'function') return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          if (settled) return;
          if (nowMs() - startMs >= timeoutMs) {
            finishOk();
            return;
          }
          scheduleRafWatchdog();
        });
      };

      const scheduleNextFrame = () => {
        if (settled || cursor >= framePlan.length) return;
        rvfcHandle = video.requestVideoFrameCallback!(onVideoFrame);
      };

      const onVideoFrame = (_now: number, metadata: VideoFrameCallbackMetadataLike) => {
        rvfcHandle = null;
        if (settled) return;
        if (opts.signal?.aborted) {
          fail(createAbortError());
          return;
        }
        const mediaTime = metadata?.mediaTime;
        if (typeof mediaTime !== 'number' || !Number.isFinite(mediaTime)) {
          finishOk();
          return;
        }
        if (mediaTime < lastMediaTime - 1e-6) {
          // 时间戳回退（循环播放/解码抖动）：停止泵，剩余交给精确补帧
          finishOk();
          return;
        }
        if (Math.abs(mediaTime - lastMediaTime) <= 1e-9) {
          scheduleNextFrame();
          return;
        }
        lastMediaTime = mediaTime;
        if (anchorMediaTime === null) {
          // 播放从 0 开始，第一帧就是第 0 帧
          anchorMediaTime = mediaTime;
        }
        const rel = Math.round((mediaTime - anchorMediaTime) * fps);
        if (rel < 0) {
          scheduleNextFrame();
          return;
        }

        let hitIndices: number[] | null = null;
        while (cursor < framePlan.length) {
          const step = framePlan[cursor];
          if (rel < step.frame) break;
          if (rel === step.frame) {
            hitIndices = step.indices;
            cursor++;
            break;
          }
          // rel > step.frame：这一帧在播放中被跳过了，留给调用方 seek 补齐
          missing.push(...step.indices);
          cursor++;
        }
        const hitSteps: DecodePlanStep[] = hitIndices
          ? [{ time: rel / fps, indices: hitIndices }]
          : [];

        if (hitSteps.length === 0) {
          if (cursor >= framePlan.length) {
            finishOk();
          } else {
            scheduleNextFrame();
          }
          return;
        }

        drawCount++;
        try {
          const maybePromise = onFrame({ mediaTime, steps: hitSteps, indices: hitIndices! }, video);
          if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
            awaitingOnFrame = true;
            (maybePromise as Promise<void>).then(
              () => {
                awaitingOnFrame = false;
                if (settled) return;
                if (opts.signal?.aborted) {
                  fail(createAbortError());
                  return;
                }
                if (cursor >= framePlan.length) {
                  finishOk();
                } else {
                  scheduleNextFrame();
                }
              },
              (err) => {
                awaitingOnFrame = false;
                if (err instanceof VideoPumpFallbackError) {
                  if (settled) return;
                  settled = true;
                  cleanup();
                  resolve({ ok: false, reason: err.reason });
                } else {
                  fail(err);
                }
              }
            );
            return;
          }
        } catch (err) {
          if (err instanceof VideoPumpFallbackError) {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ ok: false, reason: err.reason });
          } else {
            fail(err);
          }
          return;
        }

        if (cursor >= framePlan.length) {
          finishOk();
        } else {
          scheduleNextFrame();
        }
      };

      try {
        video.playbackRate = 1;
      } catch {
        // ignore
      }

      video.addEventListener('ended', onEnded);
      video.addEventListener('error', onError);
      opts.signal?.addEventListener('abort', onAbort, { once: true });
      timeoutId = globalThis.setTimeout(finishOk, timeoutMs);
      scheduleRafWatchdog();
      scheduleNextFrame();

      try {
        const playRet = video.play();
        if (playRet && typeof (playRet as Promise<void>).then === 'function') {
          (playRet as Promise<void>).catch(() => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({ ok: false, reason: 'play-rejected' });
          });
        }
      } catch {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({ ok: false, reason: 'play-rejected' });
        }
      }
    });
  })();
}