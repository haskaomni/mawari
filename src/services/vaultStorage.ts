import type {
  AssetSourceType,
  CharacterAsset,
  CharacterAssetMeta,
  ClosureQuality,
  GeneratedPortraitRecord,
  StylePresetId,
  UploadDraftRecord,
} from '../types/asset';
import { startPerfMeasure } from '../lib/perfMetrics';

const DB_NAME = 'spinatelier_vault_v1';
const DB_VERSION = 2;
const STORE_META = 'assets_meta';
const STORE_PAYLOAD = 'assets_payload';
const STORE_DRAFTS = 'upload_drafts';
const STORE_GENERATED = 'generated_portraits';
const ACTIVE_ASSET_KEY = 'spinatelier_active_asset_id_v1';
const MAX_UPLOAD_DRAFTS = 12;
const MAX_GENERATED_PORTRAITS = 24;

interface StoredAssetPayload {
  id: string;
  frames: Blob[];
  frontBlob?: Blob;
  videoBlob?: Blob;
}

interface StoredUploadDraft {
  id: string;
  name: string;
  blob: Blob;
  thumbnailUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: number;
}

interface StoredGeneratedPortrait {
  id: string;
  name: string;
  description: string;
  style: StylePresetId;
  source?: 'text' | 'ai-cutout';
  blob: Blob;
  thumbnailUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: number;
}

interface HydratedAssetUrls {
  frames: string[];
  frontUrl: string;
  videoUrl?: string;
  allUrls: string[];
}

let dbPromise: Promise<IDBDatabase> | null = null;
const assetUrlPool = new Map<string, HydratedAssetUrls>();
const coverUrlPool = new Map<string, string>();
const draftUrlPool = new Map<string, string>();
const generatedUrlPool = new Map<string, string>();

function isIdbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function isClosingDbError(err: unknown): boolean {
  if (!err) return false;
  const name = typeof (err as { name?: unknown }).name === 'string' ? (err as { name: string }).name : '';
  if (name === 'InvalidStateError') return true;
  const msg =
    typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message
      : String(err);
  return /database connection is closing|connection is closing|connection.*closed/i.test(msg);
}

function resetDbPromise(staleDb?: IDBDatabase): void {
  dbPromise = null;
  if (staleDb) {
    try {
      staleDb.close();
    } catch {
      // ignore close errors on stale handle
    }
  }
}

export function resetVaultDbConnectionForTest(): void {
  dbPromise = null;
}

function openDb(): Promise<IDBDatabase> {
  if (!isIdbAvailable()) {
    return Promise.reject(new Error('当前浏览器不支持 IndexedDB 本地存储'));
  }
  if (dbPromise) return dbPromise;

  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        const s = db.createObjectStore(STORE_META, { keyPath: 'id' });
        s.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PAYLOAD)) {
        db.createObjectStore(STORE_PAYLOAD, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        const d = db.createObjectStore(STORE_DRAFTS, { keyPath: 'id' });
        d.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_GENERATED)) {
        const g = db.createObjectStore(STORE_GENERATED, { keyPath: 'id' });
        g.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        if (dbPromise === promise) dbPromise = null;
      };
      db.onabort = () => {
        if (dbPromise === promise) dbPromise = null;
      };
      db.onversionchange = () => {
        if (dbPromise === promise) dbPromise = null;
        try {
          db.close();
        } catch {
          // ignore
        }
      };
      resolve(db);
    };
    req.onerror = () => {
      if (dbPromise === promise) dbPromise = null;
      reject(req.error || new Error('打开本地藏馆数据库失败'));
    };
  });
  dbPromise = promise;
  return promise;
}

async function withDb<T>(operation: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDb();
  try {
    return await operation(db);
  } catch (err) {
    if (!isClosingDbError(err)) throw err;
    resetDbPromise(db);
    const freshDb = await openDb();
    return operation(freshDb);
  }
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 操作失败'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB 事务失败'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB 事务中止'));
  });
}

function revokeAssetUrls(id: string) {
  const entry = assetUrlPool.get(id);
  if (entry) {
    for (const u of entry.allUrls) URL.revokeObjectURL(u);
    assetUrlPool.delete(id);
  }
}

function revokeCoverUrl(id: string) {
  const url = coverUrlPool.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    coverUrlPool.delete(id);
  }
}

/**
 * 为藏馆卡片按需读取单个高清正面封面 ObjectURL（兼容已入库的老角色，不加载整套 120 帧）
 */
