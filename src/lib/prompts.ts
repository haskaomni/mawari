import type { StylePresetId } from '../types/asset';

export interface StyleMeta {
  id: StylePresetId;
  label: string;
  badge: string;
  group: 'real' | 'stylized';
  description: string;
  samplePrompt: string;
}

export const STYLE_PRESETS: StyleMeta[] = [
  {
    id: 'realistic',
    label: '写实真人',
    badge: 'Photo',
    group: 'real',
    description: '50mm 自然人像质感、柔光纯白影棚',
    samplePrompt: '一位25岁左右的东亚女性，深棕色微卷长发，淡妆微笑；身穿米白色修身短袖针织衫、藏青色A字过膝半身裙与棕色细皮带，脚穿简约小白鞋，自然站立。',
  },
  {
    id: 'fashion',
    label: '时尚穿搭',
    badge: 'Fashion',
    group: 'real',
    description: '杂志画报级真人街拍与潮牌穿搭',
    samplePrompt: '一位身材修长的年轻男士，利落黑色短发，气质干净自信；身穿浅卡其色廓形风衣内搭白色重磅T恤，下身水洗深蓝直筒牛仔裤，脚穿复古棕皮德比鞋。',
  },
  {
    id: 'cosplay',
    label: '真人古风/Cos',
    badge: 'Cosplay',
    group: 'real',
    description: '真人实拍汉服、侠客与角色主题穿搭',
    samplePrompt: '一位清秀的年轻中国女生真人实拍，乌黑长发半束插白玉发簪，神态温柔；身穿象牙白与天青色刺绣齐胸汉服襦裙，丝带轻垂，脚穿素白绣花鞋。',
  },
  {
    id: 'cg3d',
    label: '3D 游戏写实',
    badge: '3D CG',
    group: 'stylized',
    description: '虚幻引擎次世代 PBR 游戏角色质感',
    samplePrompt: '高精度次世代3D游戏写实女性骑士角色，银色高马尾，眼神坚定；身穿哑光银白轻型板甲与深蓝披风肩饰，搭配黑色皮质腰封与长靴。',
  },
  {
    id: 'anime',
    label: '日系动漫',
    badge: 'Anime',
    group: 'stylized',
    description: '清透赛璐璐上色、线条干净的二次元立绘',
    samplePrompt: '银灰色长发侧马尾动漫少女，系青色丝带与星形发卡，蓝色眼睛温和微笑；身穿白色长袖衬衫配藏青领结、百褶裙、黑色连裤袜和棕色乐福鞋。',
  },
  {
    id: 'figure',
    label: '潮玩手办',
    badge: 'Figure',
    group: 'stylized',
    description: '1/7 比例 PVC/树脂涂装收藏手办实拍',
    samplePrompt: '1/7 比例哑光收藏级潮玩手办，蜜桃粉双丸子头女孩戴圆框玳瑁眼镜；身穿薄荷绿棒球夹克、白T恤、卡其百褶裙与厚底复古运动鞋，无底座双脚直接着地。',
  },
  {
    id: 'cyber',
    label: '赛博机能',
    badge: 'Cyber',
    group: 'stylized',
    description: '未来感机能剪裁，支持写实或风格化',
    samplePrompt: '未来感机能风年轻人物，不对称铂金短发挑染青色，佩戴极简科技耳机；身穿炭黑短款机能夹克配青色织带扣具，深灰多口袋工装裤与高帮机能靴。',
  },
  {
    id: 'guofeng',
    label: '新中式国风',
    badge: 'Guofeng',
    group: 'stylized',
    description: '东方清雅与现代剪裁融合，男女皆宜',
    samplePrompt: '新中式气质青年，乌黑微长发束半发髻，眼神清朗；身穿月白色立领盘扣亚麻衬衫外搭墨灰暗纹马甲，配垂感阔腿长裤与简约黑布鞋。',
  },
  {
    id: 'custom',
    label: '自由风格',
    badge: 'Free',
    group: 'real',
    description: '不额外强加画风词，完全按你的描述生成',
    samplePrompt: '写实摄影，一位身穿炭灰羊绒大衣、黑色高领毛衣和切尔西靴的30岁都市男性，短发微胡茬，神态沉稳自然。',
  },
];

