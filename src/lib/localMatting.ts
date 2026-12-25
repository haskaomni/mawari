export interface FloodFillResult {
  /** Alpha mask of same length w*h (0 = transparent background, 255 = opaque subject) */
  alphaMask: Uint8Array;
  bgColor: [number, number, number];
  removedPixels: number;
}

/**
 * 纯算法：基于四条边界连通域的洪水填充（Perimeter-Connected Flood-Fill BFS）。
 * 只从图像外边缘开始向外扩散标记背景，绝不全局误抠角色内部白色衬衫、高光或白鞋。
 */
export function computeBorderFloodFillMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance = 32,
  bgColorOverride?: [number, number, number],
  feather = true
): FloodFillResult {
  const total = width * height;
  const alphaMask = new Uint8Array(total);
  alphaMask.fill(255);

  if (width <= 2 || height <= 2) {
    return { alphaMask, bgColor: [255, 255, 255], removedPixels: 0 };
  }

  // Sample perimeter median/average background color from the four corners + edge midpoints
  let bgR = 255;
  let bgG = 255;
  let bgB = 255;
  if (bgColorOverride) {
    [bgR, bgG, bgB] = bgColorOverride;
  } else {
    const sampleCoords: Array<[number, number]> = [
      [0, 0],
      [width - 1, 0],
      [0, height - 1],
      [width - 1, height - 1],
      [Math.floor(width / 2), 0],
      [Math.floor(width / 2), height - 1],
      [0, Math.floor(height / 3)],
      [width - 1, Math.floor(height / 3)],
    ];
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let count = 0;
    for (const [sx, sy] of sampleCoords) {
      const idx = (sy * width + sx) * 4;
      if (rgba[idx + 3] > 20) {
        sr += rgba[idx];
        sg += rgba[idx + 1];
        sb += rgba[idx + 2];
        count++;
      }
    }
    if (count > 0) {
      bgR = Math.round(sr / count);
      bgG = Math.round(sg / count);
      bgB = Math.round(sb / count);
    }
  }

  // Weighted color distance: penalize chroma/hue shift so warm cream clothing & skin
  // stay protected while neutral-gray studio floor shadows cleanly dissolve into background.
  const maxDist = Math.max(5, tolerance * 1.45);
  const tolSq = maxDist * maxDist;
  const bgChroma = Math.max(bgR, bgG, bgB) - Math.min(bgR, bgG, bgB);
  const bgNeutral = bgChroma <= 10;
  const bgLum = (bgR + bgG + bgB) / 3;
  const stepDist = Math.max(8, Math.min(22, tolerance * 0.9));
  const stepSq = stepDist * stepDist;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  let removedPixels = 0;

  const isBgLike = (pIdx: number, fromIdx = -1): boolean => {
    const i4 = pIdx * 4;
    if (rgba[i4 + 3] < 24) return true;
    const r = rgba[i4];
    const g = rgba[i4 + 1];
    const b = rgba[i4 + 2];
    const dr = r - bgR;
    const dg = g - bgG;
    const db = b - bgB;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const dChroma = Math.abs(chroma - bgChroma);
    // Protect warm/tinted clothing highlights against a neutral studio background
    if (bgNeutral && dChroma > Math.max(8, tolerance * 0.55)) return false;
    // Also slightly forgive uniform neutral darkening (soft floor cast shadow)
    const lumShift = (dr + dg + db) / 3;
    const weightedDistSq =
      bgNeutral && bgLum >= 170 && chroma <= 8 && lumShift < 0
        ? (dr * dr + dg * dg + db * db) * 0.45
        : dr * dr + dg * dg + db * db + dChroma * dChroma * 4.5;
    if (weightedDistSq > tolSq) return false;
    if (fromIdx >= 0) {
      const f4 = fromIdx * 4;
      const sr = r - rgba[f4];
      const sg = g - rgba[f4 + 1];
      const sb = b - rgba[f4 + 2];
      if (sr * sr + sg * sg + sb * sb > stepSq) return false;
    }
    return true;
  };

  const trySeed = (x: number, y: number) => {
    const pIdx = y * width + x;
    if (visited[pIdx]) return;
    visited[pIdx] = 1;
    if (isBgLike(pIdx)) {
      alphaMask[pIdx] = 0;
      removedPixels++;
      queue[tail++] = pIdx;
    }
  };

  // Seed strictly from the 4 outer borders
  for (let x = 0; x < width; x++) {
    trySeed(x, 0);
    trySeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    trySeed(0, y);
    trySeed(width - 1, y);
  }

  // 4-connected BFS flood fill with local gradient edge guard
  while (head < tail) {
    const curr = queue[head++];
    const x = curr % width;
    const y = (curr - x) / width;

    if (x > 0) {
      const next = curr - 1;
      if (!visited[next] && isBgLike(next, curr)) {
        visited[next] = 1;
        alphaMask[next] = 0;
        removedPixels++;
        queue[tail++] = next;
      }
    }
    if (x + 1 < width) {
      const next = curr + 1;
      if (!visited[next] && isBgLike(next, curr)) {
        visited[next] = 1;
        alphaMask[next] = 0;
        removedPixels++;
        queue[tail++] = next;
      }
    }
    if (y > 0) {
      const next = curr - width;
      if (!visited[next] && isBgLike(next, curr)) {
        visited[next] = 1;
        alphaMask[next] = 0;
        removedPixels++;
        queue[tail++] = next;
      }
    }
    if (y + 1 < height) {
      const next = curr + width;
      if (!visited[next] && isBgLike(next, curr)) {
        visited[next] = 1;
        alphaMask[next] = 0;
        removedPixels++;
        queue[tail++] = next;
      }
    }
  }

  // Preserve original alpha for already-transparent PNG inputs
  for (let i = 0; i < total; i++) {
    const origA = rgba[i * 4 + 3];
    if (origA < alphaMask[i]) {
      alphaMask[i] = origA;
    }
  }

  // 1-pixel soft anti-alias feather on boundary pixels adjacent to removed background
  if (feather) {
    const feathered = new Uint8Array(alphaMask);
    const softTolSq = tolSq * 2.25;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const pIdx = y * width + x;
        if (alphaMask[pIdx] === 0) continue;
        const hasBgNeighbor =
          alphaMask[pIdx - 1] === 0 ||
          alphaMask[pIdx + 1] === 0 ||
          alphaMask[pIdx - width] === 0 ||
          alphaMask[pIdx + width] === 0;
        if (!hasBgNeighbor) continue;

        const i4 = pIdx * 4;
        const dr = rgba[i4] - bgR;
        const dg = rgba[i4 + 1] - bgG;
        const db = rgba[i4 + 2] - bgB;
        const distSq = dr * dr + dg * dg + db * db;
        if (distSq <= softTolSq) {
          const t = Math.max(
            0.25,
            Math.min(1, (Math.sqrt(distSq) - Math.sqrt(tolSq)) / (Math.sqrt(softTolSq) - Math.sqrt(tolSq) + 1e-3))
          );
          feathered[pIdx] = Math.round(alphaMask[pIdx] * t);
        } else {
          feathered[pIdx] = Math.min(alphaMask[pIdx], 215);
        }
      }
    }
    return { alphaMask: feathered, bgColor: [bgR, bgG, bgB], removedPixels };
  }

  return { alphaMask, bgColor: [bgR, bgG, bgB], removedPixels };
}

