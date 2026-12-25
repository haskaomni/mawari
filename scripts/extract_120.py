#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
extract_120.py —— 按"运动进度"均匀重采样，从 360° 旋转视频中抽取 N 帧（默认 120 帧）WebP。

用法：
  python3 scripts/extract_120.py samples/anime/turntable_360.mp4 --out-dir output/anime_frames
  python3 scripts/extract_120.py video.mp4 --out-dir frames --frames 120 --width 540 --quality 80
  python3 scripts/extract_120.py video.mp4 --out-dir frames --start 0 --end 179 --blend

说明：
  - 循环区间默认自动检测（同 analyze_loop.py），也可用 --start / --end 手动指定；
  - 默认输出宽度 540，高度按 9:16 取 960（与两个示例成品一致），WebP 质量 80；
  - 默认取最近的原始帧（清晰）；加 --blend 则对相邻两帧做亚帧线性混合。
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pseudo3d_core import (  # noqa: E402
    decode_gray_thumbs, decode_rgb, detect_loop, motion_resample,
    probe_video, render_frames, require_ffmpeg, save_webp_frames,
)


def main() -> None:
    ap = argparse.ArgumentParser(description="按运动进度均匀重采样，抽取 N 帧 WebP")
    ap.add_argument("video", help="输入的 360° 旋转视频")
    ap.add_argument("--out-dir", default="frames_webp", help="输出目录（默认 frames_webp）")
    ap.add_argument("--frames", type=int, default=120, help="输出帧数（默认 120）")
    ap.add_argument("--width", type=int, default=540, help="输出宽度（默认 540）")
    ap.add_argument("--height", type=int, default=None, help="输出高度（默认按视频宽高比计算）")
    ap.add_argument("--quality", type=int, default=80, help="WebP 质量 1-100（默认 80）")
    ap.add_argument("--start", type=int, default=None, help="手动指定循环起点帧号")
    ap.add_argument("--end", type=int, default=None, help="手动指定循环终点帧号")
    ap.add_argument("--blend", action="store_true", help="亚帧线性混合（默认取最近原始帧）")
    args = ap.parse_args()

    require_ffmpeg()
    meta = probe_video(args.video)
    height = args.height or int(round(args.width * meta["height"] / meta["width"]))
    height += height % 2

    a = detect_loop(decode_gray_thumbs(args.video), args.start, args.end)
    ff = motion_resample(a, args.frames)
    print(f"总帧数 {a.n_frames}，循环区间 {a.start_idx}..{a.end_idx}")
    for note in a.notes:
        print("  - " + note)
    print("关键角度对应的源视频帧：")
    for deg in range(0, 360, 45):
        slot = int(round(deg / 360 * args.frames)) % args.frames
        print(f"  {deg:3d}° (第 {slot:3d} 帧) -> 视频帧 {ff[slot]:.2f}")

    rgb = decode_rgb(args.video, args.width, height)
    frames = render_frames(rgb, ff, blend=args.blend)
    paths = save_webp_frames(frames, args.out_dir, args.quality)
    total = sum(os.path.getsize(p) for p in paths)
    with open(os.path.join(args.out_dir, "frames_meta.json"), "w", encoding="utf-8") as f:
        json.dump({"video": os.path.abspath(args.video), "start": a.start_idx, "end": a.end_idx,
                   "frames": args.frames, "width": args.width, "height": height,
                   "quality": args.quality, "blend": args.blend,
                   "source_frame_floats": [round(float(x), 3) for x in ff]}, f, ensure_ascii=False, indent=2)
    print(f"已保存 {len(paths)} 帧 WebP（{args.width}x{height}, q={args.quality}"
          f"{', 混合' if args.blend else ''}）到 {args.out_dir}，"
          f"共 {total / 1024 / 1024:.2f} MB（base64 后约 {total * 4 / 3 / 1024 / 1024:.2f} MB）")


if __name__ == "__main__":
    main()