export const STYLE_MAP: Record<StylePresetId, StyleMeta> = STYLE_PRESETS.reduce(
  (acc, s) => {
    acc[s.id] = s;
    return acc;
  },
  {} as Record<StylePresetId, StyleMeta>
);

export interface CharacterIdea {
  id: string;
  style: StylePresetId;
  name: string;
  description: string;
}

export const CHARACTER_ARCHETYPE_PRESETS: CharacterIdea[] = [
  {
    id: 'baiyueguang',
    style: 'realistic',
    name: '白月光',
    description:
      '白月光脸，23岁东亚女性，记忆中清纯美好的白月光，柔和的鹅蛋脸，圆润小巧的下巴，面中饱满，眉眼舒展，乌黑浓密的长眉，开扇双眼皮，眼尾自然下垂，清透黑瞳，清透淡樱粉唇，唇角不经意微翘起，目光久久引人出神。黑色柔顺滑长发从中分拨开，蓬松自然向后，微露双耳，戴一对白珍珠耳钉。白色小方领薄纱收腰长裙，白色细丝袜，轻透飘逸的长袖，不透的内衬，清丽灵动，脚穿白色简约浅口低跟单鞋。顶级华语偶像剧女主定妆摄影，明艳绝色女演员，真实人像融合写实数字人的精细妆发，明净细腻肌理，澄澈明眸暗含神光，身形修长，舒展肩颈与自然曲线。9:16竖版，正面单人无字全身站姿定妆照，50mm平视镜头，从头顶到双脚与鞋子完整入画（不裁切双腿和脚部），发顶留6%空间、脚底留5%空间，全身居中完全正对镜头，头正直视观众，双臂自然垂放于身体两侧并与躯干留有轻微空隙，双腿笔直平行自然直立，骨盆端正居中，双脚平稳踏地，不交叉腿、不屈膝、不重心偏移、不迈步。统一纯白无色无纹理纯平无缝背景（#FFFFFF），背景与地面100%纯白无渐变、无暗角、无地平线、无任何投射阴影或脚底接触阴影，与人物一次成像，正前方大柔光箱均匀柔光补光，颌下、鼻侧、嘴角均均匀补光无阴影，人物发丝与服饰轮廓边缘清晰自然，与纯白背景分界利落。皮肤干净无暇，无配饰、道具、文字、标志或水印。',
  },
  {
    id: 'zhushazhi',
    style: 'realistic',
    name: '朱砂痣',
    description:
      '朱砂痣脸，名字取意于难以忘怀的旧爱，皮肤完全无瑕无斑。26岁东亚女性，令人念念不忘的旧爱，穿红裙的复古明艳大美人。面部轮廓饱满端心形，饱满妩媚，高挑有弧度的深色眉，修长浓密的睫毛根，眼形略长，眼尾向外勾起，微翘鼻尖，丝绒正红色唇微厚，嘴角微翘，暗藏几分冷艳与高贵。乌黑偏分大波浪，丰盈卷发优雅地垂落一侧右肩，露出修长白皙天鹅颈。金石红宝石丝状长耳环。胸前交叉连体式剪裁，酒红色丝绒质地修身长裙，精致一字肩，脚穿酒红色细带高跟鞋，上脸没有任何钻石点缀。顶级华语悬疑剧女主定妆摄影，明艳绝色女演员，真实人像融合写实数字人的精细妆发，明净细腻肌理，澄澈明眸暗含神光，身形修长，舒展肩颈与自然曲线。9:16竖版，正面单人无字全身站姿定妆照，50mm平视镜头，从头顶到双脚与鞋子完整入画（不裁切双腿和脚部），发顶留6%空间、脚底留5%空间，全身居中完全正对镜头，头正直视观众，双臂自然垂放于身体两侧并与躯干留有轻微空隙，双腿笔直平行自然直立，骨盆端正居中，双脚平稳踏地，不交叉腿、不屈膝、不重心偏移、不迈步。统一纯白无色无纹理纯平无缝背景（#FFFFFF），背景与地面100%纯白无渐变、无暗角、无地平线、无任何投射阴影或脚底接触阴影，与人物一次成像，正前方大柔光箱均匀柔光补光，颌下、鼻侧、嘴角均均匀补光无阴影，人物发丝与服饰轮廓边缘清晰自然，与纯白背景分界利落。皮肤干净无暇，无配饰、道具、文字、标志或水印。',
  },
  {
    id: 'jinsique',
    style: 'realistic',
    name: '金丝雀',
    description:
      '金丝雀脸，24岁东亚女性，备受娇养的年轻名媛，贵重精巧又有破碎感，像易碎玻璃惹人怜惜。精致小巧的巴掌脸，微带娇憨的婴儿肥，玲珑小鼻，略带钝感。清澈无辜的微垂眼角，眼尾微下垂。细细小鼻头，淡杏粉色唇略饱满，唇珠明显有一点微翘。浅棕色长发高高盘起成蓬松丸子头，留几缕碎发散落在脸侧。香槟色水钻亮片挂脖长礼服，露肩露背，脖颈戴一条细细项链，精致锁骨，脚穿香槟金色细高跟凉鞋。脸上没有任何钻石点缀。顶级华语偶像剧女主定妆摄影，明艳绝色女演员，真实人像融合写实数字人的精细妆发，明净细腻肌理，澄澈明眸暗含神光，身形修长，舒展肩颈与自然曲线。9:16竖版，正面单人无字全身站姿定妆照，50mm平视镜头，从头顶到双脚与鞋子完整入画（不裁切双腿和脚部），发顶留6%空间、脚底留5%空间，全身居中完全正对镜头，头正直视观众，双臂自然垂放于身体两侧并与躯干留有轻微空隙，双腿笔直平行自然直立，骨盆端正居中，双脚平稳踏地，不交叉腿、不屈膝、不重心偏移、不迈步。统一纯白无色无纹理纯平无缝背景（#FFFFFF），背景与地面100%纯白无渐变、无暗角、无地平线、无任何投射阴影或脚底接触阴影，与人物一次成像，正前方大柔光箱均匀柔光补光，颌下、鼻侧、嘴角均均匀补光无阴影，人物发丝与服饰轮廓边缘清晰自然，与纯白背景分界利落。皮肤干净无暇，无配饰、道具、文字、标志或水印。',
  },
  {
    id: 'bailianhua',
    style: 'realistic',
    name: '白莲花',
    description:
      '白莲花脸，22岁东亚女性，清纯甜美又楚楚可怜的女主角，一双如水洗过的深棕小鹿眼，眼尾向下，眉头轻轻上挑，似乎强忍住一场委屈。饱满圆润的短脸，双颊有一点婴儿肥，留白下巴。粉嫩小巧的鼻头，淡粉色轻薄嘴唇，小心翼翼地讨好一笑。浅棕发梳成单侧长麻花辫垂落身侧，几缕发丝散落脸侧，胸前平坦。清纯系穿搭，米白色短款针织开衫，内搭白色吊带打底，下身搭配浅米色百褶中长裙，脚穿奶白色平底玛丽珍单鞋，内敛治愈。脖颈不佩戴任何项链。顶级华语偶像剧女主定妆摄影，明艳绝色女演员，真实人像融合写实数字人的精细妆发，明净细腻肌理，澄澈明眸暗含神光，身形修长，舒展肩颈与自然曲线。9:16竖版，正面单人无字全身站姿定妆照，50mm平视镜头，从头顶到双脚与鞋子完整入画（不裁切双腿和脚部），发顶留6%空间、脚底留5%空间，全身居中完全正对镜头，头正直视观众，双臂自然垂放于身体两侧并与躯干留有轻微空隙，双腿笔直平行自然直立，骨盆端正居中，双脚平稳踏地，不交叉腿、不屈膝、不重心偏移、不迈步。统一纯白无色无纹理纯平无缝背景（#FFFFFF），背景与地面100%纯白无渐变、无暗角、无地平线、无任何投射阴影或脚底接触阴影，与人物一次成像，正前方大柔光箱均匀柔光补光，颌下、鼻侧、嘴角均均匀补光无阴影，人物发丝与服饰轮廓边缘清晰自然，与纯白背景分界利落。皮肤干净无暇，无配饰、道具、文字、标志或水印。',
  },
  {
    id: 'yemeigui',
    style: 'realistic',
    name: '野玫瑰',
    description:
      '野玫瑰脸，25岁东亚女性，明媚自由又桀骜的摩登酷飒女主角，小麦色健康肌肤，轮廓清晰的短方圆脸，发丝中的桀骜下颌，丰盈苹果肌，浓密野生眉，大方热烈深邃眼，内眼角略尖，目光炽热有挑战性，大方热烈的偏厚红唇，微厚上唇，面部留白平滑，黑色及下颌碎卷发蓬松有风情，银色大圆耳环，银色项链。黑色皮夹克皮衣，内搭一件酒红色U领紧身背心和黑色高腰长裤，脚穿黑色系带马丁短靴，露出清晰锁骨。顶级华语偶像剧女主定妆摄影，明艳绝色女演员，真实人像融合写实数字人的精细妆发，明净细腻肌理，澄澈明眸暗含神光，身形修长，舒展肩颈与自然曲线。9:16竖版，正面单人无字全身站姿定妆照，50mm平视镜头，从头顶到双脚与鞋子完整入画（不裁切双腿和脚部），发顶留6%空间、脚底留5%空间，全身居中完全正对镜头，头正直视观众，双臂自然垂放于身体两侧并与躯干留有轻微空隙，双腿笔直平行自然直立，骨盆端正居中，双脚平稳踏地，不交叉腿、不屈膝、不重心偏移、不迈步。统一纯白无色无纹理纯平无缝背景（#FFFFFF），背景与地面100%纯白无渐变、无暗角、无地平线、无任何投射阴影或脚底接触阴影，与人物一次成像，正前方大柔光箱均匀柔光补光，颌下、鼻侧、嘴角均均匀补光无阴影，人物发丝与服饰轮廓边缘清晰自然，与纯白背景分界利落。皮肤干净无暇，无配饰、道具、文字、标志或水印。',
  },
  {
    id: 'heilianhua',
    style: 'realistic',
    name: '黑莲花',
    description:
      '黑莲花脸，25岁东亚女性，美艳甜心冷酷算计的复仇女主角，令人惊艳。面部轮廓流畅的瓜子脸，颧弓微突有清冷下颌，精秀挑眉，眼形细长，眼尾微上扬，深邃深黑瞳仁，鼻梁挺拔，玫瑰豆沙色微薄双唇紧抿自带冷感与冰冷气场，眼带锐利，微挑嘴角勾勒漫不经心感。乌黑柔顺长直发梳成高马尾，颅顶饱满，银白长流苏耳坠。深黑色斜肩不对称修身晚礼服，肩部带有垂坠布料剪裁，裙摆修长垂坠，脚穿黑色尖头细高跟鞋。没有佩戴任何项链。顶级华语偶像剧女主定妆摄影，明艳绝色女演员，真实人像融合写实数字人的精细妆发，明净细腻肌理，澄澈明眸暗含神光，身形修长，舒展肩颈与自然曲线。9:16竖版，正面单人无字全身站姿定妆照，50mm平视镜头，从头顶到双脚与鞋子完整入画（不裁切双腿和脚部），发顶留6%空间、脚底留5%空间，全身居中完全正对镜头，头正直视观众，双臂自然垂放于身体两侧并与躯干留有轻微空隙，双腿笔直平行自然直立，骨盆端正居中，双脚平稳踏地，不交叉腿、不屈膝、不重心偏移、不迈步。统一纯白无色无纹理纯平无缝背景（#FFFFFF），背景与地面100%纯白无渐变、无暗角、无地平线、无任何投射阴影或脚底接触阴影，与人物一次成像，正前方大柔光箱均匀柔光补光，颌下、鼻侧、嘴角均均匀补光无阴影，人物发丝与服饰轮廓边缘清晰自然，与纯白背景分界利落。皮肤干净无暇，无配饰、道具、文字、标志或水印。',
  },
];

