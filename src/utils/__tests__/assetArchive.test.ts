import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockListAssetsMeta = vi.fn();
const mockLoadRawAssetPayload = vi.fn();
const mockTriggerBlobDownload = vi.fn();

vi.mock('../../services/vaultStorage', () => ({
  listAssetsMeta: (...args: any[]) => mockListAssetsMeta(...args),
  loadRawAssetPayload: (...args: any[]) => mockLoadRawAssetPayload(...args),
  saveAssetToVault: vi.fn(),
}));

vi.mock('../exportHtml', () => ({
  sanitizeFilename: (name: string) => name.replace(/\s+/g, '_'),
  triggerBlobDownload: (...args: any[]) => mockTriggerBlobDownload(...args),
}));

import { exportVaultBackupZip, getImageExtensionFromMime } from '../assetArchive';

describe('assetArchive MIME extension mapping & backup zip export', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('maps image/jpeg to jpg while keeping webp and png compatibility', () => {
    expect(getImageExtensionFromMime('image/jpeg')).toBe('jpg');
    expect(getImageExtensionFromMime('image/jpg')).toBe('jpg');
    expect(getImageExtensionFromMime('image/webp')).toBe('webp');
    expect(getImageExtensionFromMime('image/png')).toBe('png');
    expect(getImageExtensionFromMime('')).toBe('webp');
    expect(getImageExtensionFromMime(undefined)).toBe('webp');
  });

  it('exports .jpg extensions for JPEG frames/frontBlob and preserves .webp for legacy WebP assets', async () => {
    mockListAssetsMeta.mockResolvedValue([
      { id: 'a1', name: 'ios_char' },
      { id: 'a2', name: 'desktop_char' },
    ]);
    mockLoadRawAssetPayload.mockImplementation(async (id: string) => {
      if (id === 'a1') {
        return {
          meta: { id: 'a1', name: 'ios_char' },
          frames: [
            new Blob(['jpg0'], { type: 'image/jpeg' }),
            new Blob(['jpg1'], { type: 'image/jpeg' }),
          ],
          frontBlob: new Blob(['frontjpg'], { type: 'image/jpeg' }),
        };
      }
      return {
        meta: { id: 'a2', name: 'desktop_char' },
        frames: [new Blob(['webp0'], { type: 'image/webp' })],
        frontBlob: new Blob(['frontwebp'], { type: 'image/webp' }),
      };
    });

    const count = await exportVaultBackupZip();
    expect(count).toBe(2);
    expect(mockTriggerBlobDownload).toHaveBeenCalledTimes(1);

    const zipBlob: Blob = mockTriggerBlobDownload.mock.calls[0][0];
    const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
    const filePaths = Object.keys(zip.files);

    expect(filePaths).toContain('01_ios_char/frames/frame_000.jpg');
    expect(filePaths).toContain('01_ios_char/frames/frame_001.jpg');
    expect(filePaths).toContain('01_ios_char/front.jpg');
    expect(filePaths).toContain('02_desktop_char/frames/frame_000.webp');
    expect(filePaths).toContain('02_desktop_char/front.webp');
  });
});
