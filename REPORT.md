# Mawari 视频后处理性能优化实施报告（iOS Safari 优先）

> 部署：Cloudflare Pages 项目 `mawari-git` 已接入 GitHub（`haskaomni/mawari`，生产分支 `main`），push 即自动构建（`npm run build`，产物 `dist/`）。

本报告对应 `TASKS_v2.md` 的全部 P0 必选项改造与验证结果，覆盖「分析运动 → 抽帧 → 编码 → 入库」后处理主链路。本次改动严格限定在 `src/` 目录下，未新增运行时依赖，未改动公开 API 签名与现有 33 项测试语义。

---

## 一、改动文件清单

### 新增源码模块
| 文件 | 职责与核心导出 |
| :--- | :--- |
| `src/lib/videoFramePump.ts` | 纯逻辑与 DOM 适配分离的单遍顺序解码模块：`buildDecodePlan`（升序去重 + 原下标映射，支持 `reverseSpin` 降序回填）、`pumpFrames`（1× 播放 + `requestVideoFrameCallback`、`tolerance ≤ 1/(2*fps)`、同一 `mediaTime` 仅回调/绘制一次、严格单调性校验、1.5× 时长超时与 rAF 兜底清理）、`seekTo`（3.5s 超时抛错不再静默 resolve）、`mountHiddenVideo` / `releaseVideoResource`（隐藏 1×1 DOM 容器挂载与彻底卸载硬件解码器） |
| `src/lib/perfMetrics.ts` | 轻量性能埋点：`startPerfMeasure` / `isPerfLoggingEnabled`，记录 `performance.mark/measure`（`mawari:video-analyze`、`mawari:frame-extract`、`mawari:frame-encode`、`mawari:vault-save`），仅当 URL 查询参数含 `perf=1` 时通过 `console.info` 输出汇总（帧数、耗时、格式、总字节） |

### 修改源码模块
| 文件 | 主要改动 |
| :--- | :--- |
| `src/lib/motionAnalyzer.ts` | 新增流式累积器 `createMotionStatsAccumulator`（仅保留第 0 帧、上一帧和 ≤30 帧水平旋转抽样，复用缓存计算 `diffPrev` / `diffTo0`）；完整保留 `computeMotionStats` 原实现、输出字段与统计语义 |
| `src/lib/frameExtractor.ts` | 1. `loadVideoFromBlob(src, signal?)`：配置 `muted` / `playsInline` / `webkit-playsinline` 并挂载隐藏容器，等待 `loadeddata`（`readyState ≥ 2`）替代 `loadedmetadata`，增加 15s 加载超时与 `AbortSignal` 取消释放；<br>2. `analyzeVideoMotion`：接入 `pumpFrames` 单遍顺序分析 + `createMotionStatsAccumulator` 流式统计，失败自动整批回退 `seekTo`；仅灰度图画布显式传 `{ willReadFrequently: true }`；<br>3. `extractResampledFrames`：接入 `detectFrameEncodeFormat()`（WebP 探测 + iOS 降级 `image/jpeg`）、`canvasToFrameBlob`（JPEG 质量 `min(0.92, quality + 0.02)`，严禁输出 PNG）、双画布主线程乒乓编码流水线（并发上限 2，同一 `mediaTime` 复用同一 Blob）、`reverseSpin` 升序解码原下标回填；<br>4. `blend` 分支移除全帧 `getImageData` 与逐字节循环，改为 `prevCanvas` + `currCanvas` 两次 GPU `drawImage` + `globalAlpha` 叠化；<br>5. 结束/取消时全部临时 canvas 置 `width = 0; height = 0`，`<video>` 执行 `pause(); removeAttribute('src'); load();` 并移出 DOM + `revokeObjectURL` |
| `src/services/taskQueue.ts` | `withVideoDecoderLock` 支持 `AbortSignal`：排队前或排队中中止立即抛 `AbortError` 且不进入 `fn()`，同时通过 `prev.catch(() => {}).then(() => currentDone)` 链式尾指针保证后续排队任务仍严格等待前序解码器释放，不破坏互斥串行；在 `runAnalysisForTask` 与 `startExtractAndSave` 透传 `signal` |
| `src/services/vaultStorage.ts` | `saveAssetToVault` 将 `createThumbnailDataUrl` 恢复默认尺寸 `240×340`（不再传 `540×960`），`createThumbnailDataUrl` 结束后显式置零临时 canvas，并补充 `mawari:vault-save` 埋点（未改动 IndexedDB schema / `DB_VERSION`） |
| `src/utils/assetArchive.ts` | 新增 `getImageExtensionFromMime` 并统一应用于 `exportAssetBundleZip` 与 `exportVaultBackupZip`（含 `frames` 与 `frontBlob`），正确识别 `image/jpeg` 为 `.jpg` 并完整兼容旧 `.webp` / `.png` 资产 |

