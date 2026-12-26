import type { ClosureQuality, LoopDetectionResult, MotionStats } from '../types/asset';

export function smooth(values: number[], windowSize = 5): number[] {
  if (values.length === 0) return [];
  if (values.length < windowSize || windowSize <= 1) return [...values];
  const half = Math.floor(windowSize / 2);
  const out = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    for (let k = -half; k <= half; k++) {
      const idx = Math.min(values.length - 1, Math.max(0, i + k));
      sum += values[idx];
    }
    out[i] = sum / windowSize;
  }
  return out;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function meanAbsDiff(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    sum += Math.abs(a[i] - b[i]);
  }
  return sum / len;
}

/**
 * 检测 360° 视频的主体水平旋转方向：
 * 负值表示人物正面先朝画面左侧转（俯视顺时针，与内置示例及默认拖动手感一致）；
 * 正值表示人物正面先朝画面右侧转（与默认拖动手感相反，需要翻转帧序）。
 */
export function detectHorizontalSpinShift(
  grayFrames: Float32Array[],
  width = 90,
  height = 160
): number {
  const n = grayFrames.length;
  const expectedLen = width * height;
  if (n < 6 || width < 16 || height < 16) return 0;
  if (grayFrames[0].length !== expectedLen) return 0;

  const sampleCount = Math.min(30, n);
  const idxs: number[] = [];
  for (let k = 0; k < sampleCount; k++) {
    idxs.push(Math.round((k * (n - 1)) / (sampleCount - 1)));
  }

  const x0 = Math.round(width * 0.13);
  const x1 = Math.round(width * 0.87);
  const y0 = Math.round(height * 0.08);
  const y1 = Math.round(height * 0.92);
  const maxShift = Math.max(4, Math.min(7, x0 - 1, width - x1 - 1));
  if (x1 - x0 < 8 || y1 - y0 < 8 || maxShift < 1) return 0;

  const shiftCount = maxShift * 2 + 1;
  const errs = new Float64Array(shiftCount);
  let sumShift = 0;
  let validPairs = 0;

  for (let k = 0; k < sampleCount - 1; k++) {
    const a = grayFrames[idxs[k]];
    const b = grayFrames[idxs[k + 1]];
    if (a.length !== expectedLen || b.length !== expectedLen) continue;
    if (meanAbsDiff(a, b) < 0.15) continue;

    let bestIdx = maxShift;
    let bestErr = Number.POSITIVE_INFINITY;
    for (let si = 0; si < shiftCount; si++) {
      const s = si - maxShift;
      let errSum = 0;
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const rowOffset = y * width;
        for (let x = x0; x < x1; x++) {
          errSum += Math.abs(a[rowOffset + x] - b[rowOffset + x + s]);
          count++;
        }
      }
      const err = count > 0 ? errSum / count : Number.POSITIVE_INFINITY;
      errs[si] = err;
      if (err < bestErr) {
        bestErr = err;
        bestIdx = si;
      }
    }

    let subShift = bestIdx - maxShift;
    if (bestIdx > 0 && bestIdx < shiftCount - 1) {
      const eL = errs[bestIdx - 1];
      const eM = errs[bestIdx];
      const eR = errs[bestIdx + 1];
      const denom = eL - 2 * eM + eR;
      if (Math.abs(denom) > 1e-6) {
        subShift += (0.5 * (eL - eR)) / denom;
      }
    }

    sumShift += subShift;
    validPairs++;
  }

  return validPairs > 0 ? sumShift / validPairs : 0;
}

/**
 * 按需翻转转盘帧序列：保持第 0 帧始终为正面，仅翻转旋转方向。
 */
export function orderTurntableFrames<T>(items: T[], reverse: boolean): T[] {
  if (!reverse || items.length <= 2) return [...items];
  return [items[0], ...items.slice(1).reverse()];
}

/**
 * 计算藏馆卡片鼠标划动对应的帧号与逻辑角度，确保与 3D 展台拖动手感完全一致：
 * 鼠标向右划（ratio 增大）→ 人物正面朝右转（逻辑角度递减），同时尊重 invertSpin。
 */
export function computeScrubFrame(
  ratio: number,
  frameCount: number,
  invertSpin?: boolean
): { frameIdx: number; angleDeg: number } {
  if (frameCount <= 0) return { frameIdx: 0, angleDeg: 0 };
  const clamped = Math.max(0, Math.min(0.9999, ratio));
  const logicalAngle = ((1 - clamped) * 360) % 360;
  const sampleAngle = invertSpin ? (360 - logicalAngle) % 360 : logicalAngle;
  const frameIdx = Math.floor((sampleAngle / 360) * frameCount) % frameCount;
  return {
    frameIdx,
    angleDeg: Math.round(logicalAngle) % 360,
  };
}

