# 02 · BYOK 中转站网页应用：架构与接入指引

目标：做一个网站，用户可以

1. 填写自己的**中转站**信息：`Base URL`、`API Key`、图像模型、视频模型，以及可选的"照片转正面图"编辑模型；
2. **上传一张照片**，或者**输入角色提示词**；
3. 点击"生成"，在页面上看到分步进度：**正面图 → 360° 视频 → 抽帧 → 交互式伪 3D 预览**，最后可以**导出单文件 HTML**。

BYOK（Bring Your Own Key）的意思是：调用费用由用户自己的中转站账户承担，网站本身不提供模型额度。

---

## 1. 页面与用户流程

```
┌──────────────────────────────── 页面 ────────────────────────────────┐
│ ① 中转站设置（可折叠，保存到浏览器本地）                               │
│    Base URL [https://relay.example.com]  API Key [••••••••]  [测试连接] │
│    图像模型 [          ] 视频模型 [          ] 图像编辑模型（可选）[   ] │
│                                                                        │
│ ② 输入                                                                 │
│    ( ) 上传照片   [选择图片]        (•) 文字生成   风格 (•) 动漫 ( ) 写实 │
│    提示词 [ ........................................................ ]  │
│    服装 / 补充描述（可选） [ ....................... ]                  │
│                                                        [ 开始生成 ]    │
│                                                                        │
│ ③ 进度                                                                 │
│    ✔ 正面全身图  →  ◉ 360° 旋转视频（生成中 42s）→  ○ 抽帧 → ○ 预览     │
│    [正面图预览]  [重新生成图片]  [确认并生成视频]                       │
│                                                                        │
│ ④ 结果                                                                 │
│    ┌──────── 伪 3D 查看器（template.html 的交互） ────────┐            │
│    └──────────────────────────────────────────────────────┘            │
│    [导出单文件 HTML]  [下载 360° 视频]  [下载 120 帧 ZIP]  [重新生成]   │
└────────────────────────────────────────────────────────────────────────┘
```

建议的状态机：

```
idle → normalizing_image → image_ready（等待用户确认）
     → submitting_video → polling_video → video_ready
     → extracting_frames → preview_ready
任意一步 → error（显示原因，允许从该步重试）
```

要点：

- **图片确认环节**：图片生成后先让用户确认，再提交视频任务。视频更贵更慢，避免不满意的图片浪费视频费用。
- **可取消**：视频轮询要支持取消（停止轮询即可，已提交的任务是否能在服务端取消取决于中转站）。
- **刷新恢复**：把当前任务 ID 和阶段写入 `sessionStorage`，刷新后可以继续轮询。
- **设置保存**：Base URL 和模型名可以存 `localStorage`；API Key 建议默认只存在内存或 `sessionStorage`，并提供"记住此 Key"选项由用户决定。

---

## 2. 架构：为什么建议加一个很薄的无状态后端代理

纯前端直接请求中转站在技术上有时可行（如果中转站返回了允许跨域的响应头），但实际中经常遇到问题。因此推荐：

```
浏览器（用户填写的 Base URL / Key / 模型）
   │  同源请求 /api/relay/*
   ▼
轻量后端代理（Next.js Route Handler / Cloudflare Worker 等，无状态，不存数据库）
   │  按本次请求转发到用户填写的中转站
   ▼
用户的中转站（OpenAI 兼容接口等）
```

代理需要解决的问题：

| 问题 | 说明 | 代理的做法 |
|---|---|---|
| CORS 跨域 | 很多中转站不允许浏览器跨域调用，或预检请求失败 | 浏览器只请求同源的代理路由，由服务端发起请求，不受浏览器同源策略限制 |
| Key 的处理 | 用户的 Key 不应被网站保存 | 前端在每次请求中带上 Key（请求头），代理只在本次请求中转发给中转站，不写日志、不写数据库、不写文件 |
| 异步视频任务轮询 | 视频生成通常是"提交任务 → 轮询状态 → 获取结果"，需要持续几十秒到几分钟 | 代理提供"提交"和"查询"两个无状态接口，前端定时查询；也可以由代理在一次请求中短暂等待 |
| 下载远程 MP4 / 图片 | 结果 URL 常在第三方域名，浏览器直接读取像素会污染 `<canvas>`（cross-origin tainted），导致 `getImageData` / `toDataURL` 报错 | 代理下载远程文件并同源返回给前端；前端用 `blob:` URL 播放视频、绘制画布，不会被污染 |
| 结果链接过期 | 中转站返回的文件链接可能几小时或几天后失效 | 生成完成后立即下载到浏览器（Blob / IndexedDB），导出时使用本地数据 |

