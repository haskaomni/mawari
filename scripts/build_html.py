#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build_html.py —— 把一组 WebP 帧以 base64 嵌入 viewer/template.html，生成可离线打开的单文件查看器。

用法：
  python3 scripts/build_html.py --frames-dir output/anime_frames --output output/anime_viewer.html
  python3 scripts/build_html.py --frames-dir frames --output viewer.html --template viewer/template.html

帧目录中按文件名排序读取所有 .webp（extract_120.py 输出的 frame_000.webp ... 即按顺序）。
"""
import argparse
import glob
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pseudo3d_core import build_single_html, default_template  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser(description="把 WebP 帧打包成单文件 HTML 查看器")
    ap.add_argument("--frames-dir", required=True, help="包含 frame_XXX.webp 的目录")
    ap.add_argument("--output", required=True, help="输出 HTML 路径")
    ap.add_argument("--template", default=default_template(), help="模板路径（默认 viewer/template.html）")
    args = ap.parse_args()

    paths = sorted(glob.glob(os.path.join(args.frames_dir, "*.webp")))
    if not paths:
        raise SystemExit(f"{args.frames_dir} 中没有 .webp 帧")
    info = build_single_html(paths, args.template, args.output)
    print(f"帧数 {info['frames']}，WebP 原始合计 {info['webp_bytes'] / 1024 / 1024:.2f} MB")
    print(f"已生成 {args.output}：{info['html_bytes'] / 1024 / 1024:.2f} MB（{info['html_bytes']} 字节）")


if __name__ == "__main__":
    main()
