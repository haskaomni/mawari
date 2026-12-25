export const STAGE_MIN_ZOOM = 0.7;
export const STAGE_MAX_ZOOM = 3.0;

/**
 * 缩放锚点距脚底的比例（0 = 脚底，1 = 头顶）。
 * 取胸肩中上部（0.56），避免放大时头部瞬间冲出画布顶部。
 */
export const STAGE_PIVOT_FROM_FEET = 0.56;

export type StageShotId = 'full' | 'upper' | 'face';

export interface StageCameraState {
  zoom: number;
  panX: number;
  panY: number;
}

export interface StageShotPresetMeta {
  id: StageShotId;
  label: string;
  inspectorLabel: string;
  zoom: number;
  /** 目标画面顶边位置（归一化画布高度，0 = 顶边，1 = 底边）；未设置则保持 panY = 0 */
  targetTopY?: number;
}

export const STAGE_SHOT_PRESETS: StageShotPresetMeta[] = [
  { id: 'full', label: '全身', inspectorLabel: '全身', zoom: 1.0 },
  { id: 'upper', label: '半身', inspectorLabel: '半身', zoom: 1.65, targetTopY: 0.06 },
  { id: 'face', label: '特写', inspectorLabel: '面部特写', zoom: 2.35, targetTopY: 0.07 },
];

export interface StageVerticalMetrics {
  baseH: number;
  baseFoot: number;
  pivotY: number;
}

