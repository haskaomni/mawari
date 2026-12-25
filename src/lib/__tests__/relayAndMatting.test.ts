import { describe, expect, it } from 'vitest';
import {
  VIDEO_MODEL_SUGGESTIONS,
  applyCorsProxy,
  doesConfigSupportLastFrame,
  getDefaultRelayConfig,
  normalizeRelayUrl,
} from '../../services/relayConfig';
import {
  CHARACTER_ARCHETYPE_PRESETS,
  DEFAULT_TURNTABLE_VIDEO_PROMPT,
  TURNTABLE_VIDEO_PROMPTS,
  buildPhotoToStudioPrompt,
  buildTextToPortraitPrompt,
  generateRandomCharacterIdea,
} from '../prompts';
import {
  computeBorderFloodFillMask,
  computeCutoutTargetSize,
  hasVisibleRgbaPixels,
} from '../localMatting';

describe('relayConfig URL normalization', () => {
  it('avoids duplicate /v1/v1 when baseUrl already ends with /v1', () => {
    expect(normalizeRelayUrl('https://vibeshell.ai/v1', '/v1/models')).toBe(
      'https://vibeshell.ai/v1/models'
    );
    expect(normalizeRelayUrl('https://vibeshell.ai/v1/', '/v1/images/generations')).toBe(
      'https://vibeshell.ai/v1/images/generations'
    );
    expect(normalizeRelayUrl('https://relay.example.com', '/v1/videos')).toBe(
      'https://relay.example.com/v1/videos'
    );
  });

  it('strips accidentally pasted endpoint paths', () => {
    expect(
      normalizeRelayUrl('https://relay.example.com/v1/chat/completions', '/v1/models')
    ).toBe('https://relay.example.com/v1/models');
  });

  it('supports optional CORS proxy prefix and template', () => {
    expect(applyCorsProxy('https://a.com/x', '')).toBe('https://a.com/x');
    expect(
      applyCorsProxy('https://a.com/x', 'https://proxy.dev/?url={url}')
    ).toBe('https://proxy.dev/?url=https%3A%2F%2Fa.com%2Fx');
    expect(
      applyCorsProxy('https://a.com/x', 'https://proxy.dev')
    ).toBe('https://proxy.dev/https://a.com/x');
  });

  it('detects whether relay video config locks last frame', () => {
    const def = getDefaultRelayConfig();
    expect(doesConfigSupportLastFrame(def)).toBe(true);
    expect(doesConfigSupportLastFrame({ ...def, lastFrameField: '' })).toBe(false);
  });

  it('uses muse/muse-video-2.0 as default video model and includes all 19 configured models', () => {
    const expected = [
      'bytedance/seedance-2.0',
      'bytedance/seedance-2.0-fast',
      'bytedance/seedance-2.6-flash',
      'bytedance/seedance-2.6',
      'google/veo-3.1',
      'google/veo-3.1-fast',
      'google/veo-3.1-lite',
      'google/omni-1.2-flash',
      'alibaba/wan-3.0',
      'alibaba/happywan-prime',
      'x-ai/grok-imagine-video',
      'x-ai/grok-imagine-video-1.5',
      'kling/kling-4.0-flash',
      'kling/kling-4.0',
      'kling/kling-4.5-preview',
      'pixverse/pixverse-v7',
      'pixverse/pixverse-v6',
      'vidu/vidu-q4',
      'muse/muse-video-2.0',
    ];
    expect(getDefaultRelayConfig().videoModel).toBe('muse/muse-video-2.0');
    expect(getDefaultRelayConfig().videoResolution).toBe('720p');
    const ids = VIDEO_MODEL_SUGGESTIONS.map((m) => m.id);
    expect(ids).toHaveLength(expected.length);
    for (const id of expected) {
      expect(ids).toContain(id);
    }
  });
});