export async function loadVaultCoverUrl(id: string): Promise<string | null> {
  const cached = coverUrlPool.get(id);
  if (cached) return cached;
  if (!isIdbAvailable()) return null;
  try {
    const payload = await withDb(async (db) => {
      const tx = db.transaction(STORE_PAYLOAD, 'readonly');
      return reqPromise<StoredAssetPayload | undefined>(
        tx.objectStore(STORE_PAYLOAD).get(id)
      );
    });
    const blob = payload?.frontBlob || payload?.frames?.[0];
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    coverUrlPool.set(id, url);
    return url;
  } catch {
    return null;
  }
}

async function createThumbnailDataUrl(
  blob: Blob,
  maxW = 240,
  maxH = 340,
  quality = 0.82
): Promise<string> {
  const url = URL.createObjectURL(blob);
  let canvas: HTMLCanvasElement | null = null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('thumbnail load failed'));
      el.src = url;
    });
    const scale = Math.min(1, maxW / (img.naturalWidth || 1), maxH / (img.naturalHeight || 1));
    const w = Math.max(32, Math.round(img.naturalWidth * scale));
    const h = Math.max(32, Math.round(img.naturalHeight * scale));
    canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const webp = canvas.toDataURL('image/webp', quality);
    return webp.startsWith('data:image/webp')
      ? webp
      : canvas.toDataURL('image/jpeg', Math.min(0.92, quality + 0.02));
  } catch {
    return '';
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    URL.revokeObjectURL(url);
  }
}

export function getActiveAssetId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ASSET_KEY);
  } catch {
    return null;
  }
}

export function setActiveAssetId(id: string | null): void {
  try {
    if (id) localStorage.setItem(ACTIVE_ASSET_KEY, id);
    else localStorage.removeItem(ACTIVE_ASSET_KEY);
  } catch {
    // ignore
  }
}

export interface SaveVaultAssetInput {
  id?: string;
  name: string;
  subtitle?: string;
  style: StylePresetId;
  sourceType: AssetSourceType;
  favorite?: boolean;
  note?: string;
  prompt?: string;
  frames: Blob[];
  frontBlob?: Blob;
  videoBlob?: Blob;
  width: number;
  height: number;
  loopStart: number;
  loopEnd: number;
  totalFrames?: number;
  tailStatic?: boolean;
  closureGap?: number;
  closureQuality?: ClosureQuality;
  preMatted?: boolean;
  cutoutEnabled?: boolean;
  cutoutTolerance?: number;
}

