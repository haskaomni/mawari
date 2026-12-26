import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  analyzeVideoMotion,
  canvasToFrameBlob,
  detectFrameEncodeFormat,
  extractResampledFrames,
  loadVideoFromBlob,
  mapFrameEncodeQuality,
  videoDecodeHooks,
} from '../frameExtractor';
import { orderTurntableFrames } from '../motionAnalyzer';
import { isPerfLoggingEnabled, startPerfMeasure } from '../perfMetrics';

interface MockCanvasRecord {
  width: number;
  height: number;
  getContextCalls: Array<[string, any]>;
  drawImageSpy: ReturnType<typeof vi.fn>;
  getImageDataSpy: ReturnType<typeof vi.fn>;
  alphaHistory: number[];
  toDataURLSpy: ReturnType<typeof vi.fn>;
  toBlobSpy: ReturnType<typeof vi.fn>;
}

interface MockDomEnv {
  canvases: MockCanvasRecord[];
  videos: any[];
  appendedContainers: any[];
  removedContainers: any[];
  maxInFlightToBlob: () => number;
  getCurrentInFlight: () => number;
}

function setupMockBrowserDom(opts?: {
  webpDataUrlSupported?: boolean;
  webpToBlobReturnsPng?: boolean;
  jpegToBlobReturnsPng?: boolean;
  jpegToBlobReturnsNull?: boolean;
  toBlobDelayMs?: number;
  videoDuration?: number;
  videoWidth?: number;
  videoHeight?: number;
  hasRvfc?: boolean;
  playReject?: boolean;
  autoEmitRvfcFps?: number;
  loadEvent?: 'loadeddata' | 'loadedmetadata-only' | 'never';
}): MockDomEnv {
  const canvases: MockCanvasRecord[] = [];
  const videos: any[] = [];
  const appendedContainers: any[] = [];
  const removedContainers: any[] = [];
  let inFlightToBlob = 0;
  let maxInFlightToBlob = 0;
  let blobSeq = 0;

  const createMockCanvas = () => {
    const getContextCalls: Array<[string, any]> = [];
    const alphaHistory: number[] = [];
    let currentGlobalAlpha = 1;

    const drawImageSpy = vi.fn((source: any) => {
      alphaHistory.push(currentGlobalAlpha);
      // Tag canvas with last drawn video frame timestamp so tests can trace backfilling
      if (source && typeof source.__frameTag === 'number') {
        canvasObj.__lastTag = source.__frameTag;
      }
    });

    const getImageDataSpy = vi.fn((_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4);
      const tag = canvasObj.__lastTag ?? 0;
      const val = Math.min(255, Math.max(0, Math.round(tag * 10) % 255));
      for (let i = 0; i < data.length; i += 4) {
        data[i] = val;
        data[i + 1] = val;
        data[i + 2] = val;
        data[i + 3] = 255;
      }
      return { data, width: w, height: h };
    });

    const ctx = {
      get globalAlpha() {
        return currentGlobalAlpha;
      },
      set globalAlpha(v: number) {
        currentGlobalAlpha = v;
      },
      drawImage: drawImageSpy,
      getImageData: getImageDataSpy,
      putImageData: vi.fn(),
      fillStyle: '',
      fillRect: vi.fn(),
    };

    const toDataURLSpy = vi.fn((mime?: string) => {
      if (mime === 'image/webp') {
        return opts?.webpDataUrlSupported
          ? 'data:image/webp;base64,UklGRh4AAABXRUJQ'
          : 'data:image/png;base64,iVBORw0KGgo=';
      }
      return 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    });

    const toBlobSpy = vi.fn((cb: (b: Blob | null) => void, mime?: string, quality?: number) => {
      inFlightToBlob++;
      if (inFlightToBlob > maxInFlightToBlob) {
        maxInFlightToBlob = inFlightToBlob;
      }
      const tag = canvasObj.__lastTag ?? 0;
      const id = ++blobSeq;
      const complete = () => {
        inFlightToBlob--;
        if (mime === 'image/webp' && opts?.webpToBlobReturnsPng) {
          cb(new Blob([`png-fallback:${tag}:${id}`], { type: 'image/png' }));
          return;
        }
        if (mime === 'image/jpeg' && opts?.jpegToBlobReturnsNull) {
          cb(null);
          return;
        }
        if (mime === 'image/jpeg' && opts?.jpegToBlobReturnsPng) {
          cb(new Blob([`bad-png:${tag}:${id}`], { type: 'image/png' }));
          return;
        }
        const resolvedMime = mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
        cb(new Blob([`frame:${tag}:q=${quality}:id=${id}`], { type: resolvedMime }));
      };
      if (opts?.toBlobDelayMs && opts.toBlobDelayMs > 0) {
        setTimeout(complete, opts.toBlobDelayMs);
      } else {
        queueMicrotask(complete);
      }
    });

    const record: MockCanvasRecord = {
      width: 0,
      height: 0,
      getContextCalls,
      drawImageSpy,
      getImageDataSpy,
      alphaHistory,
      toDataURLSpy,
      toBlobSpy,
    };

    const canvasObj: any = {
      __lastTag: 0,
      get width() {
        return record.width;
      },
      set width(v: number) {
        record.width = v;
      },
      get height() {
        return record.height;
      },
      set height(v: number) {
        record.height = v;
      },
      getContext(type: string, ctxOpts?: any) {
        getContextCalls.push([type, ctxOpts]);
        return ctx;
      },
      toDataURL: toDataURLSpy,
      toBlob: toBlobSpy,
    };

    canvases.push(record);
    return canvasObj;
  };

  const createMockVideo = () => {
    const listeners = new Map<string, Set<(...args: any[]) => void>>();
    const attrs = new Map<string, string>();
    let currentTimeVal = 0;
    let srcVal = '';
    let rvfcHandle = 1;
    let rvfcCallbacks = new Map<number, (now: number, meta: { mediaTime: number }) => void>();
    let paused = true;

    const emit = (type: string) => {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn({ type });
      }
    };

    const duration = opts?.videoDuration ?? 0.5;
    const autoFps = opts?.autoEmitRvfcFps ?? 24;

    const videoObj: any = {
      __frameTag: 0,
      muted: false,
      defaultMuted: false,
      playsInline: false,
      preload: '',
      playbackRate: 1,
      readyState: 0,
      duration,
      videoWidth: opts?.videoWidth ?? 720,
      videoHeight: opts?.videoHeight ?? 1280,
      attrs,
      get paused() {
        return paused;
      },
      get currentTime() {
        return currentTimeVal;
      },
      set currentTime(val: number) {
        currentTimeVal = val;
        videoObj.__frameTag = Math.round(val * autoFps - 0.5);
        queueMicrotask(() => emit('seeked'));
      },
      get src() {
        return srcVal;
      },
      set src(val: string) {
        srcVal = val;
        const loadEvent = opts?.loadEvent ?? 'loadeddata';
        if (loadEvent === 'loadeddata') {
          queueMicrotask(() => {
            videoObj.readyState = 2;
            emit('loadeddata');
          });
        } else if (loadEvent === 'loadedmetadata-only') {
          queueMicrotask(() => {
            videoObj.readyState = 1;
            emit('loadedmetadata');
          });
        }
      },
      setAttribute: vi.fn((k: string, v: string) => attrs.set(k, v)),
      removeAttribute: vi.fn((k: string) => {
        attrs.delete(k);
        if (k === 'src') srcVal = '';
      }),
      load: vi.fn(),
      pause: vi.fn(() => {
        paused = true;
      }),
      play: vi.fn(() => {
        if (opts?.playReject) {
          return Promise.reject(new DOMException('Low power mode', 'NotAllowedError'));
        }
        paused = false;
        // Drive mock rVFC frames sequentially across the whole video duration
        const totalFrames = Math.max(1, Math.round(duration * autoFps));
        let f = 0;
        const pumpTick = () => {
          if (paused || f >= totalFrames) {
            if (!paused && f >= totalFrames) {
              emit('ended');
            }
            return;
          }
          const mediaTime = f / autoFps;
          currentTimeVal = mediaTime;
          videoObj.__frameTag = f;
          f++;
          const cbs = Array.from(rvfcCallbacks.values());
          rvfcCallbacks.clear();
          for (const cb of cbs) {
            cb(performance.now(), { mediaTime });
          }
          if (!paused && rvfcCallbacks.size > 0) {
            setTimeout(pumpTick, 1);
          }
        };
        setTimeout(pumpTick, 1);
        return Promise.resolve();
      }),
      addEventListener(type: string, fn: (...args: any[]) => void, opt?: boolean | AddEventListenerOptions) {
        let set = listeners.get(type);
        if (!set) {
          set = new Set();
          listeners.set(type, set);
        }
        if (typeof opt === 'object' && opt?.once) {
          const w = (...args: any[]) => {
            set?.delete(w);
            fn(...args);
          };
          (w as any).__orig = fn;
          set.add(w);
        } else {
          set.add(fn);
        }
      },
      removeEventListener(type: string, fn: (...args: any[]) => void) {
        const set = listeners.get(type);
        if (!set) return;
        for (const item of Array.from(set)) {
          if (item === fn || (item as any).__orig === fn) {
            set.delete(item);
          }
        }
      },
      emit,
    };

    if (opts?.hasRvfc !== false) {
      videoObj.requestVideoFrameCallback = vi.fn(
        (cb: (now: number, meta: { mediaTime: number }) => void) => {
          const h = rvfcHandle++;
          rvfcCallbacks.set(h, cb);
          return h;
        }
      );
      videoObj.cancelVideoFrameCallback = vi.fn((h: number) => {
        rvfcCallbacks.delete(h);
      });
    }

    videos.push(videoObj);
    return videoObj;
  };

  const body: any = {
    appendChild: vi.fn((node: any) => {
      node.parentNode = body;
      appendedContainers.push(node);
      return node;
    }),
    removeChild: vi.fn((node: any) => {
      node.parentNode = null;
      removedContainers.push(node);
      return node;
    }),
  };

  const mockDocument: any = {
    body,
    createElement: vi.fn((tag: string) => {
      if (tag === 'canvas') return createMockCanvas();
      if (tag === 'video') return createMockVideo();
      return {
        tagName: tag.toUpperCase(),
        style: {},
        children: [] as any[],
        parentNode: null,
        setAttribute: vi.fn(),
        appendChild(child: any) {
          this.children.push(child);
          return child;
        },
      };
    }),
  };

  vi.stubGlobal('document', mockDocument);
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:mock-video-url');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

  return {
    canvases,
    videos,
    appendedContainers,
    removedContainers,
    maxInFlightToBlob: () => maxInFlightToBlob,
    getCurrentInFlight: () => inFlightToBlob,
  };
}

