import { describe, expect, it } from 'vitest';
import fixtures from './fixtures/sampleMotionFixtures.json';
import {
  computeMotionStats,
  computeScrubFrame,
  createMotionStatsAccumulator,
  detectHorizontalSpinShift,
  detectLoop,
  median,
  motionResample,
  orderTurntableFrames,
  smooth,
} from '../motionAnalyzer';
import type { MotionStats } from '../../types/asset';

function toStats(f: typeof fixtures.anime): MotionStats {
  return {
    frameCount: f.frameCount,
    diffPrev: f.diffPrev,
    diffTo0: f.diffTo0,
    fps: f.fps,
    duration: f.duration,
  };
}

describe('motionAnalyzer', () => {
  it('smooth and median compute expected values', () => {
    expect(median([10, 2, 8])).toBe(8);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    const s = smooth([0, 0, 5, 0, 0], 5);
    expect(s[2]).toBeCloseTo(1, 5);
  });

  it('matches Python pseudo3d_core.py loop detection on anime turntable sample', () => {
    const stats = toStats(fixtures.anime);
    const res = detectLoop(stats);
    expect(res.start).toBe(fixtures.anime.expectedStart);
    expect(res.end).toBe(fixtures.anime.expectedEnd);
    expect(res.tailStatic).toBe(fixtures.anime.expectedTailStatic);
    expect(res.tailStatic).toBe(true);
    expect(res.closureQuality).toBe('good');
  });

  it('matches Python pseudo3d_core.py loop detection on realistic woman sample', () => {
    const stats = toStats(fixtures.realistic);
    const res = detectLoop(stats);
    expect(res.start).toBe(fixtures.realistic.expectedStart);
    expect(res.end).toBe(fixtures.realistic.expectedEnd);
    expect(res.tailStatic).toBe(fixtures.realistic.expectedTailStatic);
    expect(res.tailStatic).toBe(false);
    expect(res.closureQuality).toBe('good');
  });

  it('resamples monotonically with endpoint=False for seamless wrap-around', () => {
    const stats = toStats(fixtures.anime);
    const loop = detectLoop(stats);
    const pts = motionResample(stats, loop.start, loop.end, 120);
    expect(pts).toHaveLength(120);
    expect(pts[0]).toBe(loop.start);
    expect(pts[119]).toBeLessThan(loop.end);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i]).toBeGreaterThanOrEqual(pts[i - 1]);
    }
  });

  it('detects horizontal spin direction from synthetic moving foreground frames', () => {
    const w = 90;
    const h = 160;
    const buildSeq = (dxPerFrame: number) => {
      const frames: Float32Array[] = [];
      for (let t = 0; t < 10; t++) {
        const buf = new Float32Array(w * h);
        buf.fill(255);
        const cx = 45 + (t - 4.5) * dxPerFrame;
        for (let y = 30; y < 130; y++) {
          for (let x = Math.round(cx - 10); x <= Math.round(cx + 10); x++) {
            if (x >= 0 && x < w) {
              // Add gradient shading so horizontal alignment has a unique sharp minimum
              buf[y * w + x] = 40 + (x - (cx - 10)) * 5;
            }
          }
        }
        frames.push(buf);
      }
      return frames;
    };

    const leftShift = detectHorizontalSpinShift(buildSeq(-2), w, h);
    const rightShift = detectHorizontalSpinShift(buildSeq(+2), w, h);
    expect(leftShift).toBeLessThan(-0.5);
    expect(rightShift).toBeGreaterThan(0.5);
  });

  it('reverses turntable frames while keeping frame 0 fixed as front view', () => {
    expect(orderTurntableFrames([0, 1, 2, 3], false)).toEqual([0, 1, 2, 3]);
    expect(orderTurntableFrames([0, 1, 2, 3], true)).toEqual([0, 3, 2, 1]);
    expect(orderTurntableFrames([0, 1], true)).toEqual([0, 1]);
  });

  it('maps gallery scrub ratio rightwards to match stage drag direction', () => {
    // Normal asset: ratio 0 -> 0.125 -> 0.25 decreases frameIdx 0 -> 105 -> 90
    expect(computeScrubFrame(0, 120, false)).toEqual({ frameIdx: 0, angleDeg: 0 });
    expect(computeScrubFrame(0.125, 120, false)).toEqual({ frameIdx: 105, angleDeg: 315 });
    expect(computeScrubFrame(0.25, 120, false)).toEqual({ frameIdx: 90, angleDeg: 270 });

    // Inverted asset: same logical angle, mirrored frameIdx 0 -> 15 -> 30
    expect(computeScrubFrame(0, 120, true)).toEqual({ frameIdx: 0, angleDeg: 0 });
    expect(computeScrubFrame(0.125, 120, true)).toEqual({ frameIdx: 15, angleDeg: 315 });
    expect(computeScrubFrame(0.25, 120, true)).toEqual({ frameIdx: 30, angleDeg: 270 });
  });

  it('streaming motion stats accumulator matches computeMotionStats while retaining <= 30 sampled frames', () => {
    const w = 90;
    const h = 160;
    const total = 144;
    const allFrames: Float32Array[] = [];
    const acc = createMotionStatsAccumulator({ width: w, height: h, expectedTotal: total });
    const scratch = new Float32Array(w * h);

    for (let t = 0; t < total; t++) {
      scratch.fill(245);
      const cx = 45 + Math.sin((t / total) * Math.PI * 2) * 18;
      for (let y = 25; y < 135; y++) {
        for (let x = Math.round(cx - 10); x <= Math.round(cx + 10); x++) {
          if (x >= 0 && x < w) {
            scratch[y * w + x] = 35 + (x - (cx - 10)) * 6;
          }
        }
      }
      // Push reused scratch buffer into streaming accumulator; keep copy for reference computeMotionStats
      acc.pushFrame(scratch);
      allFrames.push(new Float32Array(scratch));
    }

    expect(acc.getSampledFrameCount()).toBeLessThanOrEqual(30);

    const streamingStats = acc.finalize(24, 6);
    const batchStats = computeMotionStats(allFrames, 24, 6, w, h);

    expect(streamingStats.frameCount).toBe(batchStats.frameCount);
    expect(streamingStats.fps).toBe(batchStats.fps);
    expect(streamingStats.duration).toBe(batchStats.duration);
    expect(streamingStats.diffPrev).toEqual(batchStats.diffPrev);
    expect(streamingStats.diffTo0).toEqual(batchStats.diffTo0);
    expect(streamingStats.meanHorizontalShift).toBeCloseTo(
      batchStats.meanHorizontalShift ?? 0,
      6
    );
  });
});
