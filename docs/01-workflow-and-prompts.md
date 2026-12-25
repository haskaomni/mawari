# 01 · 完整制作流程与提示词

本文说明如何从"一张照片"或"一段文字"出发，做出一个可以 360° 拖动旋转的伪 3D 角色查看器，并给出可直接使用的提示词模板、质量检查清单和常见问题。所有参数都与本包脚本和两个示例的实际做法一致。

---

## 0. 总览

```
 ┌──────────────┐     ┌────────────────────┐     ┌──────────────────────┐     ┌─────────────────────┐
 │ 用户上传照片  │     │ 正面全身影棚图      │     │ 首尾帧锁定的 360°     │     │ 120 帧 WebP          │
 │     或       │ ──▶ │ 纯色/纯白背景       │ ──▶ │ 旋转视频（约 8 秒）   │ ──▶ │ 540×960，按运动进度  │ ──▶ 单文件 HTML 查看器
 │ 文字提示词    │     │ 720×1280，9:16      │     │ 首帧 = 尾帧 = 正面图  │     │ 均匀重采样           │
 └──────────────┘     └────────────────────┘     └──────────────────────┘     └─────────────────────┘
     第 1 步                 第 1 步                      第 2 步                      第 3 步              第 4 步
```

| 步骤 | 输入 | 输出 | 使用的工具 |
|---|---|---|---|
| 1. 输入规范化 | 用户照片 或 文字提示词 | 正面全身影棚图 | 图像生成 / 图像编辑模型 |
| 2. 生成旋转视频 | 正面图（同时作为首帧和尾帧） | 360° 旋转 MP4 | 支持首尾帧控制的图生视频模型 |
| 3. 分析与抽帧 | MP4 | 120 张 540×960 WebP | `analyze_loop.py`、`extract_120.py`（或一键 `run_pipeline.py`） |
| 4. 打包查看器 | 120 张 WebP + `viewer/template.html` | 单文件 HTML | `build_html.py`（或一键 `run_pipeline.py`） |

两个示例的实际情况：

| 示例 | 正面图 | 旋转视频 | 循环区间 | 成品 |
|---|---|---|---|---|
| 动漫角色 | `samples/anime/character_front.jpg`（720×1280） | `samples/anime/turntable_360.mp4`（720×1280，24fps，8.04 秒，193 帧） | 0..179（结尾静止，裁掉尾巴） | `samples/anime/pseudo_3d_viewer.html`（120 帧 540×960） |
| 写实女性 | `samples/realistic/woman_front.jpg`（720×1280） | `samples/realistic/woman_360.mp4`（720×1280，24fps，8.04 秒，193 帧） | 0..192（结尾仍在缓慢回到正面，用最后一帧） | `samples/realistic/realistic_woman_viewer.html`（120 帧 540×960） |

---

## 1. 第 1 步：输入规范化（得到正面全身影棚图）

旋转视频的质量几乎完全取决于这张起始图。理想的起始图满足：

- **正面、全身、站姿**，从头顶到鞋子完整出现在画面中，头顶和脚下留少量空白；
- **人物居中**，身体左右对称，双臂自然垂在身体两侧并与身体略微分开（手臂贴着身体或交叉会让侧面和背面难以保持一致）；
- **背景纯净**，纯白或接近纯白的影棚背景，没有道具、文字、阴影杂物；地面可以有很淡的接触阴影；
- **竖构图 9:16**，示例均为 720×1280；
- 服装、发型、配饰清晰，没有被遮挡的关键部位；
- 光照均匀柔和，没有强烈的方向光（否则旋转时明暗会跟着转，看起来不自然）。

### 1a. 用户上传照片 → 规范化

用户照片可能是半身、侧脸、背景杂乱、比例不是 9:16。用图像编辑模型（支持参考图的图像生成 / 编辑接口）把照片转换成上面的标准起始图，同时**尽量保持人物身份特征**：脸型、五官、发型发色、肤色、服装。提示词见第 5.3 节。

如果照片里只有上半身，模型需要"补全"下半身和鞋子，这时应在界面上提示用户：下半身是 AI 推测的。

### 1b. 文字提示词 → 正面全身图