describe('frameExtractor encoding format detection & never-PNG guarantee', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('detectFrameEncodeFormat falls back to image/jpeg when canvas returns PNG for webp', () => {
    setupMockBrowserDom({ webpDataUrlSupported: false });
    expect(detectFrameEncodeFormat()).toBe('image/jpeg');
  });

  it('detectFrameEncodeFormat returns image/webp when canvas supports webp', () => {
    setupMockBrowserDom({ webpDataUrlSupported: true });
    expect(detectFrameEncodeFormat()).toBe('image/webp');
  });

  it('maps JPEG quality as quality + 0.02 capped at 0.92', () => {
    expect(mapFrameEncodeQuality('image/jpeg', 0.8)).toBeCloseTo(0.82, 5);
    expect(mapFrameEncodeQuality('image/jpeg', 0.91)).toBeCloseTo(0.92, 5);
    expect(mapFrameEncodeQuality('image/webp', 0.8)).toBeCloseTo(0.8, 5);
  });

  it('canvasToFrameBlob degrades to JPEG if webp toBlob silently returns PNG, and throws if JPEG also fails', async () => {
    setupMockBrowserDom({ webpDataUrlSupported: true, webpToBlobReturnsPng: true });
    const canvas = document.createElement('canvas');
    const blob = await canvasToFrameBlob(canvas, 'image/webp', 0.8);
    expect(blob.type).toBe('image/jpeg');
    expect(blob.type).not.toContain('png');

    setupMockBrowserDom({ webpDataUrlSupported: false, jpegToBlobReturnsPng: true });
    const badCanvas = document.createElement('canvas');
    await expect(canvasToFrameBlob(badCanvas, 'image/jpeg', 0.8)).rejects.toThrow(/JPEG/);

    setupMockBrowserDom({ webpDataUrlSupported: false, jpegToBlobReturnsNull: true });
    const nullCanvas = document.createElement('canvas');
    await expect(canvasToFrameBlob(nullCanvas, 'image/jpeg', 0.8)).rejects.toThrow(/JPEG/);
  });
});

