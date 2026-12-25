#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
run_pipeline.py —— 一条命令完成：运动分析 -> 自动裁剪静止片头/片尾 -> 按运动进度均匀重采样
-> 导出 WebP 帧 -> 打包成单文件 HTML 伪 3D 查看器。

用法：
  python3 scripts/run_pipeline.py --video <input.mp4> --output <viewer.html> [--frames 120] [--width 540] [--quality 80]

示例：
  python3 scripts/run_pipeline.py --video samples/anime/turntable_360.mp4 --output output/anime_viewer.html
  python3 scripts/run_pipeline.py --video samples/realistic/woman_360.mp4 --output output/realistic_viewer.html
  python3 scripts/run_pipeline.py --video my.mp4 --output my.html --frames 90 --width 480 --quality 75 --blend

依赖：Python 3.9+、Pillow、numpy，以及系统里的 ffmpeg / ffprobe。
"""
import argparse
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pseudo3d_core import (  # noqa: E402
    build_single_html, decode_gray_thumbs, decode_rgb, default_template, detect_loop,
    motion_resample, probe_video, render_frames, require_ffmpeg, save_webp_frames,
)


def main() -> None:
    ap = argparse.ArgumentParser(
        description="360° 旋转视频 -> 单文件伪 3D 查看器 HTML（一键流程）",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    ap.add_argument("--video", required=True, help="输入的 360° 旋转 MP4 视频")
    ap.add_argument("--output", required=True, help="输出的单文件 HTML 路径")
    ap.add_argument("--frames", type=int, default=120, help="重采样帧数")
    ap.add_argument("--width", type=int, default=540, help="帧宽度（高度按视频比例自动计算，9:16 时为 960）")
    ap.add_argument("--height", type=int, default=None, help="帧高度（默认按视频宽高比）")
    ap.add_argument("--quality", type=int, default=80, help="WebP 质量 1-100")
    ap.add_argument("--start", type=int, default=None, help="手动指定循环起点帧号（默认自动检测）")
    ap.add_argument("--end", type=int, default=None, help="手动指定循环终点帧号（默认自动检测）")
    ap.add_argument("--blend", action="store_true", help="亚帧线性混合（默认取最近的原始帧，画面更清晰）")
    ap.add_argument("--template", default=default_template(), help="查看器模板")
    ap.add_argument("--frames-dir", default=None, help="保存中间 WebP 帧的目录（默认使用临时目录，结束后删除）")
    args = ap.parse_args()

    if not os.path.isfile(args.video):
        raise SystemExit(f"找不到视频文件：{args.video}")
    if args.frames < 8:
        raise SystemExit("--frames 至少为 8")
    require_ffmpeg()

    print("[1/4] 分析运动并检测循环区间 ...")
    meta = probe_video(args.video)
    a = detect_loop(decode_gray_thumbs(args.video), args.start, args.end)
    print(f"      视频 {meta['width']}x{meta['height']} @ {meta['fps']:.2f}fps，共 {a.n_frames} 帧")
    for note in a.notes:
        print("      - " + note)
    print(f"      循环区间 {a.start_idx}..{a.end_idx}，闭合差 diff(end,0)={a.closure_gap:.3f}，"
          f"平均相邻差异={a.mean_step:.3f}")
    if a.closure_gap > max(0.6, 0.6 * a.mean_step):
        print("      ! 提示：结尾与开头差距偏大，查看器循环到 360°→0° 时可能出现跳变，"
              "建议检查视频的首尾帧是否锁定为同一张正面图。")

    print(f"[2/4] 按运动进度均匀重采样为 {args.frames} 帧 ...")
    ff = motion_resample(a, args.frames)
    for deg in range(0, 360, 90):
        slot = int(round(deg / 360 * args.frames)) % args.frames
        print(f"      {deg:3d}° -> 视频帧 {ff[slot]:.2f}")

    height = args.height or int(round(args.width * meta["height"] / meta["width"]))
    height += height % 2
    rgb = decode_rgb(args.video, args.width, height)
    frames = render_frames(rgb, ff, blend=args.blend)

    tmp = None
    frames_dir = args.frames_dir
    if frames_dir is None:
        tmp = tempfile.TemporaryDirectory(prefix="pseudo3d_")
        frames_dir = tmp.name
    print(f"[3/4] 导出 {args.frames} 帧 WebP（{args.width}x{height}, q={args.quality}"
          f"{', 亚帧混合' if args.blend else ''}）...")
    paths = save_webp_frames(frames, frames_dir, args.quality)

    print("[4/4] 打包单文件 HTML ...")
    info = build_single_html(paths, args.template, args.output)
    if tmp is not None:
        tmp.cleanup()
    else:
        print(f"      中间帧已保存到 {frames_dir}")
    print(f"完成：{args.output}  {info['frames']} 帧，"
          f"HTML {info['html_bytes'] / 1024 / 1024:.2f} MB（{info['html_bytes']} 字节）")


if __name__ == "__main__":
    main()
