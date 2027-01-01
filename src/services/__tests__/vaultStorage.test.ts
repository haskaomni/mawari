import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listAssetsMeta,
  resetVaultDbConnectionForTest,
  saveAssetToVault,
} from '../vaultStorage';

interface FakeDbHandle {
  objectStoreNames: { contains: (name: string) => boolean };
  createObjectStore: (name: string, opts?: unknown) => { createIndex: () => void };
  transaction: (stores: string | string[], mode: IDBTransactionMode) => IDBTransaction;
  close: () => void;
  onclose: ((ev: Event) => void) | null;
  onabort: ((ev: Event) => void) | null;
  onversionchange: ((ev: Event) => void) | null;
}

function makeFakeIndexedDb(opts: { failFirstTransactionOnDbIndex?: number }) {
  const storeData = new Map<string, Map<string, unknown>>();
  let openCount = 0;
  const handles: FakeDbHandle[] = [];

  const ensureStore = (name: string) => {
    let m = storeData.get(name);
    if (!m) {
      m = new Map<string, unknown>();
      storeData.set(name, m);
    }
    return m;
  };

  const makeTx = (storeNames: string | string[]) => {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const tx: Record<string, any> = {
      oncomplete: null,
      onerror: null,
      onabort: null,
      error: null,
      objectStore: (name: string) => {
        const map = ensureStore(name);
        return {
          put: (val: any) => {
            map.set(val.id, val);
            const req: any = { result: val.id, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          get: (id: string) => {
            const req: any = { result: map.get(id), onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          getAll: () => {
            const req: any = { result: Array.from(map.values()), onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          delete: (id: string) => {
            map.delete(id);
            const req: any = { result: undefined, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
          clear: () => {
            map.clear();
            const req: any = { result: undefined, onsuccess: null, onerror: null };
            queueMicrotask(() => req.onsuccess?.());
            return req;
          },
        };
      },
    };
    for (const n of names) ensureStore(n);
    queueMicrotask(() => tx.oncomplete?.());
    return tx as unknown as IDBTransaction;
  };

  const fakeIdb = {
    open: vi.fn(() => {
      const idx = openCount++;
      let txCountOnThisDb = 0;
      const req: any = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      const db: FakeDbHandle = {
        objectStoreNames: { contains: (n: string) => storeData.has(n) },
        createObjectStore: (n: string) => {
          ensureStore(n);
          return { createIndex: () => {} };
        },
        transaction: (stores: string | string[], _mode: IDBTransactionMode) => {
          txCountOnThisDb++;
          if (opts.failFirstTransactionOnDbIndex === idx && txCountOnThisDb === 1) {
            const err = new Error(
              "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing."
            );
            err.name = 'InvalidStateError';
            throw err;
          }
          return makeTx(stores);
        },
        close: vi.fn(),
        onclose: null,
        onabort: null,
        onversionchange: null,
      };
      handles.push(db);
      req.result = db;
      queueMicrotask(() => {
        req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    }),
  };

  return { fakeIdb, handles, getOpenCount: () => openCount };
}

describe('vaultStorage IndexedDB reconnect resilience', () => {
  const originalIdb = (globalThis as any).indexedDB;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    resetVaultDbConnectionForTest();
    URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    resetVaultDbConnectionForTest();
    (globalThis as any).indexedDB = originalIdb;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('automatically reopens DB and retries when transaction throws closing InvalidStateError', async () => {
    const { fakeIdb, getOpenCount, handles } = makeFakeIndexedDb({
      failFirstTransactionOnDbIndex: 0,
    });
    (globalThis as any).indexedDB = fakeIdb;

    const saved = await saveAssetToVault({
      id: 'asset-retry-1',
      name: 'Retry Character',
      style: 'anime',
      sourceType: 'text-to-3d',
      frames: [new Blob(['frame-bytes'], { type: 'image/webp' })],
      videoBlob: new Blob(['mp4-bytes'], { type: 'video/mp4' }),
      width: 540,
      height: 960,
      loopStart: 0,
      loopEnd: 60,
    });

    expect(saved.id).toBe('asset-retry-1');
    expect(getOpenCount()).toBe(2);
    expect(handles[0].close).toHaveBeenCalledTimes(1);

    const listed = await listAssetsMeta();
    expect(listed.map((a) => a.id)).toEqual(['asset-retry-1']);
    expect(getOpenCount()).toBe(2);
  });

  it('retries listAssetsMeta when a previously healthy DB handle starts closing', async () => {
    const { fakeIdb, getOpenCount, handles } = makeFakeIndexedDb({
      failFirstTransactionOnDbIndex: 0,
    });
    (globalThis as any).indexedDB = fakeIdb;

    const listed = await listAssetsMeta();
    expect(listed).toEqual([]);
    expect(getOpenCount()).toBe(2);
    expect(handles[0].close).toHaveBeenCalledTimes(1);
  });

  it('clears cached promise when db.onclose or db.onversionchange fires', async () => {
    const { fakeIdb, getOpenCount, handles } = makeFakeIndexedDb({});
    (globalThis as any).indexedDB = fakeIdb;

    await listAssetsMeta();
    expect(getOpenCount()).toBe(1);

    handles[0].onclose?.(new Event('close'));
    await listAssetsMeta();
    expect(getOpenCount()).toBe(2);

    handles[1].onversionchange?.(new Event('versionchange'));
    expect(handles[1].close).toHaveBeenCalledTimes(1);
    await listAssetsMeta();
    expect(getOpenCount()).toBe(3);
  });
});

import { formatBytes } from '../vaultStorage';

describe('formatBytes', () => {
  it('promotes rounded kilobyte values at the unit boundary and preserves nearby formatting', () => {
    expect(formatBytes(1048575)).toBe('1.00 MB');
    expect(formatBytes(1048576)).toBe('1.00 MB');
    expect(formatBytes(1048577)).toBe('1.00 MB');
    expect(formatBytes(1048064)).toBe('1023.5 KB');
    expect(formatBytes(524288)).toBe('512.0 KB');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1)).toBe('1 B');
    expect(formatBytes(0)).toBe('0 B');
  });
});
