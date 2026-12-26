import JSZip from 'jszip';
import type { CharacterAsset, CharacterAssetMeta } from '../types/asset';
import {
  listAssetsMeta,
  loadRawAssetPayload,
  saveAssetToVault,
} from '../services/vaultStorage';
import { sanitizeFilename, triggerBlobDownload } from './exportHtml';

interface ArchiveManifest {
  schema: 'spinatelier/v1' | 'spinatelier-backup/v1';
  exportedAt: number;
  meta?: Partial<CharacterAssetMeta>;
  items?: Array<{ folder: string; meta: Partial<CharacterAssetMeta> }>;
}

export function getImageExtensionFromMime(mime?: string): 'png' | 'jpg' | 'webp' {
  const lower = (mime || '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  return 'webp';
}

async function fetchAsBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`读取资源失败 (${res.status})`);
  return res.blob();
}

export async function exportAssetBundleZip(asset: CharacterAsset): Promise<void> {
  const zip = new JSZip();
  const meta: Partial<CharacterAssetMeta> = {
    name: asset.name,
    subtitle: asset.subtitle,
    style: asset.style,
    sourceType: asset.sourceType,
    favorite: asset.favorite,
    note: asset.note,
    prompt: asset.prompt,
    frameCount: asset.frames.length,
    width: asset.width,
    height: asset.height,
    loopStart: asset.loopStart,
    loopEnd: asset.loopEnd,
    totalFrames: asset.totalFrames,
    tailStatic: asset.tailStatic,
    closureGap: asset.closureGap,
    closureQuality: asset.closureQuality,
    createdAt: asset.createdAt,
  };

  const manifest: ArchiveManifest = {
    schema: 'spinatelier/v1',
    exportedAt: Date.now(),
    meta,
  };
  zip.file('asset.meta.json', JSON.stringify(manifest, null, 2));

  const framesFolder = zip.folder('frames')!;
  for (let i = 0; i < asset.frames.length; i++) {
    const blob = await fetchAsBlob(asset.frames[i]);
    const ext = getImageExtensionFromMime(blob.type);
    framesFolder.file(`frame_${String(i).padStart(3, '0')}.${ext}`, blob);
  }

  if (asset.frontImageUrl) {
    const frontBlob = await fetchAsBlob(asset.frontImageUrl);
    const ext = getImageExtensionFromMime(frontBlob.type);
    zip.file(`front.${ext}`, frontBlob);
  }

  if (asset.videoUrl) {
    try {
      const videoBlob = await fetchAsBlob(asset.videoUrl);
      zip.file('turntable.mp4', videoBlob);
    } catch {
      // ignore if optional video unavailable
    }
  }

  const outBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  triggerBlobDownload(outBlob, `${sanitizeFilename(asset.name)}_spinatelier.zip`);
}

export async function exportVaultBackupZip(): Promise<number> {
  const metas = await listAssetsMeta();
  if (metas.length === 0) return 0;

  const zip = new JSZip();
  const items: Array<{ folder: string; meta: Partial<CharacterAssetMeta> }> = [];

  for (let idx = 0; idx < metas.length; idx++) {
    const raw = await loadRawAssetPayload(metas[idx].id);
    if (!raw) continue;
    const folderName = `${String(idx + 1).padStart(2, '0')}_${sanitizeFilename(raw.meta.name)}`;
    const dir = zip.folder(folderName)!;
    const framesDir = dir.folder('frames')!;

    raw.frames.forEach((b, i) => {
      const ext = getImageExtensionFromMime(b.type);
      framesDir.file(`frame_${String(i).padStart(3, '0')}.${ext}`, b);
    });
    if (raw.frontBlob) {
      const frontExt = getImageExtensionFromMime(raw.frontBlob.type);
      dir.file(`front.${frontExt}`, raw.frontBlob);
    }
    if (raw.videoBlob) {
      dir.file('turntable.mp4', raw.videoBlob);
    }
    items.push({ folder: folderName, meta: raw.meta });
  }

  const manifest: ArchiveManifest = {
    schema: 'spinatelier-backup/v1',
    exportedAt: Date.now(),
    items,
  };
  zip.file('backup.manifest.json', JSON.stringify(manifest, null, 2));

  const outBlob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(outBlob, `spinatelier_vault_backup_${dateTag}.zip`);
  return items.length;
}

async function importSingleFolder(
  folder: JSZip,
  meta: Partial<CharacterAssetMeta> | undefined,
  fallbackName: string
): Promise<CharacterAsset> {
  const frameEntries = Object.keys(folder.files)
    .filter((p) => /(?:^|\/)frames\/frame_\d+\.(webp|png|jpg|jpeg)$/i.test(p))
    .sort();
  if (frameEntries.length === 0) {
    throw new Error('压缩包中未找到 frames/frame_XXX 图片帧');
  }

  const frames: Blob[] = [];
  for (const path of frameEntries) {
    const f = folder.files[path];
    const data = await f.async('blob');
    const mime = path.endsWith('.png')
      ? 'image/png'
      : path.endsWith('.jpg') || path.endsWith('.jpeg')
      ? 'image/jpeg'
      : 'image/webp';
    frames.push(new Blob([data], { type: mime }));
  }

  const frontKey = Object.keys(folder.files).find((p) =>
    /(?:^|\/)front\.(webp|png|jpg|jpeg)$/i.test(p)
  );
  const frontBlob = frontKey ? await folder.files[frontKey].async('blob') : undefined;

  const videoKey = Object.keys(folder.files).find((p) => /(?:^|\/)turntable\.mp4$/i.test(p));
  const videoBlob = videoKey ? await folder.files[videoKey].async('blob') : undefined;

  return saveAssetToVault({
    name: meta?.name || fallbackName,
    subtitle: meta?.subtitle || `${frames.length} 帧 · 导入资产`,
    style: meta?.style || 'custom',
    sourceType: 'archive-import',
    favorite: Boolean(meta?.favorite),
    note: meta?.note,
    prompt: meta?.prompt,
    frames,
    frontBlob,
    videoBlob,
    width: meta?.width || 540,
    height: meta?.height || 960,
    loopStart: meta?.loopStart ?? 0,
    loopEnd: meta?.loopEnd ?? frames.length - 1,
    totalFrames: meta?.totalFrames,
    tailStatic: meta?.tailStatic,
    closureGap: meta?.closureGap,
    closureQuality: meta?.closureQuality || 'good',
  });
}

export async function importArchiveZip(file: File): Promise<CharacterAsset[]> {
  const zip = await JSZip.loadAsync(file);
  const backupFile = zip.file('backup.manifest.json');
  if (backupFile) {
    const manifest = JSON.parse(await backupFile.async('string')) as ArchiveManifest;
    const imported: CharacterAsset[] = [];
    for (const item of manifest.items || []) {
      const sub = zip.folder(item.folder);
      if (!sub) continue;
      // Extract relative keys inside sub folder
      const nested = new JSZip();
      for (const [k, entry] of Object.entries(zip.files)) {
        if (k.startsWith(`${item.folder}/`) && !entry.dir) {
          nested.file(k.slice(item.folder.length + 1), await entry.async('uint8array'));
        }
      }
      imported.push(await importSingleFolder(nested, item.meta, item.folder));
    }
    return imported;
  }

  const metaFile = zip.file('asset.meta.json');
  const manifest = metaFile
    ? (JSON.parse(await metaFile.async('string')) as ArchiveManifest)
    : undefined;
  const fallbackName = file.name.replace(/\.zip$/i, '').replace(/_spinatelier$/i, '');
  const single = await importSingleFolder(zip, manifest?.meta, fallbackName);
  return [single];
}
