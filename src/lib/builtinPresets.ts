import type { CharacterAsset, CharacterAssetMeta, StylePresetId } from '../types/asset';

export interface BuiltinPortraitPreset {
  id: string;
  name: string;
  style: StylePresetId;
  imageUrl: string;
}

export const BUILTIN_PORTRAIT_PRESETS: BuiltinPortraitPreset[] = [
  {
    id: 'preset-christmas-cape',
    name: '墨绿圣诞斗篷',
    style: 'realistic',
    imageUrl: './presets/portraits/christmas_cape.jpg',
  },
  {
    id: 'preset-christmas-red-boots',
    name: '圣诞红裙长靴',
    style: 'realistic',
    imageUrl: './presets/portraits/christmas_red_boots.jpg',
  },
  {
    id: 'preset-christmas-french-plaid',
    name: '法式复古格裙',
    style: 'realistic',
    imageUrl: './presets/portraits/christmas_french_plaid.jpg',
  },
  {
    id: 'preset-christmas-white-boots',
    name: '甜美红裙白靴',
    style: 'realistic',
    imageUrl: './presets/portraits/christmas_white_boots.jpg',
  },
  {
    id: 'preset-christmas-qipao',
    name: '国风旗袍斗篷',
    style: 'realistic',
    imageUrl: './presets/portraits/christmas_qipao.jpg',
  },
  {
    id: 'preset-christmas-reindeer',
    name: '冬日麋鹿甜心',
    style: 'realistic',
    imageUrl: './presets/portraits/christmas_reindeer.jpg',
  },
  // 早期经典女主定妆预设（排在圣诞特辑之后）
  {
    id: 'preset-archetype-baiyueguang',
    name: '白月光',
    style: 'realistic',
    imageUrl: './presets/portraits/archetype_baiyueguang.jpg',
  },
  {
    id: 'preset-archetype-zhushazhi',
    name: '朱砂痣',
    style: 'realistic',
    imageUrl: './presets/portraits/archetype_zhushazhi.jpg',
  },
  {
    id: 'preset-archetype-jinsique',
    name: '金丝雀',
    style: 'realistic',
    imageUrl: './presets/portraits/archetype_jinsique.jpg',
  },
  {
    id: 'preset-archetype-bailianhua',
    name: '白莲花',
    style: 'realistic',
    imageUrl: './presets/portraits/archetype_bailianhua.jpg',
  },
  {
    id: 'preset-archetype-yemeigui',
    name: '野玫瑰',
    style: 'realistic',
    imageUrl: './presets/portraits/archetype_yemeigui.jpg',
  },
  {
    id: 'preset-archetype-heilianhua',
    name: '黑莲花',
    style: 'realistic',
    imageUrl: './presets/portraits/archetype_heilianhua.jpg',
  },
];

interface PresetManifest {
  id: string;
  slug: string;
  name: string;
  subtitle: string;
  style: CharacterAsset['style'];
  sourceType: 'builtin';
  frontImageUrl: string;
  videoUrl?: string;
  frameCount: number;
  frames: string[];
  width: number;
  height: number;
  loopStart: number;
  loopEnd: number;
  totalFrames: number;
  tailStatic: boolean;
  closureQuality: CharacterAsset['closureQuality'];
  closureGap: number;
  note: string;
}

export const DEFAULT_BUILTIN_ASSET_ID = 'builtin-christmas-cape';

const BUILTIN_SLUGS = [
  'christmas-cape',
  'christmas-qipao',
  'baiyueguang',
  'zhushazhi',
  'anime',
  'realistic',
] as const;

const BUILTIN_ID_TO_SLUG: Record<string, (typeof BUILTIN_SLUGS)[number]> = {
  'builtin-christmas-cape': 'christmas-cape',
  'christmas-cape': 'christmas-cape',
  'builtin-christmas-qipao': 'christmas-qipao',
  'christmas-qipao': 'christmas-qipao',
  'builtin-baiyueguang': 'baiyueguang',
  baiyueguang: 'baiyueguang',
  'builtin-zhushazhi': 'zhushazhi',
  zhushazhi: 'zhushazhi',
  'builtin-anime-01': 'anime',
  anime: 'anime',
  'builtin-realistic-01': 'realistic',
  realistic: 'realistic',
};