export async function saveAssetToVault(input: SaveVaultAssetInput): Promise<CharacterAsset> {
  const perfSpan = startPerfMeasure('mawari:vault-save');
  const id = input.id || `asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  const frontBlob = input.frontBlob || input.frames[0];
  const thumbnailUrl = frontBlob ? await createThumbnailDataUrl(frontBlob) : '';

  const sizeBytes =
    input.frames.reduce((s, b) => s + b.size, 0) +
    (input.videoBlob?.size || 0) +
    (input.frontBlob?.size || 0);

  const meta: CharacterAssetMeta = {
    id,
    name: input.name.trim() || '未命名角色',
    subtitle: input.subtitle || `${input.frames.length} 帧 · 360° 伪 3D`,
    style: input.style,
    sourceType: input.sourceType,
    favorite: Boolean(input.favorite),
    note: input.note,
    prompt: input.prompt,
    frontImageUrl: thumbnailUrl,
    thumbnailUrl,
    frameCount: input.frames.length,
    width: input.width,
    height: input.height,
    loopStart: input.loopStart,
    loopEnd: input.loopEnd,
    totalFrames: input.totalFrames,
    tailStatic: input.tailStatic,
    closureGap: input.closureGap,
    closureQuality: input.closureQuality,
    preMatted: input.preMatted,
    cutoutEnabled: input.cutoutEnabled,
    cutoutTolerance: input.cutoutTolerance,
    hasVideo: Boolean(input.videoBlob),
    sizeBytes,
    createdAt: now,
    updatedAt: now,
  };

  const payload: StoredAssetPayload = {
    id,
    frames: input.frames,
    frontBlob: input.frontBlob,
    videoBlob: input.videoBlob,
  };

  await withDb(async (db) => {
    const tx = db.transaction([STORE_META, STORE_PAYLOAD], 'readwrite');
    tx.objectStore(STORE_META).put(meta);
    tx.objectStore(STORE_PAYLOAD).put(payload);
    await txDone(tx);
  });

  perfSpan.finish({
    frames: input.frames.length,
    format: input.frames[0]?.type || 'unknown',
    bytes: sizeBytes,
  });

  // Hydrate freshly saved asset with managed Object URLs
  revokeAssetUrls(id);
  revokeCoverUrl(id);
  const createdUrls: string[] = [];
  const frameUrls = input.frames.map((b) => {
    const u = URL.createObjectURL(b);
    createdUrls.push(u);
    return u;
  });
  let frontUrl = thumbnailUrl;
  if (input.frontBlob) {
    frontUrl = URL.createObjectURL(input.frontBlob);
    createdUrls.push(frontUrl);
  } else if (frameUrls[0]) {
    frontUrl = frameUrls[0];
  }
  let videoUrl: string | undefined;
  if (input.videoBlob) {
    videoUrl = URL.createObjectURL(input.videoBlob);
    createdUrls.push(videoUrl);
  }
  assetUrlPool.set(id, {
    frames: frameUrls,
    frontUrl,
    videoUrl,
    allUrls: createdUrls,
  });

  return {
    ...meta,
    frontImageUrl: frontUrl,
    frames: frameUrls,
    videoUrl,
  };
}

export async function listAssetsMeta(): Promise<CharacterAssetMeta[]> {
  if (!isIdbAvailable()) return [];
  try {
    const all = await withDb(async (db) => {
      const tx = db.transaction(STORE_META, 'readonly');
      return reqPromise<CharacterAssetMeta[]>(tx.objectStore(STORE_META).getAll());
    });
    return all.sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  } catch {
    return [];
  }
}

export async function loadAssetFromVault(id: string): Promise<CharacterAsset | null> {
  if (!isIdbAvailable()) return null;
  try {
    const cached = assetUrlPool.get(id);
    if (cached && cached.frames.length > 0) {
      const meta = await withDb(async (db) => {
        const tx = db.transaction(STORE_META, 'readonly');
        return reqPromise<CharacterAssetMeta | undefined>(
          tx.objectStore(STORE_META).get(id)
        );
      });
      if (!meta) return null;
      return {
        ...meta,
        frontImageUrl: cached.frontUrl,
        frames: cached.frames,
        videoUrl: cached.videoUrl,
      };
    }

    const [meta, payload] = await withDb(async (db) => {
      const tx = db.transaction([STORE_META, STORE_PAYLOAD], 'readonly');
      return Promise.all([
        reqPromise<CharacterAssetMeta | undefined>(tx.objectStore(STORE_META).get(id)),
        reqPromise<StoredAssetPayload | undefined>(tx.objectStore(STORE_PAYLOAD).get(id)),
      ]);
    });
    if (!meta || !payload || !payload.frames?.length) return null;

    revokeAssetUrls(id);
    const createdUrls: string[] = [];
    const frameUrls = payload.frames.map((b) => {
      const u = URL.createObjectURL(b);
      createdUrls.push(u);
      return u;
    });
    let frontUrl = meta.thumbnailUrl || frameUrls[0];
    if (payload.frontBlob) {
      frontUrl = URL.createObjectURL(payload.frontBlob);
      createdUrls.push(frontUrl);
    }
    let videoUrl: string | undefined;
    if (payload.videoBlob) {
      videoUrl = URL.createObjectURL(payload.videoBlob);
      createdUrls.push(videoUrl);
    }
    assetUrlPool.set(id, {
      frames: frameUrls,
      frontUrl,
      videoUrl,
      allUrls: createdUrls,
    });

    return {
      ...meta,
      frontImageUrl: frontUrl,
      frames: frameUrls,
      videoUrl,
    };
  } catch {
    return null;
  }
}

export async function loadRawAssetPayload(id: string): Promise<{
  meta: CharacterAssetMeta;
  frames: Blob[];
  frontBlob?: Blob;
  videoBlob?: Blob;
} | null> {
  if (!isIdbAvailable()) return null;
  const [meta, payload] = await withDb(async (db) => {
    const tx = db.transaction([STORE_META, STORE_PAYLOAD], 'readonly');
    return Promise.all([
      reqPromise<CharacterAssetMeta | undefined>(tx.objectStore(STORE_META).get(id)),
      reqPromise<StoredAssetPayload | undefined>(tx.objectStore(STORE_PAYLOAD).get(id)),
    ]);
  });
  if (!meta || !payload) return null;
  return {
    meta,
    frames: payload.frames,
    frontBlob: payload.frontBlob,
    videoBlob: payload.videoBlob,
  };
}

export async function updateAssetMeta(
  id: string,
  patch: Partial<Pick<CharacterAssetMeta, 'name' | 'favorite' | 'style' | 'note' | 'invertSpin'>>
): Promise<CharacterAssetMeta | null> {
  return withDb(async (db) => {
    const tx = db.transaction(STORE_META, 'readwrite');
    const store = tx.objectStore(STORE_META);
    const existing = await reqPromise<CharacterAssetMeta | undefined>(store.get(id));
    if (!existing) return null;
    const next: CharacterAssetMeta = {
      ...existing,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
      updatedAt: Date.now(),
    };
    store.put(next);
    await txDone(tx);
    return next;
  });
}

export async function deleteAssetFromVault(id: string): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction([STORE_META, STORE_PAYLOAD], 'readwrite');
    tx.objectStore(STORE_META).delete(id);
    tx.objectStore(STORE_PAYLOAD).delete(id);
    await txDone(tx);
  });
  revokeAssetUrls(id);
  revokeCoverUrl(id);
}

export async function clearVault(): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction([STORE_META, STORE_PAYLOAD], 'readwrite');
    tx.objectStore(STORE_META).clear();
    tx.objectStore(STORE_PAYLOAD).clear();
    await txDone(tx);
  });
  for (const id of assetUrlPool.keys()) revokeAssetUrls(id);
  for (const id of coverUrlPool.keys()) revokeCoverUrl(id);
}

export async function saveUploadDraft(input: {
  blob: Blob;
  name: string;
  width: number;
  height: number;
}): Promise<UploadDraftRecord | null> {
  if (!isIdbAvailable()) return null;
  try {
    const thumbnailUrl = await createThumbnailDataUrl(input.blob, 160, 220);
    const id = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record: StoredUploadDraft = {
      id,
      name: input.name.trim() || '上传图片',
      blob: input.blob,
      thumbnailUrl,
      width: input.width,
      height: input.height,
      sizeBytes: input.blob.size,
      createdAt: Date.now(),
    };

    const staleIds = await withDb(async (db) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      const store = tx.objectStore(STORE_DRAFTS);
      const existing = await reqPromise<StoredUploadDraft[]>(store.getAll());
      store.put(record);

      const sorted = [...existing, record].sort((a, b) => b.createdAt - a.createdAt);
      const removed: string[] = [];
      for (const stale of sorted.slice(MAX_UPLOAD_DRAFTS)) {
        store.delete(stale.id);
        removed.push(stale.id);
      }
      await txDone(tx);
      return removed;
    });

    for (const staleId of staleIds) {
      const old = draftUrlPool.get(staleId);
      if (old) {
        URL.revokeObjectURL(old);
        draftUrlPool.delete(staleId);
      }
    }

    const imageUrl = URL.createObjectURL(record.blob);
    draftUrlPool.set(id, imageUrl);
    return {
      id,
      name: record.name,
      imageUrl,
      thumbnailUrl: record.thumbnailUrl || imageUrl,
      width: record.width,
      height: record.height,
      sizeBytes: record.sizeBytes,
      createdAt: record.createdAt,
    };
  } catch {
    return null;
  }
}

export async function listUploadDrafts(): Promise<UploadDraftRecord[]> {
  if (!isIdbAvailable()) return [];
  try {
    const all = await withDb(async (db) => {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      return reqPromise<StoredUploadDraft[]>(tx.objectStore(STORE_DRAFTS).getAll());
    });
    return all
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((d) => {
        let imageUrl = draftUrlPool.get(d.id);
        if (!imageUrl) {
          imageUrl = URL.createObjectURL(d.blob);
          draftUrlPool.set(d.id, imageUrl);
        }
        return {
          id: d.id,
          name: d.name,
          imageUrl,
          thumbnailUrl: d.thumbnailUrl || imageUrl,
          width: d.width,
          height: d.height,
          sizeBytes: d.sizeBytes,
          createdAt: d.createdAt,
        };
      });
  } catch {
    return [];
  }
}

export async function deleteUploadDraft(id: string): Promise<void> {
  if (!isIdbAvailable()) return;
  await withDb(async (db) => {
    const tx = db.transaction(STORE_DRAFTS, 'readwrite');
    tx.objectStore(STORE_DRAFTS).delete(id);
    await txDone(tx);
  });
  const old = draftUrlPool.get(id);
  if (old) {
    URL.revokeObjectURL(old);
    draftUrlPool.delete(id);
  }
}

async function readBlobDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({ width: img.naturalWidth || 720, height: img.naturalHeight || 1280 });
      img.onerror = () => resolve({ width: 720, height: 1280 });
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function saveGeneratedPortrait(input: {
  blob: Blob;
  name: string;
  description: string;
  style: StylePresetId;
  source?: 'text' | 'ai-cutout';
}): Promise<GeneratedPortraitRecord | null> {
  if (!isIdbAvailable()) return null;
  try {
    const source: 'text' | 'ai-cutout' = input.source || 'text';
    const [{ width, height }, thumbnailUrl] = await Promise.all([
      readBlobDimensions(input.blob),
      createThumbnailDataUrl(input.blob, 180, 260),
    ]);
    const id = `gen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record: StoredGeneratedPortrait = {
      id,
      name: input.name.trim() || (source === 'ai-cutout' ? 'AI 抠图成图' : '生成角色'),
      description: input.description,
      style: input.style,
      source,
      blob: input.blob,
      thumbnailUrl,
      width,
      height,
      sizeBytes: input.blob.size,
      createdAt: Date.now(),
    };

    const staleIds = await withDb(async (db) => {
      const tx = db.transaction(STORE_GENERATED, 'readwrite');
      const store = tx.objectStore(STORE_GENERATED);
      const existing = await reqPromise<StoredGeneratedPortrait[]>(store.getAll());
      store.put(record);

      // Keep up to MAX_GENERATED_PORTRAITS per source group independently
      const sameGroup = [...existing, record]
        .filter((r) => (r.source || 'text') === source)
        .sort((a, b) => b.createdAt - a.createdAt);
      const removed: string[] = [];
      for (const stale of sameGroup.slice(MAX_GENERATED_PORTRAITS)) {
        store.delete(stale.id);
        removed.push(stale.id);
      }
      await txDone(tx);
      return removed;
    });

    for (const staleId of staleIds) {
      const old = generatedUrlPool.get(staleId);
      if (old) {
        URL.revokeObjectURL(old);
        generatedUrlPool.delete(staleId);
      }
    }

    const imageUrl = URL.createObjectURL(record.blob);
    generatedUrlPool.set(id, imageUrl);
    return {
      id,
      name: record.name,
      description: record.description,
      style: record.style,
      source: record.source,
      imageUrl,
      thumbnailUrl: record.thumbnailUrl || imageUrl,
      width: record.width,
      height: record.height,
      sizeBytes: record.sizeBytes,
      createdAt: record.createdAt,
    };
  } catch {
    return null;
  }
}

