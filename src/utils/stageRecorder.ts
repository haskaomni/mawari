import { sanitizeFilename, triggerBlobDownload } from './exportHtml';

export function downloadCanvasSnapshot(canvas: HTMLCanvasElement, assetName: string): void {
  canvas.toBlob(
    (blob) => {
      if (!blob) return;
      triggerBlobDownload(blob, `${sanitizeFilename(assetName)}_snapshot.png`);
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
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ];
  const chosen =
    mimeCandidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) ||
    { mime: '', ext: 'webm' };

  const stream = canvas.captureStream(30);
  const recorder = chosen.mime
    ? new MediaRecorder(stream, { mimeType: chosen.mime, videoBitsPerSecond: 6_000_000 })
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
