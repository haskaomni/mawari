#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
pseudo3d_core.py —— 360° 伪 3D 查看器的核心算法（供 analyze_loop.py / extract_120.py /
build_html.py / run_pipeline.py 共用）。

流程：
  1. 用 ffmpeg 把视频解码成 90x160 灰度缩略图，用于分析运动；
  2. 计算相邻帧差异 diff_prev（运动速度）和每帧与第 0 帧的差异 diff_to_0（离正面的"距离"）；
  3. 自动检测循环区间 [start, end]：
       - 片头：跳过开头几乎静止的重复帧（保留第 0 帧作为正面）；
       - 片尾：如果结尾已经"停住"（最后几帧相邻差异 < 中段运动速度的 8%），
               就裁掉静止尾巴，取回到正面的那一帧作为 end；
               如果结尾仍在缓慢回到正面（没有停住），就直接用最后一帧作为 end。
     这两个样例的检测结果与当初手工选定的区间一致：
       samples/anime/turntable_360.mp4   -> 0..179（结尾静止，自动裁尾）
       samples/realistic/woman_360.mp4   -> 0..192（结尾未停住，用最后一帧）
  4. 运动进度（弧长）均匀重采样：把相邻帧差异累加得到累计运动量 cum，
     在 [0, total_arc) 上等距取 N 个目标（endpoint=False，保证最后一帧回到第 0 帧
     正好是 1/N 步），再用线性插值把目标运动量映射回视频帧号（可为小数）；
  5. 抽取彩色帧：默认取最近的原始帧（清晰，不做混合）；--blend 时对相邻两帧做
     亚帧线性混合（更平滑，但快速运动处可能轻微重影）；
  6. 保存为 WebP，再以 base64 data URI 嵌入 viewer/template.html 的 __FRAMES_JSON__ 占位符。
