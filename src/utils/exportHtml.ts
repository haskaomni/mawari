import type { CharacterAsset } from '../types/asset';
import { orderTurntableFrames } from '../lib/motionAnalyzer';

const PLACEHOLDER = '__FRAMES_JSON__';

async function blobToDataUri(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, i + chunk));
  }
  const mime = blob.type || 'image/webp';
  return `data:${mime};base64,${btoa(binary)}`;
}

async function urlToDataUri(url: string): Promise<string> {
  if (url.startsWith('data:')) return url;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`读取帧资源失败 (${res.status})`);
  const blob = await res.blob();
  return blobToDataUri(blob);
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .slice(0, 60) || 'character'
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function buildStandaloneViewerHtml(
  asset: CharacterAsset,
  onProgress?: (ratio: number) => void
): Promise<string> {
  const tplRes = await fetch('./viewer-template.html');
  if (!tplRes.ok) {
    throw new Error('找不到内置查看器模板 ./viewer-template.html');
  }
  let template = await tplRes.text();
  if (!template.includes(PLACEHOLDER)) {
    throw new Error(`查看器模板缺少占位符 ${PLACEHOLDER}`);
  }

  const orderedFrames = orderTurntableFrames(asset.frames, Boolean(asset.invertSpin));
  const uris: string[] = [];
  for (let i = 0; i < orderedFrames.length; i++) {
    uris.push(await urlToDataUri(orderedFrames[i]));
    onProgress?.((i + 1) / orderedFrames.length);
  }

  const safeTitle = asset.name.replace(/[<>&]/g, '');
  template = template.replace(
    '<title>360° 3D 角色查看器</title>',
    `<title>${safeTitle} · 3D 查看器</title>`
  );
  template = template.replace(
    '<h1 class="title">360° 3D 角色查看器</h1>',
    `<h1 class="title">${safeTitle} · 3D 查看器</h1>`
  );
  return template.replace(PLACEHOLDER, JSON.stringify(uris));
}

export async function exportAssetAsSingleHtml(
  asset: CharacterAsset,
  onProgress?: (ratio: number) => void
): Promise<void> {
  const html = await buildStandaloneViewerHtml(asset, onProgress);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${sanitizeFilename(asset.name)}_360_viewer.html`);
}