### 新增与补充测试
| 文件 | 覆盖内容 |
| :--- | :--- |
| `src/lib/__tests__/videoFramePump.test.ts` | 新增 12 项：`buildDecodePlan` 乱序/去重/`reverseSpin` 降序与边界；`pumpFrames` 单 `mediaTime` 单次 `drawImage`、多目标命中与原下标回填、重复 `mediaTime` 去重、`playbackRate=1`、清理监听/rVFC；无 rVFC / `play()` reject / 1.5× 时长超时 / 非单调时间戳 / 漏帧回退与 `AbortSignal` 取消；`seekTo` 超时抛错与 `releaseVideoResource` 释放校验 |
| `src/lib/__tests__/frameExtractor.test.ts` | 新增 13 项：`detectFrameEncodeFormat` 探测 PNG 降级 JPEG；`mapFrameEncodeQuality` 与 `canvasToFrameBlob` 绝不输出 PNG（WebP 静默 PNG 自动转 JPEG，JPEG 失败/PNG 抛错）；`loadVideoFromBlob` 等 `loadeddata` 与中止释放；`extractResampledFrames` 单遍 pump + `reverseSpin` + 重复帧 Blob 复用 + 并发上限 ≤2 + 无 `willReadFrequently` + canvas/video 释放；无 rVFC / `play()` reject 回退 `seekTo`（spy 断言）；`blend` 分支不调用 `getImageData`（pump 与 seek 路径双 spy 断言）；`analyzeVideoMotion` 单遍 pump 与回退；`perfMetrics` `perf=1` 开关与 mark/measure 校验 |
| `src/lib/__tests__/motionAnalyzer.test.ts` | 保留原 7 项，新增 1 项：验证 144 帧流式 `createMotionStatsAccumulator`（复用单份 scratch buffer，抽样 ≤30 帧）与全量 `computeMotionStats` 输出完全一致 |
| `src/services/__tests__/taskQueue.test.ts` | 保留原 2 项，新增 2 项：`withVideoDecoderLock` 预中止与排队中中止不执行 `fn()`，且不破坏后续任务互斥串行 |
| `src/utils/__tests__/assetArchive.test.ts` | 新增 2 项：`getImageExtensionFromMime` 映射及 `exportVaultBackupZip` 实际 ZIP 内 `.jpg` / `.webp` 文件名校验 |

---

## 二、每项收益估算与依据