export const CHARACTER_IDEAS = CHARACTER_ARCHETYPE_PRESETS;

export function generateRandomCharacterIdea(excludeName?: string): CharacterIdea {
  const candidates = CHARACTER_ARCHETYPE_PRESETS.filter((item) => item.name !== excludeName);
  const pool = candidates.length > 0 ? candidates : CHARACTER_ARCHETYPE_PRESETS;
  return pool[Math.floor(Math.random() * pool.length)];
}

const FLAT_PURE_WHITE_BG =
  '100% flat uniform solid pure white background (#FFFFFF) with ZERO gradients, ZERO vignette, ZERO gray backdrop shading, ZERO floor horizon line, and ZERO cast or contact shadows anywhere on the background or floor (completely shadowless flat white #FFFFFF canvas).';

/**
 * 构建「文生图」正面人像提示词。
 * 若用户描述中已自带背景色或画幅/构图要求（如 #FFFFFF 无缝背景、9:16 竖版），直接原样透传，避免覆盖冲突。
 */
export function buildTextToPortraitPrompt(
  style: StylePresetId,
  description: string,
  legacyOutfitDesc?: string
): string {
  const merged = [description.trim(), legacyOutfitDesc?.trim()]
    .filter(Boolean)
    .join(', ');
  const subject = merged || CHARACTER_ARCHETYPE_PRESETS[0].description;

  const hasExplicitFramingOrBg =
    /#[0-9a-fA-F]{6}|背景|无缝|纯白|深灰|竖版|9:16|大半身|半身肖像|定妆摄影|background/i.test(
      subject
    );
  if (hasExplicitFramingOrBg) {
    return subject;
  }

  if (style === 'realistic') {
    return [
      `Photorealistic full-body isolated studio portrait photograph of a real human: ${subject}.`,
      'Front view, standing upright facing the camera directly, neutral relaxed expression, arms resting naturally at the sides with a small gap from the body, feet slightly apart.',
      `${FLAT_PURE_WHITE_BG}`,
      'Soft even flat front lighting, natural skin texture, authentic fabric weave and folds, sharp focus, 50mm lens, eye-level camera.',
      'Entire body visible from head to shoes, centered, small margin above the head and below the feet, vertical 9:16 composition.',
      'No props, no text, no watermark, not illustration, not anime.',
    ].join('\n');
  }

  if (style === 'fashion') {
    return [
      `Photorealistic full-body isolated fashion lookbook photograph of a real human model: ${subject}.`,
      'Front view, standing straight facing the camera, relaxed confident posture, arms naturally at the sides with a small gap from the body.',
      `${FLAT_PURE_WHITE_BG}`,
      'Crisp even flat front lighting, hyper-detailed garment tailoring and fabric texture, realistic skin and hair, 50mm lens, eye-level.',
      'Entire body visible from head to shoes, centered, clean headroom and foot margin, vertical 9:16 composition.',
      'No props, no text, no watermark.',
    ].join('\n');
  }

  if (style === 'cosplay') {
    return [
      `Photorealistic full-body isolated photograph of a real person in authentic costume/hanfu/cosplay: ${subject}.`,
      'Front view, standing upright facing the camera directly, natural calm expression, arms resting naturally at the sides with a small gap from the body.',
      `${FLAT_PURE_WHITE_BG}`,
      'Soft even flat front lighting, realistic silk/embroidery/armor materials, true human skin texture and natural hair strands, 50mm lens.',
      'Entire body visible from head to shoes, centered, vertical 9:16 composition.',
      'No props, no scenery, no text, no watermark.',
    ].join('\n');
  }

  if (style === 'cg3d') {
    return [
      `High-end photorealistic 3D game character render (Unreal Engine 5, PBR materials): ${subject}.`,
      'Front view, standing straight in a neutral balanced A-pose, arms relaxed at the sides with a small gap from the body, facing directly at the camera.',
      `${FLAT_PURE_WHITE_BG}`,
      'Clean even flat studio look-dev lighting, crisp physically based skin, hair cards, cloth and metal textures, no pedestal base.',
      'Entire body visible from head to shoes, centered, vertical 9:16 composition.',
      'No props, no text, no watermark.',
    ].join('\n');
  }

  if (style === 'figure') {
    return [
      `Full-body isolated product photograph of a high-end collectible 1/7 scale PVC/vinyl character figurine: ${subject}.`,
      'Front view, standing straight in a neutral balanced A-pose, arms relaxed at the sides with a small gap from the body, facing directly at the camera.',
      `${FLAT_PURE_WHITE_BG}`,
      'Clean matte-and-satin painted vinyl finish, crisp sculpted hair strands, refined miniature garment seams, even diffused flat front lighting, no pedestal base.',
      'Entire figure visible from head to shoes, centered, vertical 9:16 composition.',
      'No props, no text, no watermark.',
    ].join('\n');
  }

  if (style === 'cyber') {
    return [
      `Full-body isolated character portrait with futuristic techwear aesthetics: ${subject}.`,
      'Front view, standing straight in a neutral A-pose, arms relaxed at the sides with a small gap from the body, looking directly at the viewer.',
      `${FLAT_PURE_WHITE_BG}`,
      'Clean sleek detail, crisp flat even lighting and realistic material layering.',
      'No props, no floating UI, no text, no watermark.',
      'Entire body visible from head to shoes, centered, small margin above the head and below the feet, vertical 9:16 composition.',
    ].join('\n');
  }

  if (style === 'guofeng') {
    return [
      `Full-body isolated character portrait in refined modern Chinese aesthetics (Guofeng): ${subject}.`,
      'Front view, standing straight in a graceful neutral A-pose, arms relaxed at the sides with a small gap from the body, looking directly at the viewer.',
      `${FLAT_PURE_WHITE_BG}`,
      'Harmonious fabric folds, delicate tailoring details, even flat front lighting.',
      'No scenery, no lanterns or props, no text, no watermark.',
      'Entire body visible from head to shoes, centered, small margin above the head and below the feet, vertical 9:16 composition.',
    ].join('\n');
  }

  if (style === 'custom') {
    return [
      `${subject}.`,
      'Full-body isolated portrait, front view, standing upright facing the camera directly, arms resting naturally at the sides with a small gap from the body.',
      `${FLAT_PURE_WHITE_BG}`,
      'Soft even flat front lighting, entire body visible from head to shoes, centered, vertical 9:16 composition.',
      'No props, no text, no watermark.',
    ].join('\n');
  }

  // anime
  return [
    `Full-body isolated character portrait, front view, standing straight in a neutral A-pose, arms relaxed at the sides with a small gap from the body, feet together, looking directly at the viewer. Character: ${subject}.`,
    'Clean Japanese anime illustration style, crisp line art, soft cel shading, even flat front lighting.',
    `${FLAT_PURE_WHITE_BG}`,
    'No props, no text, no watermark.',
    'Entire body visible from head to shoes, centered, small margin above the head and below the feet, vertical 9:16 composition.',
  ].join('\n');
}