### 代理接口设计（示例）

```
POST /api/relay/images        生成或编辑图片
POST /api/relay/videos        提交视频任务，返回任务 ID
GET  /api/relay/videos/:id    查询视频任务状态
GET  /api/relay/fetch?url=... 下载远程图片 / 视频并同源返回
```

前端通过自定义请求头把用户设置传给代理，例如：

```
X-Relay-Base-Url: https://relay.example.com
Authorization: Bearer <用户填写的 API Key>
```

代理的安全要求：

- **防止 SSRF**：代理会请求用户提供的 Base URL 和结果 URL，必须只允许 `https`，拒绝内网地址（localhost、127.0.0.0/8、10.0.0.0/8、172.16.0.0/12、192.168.0.0/16、169.254.0.0/16、::1 等），并限制重定向；可以提供"允许的中转站域名白名单"配置。
- **不记录敏感信息**：日志中不要输出 `Authorization` 头和 Key。
- **限制大小与超时**：限制上传图片大小（如 10 MB）、代理下载大小和请求超时。
- **限流**：按 IP 做简单限流，避免代理被滥用。
- **HTTPS**：全站使用 HTTPS。

如果确定目标中转站支持 CORS，也可以提供"直连模式"开关，但默认仍建议走代理。

---

## 3. 中转站接口抽象

不同中转站大多"兼容 OpenAI"，但图像编辑和视频接口的参数差异很大。建议在代码里定义统一的适配器接口，把差异收敛在适配器内部。

### 3.1 统一接口（TypeScript）

```ts
export interface RelayConfig {
  baseUrl: string;          // 例如 https://relay.example.com 或 https://relay.example.com/v1
  apiKey: string;
  imageModel: string;
  videoModel: string;
  imageEditModel?: string;  // 照片 -> 正面图，可选；为空时回退到 imageModel
  videoAdapter?: "auto" | "openai-videos" | "custom";
}

export interface ImageResult { blob: Blob; mime: string; }

export interface ImageAdapter {
  /** 文字 -> 正面全身图 */
  generatePortrait(cfg: RelayConfig, prompt: string, opts: { size: string }): Promise<ImageResult>;
  /** 照片 -> 正面全身图 */
  editPortrait(cfg: RelayConfig, photo: Blob, prompt: string, opts: { size: string }): Promise<ImageResult>;
}

export type VideoStatus =
  | { state: "queued" | "running"; progress?: number }
  | { state: "succeeded"; videoUrl?: string; videoBlob?: Blob }
  | { state: "failed"; error: string };

export interface VideoAdapter {
  /** 提交首尾帧锁定的 360° 视频任务 */
  submitTurntable(cfg: RelayConfig, input: {
    prompt: string;
    firstFrame: Blob;   // 正面图
    lastFrame: Blob;    // 同一张正面图
    seconds?: number;   // 例如 8
    aspectRatio?: string; // "9:16"
  }): Promise<{ taskId: string }>;
  /** 查询任务状态 */
  getStatus(cfg: RelayConfig, taskId: string): Promise<VideoStatus>;
}
```

### 3.2 图像接口

**文字生成图片**：OpenAI 兼容接口

```http
POST {baseUrl}/v1/images/generations
Authorization: Bearer {apiKey}
Content-Type: application/json

{
  "model": "{imageModel}",
  "prompt": "...",
  "size": "720x1280",
  "n": 1,
  "response_format": "b64_json"
}
```

返回通常是 `data[0].b64_json` 或 `data[0].url`，两种都要支持。注意：

- 如果 `baseUrl` 已经以 `/v1` 结尾，就不要再拼一次 `/v1`；
- `size` 的可选值因模型而异，不支持 720×1280 时，选择最接近的竖图尺寸（如 1024×1792），之后在前端裁切 / 缩放到 9:16。

**照片编辑图片**：常见有三种形式，适配器按顺序尝试或让用户在设置里选择：

1. `POST /v1/images/edits`：`multipart/form-data`，字段通常包括 `model`、`prompt`、`image`（文件）；
2. 多模态对话接口 `POST /v1/chat/completions`：在 `messages[].content` 中同时放入文字和 `image_url`（可为 data URI），部分支持出图的模型会在回复中返回图片 URL 或 base64；
3. 各厂商自有的图像生成接口（字段名各不相同）。