"""
from __future__ import annotations

import base64
import json
import os
import shutil
import subprocess
from dataclasses import dataclass, field

import numpy as np
from PIL import Image

THUMB_W, THUMB_H = 90, 160
PLACEHOLDER = "__FRAMES_JSON__"


def require_ffmpeg() -> None:
    for tool in ("ffmpeg", "ffprobe"):
        if shutil.which(tool) is None:
            raise SystemExit(
                f"找不到 {tool}。请先安装 FFmpeg（macOS: brew install ffmpeg；"
                "Ubuntu/Debian: sudo apt install ffmpeg；Windows: winget install ffmpeg）。"
            )


def probe_video(path: str) -> dict:
    """返回视频的宽、高、帧率、时长等信息。"""
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate,nb_frames:format=duration",
        "-of", "json", path,
    ])
    info = json.loads(out)
    st = info["streams"][0]
    num, den = (st.get("r_frame_rate") or "0/1").split("/")
    fps = float(num) / float(den) if float(den) else 0.0
    return {
        "width": int(st["width"]),
        "height": int(st["height"]),
        "fps": fps,
        "duration": float(info.get("format", {}).get("duration") or 0.0),
    }


def decode_gray_thumbs(path: str) -> np.ndarray:
    """解码全部帧为 90x160 灰度 float32，形状 (n, 160, 90)。"""
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", path,
        "-vf", f"scale={THUMB_W}:{THUMB_H},format=gray", "-f", "rawvideo", "-",
    ])
    size = THUMB_W * THUMB_H
    n = len(raw) // size
    if n < 8:
        raise SystemExit(f"视频帧数太少（{n}），无法分析。")
    return np.frombuffer(raw[: n * size], dtype=np.uint8).reshape(n, THUMB_H, THUMB_W).astype(np.float32)


def decode_rgb(path: str, width: int, height: int) -> np.ndarray:
    """解码全部帧为指定尺寸的 RGB uint8，形状 (n, height, width, 3)。"""
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", path,
        "-vf", f"scale={width}:{height}:flags=lanczos", "-f", "rawvideo", "-pix_fmt", "rgb24", "-",
    ])
    size = width * height * 3
    n = len(raw) // size
    return np.frombuffer(raw[: n * size], dtype=np.uint8).reshape(n, height, width, 3)


def _smooth(x: np.ndarray, w: int = 5) -> np.ndarray:
    if len(x) < w:
        return x
    k = np.ones(w) / w
    return np.convolve(np.pad(x, (w // 2, w // 2), mode="edge"), k, mode="valid")


@dataclass
class LoopAnalysis:
    n_frames: int
    diff_prev: np.ndarray          # diff_prev[i] = 第 i 帧与第 i+1 帧的平均绝对差，长度 n-1
    diff_to_0: np.ndarray          # 每帧与第 0 帧的平均绝对差，长度 n
    start_idx: int
    end_idx: int
    tail_static: bool
    ref_speed: float
    tail_speed: float
    notes: list = field(default_factory=list)

    @property
    def closure_gap(self) -> float:
        return float(self.diff_to_0[self.end_idx])

    @property
    def mean_step(self) -> float:
        seg = self.diff_prev[self.start_idx:self.end_idx]
        return float(seg.mean()) if len(seg) else 0.0


def detect_loop(gray: np.ndarray, start_idx: int | None = None, end_idx: int | None = None) -> LoopAnalysis:
    n = len(gray)
    diff_prev = np.mean(np.abs(gray[1:] - gray[:-1]), axis=(1, 2))
    diff_to_0 = np.mean(np.abs(gray - gray[0]), axis=(1, 2))
    ds = _smooth(diff_prev, 5)
    ref = float(np.median(ds[n // 4: 3 * n // 4])) or 1e-6
    notes: list[str] = []

    # 片头：只跳过与第 0 帧几乎完全相同的静止重复帧
    auto_start = 0
    head_thr = max(0.05, 0.08 * ref)
    while auto_start < n // 4 and ds[auto_start] < head_thr and diff_to_0[auto_start + 1] < 0.15:
        auto_start += 1

    # 片尾：判断结尾是否已经停住
    tail = float(np.median(ds[-4:]))
    tail_static = tail < 0.08 * ref
    auto_end = n - 1
    if tail_static:
        j = len(ds) - 1
        while j > len(ds) // 2 and ds[j] < 0.08 * ref:
            j -= 1
        base = float(np.median(diff_to_0[j + 2:])) if j + 2 < n else float(diff_to_0[-1])
        for i in range(j + 1, n):
            if diff_to_0[i] <= base + max(0.08, 0.3 * base):
                auto_end = i
                break
        notes.append(f"片尾静止（尾部速度 {tail:.3f}，中段速度 {ref:.3f}），自动裁掉静止尾巴，end={auto_end}")
    else:
        notes.append(f"片尾仍在运动（尾部速度 {tail:.3f}，中段速度 {ref:.3f}），使用最后一帧 end={auto_end}")
    if auto_start:
        notes.append(f"片头有 {auto_start} 帧静止重复帧，已跳过")

    s = auto_start if start_idx is None else int(start_idx)
    e = auto_end if end_idx is None else int(end_idx)
    if not (0 <= s < e <= n - 1):
        raise SystemExit(f"循环区间无效：start={s}, end={e}, 总帧数={n}")
    if start_idx is not None or end_idx is not None:
        notes.append(f"使用手动指定区间 start={s}, end={e}")

    return LoopAnalysis(n, diff_prev, diff_to_0, s, e, tail_static, ref, tail, notes)


def motion_resample(a: LoopAnalysis, count: int = 120) -> np.ndarray:
    """按累计运动量等距取 count 个位置，返回对应的（小数）视频帧号。"""
    seg = a.diff_prev[a.start_idx:a.end_idx]          # 区间内相邻帧差异
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    total = float(cum[-1])
    if total <= 0:
        raise SystemExit("循环区间内没有检测到运动。")
    targets = np.linspace(0.0, total, count, endpoint=False)
    return np.interp(targets, cum, np.arange(a.start_idx, a.end_idx + 1))


def render_frames(rgb: np.ndarray, frame_floats: np.ndarray, blend: bool = False) -> list[np.ndarray]:
    last = len(rgb) - 1
    out = []
    for ff in frame_floats:
        ff = float(min(max(ff, 0.0), last))
        if not blend:
            out.append(rgb[int(round(ff))])
            continue
        lo = int(np.floor(ff))
        hi = min(lo + 1, last)
        alpha = ff - lo
        if alpha < 1e-4 or lo == hi:
            out.append(rgb[lo])
        else:
            mixed = rgb[lo].astype(np.float32) * (1.0 - alpha) + rgb[hi].astype(np.float32) * alpha
            out.append(np.clip(mixed, 0, 255).astype(np.uint8))
    return out


def save_webp_frames(frames: list[np.ndarray], out_dir: str, quality: int = 80) -> list[str]:
    os.makedirs(out_dir, exist_ok=True)
    paths = []
    for i, arr in enumerate(frames):
        p = os.path.join(out_dir, f"frame_{i:03d}.webp")
        Image.fromarray(arr).save(p, "WEBP", quality=quality, method=6)
        paths.append(p)
    return paths


def build_single_html(frame_paths: list[str], template_path: str, output_path: str) -> dict:
    uris = []
    raw_total = 0
    for p in frame_paths:
        with open(p, "rb") as f:
            b = f.read()
        raw_total += len(b)
        uris.append("data:image/webp;base64," + base64.b64encode(b).decode("ascii"))
    with open(template_path, "r", encoding="utf-8") as f:
        tpl = f.read()
    if PLACEHOLDER not in tpl:
        raise SystemExit(f"模板 {template_path} 中找不到占位符 {PLACEHOLDER}")
    html = tpl.replace(PLACEHOLDER, json.dumps(uris, separators=(",", ":")))
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        f.write(html)
    return {"frames": len(uris), "webp_bytes": raw_total, "html_bytes": os.path.getsize(output_path)}


def default_template() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.normpath(os.path.join(here, "..", "viewer", "template.html"))
