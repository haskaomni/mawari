import type { RelayConfig, VideoResolution, VideoTaskState } from '../types/asset';
import { applyCorsProxy, normalizeRelayUrl } from './relayConfig';

const ACTIVE_TASK_STORAGE_KEY = 'spinatelier_active_video_task_v1';

export class CorsVideoDownloadError extends Error {
  readonly directUrl: string;
  constructor(directUrl: string, message?: string) {
    super(
      message ||
        '视频服务器未允许浏览器跨域读取该文件（CORS 限制）。请点击下方「直接下载 MP4」保存到本地后，再拖入下方区域即可完成抽帧！'
    );
    this.name = 'CorsVideoDownloadError';
    this.directUrl = directUrl;
  }
}

export interface StoredVideoTaskCheckpoint {
  taskId: string;
  prompt: string;
  seconds: number;
  createdAt: number;
  frontImagePreview?: string;
}

export function saveVideoTaskCheckpoint(cp: StoredVideoTaskCheckpoint | null): void {
  try {
    if (!cp) sessionStorage.removeItem(ACTIVE_TASK_STORAGE_KEY);
    else sessionStorage.setItem(ACTIVE_TASK_STORAGE_KEY, JSON.stringify(cp));
  } catch {
    // ignore
  }
}

export function loadVideoTaskCheckpoint(): StoredVideoTaskCheckpoint | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_TASK_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as StoredVideoTaskCheckpoint) : null;
  } catch {
    return null;
  }
}

function buildAuthHeaders(cfg: RelayConfig, json = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (cfg.apiKey.trim()) {
    headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  }
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function buildReadableError(status: number, rawBody: string, fallback: string): string {
  let serverMsg = '';
  try {
    const parsed = JSON.parse(rawBody);
    serverMsg =
      parsed?.error?.message ||
      parsed?.error ||
      parsed?.message ||
      parsed?.detail ||
      '';
    if (typeof serverMsg !== 'string') serverMsg = JSON.stringify(serverMsg);
  } catch {
    serverMsg = rawBody.slice(0, 220).trim();
  }

  if (status === 401 || status === 403) {
    return `API Key 无效或无权限（HTTP ${status}）${serverMsg ? `：${serverMsg}` : ''}`;
  }
  if (status === 402) {
    return `中转站账户余额或额度不足（HTTP 402）${serverMsg ? `：${serverMsg}` : ''}`;
  }
  if (status === 404) {
    return `接口路径或模型不存在（HTTP 404），请检查 Base URL 与模型 ID${serverMsg ? `：${serverMsg}` : ''}`;
  }
  if (status === 429) {
    return `请求过于频繁或触发并发上限（HTTP 429），请稍后重试${serverMsg ? `：${serverMsg}` : ''}`;
  }
  if (status >= 500) {
    return `中转站服务端错误（HTTP ${status}）${serverMsg ? `：${serverMsg}` : ''}`;
  }
  return serverMsg ? `${fallback}（HTTP ${status}）：${serverMsg}` : `${fallback}（HTTP ${status}）`;
}

function isLikelyCorsOrNetworkError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return false;
  return err.name === 'TypeError' || /failed to fetch|networkerror|load failed|cors/i.test(err.message);
}

function wrapNetworkError(err: unknown, context: string): Error {
  if (err instanceof Error && err.name === 'AbortError') return err;
  if (isLikelyCorsOrNetworkError(err)) {
    return new Error(
      `${context}失败：网络连接中断或目标中转站未开启浏览器 CORS 跨域头。可在「API 设置 → 高级选项」中填入自定义 CORS 代理前缀，或换用支持跨域的中转站。`
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('图片编码失败'));
    reader.readAsDataURL(blob);
  });
}