直接用图像生成模型按提示词生成。提示词见第 5.1 节（动漫风）和第 5.2 节（写实风）。

### 检查点

生成后在页面上展示这张起始图，让用户确认"就是这个角色"再进入下一步。视频生成比图片贵，也更慢，先确认图片能省掉大量重试成本。

---

## 2. 第 2 步：首帧 + 尾帧锁定的 360° 旋转视频

### 为什么要同时锁定首帧和尾帧

查看器把 120 帧排成一个圆环：第 119 帧的下一帧就是第 0 帧。如果视频结尾没有回到与开头完全相同的正面姿态，用户从 359° 转到 0° 时就会看到"跳一下"。

- 只给**首帧**（普通图生视频）：模型不知道最后要回到哪里，结尾常常停在侧面或背面，或者姿态、衣服与开头不同。
- 同时给**首帧和尾帧**，并且两张都用**同一张正面图**：模型被约束为"从正面出发，最后必须回到这张正面"，于是最自然的路径就是原地旋转一整圈再回到正面，循环闭合的概率大大提高。

因此请选择**支持首尾帧（first & last frame / keyframe）控制**的视频模型，并把同一张正面图同时传给首帧和尾帧参数。不同中转站的参数名不一样，映射方式见 `docs/02-webapp-architecture-and-relay-guide.md`。

### 视频提示词要点

- 明确"原地旋转一整圈（360°），镜头固定不动"，避免模型让镜头绕着人物转或让人物走动；
- 明确"匀速、平滑"，减少开头和结尾的加减速；
- 明确"保持身份、服装、发型、配饰完全一致"，"双臂保持自然下垂"；
- 明确"背景保持纯白不变"，"结尾回到与开头完全相同的正面姿态"；
- 不要要求转身以外的动作（挥手、走路、表情变化），这些都会破坏帧与帧之间的一致性。

完整提示词见第 5.4 节。

### 生成后检查

- 时长：示例都是约 8 秒、24fps、193 帧。时长太短会转得很快、运动模糊明显；
- 方向：确认是完整一圈，而不是转到背面又转回来（来回摆动）；
- 用 `python3 scripts/analyze_loop.py 视频.mp4` 查看"闭合检查"，结尾与第 0 帧的差异应明显小于运动中的差异。

---

## 3. 第 3 步：运动分析、自动裁剪与按运动进度均匀重采样

### 3.1 为什么不能按时间均匀抽帧

视频模型生成的旋转通常**不是匀速**的：开头慢慢启动，中间转得快，结尾慢慢停下，有时结尾还会静止停一会儿。如果按时间均匀抽 120 帧，中间的帧角度间隔大、两头间隔小，拖动时就会感觉"中间转得快、两头转得慢"，静止的尾巴还会造成一段"拖不动"的停顿。

所以要按**运动进度**抽帧：画面变化越多的时间段，抽取越密。

### 3.2 运动分析（`analyze_loop.py`）

```bash
python3 scripts/analyze_loop.py samples/anime/turntable_360.mp4
python3 scripts/analyze_loop.py samples/realistic/woman_360.mp4 --table
```

脚本用 FFmpeg 把所有帧解码成 90×160 灰度缩略图，计算两个量：

- `diff_prev`：与前一帧的平均绝对差，表示这一刻画面变化的速度（旋转速度）；
- `diff_to_0`：与第 0 帧（正面）的平均绝对差，回到正面时会降到接近 0 的基线。

### 3.3 自动裁剪静止片头 / 片尾

- **片头**：只跳过与第 0 帧几乎完全相同的静止重复帧（两个示例都没有，起点都是第 0 帧）。
- **片尾**：比较结尾几帧的速度与中段速度。
  - 结尾已经停住（尾部速度 < 中段速度的 8%）：裁掉静止尾巴，取回到正面的那一帧作为终点。动漫示例尾部速度约 0.020、中段约 1.301，检测结果 **end = 179**，与当初手工选定的 179 一致。
  - 结尾仍在缓慢运动：直接用最后一帧。写实示例尾部速度约 0.142、中段约 1.499，检测结果 **end = 192**（最后一帧），与当初的做法一致。