| 改造项 | 优化前现状 | 优化后机制 | 预计收益与依据 |
| :--- | :--- | :--- | :--- |
| **1. WebP 探测 + iOS 降级 JPEG（严禁 PNG）** | `canvas.toBlob('image/webp')` 在 iOS Safari 100% 静默回退为无损 `image/png`，120 帧 540×960 体积达 **50–140MB** | 1×1 canvas 探测 + `canvasToFrameBlob` 兜底检查，iOS 主路径输出 `image/jpeg`（quality `0.8 → 0.82`，上限 `0.92`），绝不产出 PNG | **120 帧总体积降至 ~4–6MB（降幅 >90%）**；单帧编码耗时降 60–80%；IndexedDB 单次写入从 5–15s 降至 <0.5s；直接消除入库阶段的大体积 OOM 主因 |
| **2. 单遍 rVFC 顺序解码（分析 + 抽帧共用）** | 分析 144–360 次 `seekTo` + 抽帧 120 次 `seekTo`，共 **264–480 次**解码管线 flush（iOS 单次 seek 80–250ms） | `buildDecodePlan` 升序去重 + `pumpFrames` 1× 顺序播放单遍采集，rVFC 每次 `mediaTime` 仅 `drawImage` 一次，重复目标直接复用同一 Blob；`reverseSpin` 升序解完按原下标回填 | 6s 24fps 视频的分析 + 抽帧由 **25–60s 降至约 12–15s**（两遍 1× 实时顺序播放 + 极低开销），且裁尾/超采样场景下因重复帧复用可再省 10–25% 编码量；任意不兼容条件自动回退精确 `seekTo` |
| **3. 主线程双画布乒乓编码流水线（并发 ≤2）** | 逐帧串行 `await toBlob()` 后再推进下一帧；不适合在 iOS 用 Worker/OffscreenCanvas（无 WebP 支持且增 IOSurface 显存峰值） | 两张复用 canvas 交替绘制，`toBlob` 异步后台编码不阻塞下一帧推进，通过 2 槽位信号量严格限制并发 ≤2 | 解码与编码充分重叠，避免主线程等待单帧编码完成才继续；同时将工作画布峰值显存稳定控制在 **2 × 540×960×4B ≈ 4MB** |
| **4. 去掉默认 `willReadFrequently` + Canvas/Video 彻底释放** | `makeCanvas` 无条件 `{ willReadFrequently: true }` 强制默认抽帧走 CPU 软件画布与 GPU→CPU 回读；`<video>` 只做 `revokeObjectURL`，未释放 VideoToolbox 实例 | 仅 `analyzeVideoMotion` 灰度 `getImageData` 传 `true`；抽帧/预览/blend 走 GPU 画布；结束后所有 canvas 置 `0×0`，video 执行 `pause(); removeAttribute('src'); load();` 并移出 DOM | 消除默认路径每帧 540×960 GPU→CPU 读回；避免连续处理多个视频后触发 iOS VideoToolbox 硬件解码器配额耗尽或 Canvas 显存泄漏 |
| **5. `blend` 分支改 GPU `globalAlpha` 叠化** | 开启子帧混合时每帧 2 次 seek + 2 次 540×960 `getImageData` + 207 万次字节混合循环 + `putImageData` | 单遍顺序解码配合 `prevCanvas` / `currCanvas`，用两次 `drawImage` + `globalAlpha` 在 GPU 完成等价混合（零 `getImageData`） | 开启 `blendSubframes` 时每帧省 20–60ms CPU 与 ~8MB 临时 `ImageData` 缓冲，120 帧省 3–7s，消除主线程长任务卡死 |
| **6. `analyzeVideoMotion` 流式运动统计** | 全量缓存最多 360 帧 `Float32Array(90×160)`（峰值 **~20.7MB**） | `createMotionStatsAccumulator` 仅保留第 0 帧、上一帧 + ≤30 帧抽样，单块 scratch 缓冲流式累加 `diffPrev`/`diffTo0` | 分析阶段灰度缓冲峰值由 **~20.7MB 降至 ~1.78MB（降幅 >91%）**，且输出与 `computeMotionStats` 完全一致 |
| **7. 取消语义 + 首帧就绪 + 缩略图瘦身 + 观测** | 排队取消后仍继续 `loadVideoFromBlob` 甚至执行 `fn()`；`loadedmetadata` 阶段可能无首帧、`seekTo` 超时静默采黑帧；`meta` 存 540×960 缩略图 | `withVideoDecoderLock` 与 `loadVideoFromBlob` 响应 `AbortSignal`；等待 `loadeddata`、`seekTo` 超时抛错；`saveAssetToVault` 缩略图改回 `240×340`；`?perf=1` 汇总输出 | 取消即刻释放资源；杜绝静默黑帧；`STORE_META` 列表全量读取的缩略图体积下降 ~75%；真机开启 `?perf=1` 可直接观测各阶段实测耗时与字节数 |

---

## 三、iOS Safari 与桌面浏览器行为差异