async function base64ToBlob(b64: string, mime = 'image/png'): Promise<Blob> {
  const clean = b64.includes(',') ? b64.split(',', 2)[1] : b64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

async function fetchImageUrlAsBlob(url: string, corsProxyUrl?: string, signal?: AbortSignal): Promise<Blob> {
  if (url.startsWith('data:')) {
    const res = await fetch(url);
    return res.blob();
  }
  const proxied = applyCorsProxy(url, corsProxyUrl);
  const res = await fetch(proxied, { signal });
  if (!res.ok) {
    throw new Error(`下载生成图片失败（HTTP ${res.status}）`);
  }
  return res.blob();
}

export interface RelayModelOption {
  id: string;
  ownedBy?: string;
}

export async function fetchRelayModels(
  cfg: RelayConfig,
  signal?: AbortSignal
): Promise<RelayModelOption[]> {
  if (!cfg.baseUrl.trim()) throw new Error('请先填写 Base URL');
  const url = applyCorsProxy(normalizeRelayUrl(cfg.baseUrl, '/v1/models'), cfg.corsProxyUrl);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: buildAuthHeaders(cfg, false),
      signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(buildReadableError(res.status, text, '获取模型列表失败'));
    }
    const json = JSON.parse(text);
    const list = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.models)
      ? json.models
      : [];
    return list
      .map((item: any) => ({
        id: String(item?.id || item?.name || '').trim(),
        ownedBy: item?.owned_by ? String(item.owned_by) : undefined,
      }))
      .filter((m: RelayModelOption) => Boolean(m.id))
      .sort((a: RelayModelOption, b: RelayModelOption) => a.id.localeCompare(b.id));
  } catch (err) {
    throw wrapNetworkError(err, '获取模型列表');
  }
}

export async function testRelayConnection(
  cfg: RelayConfig,
  signal?: AbortSignal
): Promise<{ ok: boolean; latencyMs: number; modelCount: number; message: string }> {
  if (!cfg.baseUrl.trim()) throw new Error('请先填写 Base URL');
  if (!cfg.apiKey.trim()) throw new Error('请先填写 API Key');
  const t0 = performance.now();
  const models = await fetchRelayModels(cfg, signal);
  const latencyMs = Math.round(performance.now() - t0);
  return {
    ok: true,
    latencyMs,
    modelCount: models.length,
    message: `连接成功（${latencyMs} ms），获取到 ${models.length} 个可用模型`,
  };
}

async function extractBlobFromChatPayload(
  payload: any,
  corsProxyUrl?: string,
  signal?: AbortSignal
): Promise<Blob | null> {
  const choices = Array.isArray(payload?.choices) ? payload.choices : [];
  for (const ch of choices) {
    const msg = ch?.message;
    if (!msg) continue;

    // 1. OpenRouter/Relay `message.images`
    if (Array.isArray(msg.images)) {
      for (const img of msg.images) {
        const url = img?.image_url?.url || img?.url;
        if (typeof url === 'string' && url) {
          return fetchImageUrlAsBlob(url, corsProxyUrl, signal);
        }
        if (typeof img?.b64_json === 'string' && img.b64_json) {
          return base64ToBlob(img.b64_json, img.mime_type || 'image/png');
        }
      }
    }

    // 2. Multimodal array content
    if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (part?.type === 'image_url' && typeof part?.image_url?.url === 'string') {
          return fetchImageUrlAsBlob(part.image_url.url, corsProxyUrl, signal);
        }
        if (part?.inline_data?.data) {
          return base64ToBlob(part.inline_data.data, part.inline_data.mime_type || 'image/png');
        }
        if (part?.inlineData?.data) {
          return base64ToBlob(part.inlineData.data, part.inlineData.mimeType || 'image/png');
        }
      }
    }

    // 3. Markdown or data-URI embedded in string content
    if (typeof msg.content === 'string') {
      const dataMatch = msg.content.match(/data:image\/[a-zA-Z0-9+.-]+;base64,[A-Za-z0-9+/=]+/);
      if (dataMatch) {
        return fetchImageUrlAsBlob(dataMatch[0], corsProxyUrl, signal);
      }
      const mdMatch = msg.content.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/);
      if (mdMatch?.[1]) {
        return fetchImageUrlAsBlob(mdMatch[1], corsProxyUrl, signal);
      }
      const urlMatch = msg.content.match(/https?:\/\/[^\s"'<>]+\.(?:png|jpg|jpeg|webp)(?:\?[^\s"'<>]*)?/i);
      if (urlMatch?.[0]) {
        return fetchImageUrlAsBlob(urlMatch[0], corsProxyUrl, signal);
      }
    }
  }
  return null;
}