如果自动结果不理想，可以用 `--start` / `--end` 手动指定。

### 3.4 按运动进度均匀重采样为 120 帧（`extract_120.py`）

1. 在循环区间内，把相邻帧差异依次累加，得到累计运动量曲线 `cum`；
2. 在 `[0, 总运动量)` 上等距取 120 个目标值，`np.linspace(0, total_arc, 120, endpoint=False)`。不包含终点是关键：这样第 119 帧与第 0 帧之间也正好相差一份运动量，循环处不会重复或跳帧；
3. 用线性插值（`np.interp`）把每个目标运动量映射回视频帧号，结果可以是小数，例如 42.67；
4. 取最近的原始帧（默认，画面清晰），或加 `--blend` 对相邻两帧按小数部分做线性混合（更平滑，但快速运动处可能有轻微重影）；
5. 用 Lanczos 缩放到 540×960，保存为 WebP，质量 80。

```bash
python3 scripts/extract_120.py samples/realistic/woman_360.mp4 --out-dir output/realistic_frames
# 可选：--frames 120 --width 540 --height 960 --quality 80 --start 0 --end 192 --blend
```

帧数建议：120 帧时每帧相差 3°，配合查看器的两帧补间已经很顺滑。帧数越多越顺滑，但单文件 HTML 也越大（base64 会让体积增加约 1/3）。手机流量敏感时可以用 60～90 帧。

---

## 4. 第 4 步：交互式 `<canvas>` 查看器（`template.html`）

```bash
python3 scripts/build_html.py --frames-dir output/realistic_frames --output output/realistic_viewer.html
# 或者一步完成第 3、4 步：
python3 scripts/run_pipeline.py --video samples/realistic/woman_360.mp4 --output output/realistic_viewer.html
```

`build_html.py` 把每张 WebP 转成 `data:image/webp;base64,...`，组成 JSON 数组，替换模板中的 `__FRAMES_JSON__` 占位符，输出一个不依赖外部文件的单文件 HTML。

模板已实现的功能：

| 功能 | 实现方式（见模板源码） |
|---|---|
| DPR 高清渲染 | 画布像素尺寸 = 舞台尺寸 × `min(devicePixelRatio, 2.5)`，窗口尺寸变化时重新计算；图片按 contain 方式居中绘制在白底上 |
| 角度 → 帧 | `exactFrame = angle / 360 × 帧数`，取相邻两帧 `idxA`、`idxB = (idxA + 1) % n` 和小数部分 `frac` |
| 两帧交叉淡化补间 | 先以不透明度 1 画 `idxA`，再以不透明度 `frac` 画 `idxB`，角度连续变化时画面平滑过渡；可用"补间 ON/OFF"开关关闭 |
| 拖动与惯性 | Pointer Events 统一处理鼠标和触摸；横向拖过整个舞台宽度约等于旋转 320°；松手后按速度继续旋转并逐渐减速（摩擦系数 `0.06^dt`，最大 420°/秒） |
| 滚轮 | 在舞台上滚动滚轮旋转 |
| 键盘 | ← / → 每次 3°，空格切换自动旋转 |
| 角度滑块 | 0～360°，步进 0.1° |
| 角度预设 | 8 个按钮（0°、45°、…、315°），沿最短路径平滑过渡 |
| 自动旋转 | 默认开启，1× 速度下约 14 秒转一圈，可选 0.25×、0.5×、1×、2× |
| 状态显示 | 当前角度、朝向文字、指南针指针、当前补间的两帧编号与混合比例 |
| 本地导入视频 | "导入我的旋转视频"在浏览器本地用 `<video>` + 离屏 `<canvas>` 按**时间**均匀抽取 120 帧（宽最多 540，WebP 0.8），不上传文件；"恢复默认"回到内置角色 |

> 注意：模板自带的"导入视频"是按时间均匀抽帧的简化实现，没有做运动进度重采样和静止尾巴裁剪。如果导入的视频速度不均匀，旋转手感也会不均匀。网页应用中建议改用 `docs/02` 里给出的浏览器端运动进度重采样算法。

---

## 5. 提示词模板