export interface MotionStatsAccumulatorOptions {
  width?: number;
  height?: number;
  /** Known total frames; when provided, samples the exact same <=30 indices as detectHorizontalSpinShift */
  expectedTotal?: number;
  /** Fallback stride when expectedTotal is unknown (default: 5) */
  sampleStride?: number;
}

export interface MotionStatsAccumulator {
  pushFrame(gray: Float32Array): void;
  finalize(fps?: number, duration?: number): MotionStats;
  reset(): void;
  getFrameCount(): number;
  getSampledFrameCount(): number;
}

/**
 * 流式运动统计累积器：仅保留第 0 帧、上一帧以及约 30 帧水平旋转方向抽样，
 * 与 computeMotionStats 保持完全一致的输出字段与统计口径，大幅降低峰值内存。
 */
export function createMotionStatsAccumulator(
  opts: MotionStatsAccumulatorOptions = {}
): MotionStatsAccumulator {
  const width = opts.width ?? 90;
  const height = opts.height ?? 160;
  const sampleStride = Math.max(1, Math.round(opts.sampleStride ?? 5));

  let sampleIndexSet: Set<number> | null = null;
  if (opts.expectedTotal !== undefined && opts.expectedTotal > 0) {
    const n = Math.floor(opts.expectedTotal);
    const sampleCount = Math.min(30, n);
    sampleIndexSet = new Set<number>();
    if (sampleCount === 1) {
      sampleIndexSet.add(0);
    } else {
      for (let k = 0; k < sampleCount; k++) {
        sampleIndexSet.add(Math.round((k * (n - 1)) / (sampleCount - 1)));
      }
    }
  }

  let frameCount = 0;
  let firstFrame: Float32Array | null = null;
  let prevFrame: Float32Array | null = null;
  let diffPrev: number[] = [];
  let diffTo0: number[] = [];
  let sampledFrames: Float32Array[] = [];

  const shouldSample = (idx: number): boolean => {
    if (sampleIndexSet) return sampleIndexSet.has(idx);
    return idx % sampleStride === 0;
  };

  return {
    pushFrame(gray: Float32Array) {
      const idx = frameCount;
      if (idx === 0) {
        firstFrame = new Float32Array(gray);
        prevFrame = new Float32Array(gray);
        diffTo0.push(0);
        if (shouldSample(0)) {
          sampledFrames.push(firstFrame);
        }
      } else {
        diffPrev.push(meanAbsDiff(gray, prevFrame!));
        diffTo0.push(meanAbsDiff(gray, firstFrame!));
        if (prevFrame!.length === gray.length) {
          prevFrame!.set(gray);
        } else {
          prevFrame = new Float32Array(gray);
        }
        if (shouldSample(idx)) {
          sampledFrames.push(new Float32Array(gray));
        }
      }
      frameCount++;
    },

    finalize(fps = 24, duration?: number): MotionStats {
      const n = frameCount;
      const meanHorizontalShift = detectHorizontalSpinShift(sampledFrames, width, height);
      return {
        frameCount: n,
        diffPrev: [...diffPrev],
        diffTo0: [...diffTo0],
        fps,
        duration: duration ?? (fps > 0 ? n / fps : 0),
        meanHorizontalShift,
      };
    },

    reset() {
      frameCount = 0;
      firstFrame = null;
      prevFrame = null;
      diffPrev = [];
      diffTo0 = [];
      sampledFrames = [];
    },

    getFrameCount() {
      return frameCount;
    },

    getSampledFrameCount() {
      return sampledFrames.length;
    },
  };
}

export function computeMotionStats(
  grayFrames: Float32Array[],
  fps = 24,
  duration?: number,
  width = 90,
  height = 160
): MotionStats {
  const n = grayFrames.length;
  const diffPrev: number[] = [];
  for (let i = 1; i < n; i++) {
    diffPrev.push(meanAbsDiff(grayFrames[i], grayFrames[i - 1]));
  }
  const diffTo0: number[] = n > 0 ? grayFrames.map((g) => meanAbsDiff(g, grayFrames[0])) : [];
  const meanHorizontalShift = detectHorizontalSpinShift(grayFrames, width, height);
  return {
    frameCount: n,
    diffPrev,
    diffTo0,
    fps,
    duration: duration ?? (fps > 0 ? n / fps : 0),
    meanHorizontalShift,
  };
}

/**
 * 自动检测 360° 旋转循环区间（与 scripts/pseudo3d_core.py 完全一致的规则）
 */