async function extractBlobFromImagesPayload(
  payload: any,
  corsProxyUrl?: string,
  signal?: AbortSignal
): Promise<Blob | null> {
  const list = Array.isArray(payload?.data) ? payload.data : [];
  for (const item of list) {
    if (typeof item?.b64_json === 'string' && item.b64_json) {
      return base64ToBlob(item.b64_json, item.mime_type || 'image/png');
    }
    if (typeof item?.url === 'string' && item.url) {
      return fetchImageUrlAsBlob(item.url, corsProxyUrl, signal);
    }
  }
  return null;
}

async function callImagesGenerations(
  cfg: RelayConfig,
  model: string,
  prompt: string,
  signal?: AbortSignal
): Promise<Blob> {
  const url = applyCorsProxy(normalizeRelayUrl(cfg.baseUrl, '/v1/images/generations'), cfg.corsProxyUrl);
  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(cfg, true),
    body: JSON.stringify({
      model,
      prompt,
      size: '1024x1792',
      n: 1,
    }),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(buildReadableError(res.status, text, '文生图调用失败'));
  }
  const payload = JSON.parse(text);
  const blob = await extractBlobFromImagesPayload(payload, cfg.corsProxyUrl, signal);
  if (!blob) throw new Error('接口返回成功但未包含图片数据，请尝试切换图像接口模式为 Chat。');
  return blob;
}

async function callChatForImage(
  cfg: RelayConfig,
  model: string,
  prompt: string,
  refImageDataUrl?: string,
  signal?: AbortSignal
): Promise<Blob> {
  const url = applyCorsProxy(normalizeRelayUrl(cfg.baseUrl, '/v1/chat/completions'), cfg.corsProxyUrl);
  const content: any = refImageDataUrl
    ? [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: refImageDataUrl } },
      ]
    : prompt;

  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(cfg, true),
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content }],
      modalities: ['image', 'text'],
      stream: false,
    }),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(buildReadableError(res.status, text, '多模态出图调用失败'));
  }
  const payload = JSON.parse(text);
  const blob = await extractBlobFromChatPayload(payload, cfg.corsProxyUrl, signal);
  if (!blob) throw new Error('模型回复中未提取到图片，请确认该模型支持图像输出。');
  return blob;
}