下面的提示词是为本流程整理的模板，可按需修改。花括号 `{...}` 表示需要替换的内容。多数图像 / 视频模型对英文提示词理解更稳定，所以正文用英文，并附中文说明。

### 5.1 动漫风 · 文字生成正面全身图

```
Full-body character portrait, front view, standing straight in a neutral A-pose, arms relaxed at the sides with a small gap from the body, feet together, looking directly at the viewer.
Character: {角色描述，例如：anime girl with long silver-gray hair, side ponytail tied with a teal ribbon, blue eyes}.
Outfit: {服装描述，例如：white long-sleeve blouse with a navy ribbon tie, navy pleated skirt, black tights, brown loafers}.
Clean Japanese anime illustration style, crisp line art, soft cel shading, even soft studio lighting.
Plain pure white background, no props, no text, no watermark.
Entire body visible from head to shoes, centered, small margin above the head and below the feet, vertical 9:16 composition.
```

负面提示词（如果模型支持）：

```
side view, back view, three-quarter view, cropped body, cut off feet, sitting, dynamic pose, arms crossed, holding objects, busy background, scenery, multiple characters, extra limbs, extra fingers, text, watermark, logo, blurry
```

### 5.2 写实风 · 文字生成正面全身图

```
Photorealistic full-body studio portrait of {人物描述，例如：a young woman with long dark-brown wavy hair}, front view, standing upright facing the camera, neutral relaxed expression, arms resting naturally at the sides with a small gap from the body, feet slightly apart.
Outfit: {服装描述，例如：cream short-sleeve knit top, navy plaid midi A-line skirt with a brown leather belt, white sneakers}.
Seamless pure white studio background, soft even diffused lighting, natural skin texture, realistic fabric details, sharp focus, 50mm lens, eye-level camera.
Entire body visible from head to shoes, centered, small margin above the head and below the feet, vertical 9:16 composition.
No props, no text, no watermark.
```

负面提示词：

```
side view, profile, back view, cropped, out of frame feet, sitting, walking, crossed arms, hands in pockets, props, furniture, patterned background, harsh shadows, multiple people, deformed hands, extra fingers, text, watermark, cartoon, illustration
```

### 5.3 照片 → 正面全身影棚图（图像编辑 / 参考图生成）

配合用户上传的照片使用：

```
Using the person in the reference photo, create a photorealistic full-body studio portrait of the same person.
Preserve identity exactly: face shape, facial features, hairstyle, hair color, skin tone, and body proportions.
Front view, standing upright facing the camera, neutral relaxed expression, arms resting naturally at the sides with a small gap from the body.
{如果希望保留原服装：Keep the same outfit as in the reference photo.}
{如果希望更换服装：Change the outfit to: 服装描述.}
If the reference photo does not show the full body, complete the lower body naturally with clothing that matches the visible outfit, and add simple shoes.
Seamless pure white studio background, soft even lighting, entire body visible from head to shoes, centered, vertical 9:16 composition.
No props, no text, no watermark.
```

如果用户上传的是动漫 / 插画角色图，把第一句中的 "photorealistic" 换成 "in the same illustration style as the reference image"。

### 5.4 360° 旋转视频（首帧和尾帧都使用同一张正面图）

```
The character stands in place at the center of the frame and slowly rotates a full 360 degrees around the vertical axis, like a turntable, completing exactly one full turn and ending in exactly the same front-facing pose as the first frame.
The camera is completely fixed: no zoom, no pan, no orbit, no shake.
Smooth, steady rotation at a constant speed. The character does not walk, step, wave, or change expression.
Keep the character's identity, face, hairstyle, outfit, colors and accessories exactly consistent throughout the rotation; the back of the hair and outfit must match the front design.
Arms stay relaxed at the sides. Hair and clothing move only slightly and naturally.
Plain pure white background throughout, no lighting changes, no shadows moving across the background, no flicker.
Full body always visible from head to shoes, vertical 9:16.
```

参数建议：

- 首帧图片 = 尾帧图片 = 第 1 步得到的正面图；
- 比例 9:16，分辨率 720p 即可（示例为 720×1280）；
- 时长 6～10 秒（示例约 8 秒）。

