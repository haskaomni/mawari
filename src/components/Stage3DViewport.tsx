import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Camera,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Square,
  Video,
} from 'lucide-react';
import type { CharacterAsset, StageSettings } from '../types/asset';
import { cutoutCanvasFrameSafe } from '../lib/localMatting';
import {
  STAGE_PIVOT_FROM_FEET,
  type StageShotId,
  STAGE_SHOT_PRESETS,
  clampStageCamera,
  computeStageVerticalMetrics,
  detectActiveShot,
  findNearestLoadedFrameIdx,
  getShotPresetCamera,
  zoomStageAtPoint,
} from '../lib/stageCamera';
import {
  type CanvasRecorderHandle,
  RECORD_VIDEO_HEIGHT,
  RECORD_VIDEO_WIDTH,
  downloadCanvasSnapshot,
  drawStageBackdrop,
  startCanvasSpinRecording,
} from '../utils/stageRecorder';
import { type MessageKey, getLocalizedPresetName, useI18n } from '../i18n';

const BASE_DEG_PER_SEC = 360 / 6;
const SPEED_OPTIONS = [0.5, 1, 1.5, 2];
const PRESETS: Array<{ deg: number; key: MessageKey }> = [
  { deg: 0, key: 'dir.0' },
  { deg: 45, key: 'dir.45' },
  { deg: 90, key: 'dir.90' },
  { deg: 135, key: 'dir.135' },
  { deg: 180, key: 'dir.180' },
  { deg: 225, key: 'dir.225' },
  { deg: 270, key: 'dir.270' },
  { deg: 315, key: 'dir.315' },
];

function normAngle(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

function releaseCanvas(canvas: HTMLCanvasElement | null | undefined) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

function scheduleReleaseCanvas(canvas: HTMLCanvasElement | null | undefined, delayMs = 180) {
  if (!canvas) return;
  window.setTimeout(() => releaseCanvas(canvas), delayMs);
}

const MOBILE_CUTOUT_MAX_DIM = 720;
const MOBILE_CACHE_MAX = 36;

function isMobileTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const mobileUa = /iP(ad|hone|od)|Android/i.test(navigator.userAgent || '');
  return coarse || mobileUa;
}

export interface Stage3DViewportHandle {
  jumpToAngle: (deg: number) => void;
  setAngleImmediate: (deg: number) => void;
  resetCamera: () => void;
  snapshot: () => void;
}

interface Stage3DViewportProps {
  asset: CharacterAsset;
  settings: StageSettings;
  onSettingsChange: (patch: Partial<StageSettings>) => void;
  onTelemetry?: (angle: number, idxA: number, idxB: number, frac: number) => void;
  onToast?: (msg: string) => void;
}