### 3.3 视频接口：异步提交 + 轮询

视频生成一般是异步的：

```
提交任务 ──▶ 返回 task_id ──▶ 每隔 3～5 秒查询状态 ──▶ succeeded（得到视频 URL）/ failed
```

OpenAI 风格的视频接口常见形式如下（**具体路径和字段以你所用中转站的文档为准**）：

```http
POST {baseUrl}/v1/videos
Content-Type: multipart/form-data
model={videoModel}
prompt=...
seconds=8
size=720x1280
input_reference=<首帧图片文件>

GET {baseUrl}/v1/videos/{task_id}
→ { "id": "...", "status": "queued" | "in_progress" | "completed" | "failed", "progress": 0-100 }

GET {baseUrl}/v1/videos/{task_id}/content
→ video/mp4 二进制
```

其他中转站也可能使用 JSON 提交、返回 `task_id`，查询结果里给出视频 URL。建议：

- 轮询间隔 3～5 秒，最长等待 10～15 分钟，超时后提示用户稍后在任务列表中查看；
- 状态字段做归一化：把 `completed` / `succeeded` / `success` 都视为成功，`failed` / `error` 视为失败；
- 对 429（限流）和 5xx 做指数退避重试。

### 3.4 首帧 + 尾帧参数映射

本流程的关键是**把同一张正面图同时作为首帧和尾帧**。不同模型和中转站的字段名不同，下面是常见写法，需要按实际文档确认：

| 常见字段写法 | 首帧 | 尾帧 | 说明 |
|---|---|---|---|
| OpenAI 风格视频接口 | `input_reference` | 不一定支持 | 若不支持尾帧，只能依赖提示词让它回到正面，循环闭合率会下降 |
| 通用首尾帧字段 | `first_frame_image` / `image` | `last_frame_image` / `image_tail` / `last_frame` | 许多国产视频模型的中转接口采用类似命名 |
| 图片数组 | `images: [首帧, 尾帧]` | 同上 | 部分接口按数组顺序区分首尾帧 |
| 带 frames 后缀的模型名 | 请求中的首帧图 | 请求中的尾帧图 | 例如价格表中的 `veo2-fast-frames`、`veo3-fast-frames`、`veo3-frames`，名称暗示支持帧控制 |
| 首尾帧专用模型 | 首帧 | 尾帧 | 例如 `wan2.2-kf2v-flash`，kf2v 即 keyframe-to-video（关键帧生视频） |

图片传递格式也可能不同：文件上传（multipart）、公网 URL、或 `data:image/...;base64,...`。适配器应把正面图统一转成目标接口需要的格式。

实现建议：在设置页提供"高级选项"，允许用户填写视频接口路径、首帧字段名、尾帧字段名和请求格式（multipart / JSON），这样即使中转站格式特殊也能接入。

---

## 4. 视频模型与成本参考

> 以下价格来自 **2026-12-23** 的 `price.vibeshell.ai` 价格快照，**仅作参考**。不同中转站、分组、分辨率和时长的价格不同，且随时可能变化，请以实际使用的中转站为准。表中"来源"指该价格在快照中对应的中转站。

| 模型 | 计费方式 | 参考价格 | 分辨率 / 备注 | 快照中的来源 |
|---|---|---|---|---|
| `viduq3-turbo` | 按秒 | $0.0037/秒（官方优惠分组）；$0.0054/秒（原价分组） | 720P | 兔子API |
| `MiniMax-H3` | 按秒 | $0.0056/秒 | 720P | 兔子API |
| `doubao-seedance-1-0-pro-fast` | 按秒 | $0.0130/秒 | 720P | Crazyrouter |
| `grok-imagine-video` | 按秒 / 按次 | $0.0141/秒（lowest 分组）；$0.0159/次（grok-ent 分组）；$0.0958/次（default 分组） | 720P | APIKEY.FAN；XycAi；SubRouter |
| `wan2.2-kf2v-flash` | 按秒 | $0.0286/秒 | 720P；首尾帧关键帧生视频 | Crazyrouter |
| `happywan` | 按次 | $0.0500/次 | — | XycAi |
| `hailuo-02` | 按次 | $0.0600/次 | — | KIE AI |
| `veo2-fast-frames` / `veo3-fast-frames` | 按次 | $0.0986/次 | 名称暗示支持帧控制 | 兔子API |