export async function listGeneratedPortraits(): Promise<GeneratedPortraitRecord[]> {
  if (!isIdbAvailable()) return [];
  try {
    const all = await withDb(async (db) => {
      const tx = db.transaction(STORE_GENERATED, 'readonly');
      return reqPromise<StoredGeneratedPortrait[]>(
        tx.objectStore(STORE_GENERATED).getAll()
      );
    });
    return all
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((g) => {
        let imageUrl = generatedUrlPool.get(g.id);
        if (!imageUrl) {
          imageUrl = URL.createObjectURL(g.blob);
          generatedUrlPool.set(g.id, imageUrl);
        }
        return {
          id: g.id,
          name: g.name,
          description: g.description,
          style: g.style,
          source: g.source || 'text',
          imageUrl,
          thumbnailUrl: g.thumbnailUrl || imageUrl,
          width: g.width,
          height: g.height,
          sizeBytes: g.sizeBytes,
          createdAt: g.createdAt,
        };
      });
  } catch {
    return [];
  }
}

export async function deleteGeneratedPortrait(id: string): Promise<void> {
  if (!isIdbAvailable()) return;
  await withDb(async (db) => {
    const tx = db.transaction(STORE_GENERATED, 'readwrite');
    tx.objectStore(STORE_GENERATED).delete(id);
    await txDone(tx);
  });
  const old = generatedUrlPool.get(id);
  if (old) {
    URL.revokeObjectURL(old);
    generatedUrlPool.delete(id);
  }
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    const kb = (bytes / 1024).toFixed(1);
    if (Number(kb) < 1024) return `${kb} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
