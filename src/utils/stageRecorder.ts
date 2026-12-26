import type { StageThemeId } from '../types/asset';
import { sanitizeFilename, triggerBlobDownload } from './exportHtml';

export const RECORD_VIDEO_WIDTH = 720;
export const RECORD_VIDEO_HEIGHT = 1280;

/**
 * 在 Canvas 上绘制与页面 CSS 一致的展台背景，用于：
 * - 录制竖版 9:16 360° 展示视频（避免透明像素编码成纯黑背景与边缘白边）
 * - 导出带展台氛围的高清 PNG 截图（透明棋盘主题下截图仍保留真透明）
 */
export function drawStageBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: StageThemeId,
  forVideo = false
): void {
  if (width <= 0 || height <= 0) return;
  if (theme === 'transparent' && !forVideo) return;

  const resolvedTheme: Exclude<StageThemeId, 'transparent'> =
    theme === 'transparent' ? 'paper' : theme;

  ctx.save();

  if (resolvedTheme === 'paper') {
    ctx.fillStyle = '#f3f0e8';
    ctx.fillRect(0, 0, width, height);

    const maxR = Math.hypot(width * 0.55, height * 0.58);
    const rg = ctx.createRadialGradient(
      width * 0.5,
      height * 0.42,
      0,
      width * 0.5,
      height * 0.42,
      maxR
    );
    rg.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
    rg.addColorStop(0.62, 'rgba(243, 240, 232, 0.28)');
    rg.addColorStop(1, 'rgba(223, 217, 204, 0.62)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, width, height);

    const spacing = Math.max(18, Math.round(width * 0.032));
    const r = Math.max(1, width * 0.0014);
    ctx.fillStyle = 'rgba(30, 43, 79, 0.11)';
    ctx.beginPath();
    for (let y = Math.round(spacing / 2); y < height; y += spacing) {
      for (let x = Math.round(spacing / 2); x < width; x += spacing) {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  } else if (resolvedTheme === 'white') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    const rg = ctx.createRadialGradient(
      width * 0.5,
      height * 0.78,
      0,
      width * 0.5,
      height * 0.78,
      Math.max(width, height) * 0.55
    );
    rg.addColorStop(0, 'rgba(30, 43, 79, 0.045)');
    rg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, width, height);
  } else if (resolvedTheme === 'obsidian') {
    ctx.fillStyle = '#111622';
    ctx.fillRect(0, 0, width, height);

    const g1 = ctx.createRadialGradient(
      width * 0.5,
      height * 0.24,
      0,
      width * 0.5,
      height * 0.24,
      Math.max(width, height) * 0.5
    );
    g1.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
    g1.addColorStop(1, 'rgba(17, 22, 34, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, width, height);

    const g2 = ctx.createRadialGradient(
      width * 0.5,
      height * 0.82,
      0,
      width * 0.5,
      height * 0.82,
      Math.max(width, height) * 0.45
    );
    g2.addColorStop(0, 'rgba(26, 127, 116, 0.26)');
    g2.addColorStop(1, 'rgba(17, 22, 34, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, width, height);

    const spacing = Math.max(20, Math.round(width * 0.036));
    const r = Math.max(1, width * 0.0014);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.beginPath();
    for (let y = Math.round(spacing / 2); y < height; y += spacing) {
      for (let x = Math.round(spacing / 2); x < width; x += spacing) {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  } else {
    // cyber
    ctx.fillStyle = '#0e1326';
    ctx.fillRect(0, 0, width, height);

    const g1 = ctx.createRadialGradient(
      width * 0.22,
      height * 0.18,
      0,
      width * 0.22,
      height * 0.18,
      Math.max(width, height) * 0.45
    );
    g1.addColorStop(0, 'rgba(124, 58, 237, 0.28)');
    g1.addColorStop(1, 'rgba(14, 19, 38, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, width, height);

    const g2 = ctx.createRadialGradient(
      width * 0.78,
      height * 0.22,
      0,
      width * 0.78,
      height * 0.22,
      Math.max(width, height) * 0.48
    );
    g2.addColorStop(0, 'rgba(20, 184, 166, 0.25)');
    g2.addColorStop(1, 'rgba(14, 19, 38, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, width, height);

    const g3 = ctx.createRadialGradient(
      width * 0.5,
      height * 0.88,
      0,
      width * 0.5,
      height * 0.88,
      Math.max(width, height) * 0.52
    );
    g3.addColorStop(0, 'rgba(56, 189, 248, 0.22)');
    g3.addColorStop(1, 'rgba(14, 19, 38, 0)');
    ctx.fillStyle = g3;
    ctx.fillRect(0, 0, width, height);

    const step = Math.max(28, Math.round(width * 0.05));
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += step) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 0; y <= height; y += step) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  }

  ctx.restore();
}

export function downloadCanvasSnapshot(
  canvas: HTMLCanvasElement,
  assetName: string,
  onDone?: () => void
): void {
  canvas.toBlob(
    (blob) => {
      if (blob) {
        triggerBlobDownload(blob, `${sanitizeFilename(assetName)}_snapshot.png`);
      }
      onDone?.();
    },
    'image/png'
  );
}

export interface CanvasRecorderHandle {
  stop: () => Promise<{ blob: Blob; ext: string }>;
  ext: string;
}

export function startCanvasSpinRecording(canvas: HTMLCanvasElement): CanvasRecorderHandle {
  if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
    throw new Error('当前浏览器不支持画布视频录制功能。');
  }

  const mimeCandidates = [
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  const chosen =
    mimeCandidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) ||
    { mime: '', ext: 'webm' };

  const stream = canvas.captureStream(30);
  const recorder = chosen.mime
    ? new MediaRecorder(stream, { mimeType: chosen.mime, videoBitsPerSecond: 6_500_000 })
    : new MediaRecorder(stream);
  const chunks: BlobPart[] = [];

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };
  recorder.start(100);

  return {
    ext: chosen.ext,
    stop: () =>
      new Promise((resolve) => {
        recorder.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          resolve({
            blob: new Blob(chunks, { type: recorder.mimeType || 'video/webm' }),
            ext: chosen.ext,
          });
        };
        recorder.stop();
      }),
  };
}