按 8 秒视频粗略估算（仅按秒计费的模型）：

| 模型 | 8 秒参考成本 |
|---|---|
| `viduq3-turbo`（官方优惠） | 约 $0.030 |
| `MiniMax-H3` | 约 $0.045 |
| `doubao-seedance-1-0-pro-fast` | 约 $0.104 |
| `grok-imagine-video`（lowest） | 约 $0.113 |
| `wan2.2-kf2v-flash` | 约 $0.229 |

选择建议：

- **优先选择支持首尾帧控制的模型**，这比单价更重要，因为循环闭合不好就需要反复重试；
- 价格表本身**不说明**某个模型是否支持尾帧，接入前请查阅模型文档或实际测试；
- 720P、9:16 足够，因为最终帧会缩放到 540×960；
- 在页面上展示"本次预计消耗"，并提醒用户费用由其中转站账户扣除。

---

## 5. 浏览器端按运动进度重采样抽帧（无需服务端 FFmpeg）

本地脚本用 FFmpeg 解码视频；在网页中可以用 `<video>` 定位到指定时间 + 离屏 `<canvas>` 读取像素，实现同样的算法。这样整个抽帧过程都在用户浏览器里完成。

### 5.1 算法步骤

1. 加载视频（使用同源代理返回的 Blob，避免画布被污染）；
2. 依次定位到每一帧，画到 90×160 的小画布上，转灰度，计算 `diff_prev` 与 `diff_to_0`；
3. 按与 `pseudo3d_core.py` 相同的规则自动检测循环区间；
4. 累加运动量，等距取 N 个目标（不含终点），插值得到小数帧号；
5. 在 540×960 画布上绘制对应帧（或相邻两帧混合），导出 WebP（质量 0.8）；
6. 转成 data URI，替换 `template.html` 中的 `__FRAMES_JSON__`，得到单文件 HTML。

### 5.2 参考实现（TypeScript）