/**
 * 检测 RGBA 像素缓冲区中是否存在可见像素（alpha > 20），
 * 用于防止 iOS Safari/WebKit 在 WebP 尚未完成解码时返回全透明空白帧。
 */
export function hasVisibleRgbaPixels(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 20) return true;
  }
  return false;
}

/**
 * 计算离屏去背缓存的目标尺寸：在移动端适当限制最大边长（例如 720px），
 * 可大幅降低 BFS 去背耗时与 iOS WebKit GPU 显存占用，同时保持视网膜屏清晰度。
 */
export function computeCutoutTargetSize(
  w: number,
  h: number,
  maxDim?: number
): { width: number; height: number } {
  if (w <= 0 || h <= 0) return { width: 0, height: 0 };
  if (!maxDim || maxDim <= 0 || Math.max(w, h) <= maxDim) {
    return { width: w, height: h };
  }
  const scale = maxDim / Math.max(w, h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/**
 * 安全版边缘连通去背：在 WebKit 未解码完成、Canvas 分配失败或输出全透明时
 * 立即释放离屏 Canvas 并返回 null，避免缓存空白帧导致展台白屏。
 */
export function cutoutCanvasFrameSafe(
  img: HTMLImageElement | HTMLCanvasElement,
  tolerance = 28,
  feather = true,
  maxDim?: number
): HTMLCanvasElement | null {
  const w = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const h = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  const { width: tw, height: th } = computeCutoutTargetSize(w, h, maxDim);
  if (tw <= 0 || th <= 0) return null;

  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }

  try {
    ctx.drawImage(img, 0, 0, tw, th);
    const imgData = ctx.getImageData(0, 0, tw, th);
    if (!hasVisibleRgbaPixels(imgData.data)) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }
    const { alphaMask, removedPixels } = computeBorderFloodFillMask(
      imgData.data,
      tw,
      th,
      tolerance,
      undefined,
      feather
    );
    if (removedPixels >= tw * th) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }
    for (let i = 0; i < alphaMask.length; i++) {
      imgData.data[i * 4 + 3] = alphaMask[i];
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  } catch {
    canvas.width = 0;
    canvas.height = 0;
    return null;
  }
}

