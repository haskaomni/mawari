import { describe, expect, it } from 'vitest';
import { DICTS, detectInitialLocale, translate } from '../index';

describe('i18n dictionaries and helpers', () => {
  it('keeps identical non-empty key sets across zh, en, and ja', () => {
    const zhKeys = Object.keys(DICTS.zh).sort();
    const enKeys = Object.keys(DICTS.en).sort();
    const jaKeys = Object.keys(DICTS.ja).sort();

    expect(enKeys).toEqual(zhKeys);
    expect(jaKeys).toEqual(zhKeys);

    for (const locale of ['zh', 'en', 'ja'] as const) {
      for (const [k, v] of Object.entries(DICTS[locale])) {
        expect(v.trim().length, `${locale}.${k} must be non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it('interpolates parameters cleanly', () => {
    expect(translate('en', 'stage.framesReady', { count: 120 })).toBe('120f ready');
    expect(translate('zh', 'stage.framesReady', { count: 120 })).toBe('120 帧就绪');
    expect(translate('ja', 'stage.framesReady', { count: 120 })).toBe('120F 準備完了');
  });

  it('detects initial locale from stored preference or navigator language', () => {
    expect(detectInitialLocale('ja', 'en-US')).toBe('ja');
    expect(detectInitialLocale('zh', 'ja-JP')).toBe('zh');
    expect(detectInitialLocale(null, 'zh-CN')).toBe('zh');
    expect(detectInitialLocale(null, 'ja-JP')).toBe('ja');
    expect(detectInitialLocale(null, 'en-US')).toBe('en');
    expect(detectInitialLocale(null, 'fr-FR')).toBe('en');
  });
});