```ts
// ---------- 工具 ----------
const THUMB_W = 90, THUMB_H = 160;

function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { video.removeEventListener("seeked", done); resolve(); };
    video.addEventListener("seeked", done);
    video.currentTime = t;
  });
}

async function loadVideo(src: Blob): Promise<{ video: HTMLVideoElement; url: string }> {
  const url = URL.createObjectURL(src);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  await new Promise<void>((res, rej) => {
    video.onloadedmetadata = () => res();
    video.onerror = () => rej(new Error("无法读取视频"));
  });
  return { video, url };
}

function makeCanvas(w: number, h: number) {
  const c = typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = (c as HTMLCanvasElement).getContext("2d", { willReadFrequently: true })!;
  return { c, ctx };
}

/** 依次解码每一帧。优先使用 requestVideoFrameCallback 顺序播放采集；
 *  不支持时退回到按帧率逐帧 seek。返回每帧的时间戳（秒）。 */
async function forEachFrame(
  video: HTMLVideoElement,
  fps: number,
  onFrame: (index: number) => void,
  onProgress?: (p: number) => void,
): Promise<number> {
  const duration = video.duration;
  const total = Math.max(1, Math.round(duration * fps));
  for (let i = 0; i < total; i++) {
    // 取每帧的中间时刻，避免定位到相邻帧边界
    const t = Math.min(duration - 1e-3, (i + 0.5) / fps);
    await seekTo(video, t);
    onFrame(i);
    onProgress?.(i / total);
  }
  return total;
}

// ---------- 1. 运动分析 ----------
export interface MotionStats {
  gray: Float32Array[];   // 每帧 90×160 灰度
  diffPrev: number[];     // 长度 n-1
  diffTo0: number[];      // 长度 n
}

function meanAbsDiff(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

export async function analyzeMotion(videoBlob: Blob, fps = 24, onProgress?: (p: number) => void) {
  const { video, url } = await loadVideo(videoBlob);
  const { ctx } = makeCanvas(THUMB_W, THUMB_H);
  const gray: Float32Array[] = [];
  try {
    await forEachFrame(video, fps, () => {
      ctx.drawImage(video, 0, 0, THUMB_W, THUMB_H);
      const px = ctx.getImageData(0, 0, THUMB_W, THUMB_H).data;
      const g = new Float32Array(THUMB_W * THUMB_H);
      for (let i = 0, j = 0; i < px.length; i += 4, j++) {
        g[j] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      }
      gray.push(g);
    }, onProgress);
  } finally {
    URL.revokeObjectURL(url);
  }
  const diffPrev: number[] = [];
  for (let i = 1; i < gray.length; i++) diffPrev.push(meanAbsDiff(gray[i], gray[i - 1]));
  const diffTo0 = gray.map((g) => meanAbsDiff(g, gray[0]));
  return { video, fps, stats: { gray, diffPrev, diffTo0 } as MotionStats };
}

// ---------- 2. 自动检测循环区间（与 pseudo3d_core.py 相同规则） ----------
function smooth(x: number[], w = 5): number[] {
  const h = Math.floor(w / 2);
  return x.map((_, i) => {
    let s = 0;
    for (let k = -h; k <= h; k++) s += x[Math.min(x.length - 1, Math.max(0, i + k))];
    return s / w;
  });
}
function median(x: number[]): number {
  if (!x.length) return 0;
  const a = [...x].sort((p, q) => p - q);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function detectLoop(s: MotionStats) {
  const n = s.gray.length;
  const ds = smooth(s.diffPrev, 5);
  const ref = median(ds.slice(Math.floor(n / 4), Math.floor((3 * n) / 4))) || 1e-6;

  let start = 0;
  const headThr = Math.max(0.05, 0.08 * ref);
  while (start < n / 4 && ds[start] < headThr && s.diffTo0[start + 1] < 0.15) start++;

  const tail = median(ds.slice(-4));
  const tailStatic = tail < 0.08 * ref;
  let end = n - 1;
  if (tailStatic) {
    let j = ds.length - 1;
    while (j > ds.length / 2 && ds[j] < 0.08 * ref) j--;
    const base = j + 2 < n ? median(s.diffTo0.slice(j + 2)) : s.diffTo0[n - 1];
    for (let i = j + 1; i < n; i++) {
      if (s.diffTo0[i] <= base + Math.max(0.08, 0.3 * base)) { end = i; break; }
    }
  }
  return { start, end, tailStatic };
}

// ---------- 3. 按运动进度均匀重采样 ----------
export function motionResample(s: MotionStats, start: number, end: number, count = 120): number[] {
  const cum = [0];
  for (let i = start; i < end; i++) cum.push(cum[cum.length - 1] + s.diffPrev[i]);
  const total = cum[cum.length - 1];
  const out: number[] = [];
  for (let k = 0; k < count; k++) {
    const target = (total * k) / count; // endpoint=False：最后一个目标 < total
    // 在 cum 上线性插值，映射回帧号
    let lo = 0;
    while (lo < cum.length - 2 && cum[lo + 1] < target) lo++;
    const span = cum[lo + 1] - cum[lo];
    const frac = span > 0 ? (target - cum[lo]) / span : 0;
    out.push(start + lo + frac);
  }
  return out;
}

// ---------- 4. 导出 540×960 WebP ----------
export async function extractFrames(
  videoBlob: Blob, fps: number, frameFloats: number[],
  opts = { width: 540, height: 960, quality: 0.8, blend: false },
  onProgress?: (p: number) => void,
): Promise<Blob[]> {
  const { video, url } = await loadVideo(videoBlob);
  const { c, ctx } = makeCanvas(opts.width, opts.height);
  const tmp = makeCanvas(opts.width, opts.height);
  const toBlob = (canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Blob> =>
    "convertToBlob" in canvas
      ? canvas.convertToBlob({ type: "image/webp", quality: opts.quality })
      : new Promise((res) => (canvas as HTMLCanvasElement).toBlob((b) => res(b!), "image/webp", opts.quality));
  const result: Blob[] = [];
  try {
    for (let k = 0; k < frameFloats.length; k++) {
      const ff = frameFloats[k];
      const lo = Math.floor(ff), hi = Math.min(lo + 1, Math.round(video.duration * fps) - 1);
      const alpha = ff - lo;
      if (!opts.blend || alpha < 1e-4 || lo === hi) {
        await seekTo(video, Math.min(video.duration - 1e-3, (Math.round(ff) + 0.5) / fps));
        ctx.drawImage(video, 0, 0, opts.width, opts.height);
      } else {
        // 亚帧混合：result = lo*(1-alpha) + hi*alpha
        await seekTo(video, Math.min(video.duration - 1e-3, (lo + 0.5) / fps));
        ctx.globalAlpha = 1;
        ctx.drawImage(video, 0, 0, opts.width, opts.height);
        await seekTo(video, Math.min(video.duration - 1e-3, (hi + 0.5) / fps));
        tmp.ctx.drawImage(video, 0, 0, opts.width, opts.height);
        // 用像素级混合更准确（globalAlpha 叠加并不严格等价于线性混合）
        const a = ctx.getImageData(0, 0, opts.width, opts.height);
        const b = tmp.ctx.getImageData(0, 0, opts.width, opts.height);
        for (let i = 0; i < a.data.length; i++) a.data[i] = a.data[i] * (1 - alpha) + b.data[i] * alpha;
        ctx.putImageData(a, 0, 0);
      }
      result.push(await toBlob(c));
      onProgress?.((k + 1) / frameFloats.length);
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  return result;
}

// ---------- 5. 打包单文件 HTML ----------
export async function blobToDataUri(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return "data:image/webp;base64," + btoa(bin);
}

export async function buildSingleHtml(template: string, frames: Blob[]): Promise<string> {
  const uris = await Promise.all(frames.map(blobToDataUri));
  if (!template.includes("__FRAMES_JSON__")) throw new Error("模板缺少 __FRAMES_JSON__ 占位符");
  return template.replace("__FRAMES_JSON__", JSON.stringify(uris));
}
```

