import { describe, expect, it, vi } from 'vitest';
import { orderTurntableFrames } from '../motionAnalyzer';
import {
  buildDecodePlan,
  probeFirstFramePts,
  pumpFrames,
  releaseVideoResource,
  seekTo,
  type PumpableVideoElement,
  type VideoFrameCallbackMetadataLike,
} from '../videoFramePump';

type RvfcCallback = (now: number, metadata: VideoFrameCallbackMetadataLike) => void;

interface FakeVideoControls {
  video: PumpableVideoElement;
  emitFrame: (mediaTime: number) => void;
  emitEvent: (type: string) => void;
  pauseSpy: ReturnType<typeof vi.fn>;
  playSpy: ReturnType<typeof vi.fn>;
  loadSpy: ReturnType<typeof vi.fn>;
  removeAttributeSpy: ReturnType<typeof vi.fn>;
  cancelRvfcSpy: ReturnType<typeof vi.fn>;
  getPendingRvfcCount: () => number;
  getListenerCount: (type: string) => number;
  getSeekTimes: () => number[];
}

function createFakePumpVideo(opts?: {
  duration?: number;
  hasRvfc?: boolean;
  playReject?: boolean;
  autoSeeked?: boolean;
}): FakeVideoControls {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  let nextHandle = 1;
  const rvfcQueue = new Map<number, RvfcCallback>();
  let currentTimeVal = 0;
  const seekTimes: number[] = [];

  const emitEvent = (type: string) => {
    const set = listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      fn({ type });
    }
  };

  const pauseSpy = vi.fn();
  const loadSpy = vi.fn();
  const removeAttributeSpy = vi.fn();
  const cancelRvfcSpy = vi.fn((handle: number) => {
    rvfcQueue.delete(handle);
  });
  const playSpy = vi.fn(() => {
    if (opts?.playReject) {
      return Promise.reject(new DOMException('Autoplay blocked', 'NotAllowedError'));
    }
    return Promise.resolve();
  });

  const video: PumpableVideoElement = {
    get currentTime() {
      return currentTimeVal;
    },
    set currentTime(val: number) {
      currentTimeVal = val;
      seekTimes.push(val);
      if (opts?.autoSeeked !== false) {
        queueMicrotask(() => emitEvent('seeked'));
      }
    },
    duration: opts?.duration ?? 6,
    playbackRate: 1,
    readyState: 4,
    play: playSpy,
    pause: pauseSpy,
    load: loadSpy,
    removeAttribute: removeAttributeSpy,
    addEventListener(type: string, listener: (...args: any[]) => void, options?: boolean | AddEventListenerOptions) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      if (typeof options === 'object' && options?.once) {
        const wrapper = (...args: any[]) => {
          set?.delete(wrapper);
          listener(...args);
        };
        (wrapper as any).__orig = listener;
        set.add(wrapper);
      } else {
        set.add(listener);
      }
    },
    removeEventListener(type: string, listener: (...args: any[]) => void) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of Array.from(set)) {
        if (fn === listener || (fn as any).__orig === listener) {
          set.delete(fn);
        }
      }
    },
  };

  if (opts?.hasRvfc !== false) {
    video.requestVideoFrameCallback = vi.fn((cb: RvfcCallback) => {
      const h = nextHandle++;
      rvfcQueue.set(h, cb);
      return h;
    });
    video.cancelVideoFrameCallback = cancelRvfcSpy;
  }

  return {
    video,
    emitFrame(mediaTime: number) {
      const entries = Array.from(rvfcQueue.entries());
      rvfcQueue.clear();
      for (const [, cb] of entries) {
        cb(performance.now(), { mediaTime });
      }
    },
    emitEvent,
    pauseSpy,
    playSpy,
    loadSpy,
    removeAttributeSpy,
    cancelRvfcSpy,
    getPendingRvfcCount: () => rvfcQueue.size,
    getListenerCount: (type: string) => listeners.get(type)?.size ?? 0,
    getSeekTimes: () => seekTimes,
  };
}