1. **帧输出格式（WebP vs JPEG）**
   - **桌面 Chrome / Edge / Firefox**：`detectFrameEncodeFormat()` 返回 `'image/webp'`，输出 `image/webp`（quality 按配置值，如 `0.8`），ZIP 导出为 `.webp`。
   - **iOS Safari（含 iPadOS WebKit）**：Canvas 不支持 WebP 编码，`toDataURL('image/webp')` 返回 PNG 前缀，自动降级为 `'image/jpeg'`（quality 自动映射为 `min(0.92, quality + 0.02)`，如 `0.8 → 0.82`），ZIP 导出为 `.jpg`；即使极端环境下 `toBlob('image/webp')` 静默产出 PNG，`canvasToFrameBlob` 也会二次拦截并改用 JPEG，绝不落盘 PNG 帧。
2. **单遍 rVFC 播放与自动播放/低电量策略**
   - **隐藏 DOM 容器**：iOS Safari 对未挂载 DOM 的离屏 `<video>` 常出现 `requestVideoFrameCallback` 不回调或抓黑帧，因此在 `loadVideoFromBlob` 中强制设置 `muted`、`playsInline`、`webkit-playsinline` 并挂载于 `1×1` 透明 `position:fixed; opacity:0; pointer-events:none` 容器中，结束后立即移除。
   - **低电量模式 / 后台异步无手势**：iPhone 开启低电量模式或轮询结束自动触发 `analyzeVideoMotion` 时，`video.play()` 可能 reject `NotAllowedError`；此时 `pumpFrames` 立即返回 `{ ok: false, reason: 'play-rejected' }` 并整批回退至精确 `seekTo` 路径（仍享受 JPEG 降级、去重复用、双画布乒乓流水线与零 `getImageData` 收益）。
   - **锁屏 / 切后台暂停**：若播放中途被系统挂起导致 1.5× 时长内未覆盖全部目标，timeout / rAF 兜底会暂停视频、清理全部监听并回退至 `seekTo`。
   - **老版本 Safari（< 15.4 无 rVFC）**：直接识别 `no-rvfc` 回退至 `seekTo`，不尝试 `play()`。
3. **硬件解码器与 Canvas 显存配额**
   - iOS VideoToolbox 并行解码器实例与 WebKit 全局 Canvas 显存配额远比桌面紧张。本次改造确保每个 `<video>` 用完都执行 `pause(); removeAttribute('src'); load();` + DOM 移除 + `revokeObjectURL`，且所有临时 canvas 在 `finally` 中置零 `width = 0; height = 0`，避免连续操作多个角色后黑屏或 Jetsam 闪退。
4. **首帧就绪时机**
   - iOS Safari 在 `loadedmetadata` 时 `readyState` 常仍为 `1`（无首帧像素），改为等待 `loadeddata`（`readyState ≥ 2`）确保进入泵/seek 前首帧已解码。

---

## 四、自检验证结果

- **`npx tsc --noEmit`**：通过（0 错误）
- **`npx vitest run`**：通过，**9 个测试文件、66 项测试全部通过**（原有 33 项未改语义 + 新增 33 项）
- **`npm run build`**：通过（Vite 生产构建成功，输出 `dist/`）

### 复核时发现并修复的两个真实缺陷（原实现会导致优化在真机上完全不生效）

1. **rVFC 命中原实现用固定容差，真实 MP4 上必然 100% 回退**
   - 实测 `samples/realistic/woman_360.mp4`：`duration=8.041667`，首帧 `mediaTime = 1/24`，即 PTS 序列是 `(i+1)/24` 而不是 `i/24`。
   - 原实现按 `i/fps` 作为目标时刻、容差 `0.5/fps`，偏差恰好在容差边界上 → 首个目标即判定 `missed-target`，分析和抽帧全部退回旧的逐帧 seek 慢路径（等于没优化）。
   - 修复：`pumpFrames` 改为**按视频帧号匹配**——以第一帧 `mediaTime` 为锚点（`rel = round((mediaTime - anchor) * fps)`），目标计划先按 `round(time * fps)` 合并成帧桶再做严格等号匹配；错过播放时机的帧不再整批失败，而是记录到 `missing`，由调用方只对这些帧做精确 seek 补齐。另加 `probeFirstFramePts()` 直接读第 0 帧 PTS，实测返回 `0.041667`。