/**
 * 将单帧图像做边缘连通去背，返回一个透明底离屏 Canvas，用于 Web3D 暗色/透明展台渲染。
 */
export function cutoutCanvasFrame(
  img: HTMLImageElement | HTMLCanvasElement,
  tolerance = 28,
  feather = true
): HTMLCanvasElement {
  const w = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const h = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, w);
  canvas.height = Math.max(1, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w === 0 || h === 0) return canvas;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const { alphaMask } = computeBorderFloodFillMask(
    imgData.data,
    w,
    h,
    tolerance,
    undefined,
    feather
  );
  for (let i = 0; i < alphaMask.length; i++) {
    imgData.data[i * 4 + 3] = alphaMask[i];
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

export interface StudioPortraitOptions {
  targetWidth?: number;
  targetHeight?: number;
  tolerance?: number;
  feather?: boolean;
  skipMattingIfTransparent?: boolean;
  bgColorOverride?: [number, number, number];
  shadowOpacity?: number;
}

function loadImageElement(src: string | Blob): Promise<{ img: HTMLImageElement; revoke?: () => void }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let url = '';
    let revoke: (() => void) | undefined;
    if (typeof src === 'string') {
      url = src;
    } else {
      url = URL.createObjectURL(src);
      revoke = () => URL.revokeObjectURL(url);
    }
    img.onload = () => resolve({ img, revoke });
    img.onerror = () => {
      revoke?.();
      reject(new Error('无法加载图片'));
    };
    img.src = url;
  });
}

/**
 * 纯前端本地极速抠图 + 自动裁剪主体 + 居中排版到 720×1280 (9:16) 纯白影棚画布
 */
export async function prepareStudioPortraitFromUpload(
  source: string | Blob,
  opts: StudioPortraitOptions = {}
): Promise<{
  studioBlob: Blob;
  studioDataUrl: string;
  cutoutDataUrl: string;
  wasAlreadyTransparent: boolean;
  width: number;
  height: number;
}> {
  const targetW = opts.targetWidth ?? 720;
  const targetH = opts.targetHeight ?? 1280;
  const tolerance = opts.tolerance ?? 30;
  const feather = opts.feather ?? true;
  const shadowOpacity = opts.shadowOpacity ?? 0;

  const { img, revoke } = await loadImageElement(source);
  try {
    const maxWork = 1024;
    const scale = Math.min(1, maxWork / Math.max(img.naturalWidth, img.naturalHeight));
    const sw = Math.max(1, Math.round(img.naturalWidth * scale));
    const sh = Math.max(1, Math.round(img.naturalHeight * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = sw;
    workCanvas.height = sh;
    const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
    if (!wCtx) throw new Error('浏览器不支持 Canvas 2D');
    wCtx.drawImage(img, 0, 0, sw, sh);

    const imgData = wCtx.getImageData(0, 0, sw, sh);
    const data = imgData.data;

    // Check if corners are already transparent
    const corners = [
      0,
      sw - 1,
      (sh - 1) * sw,
      (sh - 1) * sw + (sw - 1),
    ];
    const transparentCorners = corners.filter((idx) => data[idx * 4 + 3] < 40).length;
    const wasAlreadyTransparent = transparentCorners >= 3;

    if (!wasAlreadyTransparent || opts.skipMattingIfTransparent === false) {
      const { alphaMask } = computeBorderFloodFillMask(
        data,
        sw,
        sh,
        tolerance,
        opts.bgColorOverride,
        feather
      );
      for (let i = 0; i < alphaMask.length; i++) {
        data[i * 4 + 3] = alphaMask[i];
      }
      wCtx.putImageData(imgData, 0, 0);
    }

    // Compute foreground bounding box
    let minX = sw;
    let minY = sh;
    let maxX = 0;
    let maxY = 0;
    let found = false;
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const a = data[(y * sw + x) * 4 + 3];
        if (a > 36) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          found = true;
        }
      }
    }

    if (!found) {
      minX = 0;
      minY = 0;
      maxX = sw - 1;
      maxY = sh - 1;
    }

    const boxW = Math.max(1, maxX - minX + 1);
    const boxH = Math.max(1, maxY - minY + 1);

    // Export cropped transparent cutout preview
    const cutoutCanvas = document.createElement('canvas');
    cutoutCanvas.width = boxW;
    cutoutCanvas.height = boxH;
    const cCtx = cutoutCanvas.getContext('2d')!;
    cCtx.drawImage(workCanvas, minX, minY, boxW, boxH, 0, 0, boxW, boxH);
    const cutoutDataUrl = cutoutCanvas.toDataURL('image/png');

    // Compose centered onto pure white 720×1280 studio canvas
    const outCanvas = document.createElement('canvas');
    outCanvas.width = targetW;
    outCanvas.height = targetH;
    const oCtx = outCanvas.getContext('2d')!;
    oCtx.fillStyle = '#FFFFFF';
    oCtx.fillRect(0, 0, targetW, targetH);

    // Reserve clean headroom (6%) and foot margin (5%)
    const availW = targetW * 0.84;
    const availH = targetH * 0.88;
    const fitScale = Math.min(availW / boxW, availH / boxH);
    const drawW = boxW * fitScale;
    const drawH = boxH * fitScale;
    const drawX = (targetW - drawW) / 2;
    const drawY = (targetH - drawH) * 0.52;

    // Soft studio floor contact shadow
    if (shadowOpacity > 0) {
      const footY = drawY + drawH - 4;
      const shadowRx = Math.max(48, Math.min(targetW * 0.24, drawW * 0.34));
      const shadowRy = 14;
      oCtx.save();
      oCtx.translate(targetW / 2, footY);
      oCtx.scale(1, shadowRy / shadowRx);
      const grad = oCtx.createRadialGradient(0, 0, 0, 0, 0, shadowRx);
      grad.addColorStop(0, `rgba(28, 36, 56, ${shadowOpacity})`);
      grad.addColorStop(1, 'rgba(28, 36, 56, 0)');
      oCtx.fillStyle = grad;
      oCtx.beginPath();
      oCtx.arc(0, 0, shadowRx, 0, Math.PI * 2);
      oCtx.fill();
      oCtx.restore();
    }

    oCtx.drawImage(cutoutCanvas, drawX, drawY, drawW, drawH);

    const studioDataUrl = outCanvas.toDataURL('image/png');
    const studioBlob = await new Promise<Blob>((resolve, reject) => {
      outCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('导出影棚图失败'))),
        'image/png'
      );
    });

    return {
      studioBlob,
      studioDataUrl,
      cutoutDataUrl,
      wasAlreadyTransparent,
      width: targetW,
      height: targetH,
    };
  } finally {
    revoke?.();
  }
}