export function detectLoop(
  stats: MotionStats,
  manualStart?: number,
  manualEnd?: number
): LoopDetectionResult {
  const n = stats.frameCount;
  if (n < 4) {
    return {
      start: 0,
      end: Math.max(0, n - 1),
      tailStatic: false,
      refSpeed: 0,
      tailSpeed: 0,
      headSkipped: 0,
      closureGap: stats.diffTo0[Math.max(0, n - 1)] ?? 0,
      meanStep: 0,
      closureQuality: 'jump',
      notes: ['视频帧数过少，请使用至少 2 秒的旋转视频。'],
    };
  }

  const ds = smooth(stats.diffPrev, 5);
  const q1 = Math.floor(n / 4);
  const q3 = Math.floor((3 * n) / 4);
  const ref = median(ds.slice(q1, q3)) || 1e-6;
  const notes: string[] = [];

  // 片头：只跳过与第 0 帧几乎完全相同的静止重复帧
  let autoStart = 0;
  const headThr = Math.max(0.05, 0.08 * ref);
  while (
    autoStart < Math.floor(n / 4) &&
    autoStart < ds.length &&
    ds[autoStart] < headThr &&
    stats.diffTo0[autoStart + 1] < 0.15
  ) {
    autoStart++;
  }

  // 片尾：判断结尾是否已经停住
  const tail = median(ds.slice(-4));
  const tailStatic = tail < 0.08 * ref;
  let autoEnd = n - 1;

  if (tailStatic) {
    let j = ds.length - 1;
    while (j > Math.floor(ds.length / 2) && ds[j] < 0.08 * ref) {
      j--;
    }
    const base =
      j + 2 < n ? median(stats.diffTo0.slice(j + 2)) : stats.diffTo0[n - 1];
    for (let i = j + 1; i < n; i++) {
      if (stats.diffTo0[i] <= base + Math.max(0.08, 0.3 * base)) {
        autoEnd = i;
        break;
      }
    }
    notes.push(
      `片尾静止（尾部速度 ${tail.toFixed(3)}，中段速度 ${ref.toFixed(3)}），已自动裁尾至第 ${autoEnd} 帧`
    );
  } else {
    notes.push(
      `片尾仍在运动（尾部速度 ${tail.toFixed(3)}，中段速度 ${ref.toFixed(3)}），使用最后一帧 ${autoEnd}`
    );
  }

  if (autoStart > 0) {
    notes.push(`片头检测到 ${autoStart} 帧静止重复帧，已自动跳过`);
  }

  let start = manualStart !== undefined ? Math.round(manualStart) : autoStart;
  let end = manualEnd !== undefined ? Math.round(manualEnd) : autoEnd;
  start = Math.max(0, Math.min(n - 2, start));
  end = Math.max(start + 1, Math.min(n - 1, end));

  if (manualStart !== undefined || manualEnd !== undefined) {
    notes.push(`已应用手动区间：${start} .. ${end}`);
  }

  const seg = stats.diffPrev.slice(start, end);
  const meanStep = seg.length > 0 ? seg.reduce((a, b) => a + b, 0) / seg.length : 0;
  const closureGap = stats.diffTo0[end] ?? 0;

  let closureQuality: ClosureQuality = 'good';
  if (meanStep > 0) {
    const ratio = closureGap / meanStep;
    if (ratio <= 2.6 || closureGap <= 1.2) {
      closureQuality = 'good';
    } else if (ratio <= 5.5 || closureGap <= 3.5) {
      closureQuality = 'fair';
    } else {
      closureQuality = 'jump';
    }
  }

  return {
    start,
    end,
    tailStatic,
    refSpeed: ref,
    tailSpeed: tail,
    headSkipped: autoStart,
    closureGap,
    meanStep,
    closureQuality,
    notes,
  };
}

/**
 * 按累计运动进度（弧长）均匀重采样，返回 count 个（小数）视频帧号。
 * 使用 endpoint=False，保证第 count-1 帧回到第 0 帧恰好间隔 1 步。
 */
export function motionResample(
  stats: MotionStats,
  start: number,
  end: number,
  count = 120
): number[] {
  const safeStart = Math.max(0, Math.min(stats.frameCount - 2, Math.round(start)));
  const safeEnd = Math.max(safeStart + 1, Math.min(stats.frameCount - 1, Math.round(end)));

  const cum: number[] = [0];
  for (let i = safeStart; i < safeEnd; i++) {
    cum.push(cum[cum.length - 1] + Math.max(0, stats.diffPrev[i] ?? 0));
  }
  const total = cum[cum.length - 1];
  if (total <= 1e-8) {
    // Fallback to uniform time sampling if video is virtually static
    return Array.from({ length: count }, (_, k) => safeStart + ((safeEnd - safeStart) * k) / count);
  }

  const out: number[] = new Array(count);
  let lo = 0;
  for (let k = 0; k < count; k++) {
    const target = (total * k) / count; // endpoint=False
    while (lo < cum.length - 2 && cum[lo + 1] < target) {
      lo++;
    }
    const span = cum[lo + 1] - cum[lo];
    const frac = span > 0 ? (target - cum[lo]) / span : 0;
    out[k] = safeStart + lo + frac;
  }
  return out;
}