export const Stage3DViewport = React.forwardRef<Stage3DViewportHandle, Stage3DViewportProps>(
  ({ asset, settings, onSettingsChange, onTelemetry, onToast }, ref) => {
    const { locale, t } = useI18n();
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const displayName = getLocalizedPresetName(asset.id, asset.name, locale);

    const imagesRef = useRef<Array<HTMLImageElement | null>>([]);
    const fallbackImageRef = useRef<HTMLImageElement | null>(null);
    const cutoutCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
    const lastDrawnFrameRef = useRef<HTMLImageElement | HTMLCanvasElement | null>(null);
    const lastDrawnAssetIdRef = useRef<string>('');
    const blendCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const recordCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const activeAssetIdRef = useRef<string>(asset.id);
    const isMobileRef = useRef<boolean>(isMobileTouchDevice());
    const needsRenderRef = useRef<boolean>(true);
    const lastRenderSigRef = useRef<string>('');
    const [loadedCount, setLoadedCount] = useState(0);
    const [hasInteracted, setHasInteracted] = useState(false);
    const [activePreset, setActivePreset] = useState(0);
    const [isRecording, setIsRecording] = useState(false);
    const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
    const [isFallbackFullscreen, setIsFallbackFullscreen] = useState(false);
    const isFullscreen = isNativeFullscreen || isFallbackFullscreen;
    const [dragCursor, setDragCursor] = useState<'none' | 'rotate' | 'panY' | 'pan'>('none');
    const recorderRef = useRef<CanvasRecorderHandle | null>(null);

    // Real-time animation & gesture refs (no React re-render per frame!)
    const angleRef = useRef(0);
    const velRef = useRef(0);
    const tweenTargetRef = useRef<number | null>(null);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const invertSpinRef = useRef(Boolean(asset.invertSpin));
    invertSpinRef.current = Boolean(asset.invertSpin);
    const renderCamRef = useRef({
      zoom: settings.zoom,
      panX: settings.panX,
      panY: settings.panY,
    });

    const dragRef = useRef<{
      active: boolean;
      pointerId: number;
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      lastTime: number;
      moved: boolean;
      mode: 'undecided' | 'rotate' | 'panY' | 'pan';
      isForcedPan: boolean;
    }>({
      active: false,
      pointerId: -1,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      lastTime: 0,
      moved: false,
      mode: 'undecided',
      isForcedPan: false,
    });
    const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchRef = useRef<{
      active: boolean;
      startDist: number;
      startMidX: number;
      startMidY: number;
      startCam: { zoom: number; panX: number; panY: number };
    }>({
      active: false,
      startDist: 0,
      startMidX: 0,
      startMidY: 0,
      startCam: { zoom: 1, panX: 0, panY: 0 },
    });
    const lastTelemetryRef = useRef<{ a: number; f: number; t: number }>({
      a: -1,
      f: -1,
      t: 0,
    });

    const particlesRef = useRef(
      Array.from({ length: 28 }, (_, i) => ({
        x: (i * 0.6180339) % 1,
        y: (i * 0.381966 + 0.13) % 1,
        r: 1.1 + (i % 4) * 0.6,
        spd: 0.008 + (i % 5) * 0.004,
        phase: i * 1.7,
      }))
    );

    const isDarkTheme = settings.theme === 'obsidian' || settings.theme === 'cyber';

    const clearCutoutCache = useCallback(() => {
      for (const c of cutoutCacheRef.current.values()) {
        releaseCanvas(c);
      }
      cutoutCacheRef.current.clear();
    }, []);

    // Mark canvas dirty whenever settings or loaded frames change
    useEffect(() => {
      needsRenderRef.current = true;
    }, [
      asset.id,
      loadedCount,
      settings.theme,
      settings.pedestalEnabled,
      settings.cutoutEnabled,
      settings.cutoutTolerance,
      settings.acrylicCaseEnabled,
      settings.interpEnabled,
      settings.autoRotate,
      settings.zoom,
      settings.panX,
      settings.panY,
    ]);

    // Load 120 frames for the current asset (frame 0 + front cover prioritized & decoded for iOS Safari)
    useEffect(() => {
      activeAssetIdRef.current = asset.id;
      angleRef.current = 0;
      velRef.current = 0;
      tweenTargetRef.current = null;
      setActivePreset(0);
      lastDrawnFrameRef.current = null;
      lastDrawnAssetIdRef.current = asset.id;
      needsRenderRef.current = true;
      lastRenderSigRef.current = '';
      clearCutoutCache();
      fallbackImageRef.current = null;
      setLoadedCount(0);

      let cancelled = false;
      const imgs: Array<HTMLImageElement | null> = new Array(asset.frames.length).fill(null);
      imagesRef.current = imgs;
      let count = 0;
      let restTimer = 0;

      // Immediately load & decode front cover as instant fallback while frame 0 downloads
      if (asset.frontImageUrl) {
        const fb = new Image();
        fb.crossOrigin = 'anonymous';
        (fb as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'high';
        fb.onload = async () => {
          try {
            await fb.decode?.();
          } catch {
            // ignore decode warning
          }
          if (!cancelled && fb.naturalWidth > 0) {
            fallbackImageRef.current = fb;
          }
        };
        fb.src = asset.frontImageUrl;
      }

      const loadSingleFrame = (idx: number, priority = false) => {
        const src = asset.frames[idx];
        if (!src) return;
        const img = new Image();
        img.crossOrigin = 'anonymous';
        if (priority) {
          (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'high';
        }
        img.onload = async () => {
          try {
            await img.decode?.();
          } catch {
            // ignore decode warning; safe cutout checks visible pixels
          }
          if (cancelled || img.naturalWidth <= 0) return;
          imgs[idx] = img;
          count++;
          if (idx === 0 || count === asset.frames.length || count % 8 === 0) {
            setLoadedCount(count);
          }
        };
        img.onerror = () => {
          if (cancelled) return;
          count++;
          if (count === asset.frames.length) setLoadedCount(count);
        };
        img.src = src;
      };

      if (asset.frames.length > 0) {
        loadSingleFrame(0, true);
        restTimer = window.setTimeout(() => {
          if (cancelled) return;
          for (let i = 1; i < asset.frames.length; i++) {
            loadSingleFrame(i, false);
          }
        }, 30);
      }

      return () => {
        cancelled = true;
        if (restTimer) window.clearTimeout(restTimer);
        clearCutoutCache();
      };
    }, [asset.id, asset.frames, asset.frontImageUrl, clearCutoutCache]);

    // Clear cutout cache when tolerance changes
    useEffect(() => {
      clearCutoutCache();
    }, [settings.cutoutTolerance, clearCutoutCache]);

    // Release all offscreen GPU canvases on unmount
    useEffect(() => {
      return () => {
        clearCutoutCache();
        releaseCanvas(blendCanvasRef.current);
        blendCanvasRef.current = null;
        releaseCanvas(recordCanvasRef.current);
        recordCanvasRef.current = null;
      };
    }, [clearCutoutCache]);

    // Progressively pre-warm cutout cache in idle time (sliding window on mobile to stay within iOS canvas memory)
    useEffect(() => {
      if (!settings.cutoutEnabled || asset.frames.length === 0) return;
      let cancelled = false;
      let idleHandle = 0;
      let timerHandle = 0;
      let usedIdle = false;
      const n = asset.frames.length;
      const tolerance = settings.cutoutTolerance;
      const assetId = asset.id;
      const mobile = isMobileRef.current;

      const scheduleNext = (delay = 16) => {
        if (cancelled) return;
        const win = window as Window & {
          requestIdleCallback?: (
            cb: (deadline: { timeRemaining: () => number }) => void,
            opts?: { timeout: number }
          ) => number;
          cancelIdleCallback?: (id: number) => void;
        };
        if (typeof win.requestIdleCallback === 'function') {
          idleHandle = win.requestIdleCallback(work, { timeout: 120 });
          usedIdle = true;
        } else {
          timerHandle = window.setTimeout(work, delay);
          usedIdle = false;
        }
      };

      const work = () => {
        if (cancelled) return;
        const startIdx = Math.floor((normAngle(angleRef.current) / 360) * n) % n;
        let allLoaded = true;
        let foundIdx = -1;

        const maxScan = mobile ? Math.min(n, 11) : n;
        for (let step = 0; step < maxScan; step++) {
          // Symmetric outward order around current frame: 0, +1, -1, +2, -2, ...
          const offset = mobile
            ? step === 0
              ? 0
              : step % 2 === 1
              ? Math.ceil(step / 2)
              : -Math.ceil(step / 2)
            : step;
          const idx = (startIdx + offset + n) % n;
          const img = imagesRef.current[idx];
          if (!img || !img.naturalWidth) {
            allLoaded = false;
            continue;
          }
          const key = `${assetId}:${idx}:${tolerance}`;
          if (!cutoutCacheRef.current.has(key)) {
            foundIdx = idx;
            break;
          }
        }

        if (foundIdx >= 0) {
          const img = imagesRef.current[foundIdx];
          if (img && img.naturalWidth) {
            const key = `${assetId}:${foundIdx}:${tolerance}`;
            const cut = cutoutCanvasFrameSafe(
              img,
              tolerance,
              true,
              mobile ? MOBILE_CUTOUT_MAX_DIM : undefined
            );
            if (cut) {
              const maxCache = mobile ? MOBILE_CACHE_MAX : Math.max(240, n + 16);
              if (cutoutCacheRef.current.size >= maxCache) {
                for (const [oldKey, oldCanvas] of cutoutCacheRef.current.entries()) {
                  if (oldCanvas !== lastDrawnFrameRef.current) {
                    cutoutCacheRef.current.delete(oldKey);
                    scheduleReleaseCanvas(oldCanvas);
                    break;
                  }
                }
              }
              cutoutCacheRef.current.set(key, cut);
            }
          }
          scheduleNext(0);
        } else if (!allLoaded) {
          timerHandle = window.setTimeout(() => scheduleNext(16), 150);
          usedIdle = false;
        }
      };

      scheduleNext(16);
      return () => {
        cancelled = true;
        const win = window as Window & { cancelIdleCallback?: (id: number) => void };
        if (usedIdle && typeof win.cancelIdleCallback === 'function' && idleHandle) {
          win.cancelIdleCallback(idleHandle);
        }
        if (timerHandle) {
          window.clearTimeout(timerHandle);
        }
      };
    }, [asset.id, asset.frames.length, settings.cutoutEnabled, settings.cutoutTolerance]);

    const getDrawableFrame = useCallback(
      (idx: number): HTMLImageElement | HTMLCanvasElement | null => {
        const assetId = activeAssetIdRef.current;
        const nearestIdx = findNearestLoadedFrameIdx(
          imagesRef.current,
          idx,
          (im) => im.naturalWidth > 0
        );
        let resolvedKey = '';
        let img: HTMLImageElement | null = null;
        if (nearestIdx >= 0) {
          img = imagesRef.current[nearestIdx];
          resolvedKey = `${assetId}:${nearestIdx}`;
        } else if (fallbackImageRef.current && fallbackImageRef.current.naturalWidth) {
          img = fallbackImageRef.current;
          resolvedKey = `${assetId}:fallback`;
        } else {
          return null;
        }
        if (!img) return null;

        const s = settingsRef.current;
        if (!s.cutoutEnabled) {
          lastDrawnFrameRef.current = img;
          lastDrawnAssetIdRef.current = assetId;
          return img;
        }

        const key = `${resolvedKey}:${s.cutoutTolerance}`;
        const cached = cutoutCacheRef.current.get(key);
        if (cached) {
          // Promote to MRU tail for proper LRU eviction
          cutoutCacheRef.current.delete(key);
          cutoutCacheRef.current.set(key, cached);
          lastDrawnFrameRef.current = cached;
          lastDrawnAssetIdRef.current = assetId;
          return cached;
        }

        const mobile = isMobileRef.current;
        const cut = cutoutCanvasFrameSafe(
          img,
          s.cutoutTolerance,
          true,
          mobile ? MOBILE_CUTOUT_MAX_DIM : undefined
        );
        if (!cut) {
          // Prefer last good frame of current asset over flashing an un-cutout white box
          if (lastDrawnFrameRef.current && lastDrawnAssetIdRef.current === assetId) {
            return lastDrawnFrameRef.current;
          }
          return img;
        }

        const maxCache = mobile ? MOBILE_CACHE_MAX : Math.max(240, imagesRef.current.length + 16);
        if (cutoutCacheRef.current.size >= maxCache) {
          for (const [oldKey, oldCanvas] of cutoutCacheRef.current.entries()) {
            if (oldCanvas !== lastDrawnFrameRef.current) {
              cutoutCacheRef.current.delete(oldKey);
              scheduleReleaseCanvas(oldCanvas);
              break;
            }
          }
        }
        cutoutCacheRef.current.set(key, cut);
        lastDrawnFrameRef.current = cut;
        lastDrawnAssetIdRef.current = assetId;
        return cut;
      },
      []
    );

    const drawPedestal = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      footY: number,
      rx: number,
      yawDeg: number,
      dark: boolean,
      cyber: boolean
    ) => {
      const tiltRatio = 0.24;
      const ry = rx * tiltRatio;
      const depth = rx * 0.12;

      ctx.save();

      // Floor ambient shadow beneath pedestal
      ctx.save();
      ctx.translate(cx, footY + depth + ry * 0.28);
      ctx.scale(1, tiltRatio);
      const underGrad = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx * 1.28);
      underGrad.addColorStop(0, dark ? 'rgba(0,0,0,0.62)' : 'rgba(30,43,79,0.20)');
      underGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = underGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 1.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Extruded cylinder rim
      const sideGrad = ctx.createLinearGradient(cx - rx, footY, cx + rx, footY);
      if (cyber) {
        sideGrad.addColorStop(0, '#1e293b');
        sideGrad.addColorStop(0.28, '#2dd4bf');
        sideGrad.addColorStop(0.52, '#0f172a');
        sideGrad.addColorStop(0.78, '#818cf8');
        sideGrad.addColorStop(1, '#1e293b');
      } else if (dark) {
        sideGrad.addColorStop(0, '#1c2436');
        sideGrad.addColorStop(0.35, '#475569');
        sideGrad.addColorStop(0.6, '#1e293b');
        sideGrad.addColorStop(1, '#0f172a');
      } else {
        sideGrad.addColorStop(0, '#d8d2c6');
        sideGrad.addColorStop(0.32, '#f7f4ee');
        sideGrad.addColorStop(0.65, '#cbc4b6');
        sideGrad.addColorStop(1, '#b8b0a1');
      }

      ctx.beginPath();
      ctx.ellipse(cx, footY + depth, rx, ry, 0, 0, Math.PI);
      ctx.lineTo(cx - rx, footY);
      ctx.ellipse(cx, footY, rx, ry, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fillStyle = sideGrad;
      ctx.fill();

      // Top platter surface
      ctx.beginPath();
      ctx.ellipse(cx, footY, rx, ry, 0, 0, Math.PI * 2);
      const topGrad = ctx.createRadialGradient(cx, footY - ry * 0.2, rx * 0.05, cx, footY, rx);
      if (cyber) {
        topGrad.addColorStop(0, '#1e2c4a');
        topGrad.addColorStop(0.7, '#0f172a');
        topGrad.addColorStop(1, '#1e3a5f');
      } else if (dark) {
        topGrad.addColorStop(0, '#2a354d');
        topGrad.addColorStop(0.75, '#182032');
        topGrad.addColorStop(1, '#26324a');
      } else {
        topGrad.addColorStop(0, '#ffffff');
        topGrad.addColorStop(0.78, '#f0ece4');
        topGrad.addColorStop(1, '#e1dbd0');
      }
      ctx.fillStyle = topGrad;
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, rx * 0.01);
      ctx.strokeStyle = cyber
        ? 'rgba(45, 212, 191, 0.72)'
        : dark
        ? 'rgba(148, 163, 184, 0.42)'
        : 'rgba(30, 43, 79, 0.16)';
      ctx.stroke();

      // Rotating inner concentric ring + compass ticks synced 1:1 with yaw angle
      ctx.beginPath();
      ctx.ellipse(cx, footY, rx * 0.82, ry * 0.82, 0, 0, Math.PI * 2);
      ctx.strokeStyle = cyber
        ? 'rgba(129, 140, 248, 0.45)'
        : dark
        ? 'rgba(45, 212, 191, 0.35)'
        : 'rgba(26, 127, 116, 0.28)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      const radOffset = (-yawDeg * Math.PI) / 180 + Math.PI / 2;
      const tickCount = 36;
      for (let i = 0; i < tickCount; i++) {
        const theta = radOffset + (i / tickCount) * Math.PI * 2;
        const isCardinal = i % 9 === 0;
        const isMajor = i % 3 === 0;
        const rInner = isCardinal ? 0.74 : isMajor ? 0.82 : 0.87;
        const rOuter = 0.94;
        const x1 = cx + Math.cos(theta) * rx * rInner;
        const y1 = footY + Math.sin(theta) * ry * rInner;
        const x2 = cx + Math.cos(theta) * rx * rOuter;
        const y2 = footY + Math.sin(theta) * ry * rOuter;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineWidth = isCardinal ? 2.2 : isMajor ? 1.4 : 0.9;
        ctx.strokeStyle = isCardinal
          ? i === 0
            ? '#1A7F74'
            : cyber
            ? 'rgba(45, 212, 191, 0.88)'
            : dark
            ? 'rgba(226, 232, 240, 0.72)'
            : 'rgba(30, 43, 79, 0.5)'
          : dark
          ? 'rgba(148, 163, 184, 0.32)'
          : 'rgba(30, 43, 79, 0.16)';
        ctx.stroke();
      }

      // Glowing cyber rim reflection on front arc
      if (dark) {
        ctx.beginPath();
        ctx.ellipse(cx, footY + depth * 0.5, rx * 0.99, ry * 0.99, 0, 0.15 * Math.PI, 0.85 * Math.PI);
        ctx.strokeStyle = cyber ? 'rgba(45, 212, 191, 0.55)' : 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      ctx.restore();
    };

    const drawAcrylicCase = (
      ctx: CanvasRenderingContext2D,
      cx: number,
      topY: number,
      bottomY: number,
      halfW: number,
      dark: boolean
    ) => {
      const h = bottomY - topY;
      ctx.save();
      const grad = ctx.createLinearGradient(cx - halfW, topY, cx + halfW, bottomY);
      grad.addColorStop(0, dark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.34)');
      grad.addColorStop(0.28, 'rgba(255,255,255,0.02)');
      grad.addColorStop(0.75, 'rgba(255,255,255,0.01)');
      grad.addColorStop(1, dark ? 'rgba(56,189,248,0.10)' : 'rgba(30,43,79,0.05)');

      ctx.fillStyle = grad;
      ctx.strokeStyle = dark ? 'rgba(226,232,240,0.28)' : 'rgba(30,43,79,0.18)';
      ctx.lineWidth = 1.4;
      const r = 10;
      ctx.beginPath();
      ctx.roundRect(cx - halfW, topY, halfW * 2, h, r);
      ctx.fill();
      ctx.stroke();

      // Diagonal glass specular sheen
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(cx - halfW + 2, topY + 2, halfW * 2 - 4, h - 4, r - 2);
      ctx.clip();
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.moveTo(cx - halfW + 22, topY);
      ctx.lineTo(cx - halfW + 64, topY);
      ctx.lineTo(cx - halfW + 10, bottomY);
      ctx.lineTo(cx - halfW - 32, bottomY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Top bezel lip
      ctx.fillStyle = dark ? 'rgba(255,255,255,0.14)' : 'rgba(30,43,79,0.06)';
      ctx.fillRect(cx - halfW + 6, topY + 2, halfW * 2 - 12, 3);
      ctx.restore();
    };

    const drawStageToContext = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        cw: number,
        ch: number,
        nowSec: number,
        opts?: { includeBackdrop?: boolean; forVideo?: boolean; pushTelemetry?: boolean }
      ) => {
        const s = settingsRef.current;
        const dark = s.theme === 'obsidian' || s.theme === 'cyber';
        const cyber = s.theme === 'cyber';

        const n = imagesRef.current.length;
        const a = normAngle(angleRef.current);
        const sampleAngle = invertSpinRef.current ? normAngle(360 - a) : a;
        const exact = n > 0 ? (sampleAngle / 360) * n : 0;
        const idxA = n > 0 ? Math.floor(exact) % n : 0;
        const idxB = n > 0 ? (idxA + 1) % n : 0;
        const frac = exact - Math.floor(exact);
        const smoothFrac = frac * frac * (3 - 2 * frac);
        const nearestIdx = idxA;
        const cam = renderCamRef.current;
        const clamped = clampStageCamera(cam.zoom, cam.panX, cam.panY, s.pedestalEnabled);

        const isMoving =
          dragRef.current.active ||
          pinchRef.current.active ||
          s.autoRotate ||
          tweenTargetRef.current !== null ||
          Math.abs(velRef.current) > 0.5;
        const isWrapSeam = idxA === n - 1 && idxB === 0;
        const useInterp =
          n > 0 &&
          s.interpEnabled &&
          isMoving &&
          !isWrapSeam &&
          frac > 0.02 &&
          frac < 0.98;

        ctx.clearRect(0, 0, cw, ch);

        if (opts?.includeBackdrop) {
          drawStageBackdrop(ctx, cw, ch, s.theme, Boolean(opts?.forVideo));
        }

        // Ambient floating showcase motes on dark themes
        if (dark) {
          ctx.save();
          for (const p of particlesRef.current) {
            const px = ((p.x + Math.sin(nowSec * 0.4 + p.phase) * 0.025) % 1) * cw;
            const py = (((p.y - nowSec * p.spd) % 1) + 1) % 1 * ch;
            const alpha = 0.16 + 0.18 * Math.sin(nowSec * 1.4 + p.phase);
            ctx.fillStyle = cyber
              ? `rgba(94, 234, 212, ${alpha.toFixed(3)})`
              : `rgba(226, 232, 240, ${alpha.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(px, py, p.r * (cw / 900), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        if (n === 0) return;

        const drawA = useInterp ? getDrawableFrame(idxA) : getDrawableFrame(nearestIdx);
        const drawB = useInterp ? getDrawableFrame(idxB) : null;

        // Calculate stage layout anchored at chest/shoulder pivot so head stays visible when zooming
        const metrics = computeStageVerticalMetrics(s.pedestalEnabled);
        const refImg = drawA;
        const iw = refImg
          ? refImg instanceof HTMLImageElement
            ? refImg.naturalWidth
            : refImg.width
          : 540;
        const ih = refImg
          ? refImg instanceof HTMLImageElement
            ? refImg.naturalHeight
            : refImg.height
          : 960;
        const aspect = iw > 0 && ih > 0 ? iw / ih : 540 / 960;
        const dh = ch * metrics.baseH * clamped.zoom;
        const dw = dh * aspect;
        const cx = cw * 0.5 + clamped.panX * cw;
        const footBaseY =
          ch *
          (metrics.pivotY +
            metrics.baseH * STAGE_PIVOT_FROM_FEET * clamped.zoom +
            clamped.panY);
        const footLift = ch * 0.048 * clamped.zoom;

        // 3D Perspective Turntable Pedestal behind feet
        if (s.pedestalEnabled) {
          const rx = Math.max(dw * 0.52, Math.min(cw * 0.34, dh * 0.28));
          drawPedestal(ctx, cx, footBaseY - footLift, rx, a, dark, cyber);
        }

        // Character contact shadow on pedestal/floor
        ctx.save();
        ctx.translate(cx, footBaseY - footLift);
        ctx.scale(1, 0.2);
        const shR = Math.max(dw * 0.24, 30);
        const shGrad = ctx.createRadialGradient(0, 0, shR * 0.1, 0, 0, shR);
        shGrad.addColorStop(0, dark ? 'rgba(0,0,0,0.45)' : 'rgba(30,43,79,0.16)');
        shGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.arc(0, 0, shR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Draw character frame locked firmly to the pedestal/floor
        const drawChar = (source: HTMLImageElement | HTMLCanvasElement, alpha: number) => {
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(cx, footBaseY);

          // If white studio frame is displayed on a white/paper card without cutout, round corners softly
          if (!s.cutoutEnabled && !dark && s.theme !== 'white' && s.theme !== 'transparent') {
            ctx.beginPath();
            ctx.roundRect(-dw * 0.5, -dh, dw, dh, Math.max(14, dw * 0.04));
            ctx.clip();
          }
          ctx.drawImage(source, -dw * 0.5, -dh, dw, dh);
          ctx.restore();
        };

        const isBlending = Boolean(drawA && drawB && drawB !== drawA && useInterp);
        if (isBlending && drawA && drawB) {
          if (s.cutoutEnabled) {
            // Exact premultiplied RGBA cross-fade via offscreen canvas so transparent
            // silhouettes fade out properly instead of showing double-solid ghosts.
            let bc = blendCanvasRef.current;
            if (!bc) {
              bc = document.createElement('canvas');
              blendCanvasRef.current = bc;
            }
            if (bc.width !== iw || bc.height !== ih) {
              bc.width = Math.max(1, iw);
              bc.height = Math.max(1, ih);
            }
            const bctx = bc.getContext('2d');
            if (bctx) {
              bctx.globalCompositeOperation = 'source-over';
              bctx.globalAlpha = 1;
              bctx.clearRect(0, 0, bc.width, bc.height);
              bctx.globalAlpha = 1 - smoothFrac;
              bctx.drawImage(drawA, 0, 0, bc.width, bc.height);
              bctx.globalCompositeOperation = 'lighter';
              bctx.globalAlpha = smoothFrac;
              bctx.drawImage(drawB, 0, 0, bc.width, bc.height);
              bctx.globalCompositeOperation = 'source-over';
              bctx.globalAlpha = 1;
              drawChar(bc, 1);
            } else {
              drawChar(drawA, 1);
            }
          } else {
            drawChar(drawA, 1);
            drawChar(drawB, smoothFrac);
          }
        } else if (drawA) {
          drawChar(drawA, 1);
        }

        // Acrylic collectible display case overlay
        if (s.acrylicCaseEnabled) {
          const caseHalfW = Math.max(dw * 0.54, ch * 0.19 * clamped.zoom);
          const caseTopY = footBaseY - dh + ch * 0.01 * clamped.zoom;
          const caseBottomY = footBaseY - ch * 0.01 * clamped.zoom;
          drawAcrylicCase(ctx, cx, caseTopY, caseBottomY, caseHalfW, dark);
        }

        // Throttled telemetry push to React inspector rail (<= ~11Hz during motion, 0Hz when idle)
        if (opts?.pushTelemetry) {
          const nowMs = nowSec * 1000;
          const activeFrameIdx = isBlending ? idxA : nearestIdx;
          const last = lastTelemetryRef.current;
          if (
            onTelemetry &&
            nowMs - last.t >= 90 &&
            (Math.abs(a - last.a) > 0.15 || activeFrameIdx !== last.f)
          ) {
            lastTelemetryRef.current = { a, f: activeFrameIdx, t: nowMs };
            if (isBlending) {
              onTelemetry(a, idxA, idxB, smoothFrac);
            } else {
              onTelemetry(a, nearestIdx, nearestIdx, 0);
            }
            const nearest = (Math.round(a / 45) % 8) * 45;
            setActivePreset((prev) => (prev === nearest ? prev : nearest));
          }
        }
      },
      [getDrawableFrame, onTelemetry]
    );

    const renderScene = useCallback(
      (nowSec: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const cw = canvas.width;
        const ch = canvas.height;
        const s = settingsRef.current;
        const dark = s.theme === 'obsidian' || s.theme === 'cyber';
        const n = imagesRef.current.length;
        const a = normAngle(angleRef.current);
        const sampleAngle = invertSpinRef.current ? normAngle(360 - a) : a;
        const exact = n > 0 ? (sampleAngle / 360) * n : 0;
        const idxA = n > 0 ? Math.floor(exact) % n : 0;
        const idxB = n > 0 ? (idxA + 1) % n : 0;
        const frac = exact - Math.floor(exact);
        const smoothFrac = frac * frac * (3 - 2 * frac);
        const cam = renderCamRef.current;
        const clamped = clampStageCamera(cam.zoom, cam.panX, cam.panY, s.pedestalEnabled);
        const isMoving =
          dragRef.current.active ||
          pinchRef.current.active ||
          s.autoRotate ||
          tweenTargetRef.current !== null ||
          Math.abs(velRef.current) > 0.5;
        const isWrapSeam = idxA === n - 1 && idxB === 0;
        const useInterp =
          n > 0 && s.interpEnabled && isMoving && !isWrapSeam && frac > 0.02 && frac < 0.98;

        const recCanvas = recordCanvasRef.current;
        const sig = `${activeAssetIdRef.current}|${idxA}|${useInterp ? smoothFrac.toFixed(2) : '-'}|${clamped.zoom.toFixed(3)}|${clamped.panX.toFixed(4)}|${clamped.panY.toFixed(4)}|${s.theme}|${s.pedestalEnabled}|${s.cutoutEnabled}|${s.cutoutTolerance}|${s.acrylicCaseEnabled}|${cw}|${ch}|${invertSpinRef.current}`;
        if (!dark && !recCanvas && !needsRenderRef.current && sig === lastRenderSigRef.current) {
          return;
        }
        needsRenderRef.current = false;
        lastRenderSigRef.current = sig;

        drawStageToContext(ctx, cw, ch, nowSec, {
          includeBackdrop: false,
          pushTelemetry: true,
        });

        if (recCanvas) {
          const recCtx = recCanvas.getContext('2d');
          if (recCtx) {
            drawStageToContext(recCtx, RECORD_VIDEO_WIDTH, RECORD_VIDEO_HEIGHT, nowSec, {
              includeBackdrop: true,
              forVideo: true,
              pushTelemetry: false,
            });
          }
        }
      },
      [drawStageToContext]
    );

    // ResizeObserver for crisp DPR rendering without clearing/flashing canvas needlessly
    useEffect(() => {
      const el = containerRef.current;
      const canvas = canvasRef.current;
      if (!el || !canvas) return;
      const updateSize = () => {
        const rect = el.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, isMobileRef.current ? 2 : 2.25);
        const nextW = Math.max(1, Math.round(rect.width * dpr));
        const nextH = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width === nextW && canvas.height === nextH) return;
        canvas.width = nextW;
        canvas.height = nextH;
        needsRenderRef.current = true;
        renderScene(performance.now() / 1000);
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(el);
      return () => ro.disconnect();
    }, [renderScene]);

    // Main RAF loop (skips idle redraws on light themes to prevent iPhone GPU throttling)
    useEffect(() => {
      let rafId = 0;
      let last = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.033, Math.max(0, (now - last) / 1000));
        last = now;

        const s = settingsRef.current;
        let animating = false;

        // Smooth camera interpolation toward target settings (except while actively panning)
        if (dragRef.current.mode !== 'panY' && dragRef.current.mode !== 'pan') {
          const target = clampStageCamera(s.zoom, s.panX, s.panY, s.pedestalEnabled);
          const cam = renderCamRef.current;
          const alpha = Math.min(1, dt * 14);
          const dz = target.zoom - cam.zoom;
          const dx = target.panX - cam.panX;
          const dy = target.panY - cam.panY;
          if (Math.abs(dz) < 0.0005 && Math.abs(dx) < 0.0005 && Math.abs(dy) < 0.0005) {
            if (cam.zoom !== target.zoom || cam.panX !== target.panX || cam.panY !== target.panY) {
              cam.zoom = target.zoom;
              cam.panX = target.panX;
              cam.panY = target.panY;
              animating = true;
            }
          } else {
            cam.zoom += dz * alpha;
            cam.panX += dx * alpha;
            cam.panY += dy * alpha;
            animating = true;
          }
        }

        if (!dragRef.current.active || dragRef.current.mode === 'panY' || dragRef.current.mode === 'pan') {
          if (tweenTargetRef.current !== null) {
            let diff = tweenTargetRef.current - angleRef.current;
            if (diff > 180) diff -= 360;
            if (diff < -180) diff += 360;
            if (Math.abs(diff) < 0.15) {
              angleRef.current = normAngle(tweenTargetRef.current);
              tweenTargetRef.current = null;
            } else {
              angleRef.current = normAngle(angleRef.current + diff * Math.min(1, dt * 11));
            }
            animating = true;
          } else if (Math.abs(velRef.current) > 0.5) {
            angleRef.current = normAngle(angleRef.current + velRef.current * dt);
            velRef.current *= Math.pow(0.06, dt);
            animating = true;
          } else if (s.autoRotate) {
            angleRef.current = normAngle(angleRef.current + BASE_DEG_PER_SEC * s.speed * dt);
            animating = true;
          }
        }

        if (animating || dragRef.current.active || pinchRef.current.active) {
          needsRenderRef.current = true;
        }
        renderScene(now / 1000);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [renderScene]);

    const jumpToAngle = useCallback(
      (deg: number) => {
        onSettingsChange({ autoRotate: false });
        velRef.current = 0;
        tweenTargetRef.current = deg;
        setHasInteracted(true);
      },
      [onSettingsChange]
    );

    const resetCamera = useCallback(() => {
      onSettingsChange({ zoom: 1, panX: 0, panY: 0 });
    }, [onSettingsChange]);

    const applyShotPreset = useCallback(
      (shot: StageShotId) => {
        const s = settingsRef.current;
        onSettingsChange(getShotPresetCamera(shot, s.pedestalEnabled));
        setHasInteracted(true);
      },
      [onSettingsChange]
    );

    const handleSnapshot = useCallback(() => {
      const live = canvasRef.current;
      if (!live || live.width <= 0 || live.height <= 0) return;
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = live.width;
      snapCanvas.height = live.height;
      const snapCtx = snapCanvas.getContext('2d');
      if (!snapCtx) {
        releaseCanvas(snapCanvas);
        return;
      }
      drawStageToContext(snapCtx, snapCanvas.width, snapCanvas.height, performance.now() / 1000, {
        includeBackdrop: true,
        forVideo: false,
        pushTelemetry: false,
      });
      downloadCanvasSnapshot(snapCanvas, asset.name, () => releaseCanvas(snapCanvas));
      onToast?.(t('stage.snapshotSaved'));
    }, [asset.name, drawStageToContext, onToast, t]);

    useEffect(() => {
      const onFsChange = () => {
        const fsEl =
          document.fullscreenElement ||
          (document as Document & { webkitFullscreenElement?: Element | null })
            .webkitFullscreenElement;
        setIsNativeFullscreen(Boolean(fsEl && fsEl === containerRef.current));
      };
      document.addEventListener('fullscreenchange', onFsChange);
      document.addEventListener('webkitfullscreenchange', onFsChange);
      return () => {
        document.removeEventListener('fullscreenchange', onFsChange);
        document.removeEventListener('webkitfullscreenchange', onFsChange);
      };
    }, []);

    const handleToggleFullscreen = useCallback(async () => {
      const el = containerRef.current;
      if (!el) return;
      const fsDoc = document as Document & {
        webkitFullscreenElement?: Element | null;
        webkitExitFullscreen?: () => Promise<void> | void;
      };
      const fsEl = document.fullscreenElement || fsDoc.webkitFullscreenElement;
      if (fsEl === el) {
        if (document.exitFullscreen) {
          await document.exitFullscreen().catch(() => {});
        } else {
          await fsDoc.webkitExitFullscreen?.();
        }
        return;
      }
      if (isFallbackFullscreen) {
        setIsFallbackFullscreen(false);
        return;
      }
      const reqEl = el as HTMLDivElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      };
      if (reqEl.requestFullscreen) {
        try {
          await reqEl.requestFullscreen();
          return;
        } catch {
          // fallback to CSS fixed fullscreen
        }
      } else if (reqEl.webkitRequestFullscreen) {
        try {
          await reqEl.webkitRequestFullscreen();
          return;
        } catch {
          // fallback to CSS fixed fullscreen
        }
      }
      setIsFallbackFullscreen(true);
    }, [isFallbackFullscreen]);

    const handleToggleRecord = useCallback(async () => {
      if (isRecording && recorderRef.current) {
        setIsRecording(false);
        const rec = recorderRef.current;
        recorderRef.current = null;
        const { blob, ext } = await rec.stop();
        releaseCanvas(recordCanvasRef.current);
        recordCanvasRef.current = null;
        onSettingsChange({ autoRotate: false });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${asset.name.replace(/\s+/g, '_')}_360_spin.${ext}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        onToast?.(t('stage.recordSaved', { ext: ext.toUpperCase() }));
        return;
      }
      try {
        const recCanvas = document.createElement('canvas');
        recCanvas.width = RECORD_VIDEO_WIDTH;
        recCanvas.height = RECORD_VIDEO_HEIGHT;
        const recCtx = recCanvas.getContext('2d');
        if (!recCtx) {
          releaseCanvas(recCanvas);
          throw new Error(t('stage.recordFailed'));
        }
        // Paint first vertical 9:16 composited frame synchronously so frame 0 has full backdrop
        drawStageToContext(
          recCtx,
          RECORD_VIDEO_WIDTH,
          RECORD_VIDEO_HEIGHT,
          performance.now() / 1000,
          { includeBackdrop: true, forVideo: true, pushTelemetry: false }
        );
        const rec = startCanvasSpinRecording(recCanvas);
        recordCanvasRef.current = recCanvas;
        recorderRef.current = rec;
        needsRenderRef.current = true;
        onSettingsChange({ autoRotate: true });
        setIsRecording(true);
        onToast?.(t('stage.recordStarted'));
      } catch (err: any) {
        releaseCanvas(recordCanvasRef.current);
        recordCanvasRef.current = null;
        onToast?.(err?.message || t('stage.recordFailed'));
      }
    }, [asset.name, drawStageToContext, isRecording, onSettingsChange, onToast, t]);

    useImperativeHandle(
      ref,
      () => ({
        jumpToAngle,
        setAngleImmediate: (deg: number) => {
          tweenTargetRef.current = null;
          velRef.current = 0;
          angleRef.current = normAngle(deg);
          onSettingsChange({ autoRotate: false });
        },
        resetCamera,
        snapshot: handleSnapshot,
      }),
      [jumpToAngle, resetCamera, handleSnapshot, onSettingsChange]
    );

    // Keyboard shortcuts
    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (e.key === 'Escape' && isFallbackFullscreen) {
          setIsFallbackFullscreen(false);
          return;
        }
        if (e.key === 'ArrowLeft') {
          onSettingsChange({ autoRotate: false });
          tweenTargetRef.current = null;
          angleRef.current = normAngle(angleRef.current - 3);
        } else if (e.key === 'ArrowRight') {
          onSettingsChange({ autoRotate: false });
          tweenTargetRef.current = null;
          angleRef.current = normAngle(angleRef.current + 3);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          const s = settingsRef.current;
          const next = clampStageCamera(s.zoom, s.panX, s.panY + 0.08, s.pedestalEnabled);
          onSettingsChange({ panY: next.panY });
          setHasInteracted(true);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          const s = settingsRef.current;
          const next = clampStageCamera(s.zoom, s.panX, s.panY - 0.08, s.pedestalEnabled);
          onSettingsChange({ panY: next.panY });
          setHasInteracted(true);
        } else if (e.key === ' ') {
          e.preventDefault();
          onSettingsChange({ autoRotate: !settingsRef.current.autoRotate });
        } else if (e.key.toLowerCase() === 'r') {
          resetCamera();
        }
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [onSettingsChange, resetCamera, isFallbackFullscreen]);

    // Native non-passive wheel listener for smooth cursor-anchored zoom
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const normX = (e.clientX - rect.left) / rect.width;
        const normY = (e.clientY - rect.top) / rect.height;
        const s = settingsRef.current;
        const nextZoom = s.zoom - e.deltaY * 0.0012;
        const nextCam = zoomStageAtPoint(
          { zoom: s.zoom, panX: s.panX, panY: s.panY },
          nextZoom,
          normX,
          normY,
          s.pedestalEnabled
        );
        setHasInteracted(true);
        onSettingsChange(nextCam);
      };
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => el.removeEventListener('wheel', onWheel);
    }, [onSettingsChange]);

    // Prevent iOS Safari long-press text selection / copy callout / loupe on stage background
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;
      const onTouchStart = (e: TouchEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button, a, input, select, textarea')) return;
        e.preventDefault();
      };
      el.addEventListener('touchstart', onTouchStart, { passive: false });
      return () => el.removeEventListener('touchstart', onTouchStart);
    }, []);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture(e.pointerId);
      setHasInteracted(true);

      // Two-finger pinch-to-zoom & pan on touch screens
      if (activePointersRef.current.size === 2) {
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const s = settingsRef.current;
        const cam = clampStageCamera(
          renderCamRef.current.zoom,
          renderCamRef.current.panX,
          renderCamRef.current.panY,
          s.pedestalEnabled
        );
        pinchRef.current = {
          active: true,
          startDist: Math.max(10, dist),
          startMidX: midX,
          startMidY: midY,
          startCam: cam,
        };
        dragRef.current.active = false;
        dragRef.current.mode = 'pan';
        velRef.current = 0;
        setDragCursor('pan');
        return;
      }

      const isForcedPan = e.button === 1 || e.button === 2 || e.shiftKey;
      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        lastTime: performance.now(),
        moved: false,
        mode: 'undecided',
        isForcedPan,
      };
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      // Live two-finger pinch zoom & pan
      if (pinchRef.current.active && activePointersRef.current.size >= 2) {
        const el = containerRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const pts = Array.from(activePointersRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const pr = pinchRef.current;
        const ratio = dist / pr.startDist;
        const normX = (pr.startMidX - rect.left) / rect.width;
        const normY = (pr.startMidY - rect.top) / rect.height;
        const s = settingsRef.current;
        const zoomed = zoomStageAtPoint(
          pr.startCam,
          pr.startCam.zoom * ratio,
          normX,
          normY,
          s.pedestalEnabled
        );
        const panDx = (midX - pr.startMidX) / rect.width;
        const panDy = (midY - pr.startMidY) / rect.height;
        const clamped = clampStageCamera(
          zoomed.zoom,
          zoomed.panX + panDx,
          zoomed.panY + panDy,
          s.pedestalEnabled
        );
        renderCamRef.current = clamped;
        return;
      }

      const d = dragRef.current;
      if (!d.active || d.pointerId !== e.pointerId) return;
      const now = performance.now();
      const dx = e.clientX - d.lastX;
      const dy = e.clientY - d.lastY;
      const dt = Math.max(12, Math.min(80, now - d.lastTime)) / 1000;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      d.lastTime = now;

      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) {
        d.moved = true;
        if (d.isForcedPan) {
          d.mode = 'pan';
          setDragCursor('pan');
        } else if (Math.abs(e.clientY - d.startY) > Math.abs(e.clientX - d.startX) * 1.15) {
          d.mode = 'panY';
          setDragCursor('panY');
        } else {
          d.mode = 'rotate';
          setDragCursor('rotate');
          velRef.current = 0;
          tweenTargetRef.current = null;
          onSettingsChange({ autoRotate: false });
        }
      }

      if (!d.moved) return;

      if (d.mode === 'panY' || d.mode === 'pan') {
        const rectW = Math.max(200, containerRef.current?.clientWidth || 400);
        const rectH = Math.max(200, containerRef.current?.clientHeight || 500);
        const cam = renderCamRef.current;
        const s = settingsRef.current;
        const nextPanX = d.mode === 'pan' ? cam.panX + dx / rectW : cam.panX;
        const nextPanY = cam.panY + dy / rectH;
        const clamped = clampStageCamera(cam.zoom, nextPanX, nextPanY, s.pedestalEnabled);
        cam.panX = clamped.panX;
        cam.panY = clamped.panY;
        needsRenderRef.current = true;
      } else if (d.mode === 'rotate') {
        const w = Math.max(260, containerRef.current?.clientWidth || 400);
        const deltaDeg = Math.max(-45, Math.min(45, -(dx / w) * 340));
        angleRef.current = normAngle(angleRef.current + deltaDeg);
        velRef.current = velRef.current * 0.45 + (deltaDeg / dt) * 0.55;
        needsRenderRef.current = true;
      }
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (pinchRef.current.active) {
        if (activePointersRef.current.size < 2) {
          pinchRef.current.active = false;
          dragRef.current.mode = 'undecided';
          setDragCursor('none');
          const s = settingsRef.current;
          const clamped = clampStageCamera(
            renderCamRef.current.zoom,
            renderCamRef.current.panX,
            renderCamRef.current.panY,
            s.pedestalEnabled
          );
          onSettingsChange(clamped);
        }
        return;
      }
      const d = dragRef.current;
      if (!d.active || d.pointerId !== e.pointerId) return;
      const finishedMode = d.mode;
      const idleAfterLastMove = performance.now() - d.lastTime;
      d.active = false;
      d.mode = 'undecided';
      d.isForcedPan = false;
      setDragCursor('none');
      if (!d.moved) {
        // Pure click keeps the character completely still
      } else if (finishedMode === 'panY' || finishedMode === 'pan') {
        const s = settingsRef.current;
        const clamped = clampStageCamera(
          renderCamRef.current.zoom,
          renderCamRef.current.panX,
          renderCamRef.current.panY,
          s.pedestalEnabled
        );
        onSettingsChange({ panX: clamped.panX, panY: clamped.panY });
      } else if (finishedMode === 'rotate') {
        if (idleAfterLastMove > 80) {
          velRef.current = 0;
        } else {
          velRef.current = Math.max(-360, Math.min(360, velRef.current));
        }
      }
    };

    const activeShot = detectActiveShot(
      { zoom: settings.zoom, panX: settings.panX, panY: settings.panY },
      settings.pedestalEnabled
    );
    const isCameraModified =
      Math.abs(settings.zoom - 1) > 0.01 ||
      Math.abs(settings.panX) > 0.01 ||
      Math.abs(settings.panY) > 0.01;
    const cursorClass =
      dragCursor === 'panY'
        ? 'cursor-ns-resize'
        : dragCursor === 'pan'
        ? 'cursor-move'
        : dragCursor === 'rotate'
        ? 'cursor-grabbing'
        : 'cursor-grab';

    const loadingPct = asset.frames.length
      ? Math.round((loadedCount / asset.frames.length) * 100)
      : 100;

    return (
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('button')) return;
          resetCamera();
        }}
        style={{
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          touchAction: 'none',
        }}
        className={`${
          isFullscreen
            ? 'fixed inset-0 z-[80] w-screen h-dvh'
            : 'relative flex-1 min-w-0 min-h-[380px]'
        } overflow-hidden select-none touch-none ${cursorClass} stage-bg-${settings.theme}`}
      >
        <canvas
          ref={canvasRef}
          className="w-full h-full block"
          style={{ transform: 'translateZ(0)', WebkitBackfaceVisibility: 'hidden' }}
        />

        {/* Top HUD Bar (single safe row, zero overlap on 390px mobile) */}
        <div className="pointer-events-none absolute top-2.5 inset-x-2.5 sm:top-3.5 sm:inset-x-3.5 z-20 flex items-start justify-between gap-2">
          {/* Status Chip */}
          <div
            className={`pointer-events-none flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-full text-[11px] font-semibold backdrop-blur-md border min-w-0 max-w-[44vw] sm:max-w-[40vw] ${
              isDarkTheme
                ? 'bg-[#0F172A]/65 border-white/15 text-slate-100'
                : 'bg-white/85 border-[#E5E0D6] text-[#1E2B4F]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                loadedCount >= asset.frames.length ? 'bg-[#10B981]' : 'bg-[#F59E0B] animate-pulse'
              }`}
            />
            <span className="truncate">{displayName}</span>
            <span className="hidden sm:inline shrink-0 opacity-75">
              ·{' '}
              {loadedCount >= asset.frames.length
                ? t('stage.framesReady', { count: asset.frames.length })
                : t('stage.loadingPct', { pct: loadingPct })}
            </span>
          </div>

          {/* Right Shot Preset Capsule, Fullscreen & Hint */}
          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <div className="flex items-center gap-1 sm:gap-1.5">
              <div
                className={`pointer-events-auto flex items-center gap-0.5 p-0.5 sm:p-1 rounded-full backdrop-blur-md border shadow-xs ${
                  isDarkTheme
                    ? 'bg-[#0F172A]/68 border-white/15 text-slate-100'
                    : 'bg-white/85 border-[#E5E0D6] text-[#1E2B4F]'
                }`}
              >
                {STAGE_SHOT_PRESETS.map((shot) => {
                  const active = activeShot === shot.id;
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      onClick={() => applyShotPreset(shot.id)}
                      className={`px-2 sm:px-2.5 py-1 rounded-full text-[10.5px] sm:text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1A7F74] text-white shadow-xs'
                          : isDarkTheme
                          ? 'text-slate-200 hover:bg-white/10'
                          : 'text-[#4C4843] hover:bg-[#F3F0E8]'
                      }`}
                    >
                      {t(`stage.shot.${shot.id}`)}
                    </button>
                  );
                })}
                {isCameraModified && (
                  <>
                    <span
                      className={`hidden sm:inline-block w-px h-3.5 mx-0.5 ${
                        isDarkTheme ? 'bg-white/15' : 'bg-[#E5E0D6]'
                      }`}
                    />
                    <span
                      className={`hidden sm:inline px-1 text-[10.5px] font-mono-num font-bold ${
                        isDarkTheme ? 'text-teal-300' : 'text-[#1A7F74]'
                      }`}
                    >
                      {settings.zoom.toFixed(1)}×
                    </span>
                    <button
                      type="button"
                      onClick={resetCamera}
                      title={t('stage.resetViewTitle')}
                      aria-label={t('stage.resetViewTitle')}
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition cursor-pointer ${
                        isDarkTheme
                          ? 'hover:bg-white/15 text-slate-200'
                          : 'hover:bg-[#F3F0E8] text-[#4C4843]'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleToggleFullscreen()}
                title={isFullscreen ? t('stage.exitFullscreenTitle') : t('stage.fullscreenTitle')}
                aria-label={isFullscreen ? t('stage.exitFullscreen') : t('stage.fullscreen')}
                className={`pointer-events-auto inline-flex items-center justify-center gap-1 p-1.5 sm:px-2.5 sm:py-1.5 rounded-full backdrop-blur-md border shadow-xs text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  isFullscreen
                    ? 'bg-[#1A7F74] border-[#1A7F74] text-white'
                    : isDarkTheme
                    ? 'bg-[#0F172A]/68 border-white/15 text-slate-100 hover:bg-white/15'
                    : 'bg-white/85 border-[#E5E0D6] text-[#1E2B4F] hover:border-[#1A7F74] hover:text-[#1A7F74]'
                }`}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('stage.exitFullscreen')}</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('stage.fullscreen')}</span>
                  </>
                )}
              </button>
            </div>

            {!hasInteracted && (
              <div
                className={`hidden sm:flex items-center gap-1.5 px-3 py-1 rounded-full text-[10.5px] backdrop-blur-md border ${
                  isDarkTheme
                    ? 'bg-[#0F172A]/55 border-white/15 text-slate-200'
                    : 'bg-white/75 border-[#E5E0D6] text-[#6D675F]'
                }`}
              >
                {t('stage.hint')}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Floating Control Dock */}
        <div className="absolute bottom-[max(10px,env(safe-area-inset-bottom))] sm:bottom-4 left-1/2 -translate-x-1/2 max-w-[calc(100%-16px)] sm:max-w-[calc(100%-24px)] z-20">
          <div
            className={`flex flex-col sm:flex-row items-center gap-1.5 sm:gap-2 p-1.5 sm:p-2 rounded-2xl border shadow-lg backdrop-blur-md ${
              isDarkTheme
                ? 'bg-[#111827]/82 border-white/15 text-slate-100'
                : 'bg-white/90 border-[#E5E0D6] text-[#1E2B4F]'
            }`}
          >
            {/* 8 Angle Preset Buttons */}
            <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar max-w-full">
              {PRESETS.map((p) => {
                const isAct = activePreset === p.deg;
                return (
                  <button
                    key={p.deg}
                    type="button"
                    onClick={() => jumpToAngle(p.deg)}
                    className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition cursor-pointer whitespace-nowrap ${
                      isAct
                        ? 'bg-[#1A7F74] text-white shadow-xs'
                        : isDarkTheme
                        ? 'hover:bg-white/10 text-slate-200'
                        : 'hover:bg-[#F3F0E8] text-[#4C4843]'
                    }`}
                  >
                    {t(p.key)}
                  </button>
                );
              })}
            </div>

            <div
              className={`hidden sm:block w-px h-5 ${
                isDarkTheme ? 'bg-white/15' : 'bg-[#E5E0D6]'
              }`}
            />

            {/* Playback & Tools */}
            <div className="flex items-center gap-1 max-w-full overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => onSettingsChange({ autoRotate: !settings.autoRotate })}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#1E2B4F] hover:bg-[#16213D] text-white text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
              >
                {settings.autoRotate ? (
                  <Pause className="w-3 h-3" />
                ) : (
                  <Play className="w-3 h-3" />
                )}
                <span>{settings.autoRotate ? t('stage.pause') : t('stage.play')}</span>
              </button>

              {SPEED_OPTIONS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => onSettingsChange({ speed: sp })}
                  className={`h-7 px-1.5 rounded-lg text-[10.5px] font-mono-num font-bold transition cursor-pointer ${
                    settings.speed === sp
                      ? 'bg-[#E5F4F1] text-[#1A7F74] border border-[#1A7F74]/40'
                      : isDarkTheme
                      ? 'text-slate-300 hover:bg-white/10'
                      : 'text-[#6D675F] hover:bg-[#F3F0E8]'
                  }`}
                >
                  {sp}×
                </button>
              ))}

              <button
                type="button"
                onClick={() => onSettingsChange({ interpEnabled: !settings.interpEnabled })}
                title={t('stage.interpTitle')}
                className={`h-7 px-2 rounded-lg text-[10.5px] font-bold border transition cursor-pointer whitespace-nowrap ${
                  settings.interpEnabled
                    ? 'bg-[#E5F4F1] border-[#1A7F74]/40 text-[#1A7F74]'
                    : isDarkTheme
                    ? 'border-white/15 text-slate-300'
                    : 'border-[#DCD6C9] text-[#7A746C]'
                }`}
              >
                {t('stage.interp')}
              </button>

              <button
                type="button"
                onClick={handleSnapshot}
                title={t('stage.snapshotTitle')}
                aria-label={t('stage.snapshotTitle')}
                className={`h-7 w-7 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 ${
                  isDarkTheme ? 'hover:bg-white/10 text-slate-200' : 'hover:bg-[#F3F0E8] text-[#4C4843]'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleToggleRecord}
                title={isRecording ? t('stage.recordStopTitle') : t('stage.recordStartTitle')}
                aria-label={isRecording ? t('stage.recordStopTitle') : t('stage.recordStartTitle')}
                className={`h-7 w-7 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 ${
                  isRecording
                    ? 'bg-[#DC2626] text-white animate-pulse'
                    : isDarkTheme
                    ? 'hover:bg-white/10 text-slate-200'
                    : 'hover:bg-[#F3F0E8] text-[#4C4843]'
                }`}
              >
                {isRecording ? (
                  <Square className="w-3 h-3" fill="currentColor" />
                ) : (
                  <Video className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={resetCamera}
                title={t('stage.resetViewTitle')}
                aria-label={t('stage.resetViewTitle')}
                className={`h-7 w-7 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 ${
                  isDarkTheme ? 'hover:bg-white/10 text-slate-200' : 'hover:bg-[#F3F0E8] text-[#4C4843]'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

Stage3DViewport.displayName = 'Stage3DViewport';