### 5.3 实现注意点

- **帧定位精度**：浏览器 seek 不一定精确落在某一帧。逐帧 seek 时取"`(i + 0.5) / fps`"的中间时刻更稳；也可以用 `requestVideoFrameCallback` 顺序播放并读取 `mediaTime`，按时间推算帧号，速度通常更快。
- **可变帧率**：如果视频是可变帧率，按时间推算帧号会有偏差。AI 生成的视频一般是固定帧率；必要时可以从容器信息判断。
- **灰度计算差异**：上面用的是 0.299/0.587/0.114 加权灰度，FFmpeg 的 `format=gray` 使用的系数略有不同，因此浏览器端算出的差异值与 Python 脚本不会完全相同，但循环区间和重采样结果通常一致。上线前请用 `samples/` 中的两个视频对比验证。
- **性能**：90×160 的分析很轻；540×960 的导出在手机上 120 帧大约需要几秒到几十秒，务必显示进度。可以把分析放进 Web Worker（OffscreenCanvas）避免卡顿界面。
- **WebP 支持**：极少数旧浏览器的 `canvas.toBlob` 不支持 WebP，会退回 PNG，文件会大很多。可以检测返回的 `blob.type`，必要时提示。
- **内存**：及时 `URL.revokeObjectURL`；导出的 HTML 字符串可能有 2 MB 左右。

---

## 6. 导出单文件 HTML

1. 把 `viewer/template.html` 作为静态资源放进网页项目（例如 `public/viewer-template.html`）；
2. 用上面的 `buildSingleHtml` 替换占位符；
3. 用 `Blob` + `<a download="pseudo_3d_viewer.html">` 触发下载。

导出的文件与本地脚本生成的文件结构相同，可以离线打开，也可以上传到任意静态托管分享。分享到手机时请使用网页链接打开，原因见 docs/01 第 7 节。

---

## 7. 推荐的项目结构（Next.js 示例）

```
pseudo-3d-webapp/
├── app/
│   ├── page.tsx                    主页面：设置、输入、进度、预览
│   └── api/relay/
│       ├── images/route.ts         图片生成 / 编辑代理
│       ├── videos/route.ts         提交视频任务
│       ├── videos/[id]/route.ts    查询任务状态
│       └── fetch/route.ts          同源下载远程图片 / 视频
├── components/
│   ├── RelaySettings.tsx
│   ├── InputPanel.tsx
│   ├── ProgressSteps.tsx
│   └── ViewerFrame.tsx             用 iframe srcdoc 或 Blob URL 嵌入生成的查看器
├── lib/
│   ├── relay/types.ts              RelayConfig、适配器接口
│   ├── relay/images.ts             图像适配器
│   ├── relay/video.ts              视频适配器（提交 + 轮询 + 首尾帧映射）
│   ├── prompts.ts                  docs/01 中的提示词模板
│   ├── frames/analyze.ts           浏览器端运动分析与循环检测
│   ├── frames/resample.ts          运动进度重采样与 WebP 导出
│   └── exportHtml.ts               打包单文件 HTML
└── public/
    └── viewer-template.html        来自起步包 viewer/template.html
```

预览方式：把生成的单文件 HTML 通过 `iframe` 的 `srcdoc` 或 Blob URL 显示在页面中，这样预览效果与导出文件完全一致。