/**
 * 将 AI 生成/编辑的浅白背景图（常带灰渐变、暗角或脚底阴影）净化为像素级纯平 #FFFFFF 背景，
 * 以便后续 360° 视频生成与抠图更加干净。
 * 若检测到原图背景并非浅色中性背景，则安全返回原图不作破坏。
 */
export async function flattenPortraitToPureWhite(
  source: Blob,
  tolerance = 24
): Promise<Blob> {
  const { img, revoke } = await loadImageElement(source);
  try {
    const maxH = 1440;
    const scale = Math.min(1, maxH / Math.max(1, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const wctx = work.getContext('2d', { willReadFrequently: true });
    if (!wctx) return source;
    wctx.drawImage(img, 0, 0, w, h);

    const imgData = wctx.getImageData(0, 0, w, h);
    const { alphaMask, bgColor, removedPixels } = computeBorderFloodFillMask(
      imgData.data,
      w,
      h,
      tolerance,
      undefined,
      true
    );

    const minCh = Math.min(bgColor[0], bgColor[1], bgColor[2]);
    const chroma = Math.max(bgColor[0], bgColor[1], bgColor[2]) - minCh;
    const removedRatio = removedPixels / Math.max(1, w * h);

    // Safety guard: only flatten when outer backdrop really is light neutral studio white
    if (minCh < 165 || chroma > 28 || removedRatio < 0.05 || removedRatio > 0.96) {
      return source;
    }

    for (let i = 0; i < alphaMask.length; i++) {
      imgData.data[i * 4 + 3] = alphaMask[i];
    }
    wctx.putImageData(imgData, 0, 0);

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const octx = out.getContext('2d');
    if (!octx) return source;
    octx.fillStyle = '#FFFFFF';
    octx.fillRect(0, 0, w, h);
    octx.drawImage(work, 0, 0);

    const cleaned = await new Promise<Blob | null>((resolve) =>
      out.toBlob((b) => resolve(b), 'image/png')
    );
    return cleaned || source;
  } catch {
    return source;
  } finally {
    revoke?.();
  }
}