describe('prompts templates', () => {
  it('passes complete user archetype prompts verbatim without conflicting white background injection', () => {
    expect(CHARACTER_ARCHETYPE_PRESETS.map((p) => p.name)).toEqual([
      '白月光',
      '朱砂痣',
      '金丝雀',
      '白莲花',
      '野玫瑰',
      '黑莲花',
    ]);

    const bai = CHARACTER_ARCHETYPE_PRESETS[0];
    const prompt = buildTextToPortraitPrompt(bai.style, bai.description);
    expect(prompt).toBe(bai.description);
    expect(prompt).toContain('#FFFFFF');
    expect(prompt).not.toContain('#28292d');

    for (const preset of CHARACTER_ARCHETYPE_PRESETS) {
      const rendered = buildTextToPortraitPrompt(preset.style, preset.description);
      expect(rendered).toBe(preset.description);
      expect(rendered).toContain('全身站姿定妆照');
      expect(rendered).toContain('从头顶到双脚与鞋子完整入画');
      expect(rendered).toContain('#FFFFFF');
      expect(rendered).toContain('纯白');
      expect(rendered).not.toContain('拍到胸上');
      expect(rendered).not.toContain('大半身肖像');
      expect(rendered).not.toContain('#28292d');
      expect(rendered).not.toContain('深灰');
    }
  });

  it('wraps short casual descriptions with 9:16 shadowless white studio template', () => {
    const realistic = buildTextToPortraitPrompt('realistic', '32岁西装商务男士');
    expect(realistic).toContain('Photorealistic');
    expect(realistic).toContain('32岁西装商务男士');
    expect(realistic).toContain('#FFFFFF');
    expect(realistic).toContain('ZERO cast or contact shadows');

    const photo = buildPhotoToStudioPrompt('cutout-studio', 'realistic');
    expect(photo).toContain('real person');
    expect(photo).toContain('#FFFFFF');

    const normalized = buildPhotoToStudioPrompt('fullbody-normalize', 'realistic');
    expect(normalized).toContain('STRICT SYMMETRICAL UPRIGHT STANDING POSE');
    expect(normalized).toContain('NO crossed legs, NO bent knees');
  });

  it('cycles across the 6 archetype presets', () => {
    const first = generateRandomCharacterIdea();
    const next = generateRandomCharacterIdea(first.name);
    expect(next.name).not.toBe(first.name);
    expect(CHARACTER_ARCHETYPE_PRESETS.some((p) => p.name === next.name)).toBe(true);
  });

  it('enforces strict frozen/rigid pose lock and preserves first-frame solid background in video prompts', () => {
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('full 360 degrees');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toMatch(/frozen/i);
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toMatch(/rigid/i);
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('same 100% flat uniform solid single-color background');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('NO REVERSING');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('NEVER reverse direction halfway');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('50% complete rear/back view (180°');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('FEET & LEGS WELDED TO THE TURNTABLE');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('ZERO leg movement');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).toContain('ZERO stepping');
    expect(DEFAULT_TURNTABLE_VIDEO_PROMPT).not.toContain('#FFFFFF');
    expect(Object.keys(TURNTABLE_VIDEO_PROMPTS)).toEqual(['frozen-turntable']);
  });
});

describe('computeBorderFloodFillMask (perimeter BFS matting)', () => {
  it('removes outer white background while preserving enclosed interior white pixels', () => {
    // Construct a 9x9 RGBA image:
    // - Outer border white (255,255,255)
    // - Dark frame ring at x,y in [2..6] outline (30,30,30)
    // - Enclosed interior white shirt at x,y in [3..5] (255,255,255)
    const w = 9;
    const h = 9;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const onRing =
          (x === 2 || x === 6) && y >= 2 && y <= 6 ||
          (y === 2 || y === 6) && x >= 2 && x <= 6;
        if (onRing) {
          rgba[i] = 30;
          rgba[i + 1] = 30;
          rgba[i + 2] = 30;
          rgba[i + 3] = 255;
        } else {
          rgba[i] = 255;
          rgba[i + 1] = 255;
          rgba[i + 2] = 255;
          rgba[i + 3] = 255;
        }
      }
    }

    const { alphaMask, removedPixels } = computeBorderFloodFillMask(
      rgba,
      w,
      h,
      25,
      undefined,
      false
    );

    // Outer corner background MUST be transparent (0)
    expect(alphaMask[0]).toBe(0);
    expect(alphaMask[w - 1]).toBe(0);
    expect(removedPixels).toBe(w * h - 25);

    // Dark outline MUST stay opaque (255)
    expect(alphaMask[2 * w + 2]).toBe(255);

    // Interior white shirt pixel at (4,4) MUST stay opaque (255)!
    expect(alphaMask[4 * w + 4]).toBe(255);
  });

  it('removes soft neutral gray studio vignette/floor shadows while keeping warm cream pixels', () => {
    const w = 5;
    const h = 5;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        // Center pixel is warm cream foreground
        if (x === 2 && y === 2) {
          rgba[i] = 248;
          rgba[i + 1] = 240;
          rgba[i + 2] = 226;
          rgba[i + 3] = 255;
        } else {
          // Subtle neutral gray studio gradient/shadow from 248 -> 232
          const v = 248 - y * 4;
          rgba[i] = v;
          rgba[i + 1] = v;
          rgba[i + 2] = v;
          rgba[i + 3] = 255;
        }
      }
    }
    const { alphaMask } = computeBorderFloodFillMask(rgba, w, h, 24, undefined, false);
    expect(alphaMask[0]).toBe(0);
    expect(alphaMask[4 * w + 4]).toBe(0);
    expect(alphaMask[2 * w + 2]).toBe(255);
  });

  it('hasVisibleRgbaPixels rejects all-transparent buffers and accepts visible frames', () => {
    const empty = new Uint8ClampedArray(4 * 4 * 4);
    expect(hasVisibleRgbaPixels(empty)).toBe(false);

    const lowAlpha = new Uint8ClampedArray([255, 255, 255, 10, 0, 0, 0, 0]);
    expect(hasVisibleRgbaPixels(lowAlpha)).toBe(false);

    const visible = new Uint8ClampedArray([0, 0, 0, 0, 200, 180, 160, 255]);
    expect(hasVisibleRgbaPixels(visible)).toBe(true);
  });

  it('computeCutoutTargetSize scales proportionally only when exceeding maxDim', () => {
    expect(computeCutoutTargetSize(540, 960)).toEqual({ width: 540, height: 960 });
    expect(computeCutoutTargetSize(540, 960, 1080)).toEqual({ width: 540, height: 960 });
    expect(computeCutoutTargetSize(540, 960, 720)).toEqual({ width: 405, height: 720 });
    expect(computeCutoutTargetSize(0, 960, 720)).toEqual({ width: 0, height: 0 });
  });
});