describe('buildDecodePlan', () => {
  it('sorts unsorted and duplicate timestamps ascending while preserving original indices', () => {
    const plan = buildDecodePlan([0.5, 0.1, 0.5, 0.3, 0.1, 0.100001]);
    expect(plan).toEqual([
      { time: 0.1, indices: [1, 4, 5] },
      { time: 0.3, indices: [3] },
      { time: 0.5, indices: [0, 2] },
    ]);
  });

  it('converts reverseSpin descending order into ascending decode plan with index map', () => {
    // orderTurntableFrames([0, 1, 2, 3, 4], true) => [0, 4, 3, 2, 1]
    const reversedFrames = orderTurntableFrames([0, 1, 2, 3, 4], true);
    const fps = 24;
    const times = reversedFrames.map((f) => f / fps);

    const plan = buildDecodePlan(times);
    expect(plan.map((s) => s.time)).toEqual([0, 1 / fps, 2 / fps, 3 / fps, 4 / fps]);
    expect(plan.map((s) => s.indices)).toEqual([[0], [4], [3], [2], [1]]);

    // Verify backfilling restores the exact reverseSpin order
    const results = new Array<number>(reversedFrames.length);
    for (const step of plan) {
      const decodedFrameIdx = Math.round(step.time * fps);
      for (const idx of step.indices) {
        results[idx] = decodedFrameIdx;
      }
    }
    expect(results).toEqual([0, 4, 3, 2, 1]);
  });

  it('handles empty input and clamps negative values to 0', () => {
    expect(buildDecodePlan([])).toEqual([]);
    expect(buildDecodePlan([-0.5, 0.2])).toEqual([
      { time: 0, indices: [0] },
      { time: 0.2, indices: [1] },
    ]);
  });
});

describe('pumpFrames', () => {
  it('draws once per mediaTime even when multiple targets hit, backfills reverseSpin order, and cleans up', async () => {
    const fps = 24;
    // Out-of-order + duplicate + within-tolerance targets:
    // index 0 -> 0.000
    // index 1 -> 0.250 (frame 6)
    // index 2 -> 0.125 (frame 3)
    // index 3 -> 0.130 (within 1/48s of frame 3's 0.125!)
    // index 4 -> 0.125 (exact duplicate of index 2)
    const targetTimes = [0.0, 6 / fps, 3 / fps, 3 / fps + 0.005, 3 / fps];
    const plan = buildDecodePlan(targetTimes);

    const fake = createFakePumpVideo({ duration: 1 });
    fake.video.playbackRate = 2; // Should be forced back to 1

    const drawSpy = vi.fn();
    const backfilled = new Array<number>(targetTimes.length);

    const promise = pumpFrames(
      fake.video,
      plan,
      (hit) => {
        drawSpy(hit.mediaTime, hit.indices);
        for (const idx of hit.indices) {
          backfilled[idx] = hit.mediaTime;
        }
      },
      { fps, duration: 1 }
    );

    expect(fake.video.playbackRate).toBe(1);

    // Emit frames: 0, 1, 2 (skipped), 3 (hits indices 2, 4, 3 in one draw!), duplicate 3 (ignored), 4, 5, 6
    fake.emitFrame(0 / fps);
    fake.emitFrame(1 / fps);
    fake.emitFrame(2 / fps);
    fake.emitFrame(3 / fps);
    fake.emitFrame(3 / fps); // duplicate mediaTime must NOT re-draw
    fake.emitFrame(4 / fps);
    fake.emitFrame(5 / fps);
    fake.emitFrame(6 / fps);

    const res = await promise;
    expect(res).toEqual({ ok: true, drawCount: 3, matchedSteps: 3, missing: [], pts0: 0 });
    expect(drawSpy).toHaveBeenCalledTimes(3);
    expect(drawSpy).toHaveBeenNthCalledWith(1, 0, [0]);
    expect(drawSpy).toHaveBeenNthCalledWith(2, 3 / fps, [2, 4, 3]);
    expect(drawSpy).toHaveBeenNthCalledWith(3, 6 / fps, [1]);

    // Backfilled into original indices
    expect(backfilled).toEqual([0, 6 / fps, 3 / fps, 3 / fps, 3 / fps]);

    // Cleanup verified
    expect(fake.pauseSpy).toHaveBeenCalled();
    expect(fake.getPendingRvfcCount()).toBe(0);
    expect(fake.getListenerCount('ended')).toBe(0);
    expect(fake.getListenerCount('error')).toBe(0);
  });

  it('returns no-rvfc fallback when requestVideoFrameCallback is absent', async () => {
    const fake = createFakePumpVideo({ hasRvfc: false });
    const plan = buildDecodePlan([0, 0.1]);
    const res = await pumpFrames(fake.video, plan, vi.fn(), { fps: 24, duration: 1 });
    expect(res).toEqual({ ok: false, reason: 'no-rvfc' });
    expect(fake.playSpy).not.toHaveBeenCalled();
  });

  it('returns play-rejected fallback when video.play() rejects', async () => {
    const fake = createFakePumpVideo({ playReject: true });
    const plan = buildDecodePlan([0, 0.1]);
    const res = await pumpFrames(fake.video, plan, vi.fn(), { fps: 24, duration: 1 });
    expect(res).toEqual({ ok: false, reason: 'play-rejected' });
    expect(fake.pauseSpy).toHaveBeenCalled();
    expect(fake.cancelRvfcSpy).toHaveBeenCalled();
  });

  it('stops the pump on backwards mediaTime and reports the rest as missing', async () => {
    const fake = createFakePumpVideo({ duration: 2 });
    const plan = buildDecodePlan([0, 0.5, 1.0]);
    const promise = pumpFrames(fake.video, plan, vi.fn(), { fps: 24, duration: 2 });

    fake.emitFrame(0);
    fake.emitFrame(0.5);
    fake.emitFrame(0.2); // backwards!

    const res = await promise;
    expect(res).toEqual({ ok: true, drawCount: 2, matchedSteps: 2, missing: [2], pts0: 0 });
    expect(fake.pauseSpy).toHaveBeenCalled();
  });

  it('reports uncovered targets as missing when the playback window times out', async () => {
    const fake = createFakePumpVideo({ duration: 0.05 });
    const plan = buildDecodePlan([0, 0.04]);
    const res = await pumpFrames(fake.video, plan, vi.fn(), {
      fps: 24,
      duration: 0.05,
      timeoutMs: 60,
    });
    expect(res).toEqual({ ok: true, drawCount: 0, matchedSteps: 0, missing: [0, 1] });
    expect(fake.pauseSpy).toHaveBeenCalled();
  });

  it('keeps pumping past a skipped frame and reports it as missing for exact seek backfill', async () => {
    const fps = 24;
    const fake = createFakePumpVideo({ duration: 2 });
    const plan = buildDecodePlan([0, 1 / fps, 2 / fps]);
    const promise = pumpFrames(fake.video, plan, vi.fn(), { fps, duration: 2 });

    fake.emitFrame(0);
    fake.emitFrame(2 / fps); // skipped 1/fps!

    const res = await promise;
    expect(res).toEqual({ ok: true, drawCount: 2, matchedSteps: 2, missing: [1], pts0: 0 });
    expect(fake.pauseSpy).toHaveBeenCalled();
  });

  it('aborts cleanly with AbortError and pauses video on AbortSignal', async () => {
    const fake = createFakePumpVideo({ duration: 5 });
    const ac = new AbortController();
    const plan = buildDecodePlan([0, 1, 2]);
    const promise = pumpFrames(fake.video, plan, vi.fn(), {
      fps: 24,
      duration: 5,
      signal: ac.signal,
    });

    ac.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(fake.pauseSpy).toHaveBeenCalled();
    expect(fake.cancelRvfcSpy).toHaveBeenCalled();
  });
});

