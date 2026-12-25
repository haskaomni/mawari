#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
analyze_loop.py —— 分析 360° 旋转视频的运动，自动给出建议的循环区间 [start, end]。

用法：
  python3 scripts/analyze_loop.py samples/anime/turntable_360.mp4
  python3 scripts/analyze_loop.py samples/realistic/woman_360.mp4 --table   # 打印逐帧表格

输出说明：
  diff_prev  : 与前一帧的平均绝对差（灰度 90x160 缩略图），越大表示这一刻转得越快
  diff_to_0  : 与第 0 帧（正面）的平均绝对差，回到正面时会降到接近 0 的基线
  建议区间   : 自动检测出的循环起点 / 终点，可直接传给 extract_120.py / run_pipeline.py 的 --start / --end
"""
import argparse
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pseudo3d_core import decode_gray_thumbs, detect_loop, probe_video, require_ffmpeg  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description="分析 360° 旋转视频的运动并自动检测循环区间")
    ap.add_argument("video", help="输入视频（MP4 等）")
    ap.add_argument("--table", action="store_true", help="打印逐帧 diff_prev / diff_to_0 表格")
    ap.add_argument("--start", type=int, default=None, help="手动指定循环起点帧号")
    ap.add_argument("--end", type=int, default=None, help="手动指定循环终点帧号")
    args = ap.parse_args()

    require_ffmpeg()
    meta = probe_video(args.video)
    gray = decode_gray_thumbs(args.video)
    a = detect_loop(gray, args.start, args.end)
    fps = meta["fps"] or 24.0

    print(f"视频: {args.video}")
    print(f"尺寸: {meta['width']}x{meta['height']}  帧率: {fps:.3f}  时长: {meta['duration']:.3f}s  总帧数: {a.n_frames}")
    d = a.diff_prev
    print("前 15 个相邻帧差异:", [round(float(x), 3) for x in d[:15]])
    print("后 35 个相邻帧差异:", [round(float(x), 3) for x in d[-35:]])
    print("后 35 帧与第 0 帧差异:", [round(float(x), 3) for x in a.diff_to_0[-35:]])
    active = [i for i, x in enumerate(d) if x > 0.35]
    if active:
        print(f"明显运动区间 (diff_prev>0.35): first={active[0]}, last={active[-1]}, count={len(active)}"
              f"  ({active[0] / fps:.3f}s ~ {(active[-1] + 1) / fps:.3f}s)")
    print(f"与第 0 帧差异最大的帧: {int(np.argmax(a.diff_to_0))} (diff={float(a.diff_to_0.max()):.3f})")
    for note in a.notes:
        print("  - " + note)
    print(f"建议循环区间: start={a.start_idx}, end={a.end_idx}"
          f"  ({a.start_idx / fps:.3f}s ~ {a.end_idx / fps:.3f}s)")
    print(f"闭合检查: diff(end, 第0帧)={a.closure_gap:.3f}, 区间内平均相邻差异={a.mean_step:.3f}"
          + ("  -> 闭合良好" if a.closure_gap <= max(0.6, 0.6 * a.mean_step) else
             "  -> 注意：结尾与开头差距偏大，循环处可能有跳变"))

    if args.table:
        print("\nidx  diff_prev  diff_to_0")
        for i in range(a.n_frames):
            prev = d[i - 1] if i > 0 else 0.0
            print(f"{i:3d}  {prev:7.3f}  {a.diff_to_0[i]:7.3f}")


if __name__ == "__main__":
    main()