describe('loadVideoFromBlob', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('mounts hidden video with iOS attributes and waits for loadeddata (not loadedmetadata)', async () => {
    const env = setupMockBrowserDom({ loadEvent: 'loadedmetadata-only', videoDuration: 2 });
    const ac = new AbortController();

    const loadPromise = loadVideoFromBlob(new Blob(['mp4']), ac.signal);
    await new Promise((r) => setTimeout(r, 15));

    // Must still be waiting because only loadedmetadata (readyState=1) fired!
    const video = env.videos[0];
    expect(video.readyState).toBe(1);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.attrs.get('playsinline')).toBe('');
    expect(video.attrs.get('webkit-playsinline')).toBe('');
    expect(env.appendedContainers).toHaveLength(1);
    expect(env.appendedContainers[0].style.position).toBe('fixed');
    expect(env.appendedContainers[0].style.opacity).toBe('0');
    expect(env.appendedContainers[0].style.pointerEvents).toBe('none');
    expect(env.appendedContainers[0].style.width).toBe('1px');
    expect(env.appendedContainers[0].style.height).toBe('1px');

    // Now abort during load -> must release video, remove container, revoke URL, and throw AbortError
    ac.abort();
    await expect(loadPromise).rejects.toMatchObject({ name: 'AbortError' });
    expect(video.pause).toHaveBeenCalled();
    expect(video.removeAttribute).toHaveBeenCalledWith('src');
    expect(video.load).toHaveBeenCalled();
    expect(env.removedContainers).toHaveLength(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-video-url');
  });
});