---

## 6. 质量检查清单

做完后逐项检查（可以在查看器里拖到各个角度观察）：

- [ ] **起始图**：正面、全身、居中、纯白背景、手臂与身体分开、9:16。
- [ ] **完整一圈**：依次经过正面 → 侧面 → 背面 → 另一侧 → 正面，没有转到一半又转回来。
- [ ] **循环闭合**：从 359° 拖到 0° 没有跳变、闪烁或姿态突变。运行 `analyze_loop.py`，"闭合检查"应显示"闭合良好"。
- [ ] **速度均匀**：匀速拖动时旋转速度一致，开头和结尾没有明显停顿。
- [ ] **身份一致**：各个角度的脸、发型、发色保持一致，背面发型合理。
- [ ] **服装一致**：衣服款式、颜色、图案、配饰在侧面和背面没有变化或消失。
- [ ] **肢体正常**：手臂没有粘连、穿模、多出或消失，手指数正常。
- [ ] **背景干净**：背景始终纯白，没有闪烁、色块或移动的阴影。
- [ ] **画面清晰**：没有明显运动模糊、压缩块或补间重影。
- [ ] **文件大小**：单文件 HTML 一般在 1.5～2.5 MB；过大时可降低 WebP 质量或帧数。
- [ ] **手机可用**：通过网页链接在手机浏览器中打开，可以滑动旋转。

---

## 7. 常见问题与解决办法

| 问题 | 现象 | 原因 | 解决办法 |
|---|---|---|---|
| 循环处跳变 | 从背面一侧转回正面时画面"跳一下" | 视频结尾没有回到与开头相同的正面；或循环终点选错，把静止尾巴或未回到正面的帧包含进来 | 首帧和尾帧都锁定为同一张正面图；用 `analyze_loop.py` 检查闭合差；必要时用 `--end` 手动调整终点；仍不行就重新生成视频 |
| 速度不均匀 | 拖动时中间转得快、两头慢，或有停顿 | 视频本身加减速；按时间均匀抽帧；静止尾巴没有裁掉 | 使用本包的运动进度重采样（默认行为）；确认自动裁剪结果；提示词中强调匀速 |
| 手臂 / 服装漂移 | 转到侧面或背面时衣服变样、手臂位置突变、配饰消失 | 视频模型在看不到的角度自行"想象" | 起始图服装简洁、手臂与身体分开；提示词强调一致性；换一个一致性更好的视频模型；多次生成后挑选最好的一条 |
| 背景闪烁 | 背景亮度或颜色在帧之间跳动，出现色块 | 视频压缩或模型生成不稳定 | 起始图使用纯白背景；提示词强调背景不变；提高 WebP 质量；必要时对背景做统一处理 |
| 转身方向反了或来回摆动 | 只转到背面又转回正面 | 模型没有理解"一整圈" | 提示词写明 "completing exactly one full turn" 和旋转方向；换模型或重新生成 |
| 补间重影 | 两帧之间出现半透明叠影 | 相邻两帧角度差太大，或角色局部变化剧烈 | 增加帧数（如 120 → 180）；检查视频是否有突变 |
| 手机打不开 / 页面空白 | 在手机文件应用或聊天软件里打开 HTML 附件，画面静止或空白 | iOS QuickLook 等系统预览器通常不执行 JavaScript；部分文件托管链接默认以附件或纯文本方式返回 | 把 HTML 放到普通网站托管上，用浏览器打开；使用 VibeShell 文件链接时在链接后加 `?mode=preview`（或 `?mode=render`），使其以 `text/html` 返回并允许脚本运行 |
| 本地导入的视频旋转不均 | 用查看器"导入我的旋转视频"后手感不均匀 | 模板内置导入按时间均匀抽帧 | 改用 `run_pipeline.py` 在本地处理，或在网页应用中使用 docs/02 的运动进度重采样算法 |
| 找不到 ffmpeg | 脚本报错"找不到 ffmpeg" | 未安装 FFmpeg 或未加入 PATH | 按 README 安装 FFmpeg，并确认 `ffmpeg -version` 可以运行 |