describe('seekTo & releaseVideoResource', () => {
  it('seekTo rejects on timeout instead of silently resolving a black frame', async () => {
    const fake = createFakePumpVideo({ duration: 5, autoSeeked: false });
    await expect(seekTo(fake.video, 1.0, undefined, 40)).rejects.toThrow(/超时/);
  });

  it('releaseVideoResource calls pause, removeAttribute("src"), load, unmount and revokeObjectURL', () => {
    const fake = createFakePumpVideo();
    const unmount = vi.fn();
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    try {
      releaseVideoResource(fake.video, 'blob:test-video', unmount);
      expect(fake.pauseSpy).toHaveBeenCalledTimes(1);
      expect(fake.removeAttributeSpy).toHaveBeenCalledWith('src');
      expect(fake.loadSpy).toHaveBeenCalledTimes(1);
      expect(unmount).toHaveBeenCalledTimes(1);
      expect(revokeSpy).toHaveBeenCalledWith('blob:test-video');
    } finally {
      revokeSpy.mockRestore();
    }
  });
});
describe('probeFirstFramePts', () => {
  it('returns the first presented frame PTS instead of assuming 0', async () => {
    const fake = createFakePumpVideo({ duration: 2 });
    const promise = probeFirstFramePts(fake.video, undefined, 300);
    fake.emitFrame(1 / 24);
    await expect(promise).resolves.toBeCloseTo(1 / 24, 6);
    expect(fake.pauseSpy).toHaveBeenCalled();
  });

  it('returns 0 when rVFC is unavailable', async () => {
    const fake = createFakePumpVideo({ duration: 2, hasRvfc: false });
    await expect(probeFirstFramePts(fake.video, undefined, 50)).resolves.toBe(0);
  });

  it('returns 0 when no frame is presented before the timeout', async () => {
    const fake = createFakePumpVideo({ duration: 2 });
    await expect(probeFirstFramePts(fake.video, undefined, 60)).resolves.toBe(0);
  });
});