export const BUILTIN_ASSET_METAS: CharacterAssetMeta[] = [
  {
    id: 'builtin-christmas-cape',
    name: '墨绿圣诞斗篷',
    subtitle: 'Realistic · 120 帧无缝循环',
    style: 'realistic',
    sourceType: 'builtin',
    favorite: true,
    note: '内置预设：圣诞特辑墨绿斗篷造型，120 帧 360° 均匀旋转。',
    frontImageUrl: './presets/christmas-cape/front.jpg',
    thumbnailUrl: './presets/christmas-cape/front.jpg',
    frameCount: 120,
    width: 540,
    height: 960,
    loopStart: 0,
    loopEnd: 143,
    totalFrames: 144,
    tailStatic: false,
    closureGap: 1.819355859822697,
    closureQuality: 'good',
    hasVideo: false,
    createdAt: 1766504000000,
    updatedAt: 1766504000000,
  },
  {
    id: 'builtin-christmas-qipao',
    name: '国风旗袍斗篷',
    subtitle: 'Realistic · 120 帧无缝循环',
    style: 'realistic',
    sourceType: 'builtin',
    favorite: false,
    note: '内置预设：新中式国风旗袍斗篷造型，120 帧 360° 均匀旋转。',
    frontImageUrl: './presets/christmas-qipao/front.jpg',
    thumbnailUrl: './presets/christmas-qipao/front.jpg',
    frameCount: 120,
    width: 540,
    height: 960,
    loopStart: 0,
    loopEnd: 143,
    totalFrames: 144,
    tailStatic: false,
    closureGap: 2.765400418672297,
    closureQuality: 'good',
    hasVideo: false,
    createdAt: 1766503000000,
    updatedAt: 1766503000000,
  },
  {
    id: 'builtin-baiyueguang',
    name: '白月光',
    subtitle: 'Realistic · 120 帧无缝循环',
    style: 'realistic',
    sourceType: 'builtin',
    favorite: false,
    note: '内置预设：清纯白色长裙全身造型，120 帧 360° 均匀旋转。',
    frontImageUrl: './presets/baiyueguang/front.jpg',
    thumbnailUrl: './presets/baiyueguang/front.jpg',
    frameCount: 120,
    width: 540,
    height: 960,
    loopStart: 0,
    loopEnd: 143,
    totalFrames: 144,
    tailStatic: false,
    closureGap: 1.7973387649324206,
    closureQuality: 'good',
    hasVideo: false,
    createdAt: 1766502000000,
    updatedAt: 1766502000000,
  },
  {
    id: 'builtin-zhushazhi',
    name: '朱砂痣',
    subtitle: 'Realistic · 120 帧无缝循环',
    style: 'realistic',
    sourceType: 'builtin',
    favorite: false,
    note: '内置预设：酒红色丝绒长裙复古造型，120 帧 360° 均匀旋转。',
    frontImageUrl: './presets/zhushazhi/front.jpg',
    thumbnailUrl: './presets/zhushazhi/front.jpg',
    frameCount: 120,
    width: 540,
    height: 960,
    loopStart: 0,
    loopEnd: 143,
    totalFrames: 144,
    tailStatic: false,
    closureGap: 3.103035826947954,
    closureQuality: 'good',
    hasVideo: false,
    createdAt: 1766501000000,
    updatedAt: 1766501000000,
  },
  {
    id: 'builtin-anime-01',
    name: '银发动漫少女',
    subtitle: 'Anime · 120 帧无缝循环',
    style: 'anime',
    sourceType: 'builtin',
    favorite: false,
    note: '内置示例：纯白影棚全身立绘 → 首尾帧锁定 360° 旋转视频，自动裁掉结尾静止帧。',
    frontImageUrl: './presets/anime/front.jpg',
    thumbnailUrl: './presets/anime/front.jpg',
    frameCount: 120,
    width: 540,
    height: 960,
    loopStart: 0,
    loopEnd: 180,
    totalFrames: 193,
    tailStatic: true,
    closureGap: 0.12,
    closureQuality: 'good',
    hasVideo: true,
    createdAt: 1766500000000,
    updatedAt: 1766500000000,
  },
  {
    id: 'builtin-realistic-01',
    name: '写实影棚女生',
    subtitle: 'Realistic · 120 帧无缝循环',
    style: 'realistic',
    sourceType: 'builtin',
    favorite: false,
    note: '内置示例：写实人像全身影棚图 → 均匀 360° 旋转，适合测试自然衣物纹理与暗色去背。',
    frontImageUrl: './presets/realistic/front.jpg',
    thumbnailUrl: './presets/realistic/front.jpg',
    frameCount: 120,
    width: 540,
    height: 960,
    loopStart: 0,
    loopEnd: 192,
    totalFrames: 193,
    tailStatic: false,
    closureGap: 0.18,
    closureQuality: 'good',
    hasVideo: true,
    createdAt: 1766499000000,
    updatedAt: 1766499000000,
  },
];

export const BUILTIN_ASSET_IDS = new Set(BUILTIN_ASSET_METAS.map((m) => m.id));

export function isBuiltinAssetId(id: string): boolean {
  return BUILTIN_ASSET_IDS.has(id);
}

const cachedManifests = new Map<string, CharacterAsset>();

export async function loadBuiltinPreset(idOrSlug: string): Promise<CharacterAsset> {
  const slug = BUILTIN_ID_TO_SLUG[idOrSlug] || 'christmas-cape';
  const cached = cachedManifests.get(slug);
  if (cached) return cached;

  const res = await fetch(`./presets/${slug}/manifest.json`);
  if (!res.ok) {
    throw new Error(`无法加载内置角色预设 (${slug})`);
  }
  const manifest: PresetManifest = await res.json();
  const baseMeta = BUILTIN_ASSET_METAS.find((m) => m.id === manifest.id) ?? BUILTIN_ASSET_METAS[0];
  const asset: CharacterAsset = {
    ...baseMeta,
    frames: manifest.frames,
    videoUrl: manifest.videoUrl,
    frameCount: manifest.frameCount,
    width: manifest.width,
    height: manifest.height,
    loopStart: manifest.loopStart,
    loopEnd: manifest.loopEnd,
    totalFrames: manifest.totalFrames,
    tailStatic: manifest.tailStatic,
    closureGap: manifest.closureGap,
    closureQuality: manifest.closureQuality,
    note: manifest.note,
  };
  cachedManifests.set(slug, asset);
  return asset;
}

export async function loadAllBuiltinPresets(): Promise<CharacterAsset[]> {
  return Promise.all(BUILTIN_SLUGS.map((s) => loadBuiltinPreset(s)));
}