2. **seek 路径与泵路径帧号错位 1 帧**
   - 原 seek 时间用 `(k + 0.5) / fps`，忽略 MP4 首帧 PTS 偏移。实测对比（同视频、同编码参数、目标帧 10–15）：`seek(k)` 拿到的画面等于 `pump(k-1)`。
   - 修复：seek 时间统一为 `pts0 + (k + 1.5) / fps`（`pts0` 来自 `probeFirstFramePts()`，泵路径用实测锚点 `pumpResult.pts0`）。修复后再对比：`seek(k)` 与 `pump(k)` 逐帧一致。

### Chrome 实测（headless，`woman_360.mp4`，120 帧、540×960、quality 0.8）

| 路径 | 耗时 | 输出 |
| --- | --- | --- |
| 旧逐帧 seek | 36–41s | 120 帧，约 1.25MB（webp） |
| 新单遍 rVFC 泵 | 8–11s | 120 帧，约 1.25MB，逐帧哈希与 seek 路径 114–117/120 相同（差异为临界帧，无系统性错位） |

> 约 **4×** 加速；Chrome 的 seek 比 iOS Safari 快得多，iOS 上原路径 25–60s 的代价更大，预计收益更高。iOS 真机仍待验证（WebP→JPEG 降级已由单测覆盖，实测帧体积需真机确认）。

---

## 五、后续待办（按 `TASKS_v2.md` 明确暂不做，另立任务）

以下项目本次严格未纳入实施范围，建议作为下一阶段优化项排期推进：

1. **IndexedDB Schema 拆分与连接自愈**
   - 升级 `DB_VERSION`（2 → 3），拆分 `STORE_PAYLOAD` 中的封面与帧分块存储，消除 `loadVaultCoverUrl` 反序列化整套 120 帧 + 原 MP4 的藏馆加载瓶颈，并支持分批短事务提交；
   - 为 `openDb` 增加 `db.onclose` / `db.onversionchange` 自动重连，修复 iOS Safari 切后台回收连接后 `InvalidStateError`；
   - `saveUploadDraft` / `saveGeneratedPortrait` 改用 `createdAt` 索引游标淘汰，替代 `readwrite` 事务中的全表 `getAll()`。
2. **`Stage3DViewport` 展台帧加载波次与内存回收**
   - 替换入库进展台 30ms 后一次性并发解码 119 帧 `new Image() + decode()`（iOS 上峰值 ~248MB RGBA 位图）为分波次限并发加载（优先第 0 帧与关键角）；
   - 为 `assetUrlPool` 增加 LRU 回收，后台入库不立即创建 120 个 ObjectURL；
   - 修正 `isMobileTouchDevice()` 对 iPadOS（`Macintosh` UA）的识别，防止去背缓存击穿 WebKit 显存池；优化 Safari 无 `requestIdleCallback` 时的去背预热调度。
3. **录制、抠图与主线程高频进度优化**
   - `stageRecorder.ts`：离屏缓存静态圆点背景（避免每帧重绘 1700+ `arc()`）、iOS 降级 `24fps / 4.5Mbps`、`recorder.onerror` 兜底；
   - `localMatting.ts`：`prepareStudioPortraitFromUpload` 去除未被消费的同步 PNG `toDataURL` 双编码、`flattenPortraitToPureWhite` 增加双轴尺寸上限防超宽图触及 iOS Canvas 4096/16.7M 限制、大像素 BFS 切片防长任务；
   - `taskQueue.ts`：高频帧进度回调触发 `patchTask` → `emit()` → `sessionStorage` 同步写入的节流（确保终态必达）；
   - 若未来需要进一步提速，可考虑合并 `analyzeVideoMotion` 与自动默认抽帧复用同一个 `<video>` 实例。
4. **任何 UI / 文案 / 帧尺寸 / 导出格式变更**
   - 本次未改动任何 UI、文案、540×960 帧尺寸或导出协议。