/**
 * 构建「上传图片 → 纯白影棚正面全身规范图」提示词
 */
export function buildPhotoToStudioPrompt(
  mode: 'cutout-studio' | 'fullbody-normalize',
  style: StylePresetId,
  extraOverride?: string
): string {
  const isReal = style === 'realistic' || style === 'fashion' || style === 'cosplay';
  const stylePhrase = isReal
    ? 'a photorealistic full-body isolated portrait of the same real person'
    : style === 'cg3d'
    ? 'a high-end 3D game character render matching the reference image'
    : style === 'figure'
    ? 'an isolated product photo of the same collectible figurine'
    : 'in the same visual style as the reference image';

  if (mode === 'cutout-studio') {
    return [
      'Using the character/person in the reference image, cleanly isolate and extract the subject onto a flat solid pure white background (#FFFFFF).',
      `Keep the exact identity, face, hairstyle, pose, proportions, outfit, colors, and fine details identical to the reference image (${stylePhrase}).`,
      `Remove the entire original background, clutter, text, and ALL cast/contact shadows cleanly with crisp natural edges around hair and clothing. ${FLAT_PURE_WHITE_BG}`,
      'Even flat front lighting, entire body centered with balanced margins above the head and below the shoes, vertical 9:16 composition.',
      'No props, no text, no watermark.',
    ].join('\n');
  }

  return [
    `Using the subject in the reference image, create ${stylePhrase}.`,
    'Preserve identity exactly: face shape, facial features, hairstyle, hair color, skin tone, and body proportions.',
    'STRICT SYMMETRICAL UPRIGHT STANDING POSE: Front view, standing completely straight and still facing the camera directly, neutral relaxed expression, arms resting straight and naturally at the sides with a small gap from the body.',
    'LOWER-BODY LOCK: Even if the reference photo shows a tilted hip, crossed legs, bent knee, walking/stepping stance, lifted heel, or dynamic action pose, CORRECT the pose to a perfectly symmetrical, neutral, upright standing posture — level hips and pelvis, both legs straight and parallel, knees straight, both feet flat and planted firmly side-by-side bearing weight evenly (50/50). NO crossed legs, NO bent knees, NO lifted heel, NO stepping or wide dynamic stance, NO leaning or hip sway.',
    extraOverride?.trim()
      ? `Additional instruction: ${extraOverride.trim()}.`
      : 'Keep the same outfit as in the reference photo.',
    'If the reference photo does not show the full body, complete the lower body naturally with clothing that matches the visible outfit, and add simple shoes.',
    `${FLAT_PURE_WHITE_BG}`,
    'Even flat front lighting, entire body visible from head to shoes, centered, vertical 9:16 composition.',
    'No props, no text, no watermark.',
  ].join('\n');
}

