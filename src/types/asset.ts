export type StylePresetId =
  | 'realistic'
  | 'fashion'
  | 'cosplay'
  | 'cg3d'
  | 'anime'
  | 'figure'
  | 'cyber'
  | 'guofeng'
  | 'custom';

export type StageThemeId =
  | 'paper'
  | 'white'
  | 'obsidian'
  | 'cyber'
  | 'transparent';

export type AssetSourceType =
  | 'builtin'
  | 'text-to-3d'
  | 'photo-to-3d'
  | 'video-import'
  | 'archive-import';

export type ClosureQuality = 'good' | 'fair' | 'jump';

export type VideoAdapterPreset =
  | 'openai-multipart'
  | 'json-first-last'
  | 'json-images-array'
  | 'custom';

export type ImageApiMode = 'auto' | 'images' | 'chat';

export type VideoResolution = '720p' | '1080p';

export interface CharacterAssetMeta {
  id: string;
  name: string;
  subtitle?: string;
  style: StylePresetId;
  sourceType: AssetSourceType;
  favorite?: boolean;
  note?: string;
  prompt?: string;
  frontImageUrl: string;
  thumbnailUrl?: string;
  frameCount: number;
  width: number;
  height: number;
  loopStart: number;
  loopEnd: number;
  totalFrames?: number;
  tailStatic?: boolean;
  closureGap?: number;
  closureQuality?: ClosureQuality;
  hasVideo?: boolean;
  invertSpin?: boolean;
  sizeBytes?: number;
  createdAt: number;
  updatedAt: number;
}

export interface CharacterAsset extends CharacterAssetMeta {
  /** Array of image URLs (preset paths or object URLs), length === frameCount */
  frames: string[];
  /** Optional object URL or static path for original 360° MP4 */
  videoUrl?: string;
}

export interface UploadDraftRecord {
  id: string;
  name: string;
  imageUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: number;
}

export interface GeneratedPortraitRecord {
  id: string;
  name: string;
  description: string;
  style: StylePresetId;
  source?: 'text' | 'ai-cutout';
  imageUrl: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
  createdAt: number;
}

export interface StageSettings {
  theme: StageThemeId;
  pedestalEnabled: boolean;
  cutoutEnabled: boolean;
  cutoutTolerance: number;
  acrylicCaseEnabled: boolean;
  interpEnabled: boolean;
  autoRotate: boolean;
  speed: number;
  zoom: number;
  panX: number;
  panY: number;
}

export interface RelayConfig {
  baseUrl: string;
  apiKey: string;
  rememberKey: boolean;
  imageModel: string;
  imageEditModel: string;
  imageApiMode: ImageApiMode;
  videoModel: string;
  videoResolution: VideoResolution;
  videoAdapterPreset: VideoAdapterPreset;
  videoSubmitPath: string;
  videoStatusPath: string;
  videoContentPath: string;
  videoRequestFormat: 'multipart' | 'json';
  firstFrameField: string;
  lastFrameField: string;
  corsProxyUrl: string;
}

export interface MotionStats {
  frameCount: number;
  diffPrev: number[];
  diffTo0: number[];
  fps: number;
  duration: number;
  meanHorizontalShift?: number;
}

export interface LoopDetectionResult {
  start: number;
  end: number;
  tailStatic: boolean;
  refSpeed: number;
  tailSpeed: number;
  headSkipped: number;
  closureGap: number;
  meanStep: number;
  closureQuality: ClosureQuality;
  notes: string[];
}

export type VideoTaskPhase =
  | 'idle'
  | 'submitting'
  | 'queued'
  | 'running'
  | 'downloading'
  | 'succeeded'
  | 'failed'
  | 'cors_blocked';

export interface VideoTaskState {
  phase: VideoTaskPhase;
  taskId?: string;
  progress?: number;
  elapsedSec: number;
  videoUrl?: string;
  error?: string;
  createdAt?: number;
}

export type CreationTaskPhase =
  | 'generating_portrait'
  | 'portrait_ready'
  | 'generating_video'
  | 'cors_blocked'
  | 'analyzing_video'
  | 'ready_to_extract'
  | 'extracting_frames'
  | 'failed';

export interface CreationTask {
  id: string;
  name: string;
  entryTab: 'text' | 'photo' | 'video';
  sourceType: AssetSourceType;
  style: StylePresetId;
  description: string;
  autoPureWhite: boolean;
  photoMode: 'cutout-studio' | 'fullbody-normalize';
  cutoutTolerance: number;
  cutoutFeather: boolean;
  step: 1 | 2 | 3;
  phase: CreationTaskPhase;
  /** 0..100, or -1 for indeterminate progress */
  progress: number;
  statusText: string;
  elapsedSec: number;
  startedAt?: number;
  createdAt: number;
  updatedAt: number;
  error?: string;
  // Step 1
  uploadedBlob?: Blob;
  uploadedUrl?: string;
  cutoutPreviewUrl?: string;
  portraitBlob?: Blob;
  portraitUrl?: string;
  portraitSavedToHistory?: boolean;
  // Step 2
  videoPromptMode: 'frozen-turntable';
  videoPrompt: string;
  videoSeconds: 5 | 6 | 8 | 10;
  videoResolution: VideoResolution;
  remoteTaskId?: string;
  corsFallbackUrl?: string;
  // Step 3
  videoBlob?: Blob;
  videoName?: string;
  motionStats?: MotionStats;
  loopInfo?: LoopDetectionResult;
  manualStart: number;
  manualEnd: number;
  previewSnapshots: Array<{ frameIdx: number; dataUrl: string }>;
  targetFrames: 60 | 90 | 120;
  webpQuality: number;
  blendSubframes: boolean;
  reverseSpin?: boolean;
  savedAssetId?: string;
}
