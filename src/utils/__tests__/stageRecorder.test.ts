import { describe, expect, it, vi } from 'vitest';
import {
  RECORD_VIDEO_HEIGHT,
  RECORD_VIDEO_WIDTH,
  drawStageBackdrop,
} from '../stageRecorder';
import type { StageThemeId } from '../../types/asset';

function createMockCtx() {
  const grad = { addColorStop: vi.fn() };
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
    save: vi.fn(),
    restore: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    createRadialGradient: vi.fn(() => grad),
  } as unknown as CanvasRenderingContext2D;
}

describe('stageRecorder', () => {
  it('uses crisp 9:16 portrait dimensions divisible by 16', () => {
    expect(RECORD_VIDEO_WIDTH).toBe(720);
    expect(RECORD_VIDEO_HEIGHT).toBe(1280);
    expect(RECORD_VIDEO_WIDTH * 16).toBe(RECORD_VIDEO_HEIGHT * 9);
    expect(RECORD_VIDEO_WIDTH % 16).toBe(0);
    expect(RECORD_VIDEO_HEIGHT % 16).toBe(0);
  });

  it('paints opaque backdrop for every video theme and skips transparent PNG snapshot', () => {
    const themes: StageThemeId[] = ['paper', 'white', 'obsidian', 'cyber', 'transparent'];
    for (const theme of themes) {
      const ctx = createMockCtx();
      drawStageBackdrop(ctx, RECORD_VIDEO_WIDTH, RECORD_VIDEO_HEIGHT, theme, true);
      expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, RECORD_VIDEO_WIDTH, RECORD_VIDEO_HEIGHT);
    }

    const snapCtx = createMockCtx();
    drawStageBackdrop(snapCtx, 500, 900, 'transparent', false);
    expect(snapCtx.fillRect).not.toHaveBeenCalled();
  });
});