export interface StagePanBounds {
  minPanY: number;
  maxPanY: number;
  maxPanX: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeStageVerticalMetrics(pedestalEnabled: boolean): StageVerticalMetrics {
  const baseH = pedestalEnabled ? 0.75 : 0.85;
  const baseFoot = pedestalEnabled ? 0.835 : 0.9;
  const pivotY = baseFoot - baseH * STAGE_PIVOT_FROM_FEET;
  return { baseH, baseFoot, pivotY };
}

export function getPanBounds(zoom: number, pedestalEnabled: boolean): StagePanBounds {
  const z = clamp(zoom, STAGE_MIN_ZOOM, STAGE_MAX_ZOOM);
  const { baseH, pivotY } = computeStageVerticalMetrics(pedestalEnabled);
  const unpannedTopY = pivotY - baseH * (1 - STAGE_PIVOT_FROM_FEET) * z;
  const unpannedFootY = pivotY + baseH * STAGE_PIVOT_FROM_FEET * z;

  const maxPanY = Math.max(0.16, 0.22 - unpannedTopY);
  const minPanY = Math.min(-0.16, 0.76 - unpannedFootY);
  const maxPanX = z <= 1 ? 0 : Math.min(0.45, (z - 1) * 0.32);

  return {
    minPanY: round4(minPanY),
    maxPanY: round4(maxPanY),
    maxPanX: round4(maxPanX),
  };
}

export function clampStageCamera(
  zoom: number,
  panX: number,
  panY: number,
  pedestalEnabled: boolean
): StageCameraState {
  const z = clamp(zoom, STAGE_MIN_ZOOM, STAGE_MAX_ZOOM);
  const bounds = getPanBounds(z, pedestalEnabled);
  return {
    zoom: round4(z),
    panX: round4(clamp(panX, -bounds.maxPanX, bounds.maxPanX)),
    panY: round4(clamp(panY, bounds.minPanY, bounds.maxPanY)),
  };
}

export function getShotPresetCamera(
  shot: StageShotId,
  pedestalEnabled: boolean
): StageCameraState {
  const preset = STAGE_SHOT_PRESETS.find((p) => p.id === shot) || STAGE_SHOT_PRESETS[0];
  if (preset.targetTopY === undefined) {
    return clampStageCamera(preset.zoom, 0, 0, pedestalEnabled);
  }
  const { baseH, pivotY } = computeStageVerticalMetrics(pedestalEnabled);
  const unpannedTopY = pivotY - baseH * (1 - STAGE_PIVOT_FROM_FEET) * preset.zoom;
  const rawPanY = preset.targetTopY - unpannedTopY;
  return clampStageCamera(preset.zoom, 0, rawPanY, pedestalEnabled);
}

export function detectActiveShot(
  camera: StageCameraState,
  pedestalEnabled: boolean
): StageShotId | null {
  for (const preset of STAGE_SHOT_PRESETS) {
    const target = getShotPresetCamera(preset.id, pedestalEnabled);
    if (
      Math.abs(camera.zoom - target.zoom) < 0.08 &&
      Math.abs(camera.panY - target.panY) < 0.05 &&
      Math.abs(camera.panX) < 0.05
    ) {
      return preset.id;
    }
  }
  return null;
}

/**
 * 计算归一化角色顶部与脚底在画布中的位置（0 = 顶边，1 = 底边）。
 */
export function getCharacterNormalizedSpan(
  camera: StageCameraState,
  pedestalEnabled: boolean
): { topY: number; footY: number } {
  const { baseH, pivotY } = computeStageVerticalMetrics(pedestalEnabled);
  const footY = pivotY + baseH * STAGE_PIVOT_FROM_FEET * camera.zoom + camera.panY;
  const topY = footY - baseH * camera.zoom;
  return { topY, footY };
}

/**
 * 以光标归一化位置 (normX, normY) 为锚点进行滚轮缩放：
 * - 放大：保持光标所指人物部位在屏幕上的位置不变（指哪放哪）
 * - 缩小：平滑将平移偏移收回画面中心 (0, 0)
 */
export function zoomStageAtPoint(
  camera: StageCameraState,
  nextZoom: number,
  normX: number,
  normY: number,
  pedestalEnabled: boolean
): StageCameraState {
  const currentZoom = clamp(camera.zoom, STAGE_MIN_ZOOM, STAGE_MAX_ZOOM);
  const targetZoom = round2(clamp(nextZoom, STAGE_MIN_ZOOM, STAGE_MAX_ZOOM));
  if (Math.abs(targetZoom - currentZoom) < 0.0001) {
    return clampStageCamera(targetZoom, camera.panX, camera.panY, pedestalEnabled);
  }

  if (targetZoom < currentZoom) {
    if (currentZoom <= 1) {
      return clampStageCamera(targetZoom, 0, 0, pedestalEnabled);
    }
    const keep = clamp((targetZoom - 1) / (currentZoom - 1), 0, 1);
    return clampStageCamera(targetZoom, camera.panX * keep, camera.panY * keep, pedestalEnabled);
  }

  const { pivotY } = computeStageVerticalMetrics(pedestalEnabled);
  const ratio = targetZoom / currentZoom;
  const nextPanX = normX - 0.5 - (normX - 0.5 - camera.panX) * ratio;
  const nextPanY = normY - pivotY - (normY - pivotY - camera.panY) * ratio;
  return clampStageCamera(targetZoom, nextPanX, nextPanY, pedestalEnabled);
}

/**
 * 通过右侧缩放滑条调整倍率：
 * - 缩小：平滑回中
 * - 放大：围绕胸肩锚点 pivotY 缩放并限幅，防止头部被甩出画面
 */
export function zoomStageFromSlider(
  camera: StageCameraState,
  nextZoom: number,
  pedestalEnabled: boolean
): StageCameraState {
  const currentZoom = clamp(camera.zoom, STAGE_MIN_ZOOM, STAGE_MAX_ZOOM);
  const targetZoom = round2(clamp(nextZoom, STAGE_MIN_ZOOM, STAGE_MAX_ZOOM));
  if (targetZoom < currentZoom) {
    if (currentZoom <= 1) {
      return clampStageCamera(targetZoom, 0, 0, pedestalEnabled);
    }
    const keep = clamp((targetZoom - 1) / (currentZoom - 1), 0, 1);
    return clampStageCamera(targetZoom, camera.panX * keep, camera.panY * keep, pedestalEnabled);
  }
  return clampStageCamera(targetZoom, camera.panX, camera.panY, pedestalEnabled);
}

/**
 * 在环形帧数组中查找距离目标下标最近的已就绪帧下标。
 * 当用户在移动端快速划过尚未解码完成的帧时，用最近邻帧代替跳回第 0 帧，避免闪回正面。
 */
export function findNearestLoadedFrameIdx<T>(
  frames: ReadonlyArray<T | null | undefined>,
  targetIdx: number,
  isReady?: (item: T) => boolean
): number {
  const n = frames.length;
  if (n === 0) return -1;
  const base = ((Math.floor(targetIdx) % n) + n) % n;
  const maxDist = Math.floor(n / 2);

  for (let d = 0; d <= maxDist; d++) {
    const right = (base + d) % n;
    const rItem = frames[right];
    if (rItem && (!isReady || isReady(rItem))) return right;
    if (d > 0) {
      const left = (base - d + n) % n;
      const lItem = frames[left];
      if (lItem && (!isReady || isReady(lItem))) return left;
    }
  }
  return -1;
}