export type TurntablePromptMode = 'frozen-turntable';

/**
 * 首尾帧锁定的 360° 旋转视频高强度锁死提示词预设
 */
export const TURNTABLE_VIDEO_PROMPTS: Record<
  TurntablePromptMode,
  { label: string; hint: string; prompt: string }
> = {
  'frozen-turntable': {
    label: '雕塑锁死转盘（防乱动）',
    hint: '把人物当作完全静止的刚体雕塑，并强制单向匀速转满 360°（明确经过完整 180° 背面），严禁转到一半折返、往回摆动或人物乱动。',
    prompt: [
      'A continuous, unbroken, ONE-WAY full 360 degrees turntable rotation of a completely motionless, rigid, frozen 3D statue / mannequin standing at the exact center of an invisible motorized turntable.',
      'STRICT ONE-WAY DIRECTION (NO REVERSING / NO PING-PONG): The turntable rotates smoothly and continuously in ONE single constant direction (clockwise when viewed from above, front turning toward the left side of the frame) at a constant mechanical speed from start to finish. It MUST NEVER stop, NEVER pause, NEVER oscillate, NEVER swing back and forth, and NEVER reverse direction halfway.',
      'MANDATORY 360° FULL-CIRCLE SEQUENCE: 0% front view -> 25% left side profile (90°) -> 50% complete rear/back view (180°, facing directly away from the camera, showing the full back of the head and back of the outfit) -> 75% right side profile (270°) -> 100% continuing in the exact same direction to complete the full 360 degrees circle and return seamlessly to the exact front-facing pose of the first frame.',
      'STRICT ZERO-MOTION LOCK: The subject is 100% rigid like solid stone/resin. Absolutely NO independent body movement of any kind — no walking, no stepping, no shifting weight, no arm/hand/finger movement, no shoulder sway, no turning the head separately, no blinking, no mouth movement, no facial expression change, no breathing motion, and NO hair or clothing fluttering or secondary physics.',
      'FEET & LEGS WELDED TO THE TURNTABLE: Both feet are permanently bolted/glued flat to the turntable surface in their exact starting position from the first frame, and the entire lower body (hips, thighs, knees, calves, ankles, feet, shoes) is 100% frozen solid throughout all 360 degrees. ZERO leg movement, ZERO knee bending, ZERO stepping, ZERO foot lifting or sliding, ZERO weight shifting, ZERO hip sway, and ZERO posture change — rotate the entire figure from head to shoes as one single unmoving solid block.',
      'Keep face, body proportions, hair geometry, outfit, colors, and accessories completely identical and locked across every angle.',
      'The camera is completely locked on a tripod: zero zoom, zero pan, zero tilt, zero shake.',
      'Keep the EXACT same 100% flat uniform solid single-color background from the first frame throughout the entire 360-degree rotation, with ZERO gradients, ZERO vignette, ZERO floor shading, ZERO horizon line, and ZERO cast or contact shadows anywhere. Constant flat even lighting, no flicker. Keep the exact same framing as the first frame, vertical 9:16.',
    ].join('\n'),
  },
};

export const DEFAULT_TURNTABLE_VIDEO_PROMPT =
  TURNTABLE_VIDEO_PROMPTS['frozen-turntable'].prompt;
