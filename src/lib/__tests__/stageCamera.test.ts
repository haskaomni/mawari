import { describe, expect, it } from 'vitest';
import {
  STAGE_MAX_ZOOM,
  STAGE_PIVOT_FROM_FEET,
  clampStageCamera,
  computeStageVerticalMetrics,
  detectActiveShot,
  findNearestLoadedFrameIdx,
  getCharacterNormalizedSpan,
  getPanBounds,
  getShotPresetCamera,
  zoomStageAtPoint,
  zoomStageFromSlider,
} from '../stageCamera';

describe('stageCamera', () => {
  it('keeps full shot identical to default 1x framing', () => {
    for (const pedestal of [true, false]) {
      const full = getShotPresetCamera('full', pedestal);
      expect(full).toEqual({ zoom: 1, panX: 0, panY: 0 });
      expect(detectActiveShot(full, pedestal)).toBe('full');

      const metrics = computeStageVerticalMetrics(pedestal);
      const span = getCharacterNormalizedSpan(full, pedestal);
      expect(span.footY).toBeCloseTo(metrics.baseFoot, 4);
      expect(span.topY).toBeCloseTo(metrics.baseFoot - metrics.baseH, 4);
    }
  });

  it('frames upper and face shots without clipping the head for both pedestal modes', () => {
    for (const pedestal of [true, false]) {
      const upper = getShotPresetCamera('upper', pedestal);
      const upperSpan = getCharacterNormalizedSpan(upper, pedestal);
      expect(upperSpan.topY).toBeCloseTo(0.06, 3);
      expect(upperSpan.topY).toBeGreaterThan(0);
      expect(upper.panX).toBe(0);
      expect(detectActiveShot(upper, pedestal)).toBe('upper');

      const face = getShotPresetCamera('face', pedestal);
      const faceSpan = getCharacterNormalizedSpan(face, pedestal);
      expect(faceSpan.topY).toBeCloseTo(0.07, 3);
      expect(faceSpan.topY).toBeGreaterThan(0);
      expect(face.panX).toBe(0);
      expect(detectActiveShot(face, pedestal)).toBe('face');
    }
  });

  it('keeps the cursor-anchored point fixed while zooming in and recenters when zooming out', () => {
    const pedestal = true;
    const { baseH, pivotY } = computeStageVerticalMetrics(pedestal);
    const start = { zoom: 1, panX: 0, panY: 0 };

    // Anchor on upper head area (x=0.5, y=0.14)
    const normX = 0.5;
    const normY = 0.14;
    const zoomed = zoomStageAtPoint(start, 1.8, normX, normY, pedestal);

    // Relative position on character (0 = feet, 1 = head) stays invariant under cursor
    const footBefore = pivotY + baseH * STAGE_PIVOT_FROM_FEET * start.zoom + start.panY;
    const relBefore = (footBefore - normY) / (baseH * start.zoom);

    const footAfter = pivotY + baseH * STAGE_PIVOT_FROM_FEET * zoomed.zoom + zoomed.panY;
    const relAfter = (footAfter - normY) / (baseH * zoomed.zoom);

    expect(zoomed.panY).toBeGreaterThan(0);
    expect(relAfter).toBeCloseTo(relBefore, 2);

    // Zooming all the way back to 1.0 smoothly recenters panX/panY to 0
    const offCenter = { zoom: 2.0, panX: 0.2, panY: 0.35 };
    const mid = zoomStageAtPoint(offCenter, 1.5, 0.3, 0.2, pedestal);
    expect(mid.panX).toBeCloseTo(0.1, 3);
    expect(mid.panY).toBeCloseTo(0.175, 3);

    const backToOne = zoomStageAtPoint(mid, 1.0, 0.3, 0.2, pedestal);
    expect(backToOne).toEqual({ zoom: 1, panX: 0, panY: 0 });
  });

  it('allows dragging both head and feet into view at 2.4x and 3.0x without losing the character', () => {
    for (const z of [2.4, STAGE_MAX_ZOOM]) {
      const bounds = getPanBounds(z, true);
      expect(bounds.maxPanY).toBeGreaterThan(0);
      expect(bounds.minPanY).toBeLessThan(0);

      // Dragging down (positive panY) brings head top comfortably inside viewport
      const headCam = clampStageCamera(z, 0, 99, true);
      const headSpan = getCharacterNormalizedSpan(headCam, true);
      expect(headSpan.topY).toBeCloseTo(0.22, 2);

      // Dragging up (negative panY) brings feet cleanly above bottom control dock
      const footCam = clampStageCamera(z, 0, -99, true);
      const footSpan = getCharacterNormalizedSpan(footCam, true);
      expect(footSpan.footY).toBeCloseTo(0.76, 2);

      // Horizontal pan stays bounded so subject cannot be dragged offscreen
      const sideCam = clampStageCamera(z, 99, 0, true);
      expect(sideCam.panX).toBe(bounds.maxPanX);
      expect(sideCam.panX).toBeLessThanOrEqual(0.45);
    }
  });

  it('zoomStageFromSlider recenters smoothly on zoom-out and preserves clamped pan on zoom-in', () => {
    const zoomedOut = zoomStageFromSlider({ zoom: 2.0, panX: 0.1, panY: 0.3 }, 1.5, true);
    expect(zoomedOut.panX).toBeCloseTo(0.05, 3);
    expect(zoomedOut.panY).toBeCloseTo(0.15, 3);

    const zoomedIn = zoomStageFromSlider({ zoom: 1.5, panX: 0.05, panY: 0.25 }, 2.2, true);
    expect(zoomedIn.zoom).toBe(2.2);
    expect(zoomedIn.panY).toBeCloseTo(0.25, 3);
  });

  it('findNearestLoadedFrameIdx picks closest ready frame with circular wrap-around', () => {
    const empty: Array<string | null> = [null, null, null];
    expect(findNearestLoadedFrameIdx(empty, 0)).toBe(-1);
    expect(findNearestLoadedFrameIdx([], 0)).toBe(-1);

    const frames: Array<string | null> = ['f0', null, null, null, 'f4', null];
    expect(findNearestLoadedFrameIdx(frames, 0)).toBe(0);
    expect(findNearestLoadedFrameIdx(frames, 5)).toBe(0); // wraps +1 -> 0 before -1 -> 4
    expect(findNearestLoadedFrameIdx(frames, 3)).toBe(4);
    expect(findNearestLoadedFrameIdx(frames, 4)).toBe(4);
    expect(findNearestLoadedFrameIdx(frames, 2)).toBe(4);
  });
});
