import type { MotionStats } from '../types/asset';
import { computeMotionStats } from './motionAnalyzer';

const THUMB_W = 90;
const THUMB_H = 160;

export interface ExtractFramesOptions {
  width?: number;
  height?: number;
  quality?: number;
  blend?: boolean;
}

function makeCanvas(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('浏览器不支持 Canvas 2D 上下文');
  return { canvas, ctx };
}

function seekTo(
  video: HTMLVideoElement,
  targetTime: number,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('操作已取消', 'AbortError'));
      return;
    }
    const clamped = Math.max(0, Math.min(Math.max(0, video.duration - 0.001), targetTime));
    if (Math.abs(video.currentTime - clamped) < 0.0005 && video.readyState >= 2) {
      resolve();
      return;
    }

    let settled = false;
    const cleanup = () => {
      video.removeEventListener('seeked', onSeeked);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
      window.clearTimeout(timer);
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
      reject(new DOMException('操作已取消', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    }, 3500);

    video.addEventListener('seeked', onSeeked, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    video.currentTime = clamped;
  });
}

export async function loadVideoFromBlob(src: Blob): Promise<{
  video: HTMLVideoElement;
  url: string;
  width: number;
  height: number;
  duration: number;
}> {
  const url = URL.createObjectURL(src);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onErr = () => {
        cleanup();
        reject(new Error('无法读取该视频文件，请确认格式为标准 MP4 / WebM（H.264 / VP9）。'));
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onErr);
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onErr);
    });
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }

  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0.1) {
    URL.revokeObjectURL(url);
    throw new Error('视频时长无效，无法抽取 360° 帧。');
  }

  return {
    video,
    url,
    width: video.videoWidth || 720,
    height: video.videoHeight || 1280,
    duration,
  };
}

export interface PreviewSnapshot {
  frameIdx: number;
  dataUrl: string;
}

/**
 * 在浏览器本地逐帧分析视频运动曲线（90x160 灰度缩略图），并顺便采集 6 张关键帧彩色预览图。
 */
export async function analyzeVideoMotion(
  videoBlob: Blob,
  fps = 24,
  onProgress?: (ratio: number, current: number, total: number) => void,
  signal?: AbortSignal
): Promise<{
  stats: MotionStats;
  videoWidth: number;
  videoHeight: number;
  duration: number;
  previewSnapshots: PreviewSnapshot[];
}> {
  const loaded = await loadVideoFromBlob(videoBlob);
  const { video, url, width: videoWidth, height: videoHeight, duration } = loaded;
  const { ctx } = makeCanvas(THUMB_W, THUMB_H);

  // Use exact frame midpoint sampling; keep sample count reasonable for very long clips
  const rawTotal = Math.max(8, Math.round(duration * fps));
  const total = Math.min(rawTotal, 360);
  const effectiveFps = total / duration;

  // Pick 6 evenly spaced keyframe indices to capture color previews during the same seek pass
  const snapW = 135;
  const snapH = Math.max(64, Math.round((videoHeight / Math.max(1, videoWidth)) * snapW));
  const snap = makeCanvas(snapW, snapH);
  const snapIndices = new Set(
    [0, 0.2, 0.4, 0.6, 0.8, 1].map((r) => Math.round((total - 1) * r))
  );
  const previewSnapshots: PreviewSnapshot[] = [];

  const grayFrames: Float32Array[] = [];
  try {
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) {
        throw new DOMException('操作已取消', 'AbortError');
      }
      const t = Math.min(duration - 0.001, (i + 0.5) / effectiveFps);
      await seekTo(video, t, signal);
      ctx.drawImage(video, 0, 0, THUMB_W, THUMB_H);
      const px = ctx.getImageData(0, 0, THUMB_W, THUMB_H).data;
      const gray = new Float32Array(THUMB_W * THUMB_H);
      for (let p = 0, j = 0; p < px.length; p += 4, j++) {
        gray[j] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2];
      }
      grayFrames.push(gray);

      if (snapIndices.has(i)) {
        snap.ctx.drawImage(video, 0, 0, snapW, snapH);
        let dataUrl = snap.canvas.toDataURL('image/webp', 0.72);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = snap.canvas.toDataURL('image/jpeg', 0.75);
        }
        previewSnapshots.push({ frameIdx: i, dataUrl });
      }

      onProgress?.((i + 1) / total, i + 1, total);
    }
  } finally {
    URL.revokeObjectURL(url);
  }

  return {
    stats: computeMotionStats(grayFrames, effectiveFps, duration, THUMB_W, THUMB_H),
    videoWidth,
    videoHeight,
    duration,
    previewSnapshots,
  };
}

function canvasToWebpBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('导出 WebP 帧失败'));
      },
      'image/webp',
      quality
    );
  });
}

/**
 * 按重采样小数帧号导出 540x960（默认等比缩放）WebP 帧序列
 */
export async function extractResampledFrames(
  videoBlob: Blob,
  fps: number,
  frameFloats: number[],
  opts: ExtractFramesOptions = {},
  onProgress?: (ratio: number, current: number, total: number) => void,
  signal?: AbortSignal
): Promise<{
  frames: Blob[];
  width: number;
  height: number;
  mimeType: string;
}> {
  const loaded = await loadVideoFromBlob(videoBlob);
  const { video, url, width: vw, height: vh, duration } = loaded;

  const targetW = opts.width ?? Math.min(540, vw);
  const targetH = opts.height ?? Math.max(64, Math.round((vh / vw) * targetW));
  const quality = opts.quality ?? 0.8;
  const blend = Boolean(opts.blend);

  const { canvas, ctx } = makeCanvas(targetW, targetH);
  const tmp = blend ? makeCanvas(targetW, targetH) : null;

  const maxIdx = Math.max(0, Math.round(duration * fps) - 1);
  const frames: Blob[] = [];
  let mimeType = 'image/webp';

  try {
    for (let k = 0; k < frameFloats.length; k++) {
      if (signal?.aborted) {
        throw new DOMException('操作已取消', 'AbortError');
      }
      const ff = Math.max(0, Math.min(maxIdx, frameFloats[k]));
      const lo = Math.floor(ff);
      const hi = Math.min(maxIdx, lo + 1);
      const alpha = ff - lo;

      if (!blend || !tmp || alpha < 1e-4 || lo === hi) {
        const nearest = Math.min(maxIdx, Math.round(ff));
        const t = Math.min(duration - 0.001, (nearest + 0.5) / fps);
        await seekTo(video, t, signal);
        ctx.drawImage(video, 0, 0, targetW, targetH);
      } else {
        await seekTo(video, Math.min(duration - 0.001, (lo + 0.5) / fps), signal);
        ctx.drawImage(video, 0, 0, targetW, targetH);
        const aData = ctx.getImageData(0, 0, targetW, targetH);

        await seekTo(video, Math.min(duration - 0.001, (hi + 0.5) / fps), signal);
        tmp.ctx.drawImage(video, 0, 0, targetW, targetH);
        const bData = tmp.ctx.getImageData(0, 0, targetW, targetH);

        const inv = 1 - alpha;
        for (let i = 0; i < aData.data.length; i++) {
          aData.data[i] = aData.data[i] * inv + bData.data[i] * alpha;
        }
        ctx.putImageData(aData, 0, 0);
      }

      const blob = await canvasToWebpBlob(canvas, quality);
      if (k === 0 && blob.type) mimeType = blob.type;
      frames.push(blob);
      onProgress?.((k + 1) / frameFloats.length, k + 1, frameFloats.length);
    }
  } finally {
    URL.revokeObjectURL(url);
  }

  return { frames, width: targetW, height: targetH, mimeType };
}
