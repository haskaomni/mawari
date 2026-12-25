import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { StylePresetId } from '../types/asset';
import { zh, type MessageKey, type Messages } from './zh';
import { en } from './en';
import { ja } from './ja';

export type Locale = 'zh' | 'en' | 'ja';

export const LOCALE_STORAGE_KEY = 'mawari_locale_v1';

export const LOCALE_OPTIONS: Array<{ id: Locale; label: string; short: string; htmlLang: string }> = [
  { id: 'zh', label: '简体中文', short: '中', htmlLang: 'zh-CN' },
  { id: 'en', label: 'English', short: 'EN', htmlLang: 'en' },
  { id: 'ja', label: '日本語', short: '日', htmlLang: 'ja' },
];

export const DICTS: Record<Locale, Messages> = { zh, en, ja };

export function detectInitialLocale(
  stored?: string | null,
  navigatorLang?: string | null
): Locale {
  if (stored === 'zh' || stored === 'en' || stored === 'ja') return stored;
  const raw = (navigatorLang || '').toLowerCase();
  if (raw.startsWith('ja')) return 'ja';
  if (raw.startsWith('zh')) return 'zh';
  return 'en';
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTS[locale] || zh;
  let text: string = dict[key] ?? zh[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

const STYLE_LABELS: Record<StylePresetId, Record<Locale, string>> = {
  realistic: { zh: '写实真人', en: 'Realistic', ja: '実写' },
  fashion: { zh: '时尚穿搭', en: 'Fashion', ja: 'ファッション' },
  cosplay: { zh: '真人古风/Cos', en: 'Cosplay', ja: 'コスプレ' },
  cg3d: { zh: '3D 游戏写实', en: '3D CG', ja: '3D CG' },
  anime: { zh: '日系动漫', en: 'Anime', ja: 'アニメ' },
  figure: { zh: '潮玩手办', en: 'Figure', ja: 'フィギュア' },
  cyber: { zh: '赛博机能', en: 'Cyber', ja: 'サイバー' },
  guofeng: { zh: '新中式国风', en: 'Guofeng', ja: '中華モダン' },
  custom: { zh: '自由风格', en: 'Custom', ja: 'カスタム' },
};

export function getLocalizedStyleLabel(style: StylePresetId, locale: Locale): string {
  return STYLE_LABELS[style]?.[locale] || style;
}

const PRESET_NAMES: Record<string, Record<Locale, string>> = {
  // Built-in 360° presets
  'builtin-christmas-cape': { zh: '墨绿圣诞斗篷', en: 'Green Holiday Cape', ja: '深緑ケープ' },
  'builtin-christmas-qipao': { zh: '国风旗袍斗篷', en: 'Qipao Holiday Cape', ja: 'チャイナケープ' },
  'builtin-baiyueguang': { zh: '白月光', en: 'White Moonlight', ja: '白月光' },
  'builtin-zhushazhi': { zh: '朱砂痣', en: 'Crimson Velvet', ja: '朱砂痣' },
  'builtin-anime-01': { zh: '银发动漫少女', en: 'Silver-Hair Anime Girl', ja: '銀髪アニメ少女' },
  'builtin-realistic-01': { zh: '写实影棚女生', en: 'Studio Woman', ja: 'スタジオ実写女性' },
  // Christmas preset portraits
  'preset-christmas-cape': { zh: '墨绿圣诞斗篷', en: 'Green Holiday Cape', ja: '深緑ケープ' },
  'preset-christmas-red-boots': { zh: '圣诞红裙长靴', en: 'Red Dress & Boots', ja: '赤ドレス＆ブーツ' },
  'preset-christmas-french-plaid': { zh: '法式复古格裙', en: 'Retro Plaid Skirt', ja: 'レトロチェック' },
  'preset-christmas-white-boots': { zh: '甜美红裙白靴', en: 'Red Dress White Boots', ja: '赤ドレス＆白ブーツ' },
  'preset-christmas-qipao': { zh: '国风旗袍斗篷', en: 'Qipao Holiday Cape', ja: 'チャイナケープ' },
  'preset-christmas-reindeer': { zh: '冬日麋鹿甜心', en: 'Winter Reindeer Knit', ja: '冬トナカイニット' },
  // Classic archetype portraits
  'preset-archetype-baiyueguang': { zh: '白月光', en: 'White Moonlight', ja: '白月光' },
  'preset-archetype-zhushazhi': { zh: '朱砂痣', en: 'Crimson Velvet', ja: '朱砂痣' },
  'preset-archetype-jinsique': { zh: '金丝雀', en: 'Champagne Gown', ja: 'カナリア' },
  'preset-archetype-bailianhua': { zh: '白莲花', en: 'Pure Knitwear', ja: '白蓮花' },
  'preset-archetype-yemeigui': { zh: '野玫瑰', en: 'Wild Rose', ja: '野バラ' },
  'preset-archetype-heilianhua': { zh: '黑莲花', en: 'Black Lotus', ja: '黒蓮花' },
};

export function getLocalizedPresetName(id: string, fallback: string, locale: Locale): string {
  return PRESET_NAMES[id]?.[locale] || fallback;
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'zh',
  setLocale: () => {},
  t: (key, params) => translate('zh', key, params),
});

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(() => {
    try {
      return detectInitialLocale(
        localStorage.getItem(LOCALE_STORAGE_KEY),
        typeof navigator !== 'undefined' ? navigator.language : 'en'
      );
    } catch {
      return 'zh';
    }
  });

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    const meta = LOCALE_OPTIONS.find((o) => o.id === locale);
    document.documentElement.lang = meta?.htmlLang || 'en';
    document.title = translate(locale, 'app.title');
  }, [locale]);

  const t = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) =>
      translate(locale, key, params),
    [locale]
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export type { MessageKey };