describe('extractResampledFrames', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses single-pass pump, degrades to JPEG on iOS, handles reverseSpin + duplicates, bounds concurrency <= 2, and releases canvases/video', async () => {
    const env = setupMockBrowserDom({
      webpDataUrlSupported: false, // simulates iOS Safari
      toBlobDelayMs: 5,
      videoDuration: 0.5, // 12 frames at 24fps
      hasRvfc: true,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    // reverseSpin order + duplicate frame 3
    const raw = [0, 3, 3, 6, 9];
    const reversed = orderTurntableFrames(raw, true); // [0, 9, 6, 3, 3]

    const res = await extractResampledFrames(
      new Blob(['mp4']),
      24,
      reversed,
      { width: 540, quality: 0.8, blend: false }
    );

    // Must NOT fall back to seekTo
    expect(seekSpy).not.toHaveBeenCalled();

    // Never outputs PNG; uses JPEG on iOS Safari
    expect(res.mimeType).toBe('image/jpeg');
    expect(res.frames).toHaveLength(5);
    for (const b of res.frames) {
      expect(b.type).toBe('image/jpeg');
      expect(b.type).not.toContain('png');
    }

    // Duplicate target (frame 3 at indices 3 & 4) reuses the exact same Blob instance
    expect(res.frames[3]).toBe(res.frames[4]);

    // Backfilled into original reverseSpin order [0, 9, 6, 3, 3]
    const texts = await Promise.all(res.frames.map((b) => b.text()));
    expect(texts[0]).toContain('frame:0:');
    expect(texts[1]).toContain('frame:9:');
    expect(texts[2]).toContain('frame:6:');
    expect(texts[3]).toContain('frame:3:');
    expect(texts[4]).toContain('frame:3:');
    // JPEG quality mapped 0.8 -> 0.82
    expect(texts[0]).toContain('q=0.82');

    // Concurrency strictly <= 2
    expect(env.maxInFlightToBlob()).toBeLessThanOrEqual(2);

    // Non-blend canvases NEVER pass willReadFrequently: true and are zeroed at end
    const workCanvases = env.canvases.filter((c) => c.getContextCalls.length > 0);
    expect(workCanvases).toHaveLength(2);
    for (const c of workCanvases) {
      expect(c.getContextCalls[0][1]).toBeUndefined();
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
    }

    // Video fully released and hidden container removed
    const video = env.videos[0];
    expect(video.pause).toHaveBeenCalled();
    expect(video.removeAttribute).toHaveBeenCalledWith('src');
    expect(video.load).toHaveBeenCalled();
    expect(env.removedContainers).toHaveLength(1);
  });

  it('falls back to seekTo path when requestVideoFrameCallback is unavailable', async () => {
    setupMockBrowserDom({
      webpDataUrlSupported: false,
      videoDuration: 0.5,
      hasRvfc: false,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    const res = await extractResampledFrames(new Blob(['mp4']), 24, [0, 4, 8], {
      width: 540,
      quality: 0.8,
    });

    expect(seekSpy).toHaveBeenCalledTimes(3);
    expect(res.frames).toHaveLength(3);
    expect(res.mimeType).toBe('image/jpeg');

    // 帧号 → seek 时间：必须 pts0 + (k + 1.5) / fps（实测 Chrome：+0.5 会落在第 k-1 帧）
    const seekTimes = seekSpy.mock.calls.map((c) => Math.round((c[1] as number) * 1e4) / 1e4);
    expect(seekTimes).toEqual([0.0625, 0.2292, 0.3958]);
  });

  it('falls back to seekTo path when video.play() rejects (Low Power Mode / no gesture)', async () => {
    setupMockBrowserDom({
      webpDataUrlSupported: true,
      videoDuration: 0.5,
      hasRvfc: true,
      playReject: true,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    const res = await extractResampledFrames(new Blob(['mp4']), 24, [0, 2, 5], {
      width: 540,
      quality: 0.8,
    });

    expect(seekSpy).toHaveBeenCalledTimes(3);
    expect(res.frames).toHaveLength(3);
    expect(res.mimeType).toBe('image/webp');
  });

  it('blend path NEVER calls getImageData and uses drawImage + globalAlpha instead', async () => {
    const env = setupMockBrowserDom({
      webpDataUrlSupported: false,
      videoDuration: 0.5,
      hasRvfc: true,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    const res = await extractResampledFrames(
      new Blob(['mp4']),
      24,
      [0, 1.3, 1.7, 3.5],
      { width: 540, quality: 0.8, blend: true }
    );

    expect(seekSpy).not.toHaveBeenCalled();
    expect(res.frames).toHaveLength(4);
    expect(res.mimeType).toBe('image/jpeg');

    // Assert NO canvas in the entire extraction called getImageData
    for (const c of env.canvases) {
      expect(c.getImageDataSpy).not.toHaveBeenCalled();
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
    }

    // Verify fractional globalAlpha was used for blending
    const allAlphas = env.canvases.flatMap((c) => c.alphaHistory);
    expect(allAlphas.some((a) => Math.abs(a - 0.3) < 1e-4)).toBe(true);
    expect(allAlphas.some((a) => Math.abs(a - 0.7) < 1e-4)).toBe(true);
    expect(allAlphas.some((a) => Math.abs(a - 0.5) < 1e-4)).toBe(true);
  });

  it('blend path in seekTo fallback also NEVER calls getImageData', async () => {
    const env = setupMockBrowserDom({
      webpDataUrlSupported: false,
      videoDuration: 0.5,
      hasRvfc: false,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    const res = await extractResampledFrames(new Blob(['mp4']), 24, [0, 1.4, 2.0], {
      width: 540,
      quality: 0.8,
      blend: true,
    });

    expect(seekSpy).toHaveBeenCalled();
    expect(res.frames).toHaveLength(3);
    for (const c of env.canvases) {
      expect(c.getImageDataSpy).not.toHaveBeenCalled();
    }
  });
});

describe('analyzeVideoMotion', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses pump path, sets willReadFrequently only on grayscale canvas, and cleans up resources', async () => {
    const env = setupMockBrowserDom({
      webpDataUrlSupported: false,
      videoDuration: 0.5, // 12 frames at 24fps
      hasRvfc: true,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    const res = await analyzeVideoMotion(new Blob(['mp4']), 24);

    expect(seekSpy).not.toHaveBeenCalled();
    expect(res.stats.frameCount).toBe(12);
    expect(res.stats.diffPrev).toHaveLength(11);
    expect(res.stats.diffTo0).toHaveLength(12);
    expect(res.previewSnapshots.length).toBeGreaterThanOrEqual(5);

    const ctxCanvases = env.canvases.filter((c) => c.getContextCalls.length > 0);
    // Grayscale thumb canvas passes willReadFrequently: true; preview snapshot canvas does NOT
    expect(ctxCanvases[0].getContextCalls[0][1]).toEqual({ willReadFrequently: true });
    expect(ctxCanvases[1].getContextCalls[0][1]).toBeUndefined();

    // All canvases zeroed & video released
    for (const c of ctxCanvases) {
      expect(c.width).toBe(0);
      expect(c.height).toBe(0);
    }
    expect(env.videos[0].pause).toHaveBeenCalled();
    expect(env.videos[0].removeAttribute).toHaveBeenCalledWith('src');
    expect(env.videos[0].load).toHaveBeenCalled();
  });

  it('falls back to seekTo when play() rejects during analyzeVideoMotion', async () => {
    setupMockBrowserDom({
      webpDataUrlSupported: false,
      videoDuration: 0.5,
      hasRvfc: true,
      playReject: true,
    });
    const seekSpy = vi.spyOn(videoDecodeHooks, 'seekTo');

    const res = await analyzeVideoMotion(new Blob(['mp4']), 24);

    expect(seekSpy).toHaveBeenCalledTimes(12);
    expect(res.stats.frameCount).toBe(12);
  });
});

describe('perfMetrics', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('records performance marks/measures and logs console.info only when perf=1', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const markSpy = vi.spyOn(performance, 'mark');
    const measureSpy = vi.spyOn(performance, 'measure');

    vi.stubGlobal('location', { search: '' });
    expect(isPerfLoggingEnabled()).toBe(false);
    const s1 = startPerfMeasure('mawari:frame-extract');
    s1.finish({ frames: 120, format: 'image/jpeg', bytes: 4_500_000 });
    expect(markSpy).toHaveBeenCalled();
    expect(measureSpy).toHaveBeenCalledWith(
      'mawari:frame-extract',
      expect.stringContaining('mawari:frame-extract:start:'),
      expect.stringContaining('mawari:frame-extract:end:')
    );
    expect(infoSpy).not.toHaveBeenCalled();

    vi.stubGlobal('location', { search: '?foo=bar&perf=1' });
    expect(isPerfLoggingEnabled()).toBe(true);
    const s2 = startPerfMeasure('mawari:vault-save');
    s2.finish({ frames: 120, format: 'image/jpeg', bytes: 5_000_000 });
    expect(infoSpy).toHaveBeenCalledWith(
      '[mawari:perf] mawari:vault-save',
      expect.objectContaining({
        frames: 120,
        format: 'image/jpeg',
        bytes: 5_000_000,
      })
    );
  });
});