async function callImagesEdits(
  cfg: RelayConfig,
  model: string,
  sourceBlob: Blob,
  prompt: string,
  signal?: AbortSignal
): Promise<Blob> {
  const url = applyCorsProxy(normalizeRelayUrl(cfg.baseUrl, '/v1/images/edits'), cfg.corsProxyUrl);
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  form.append('image', sourceBlob, 'input.png');
  form.append('size', '1024x1792');

  const res = await fetch(url, {
    method: 'POST',
    headers: buildAuthHeaders(cfg, false),
    body: form,
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(buildReadableError(res.status, text, '图像编辑接口调用失败'));
  }
  const payload = JSON.parse(text);
  const blob = await extractBlobFromImagesPayload(payload, cfg.corsProxyUrl, signal);
  if (!blob) throw new Error('图像编辑接口未返回有效图片。');
  return blob;
}

export async function generatePortrait(
  cfg: RelayConfig,
  prompt: string,
  signal?: AbortSignal
): Promise<Blob> {
  if (!cfg.baseUrl.trim() || !cfg.apiKey.trim()) {
    throw new Error('请先在右上角「API 设置」中填写中转站 Base URL 与 API Key。');
  }
  const model = cfg.imageModel.trim();
  if (!model) throw new Error('请在「API 设置」中填写图像生成模型 ID。');

  try {
    if (cfg.imageApiMode === 'images') {
      return await callImagesGenerations(cfg, model, prompt, signal);
    }
    if (cfg.imageApiMode === 'chat') {
      return await callChatForImage(cfg, model, prompt, undefined, signal);
    }
    // Auto mode: prefer /images/generations, fall back to /chat/completions if unsupported
    try {
      return await callImagesGenerations(cfg, model, prompt, signal);
    } catch (firstErr) {
      if (firstErr instanceof Error && firstErr.name === 'AbortError') throw firstErr;
      if (isLikelyCorsOrNetworkError(firstErr)) throw firstErr;
      return await callChatForImage(cfg, model, prompt, undefined, signal);
    }
  } catch (err) {
    throw wrapNetworkError(err, '生成正面全身图');
  }
}

export async function editPortrait(
  cfg: RelayConfig,
  sourceBlob: Blob,
  prompt: string,
  signal?: AbortSignal
): Promise<Blob> {
  if (!cfg.baseUrl.trim() || !cfg.apiKey.trim()) {
    throw new Error('请先在右上角「API 设置」中填写中转站 Base URL 与 API Key。');
  }
  const model = (cfg.imageEditModel || cfg.imageModel).trim();
  if (!model) throw new Error('请在「API 设置」中填写图像编辑模型 ID。');

  try {
    if (cfg.imageApiMode === 'images') {
      return await callImagesEdits(cfg, model, sourceBlob, prompt, signal);
    }
    const dataUrl = await blobToDataUrl(sourceBlob);
    if (cfg.imageApiMode === 'chat') {
      return await callChatForImage(cfg, model, prompt, dataUrl, signal);
    }
    try {
      return await callImagesEdits(cfg, model, sourceBlob, prompt, signal);
    } catch (firstErr) {
      if (firstErr instanceof Error && firstErr.name === 'AbortError') throw firstErr;
      if (isLikelyCorsOrNetworkError(firstErr)) throw firstErr;
      return await callChatForImage(cfg, model, prompt, dataUrl, signal);
    }
  } catch (err) {
    throw wrapNetworkError(err, 'AI 抠图与正面影棚化');
  }
}

export interface SubmitVideoInput {
  prompt: string;
  firstFrame: Blob;
  lastFrame: Blob;
  seconds: number;
  resolution?: VideoResolution;
  aspectRatio?: string;
}

export async function submitTurntableVideo(
  cfg: RelayConfig,
  input: SubmitVideoInput,
  signal?: AbortSignal
): Promise<{ taskId: string; immediateVideoUrl?: string }> {
  if (!cfg.baseUrl.trim() || !cfg.apiKey.trim()) {
    throw new Error('请先在右上角「API 设置」中填写中转站 Base URL 与 API Key。');
  }
  const model = cfg.videoModel.trim();
  if (!model) throw new Error('请在「API 设置」中填写视频生成模型 ID。');

  const submitUrl = applyCorsProxy(
    normalizeRelayUrl(cfg.baseUrl, cfg.videoSubmitPath || '/v1/videos'),
    cfg.corsProxyUrl
  );

  const resolution: VideoResolution = input.resolution || cfg.videoResolution || '720p';
  const size = resolution === '1080p' ? '1080x1920' : '720x1280';

  try {
    let res: Response;
    if (cfg.videoRequestFormat === 'multipart') {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', input.prompt);
      form.append('seconds', String(input.seconds));
      form.append('duration', String(input.seconds));
      form.append('resolution', resolution);
      form.append('size', size);
      form.append('aspect_ratio', input.aspectRatio || '9:16');
      const firstField = cfg.firstFrameField || 'input_reference';
      form.append(firstField, input.firstFrame, 'first_frame.png');
      if (cfg.lastFrameField && cfg.lastFrameField !== firstField) {
        form.append(cfg.lastFrameField, input.lastFrame, 'last_frame.png');
      }
      res = await fetch(submitUrl, {
        method: 'POST',
        headers: buildAuthHeaders(cfg, false),
        body: form,
        signal,
      });
    } else {
      const firstUri = await blobToDataUrl(input.firstFrame);
      const lastUri = await blobToDataUrl(input.lastFrame);
      const body: Record<string, any> = {
        model,
        prompt: input.prompt,
        duration: input.seconds,
        seconds: input.seconds,
        resolution,
        aspect_ratio: input.aspectRatio || '9:16',
        size,
      };

      if (cfg.videoAdapterPreset === 'json-images-array') {
        body.images = [firstUri, lastUri];
      } else {
        const firstField = cfg.firstFrameField || 'first_frame_image';
        body[firstField] = firstUri;
        if (cfg.lastFrameField && cfg.lastFrameField !== firstField) {
          body[cfg.lastFrameField] = lastUri;
        }
      }

      res = await fetch(submitUrl, {
        method: 'POST',
        headers: buildAuthHeaders(cfg, true),
        body: JSON.stringify(body),
        signal,
      });
    }

    const text = await res.text();
    if (!res.ok) {
      throw new Error(buildReadableError(res.status, text, '提交 360° 视频任务失败'));
    }

    const json = JSON.parse(text);
    const taskId = String(
      json?.id ||
        json?.task_id ||
        json?.data?.id ||
        json?.data?.task_id ||
        json?.request_id ||
        ''
    ).trim();
    const immediateVideoUrl =
      extractVideoUrlFromPayload(json) || undefined;

    if (!taskId && !immediateVideoUrl) {
      throw new Error('中转站返回成功，但未找到 task_id 或 video_url 字段，请检查视频适配参数。');
    }

    return { taskId: taskId || 'direct', immediateVideoUrl };
  } catch (err) {
    throw wrapNetworkError(err, '提交 360° 视频任务');
  }
}

function extractVideoUrlFromPayload(payload: any): string | null {
  const candidates = [
    payload?.video_url,
    payload?.video?.url,
    payload?.output?.video_url,
    payload?.output?.url,
    payload?.data?.video_url,
    payload?.data?.url,
    payload?.result?.video_url,
    payload?.result?.url,
    payload?.url,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && /^https?:\/\//i.test(c)) return c;
  }
  if (Array.isArray(payload?.data?.videos) && payload.data.videos[0]?.url) {
    return String(payload.data.videos[0].url);
  }
  if (Array.isArray(payload?.outputs) && payload.outputs[0]?.url) {
    return String(payload.outputs[0].url);
  }
  return null;
}

export async function queryVideoTaskStatus(
  cfg: RelayConfig,
  taskId: string,
  signal?: AbortSignal
): Promise<{ state: 'queued' | 'running' | 'succeeded' | 'failed'; progress?: number; videoUrl?: string; error?: string }> {
  const statusTemplate = cfg.videoStatusPath || '/v1/videos/{id}';
  const statusPath = statusTemplate.replace('{id}', encodeURIComponent(taskId));
  const url = applyCorsProxy(normalizeRelayUrl(cfg.baseUrl, statusPath), cfg.corsProxyUrl);

  const res = await fetch(url, {
    method: 'GET',
    headers: buildAuthHeaders(cfg, false),
    signal,
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(buildReadableError(res.status, text, '查询视频任务状态失败'));
    (err as any).httpStatus = res.status;
    throw err;
  }
  const payload = JSON.parse(text);
  const rawStatus = String(
    payload?.status || payload?.state || payload?.data?.status || ''
  ).toLowerCase();
  const videoUrl = extractVideoUrlFromPayload(payload) || undefined;
  const rawProgress = payload?.progress ?? payload?.data?.progress;
  const progress =
    typeof rawProgress === 'number'
      ? rawProgress <= 1 && rawProgress > 0
        ? Math.round(rawProgress * 100)
        : Math.min(100, Math.max(0, Math.round(rawProgress)))
      : undefined;

  if (['completed', 'succeeded', 'success', 'done', 'finished'].includes(rawStatus) || (videoUrl && !rawStatus)) {
    return { state: 'succeeded', progress: 100, videoUrl };
  }
  if (['failed', 'error', 'cancelled', 'canceled', 'timeout'].includes(rawStatus)) {
    const msg =
      payload?.error?.message ||
      payload?.error ||
      payload?.fail_reason ||
      payload?.data?.error ||
      '视频生成失败';
    return { state: 'failed', error: typeof msg === 'string' ? msg : JSON.stringify(msg) };
  }
  if (['queued', 'pending', 'submitted', 'created'].includes(rawStatus)) {
    return { state: 'queued', progress };
  }
  return { state: 'running', progress };
}

export async function downloadVideoBlob(
  cfg: RelayConfig,
  opts: { taskId?: string; videoUrl?: string },
  signal?: AbortSignal
): Promise<Blob> {
  const targetUrl =
    opts.videoUrl ||
    normalizeRelayUrl(
      cfg.baseUrl,
      (cfg.videoContentPath || '/v1/videos/{id}/content').replace(
        '{id}',
        encodeURIComponent(opts.taskId || '')
      )
    );
  const proxiedUrl = applyCorsProxy(targetUrl, cfg.corsProxyUrl);

  try {
    const headers: Record<string, string> = {};
    if (!opts.videoUrl && cfg.apiKey.trim()) {
      headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
    }
    const res = await fetch(proxiedUrl, { method: 'GET', headers, signal });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(buildReadableError(res.status, txt, '下载旋转视频失败'));
    }
    const blob = await res.blob();
    if (blob.size < 1024) {
      throw new Error('下载到的视频文件过小或为空，请直接从链接保存。');
    }
    return blob;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    if (isLikelyCorsOrNetworkError(err)) {
      throw new CorsVideoDownloadError(targetUrl);
    }
    throw err;
  }
}

export async function pollTurntableVideo(
  cfg: RelayConfig,
  taskId: string,
  startedAtMs: number,
  onUpdate: (state: VideoTaskState) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const MAX_WAIT_MS = 15 * 60 * 1000;
  let retryDelay = 4000;

  while (true) {
    if (signal?.aborted) {
      throw new DOMException('已取消轮询', 'AbortError');
    }
    const elapsedSec = Math.round((Date.now() - startedAtMs) / 1000);
    if (Date.now() - startedAtMs > MAX_WAIT_MS) {
      throw new Error(`轮询已超过 15 分钟（task_id: ${taskId}），请稍后在中转站后台查看或重新继续轮询。`);
    }

    try {
      const status = await queryVideoTaskStatus(cfg, taskId, signal);
      retryDelay = 4000;

      if (status.state === 'succeeded') {
        onUpdate({
          phase: 'downloading',
          taskId,
          progress: 100,
          elapsedSec,
          videoUrl: status.videoUrl,
        });
        return await downloadVideoBlob(cfg, { taskId, videoUrl: status.videoUrl }, signal);
      }

      if (status.state === 'failed') {
        throw new Error(status.error || '中转站返回视频生成失败');
      }

      onUpdate({
        phase: status.state,
        taskId,
        progress: status.progress,
        elapsedSec,
      });
    } catch (err: any) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (err instanceof CorsVideoDownloadError) throw err;
      const code = err?.httpStatus;
      if (code === 429 || (code && code >= 500)) {
        retryDelay = Math.min(20000, Math.round(retryDelay * 1.5));
      } else if (isLikelyCorsOrNetworkError(err)) {
        throw wrapNetworkError(err, '轮询视频任务');
      } else {
        throw err;
      }
    }

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, retryDelay);
      const onAbort = () => {
        window.clearTimeout(timer);
        reject(new DOMException('已取消轮询', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
}
