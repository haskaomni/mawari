<div align="center">

# Mawari · 回り

**纯前端开源 360° 3D 角色创作工坊与 Web3D 藏馆。**

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A7F74.svg)](LICENSE)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg?logo=vite&logoColor=white)](https://vite.dev/)
[![BYOK](https://img.shields.io/badge/Architecture-Pure%20Frontend%20%2F%20BYOK-E85D2A.svg)](#byok--中转站配置)

[在线体验](https://mawari.vibeshell.ai) · [获取免费额度](https://vibeshell.ai/relay/) · [提交反馈](https://github.com/haskaomni/mawari/issues)

</div>

---

**Mawari**（日语「回り」，意为旋转）可将一段文本描述、一张角色图片或一段本地 360° 旋转视频，制作成可在浏览器中自由旋转、放大、去背、把玩与收藏的 Web3D 角色藏品。

项目采用 **100% 纯前端架构（无后端服务器）**：API 请求由浏览器直连你配置的中转站（BYOK），所有角色帧序列、高清封面、历史生成记录均安全保存在浏览器本地 **IndexedDB** 中。

<p align="center">
  <img src="docs/screenshots/stage-desktop.png" alt="Mawari 3D 展台（桌面端）" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/creator-desktop.png" alt="Mawari 360° 角色创作工坊" width="66%" />
  &nbsp;
  <img src="docs/screenshots/stage-mobile.png" alt="Mawari 3D 展台（移动端）" width="28%" />
</p>

<p align="center">
  🎬 <a href="https://github.com/haskaomni/mawari/blob/main/docs/demo/mawari-demo.mp4"><strong>观看软件使用演示视频（MP4，含中文字幕）</strong></a> · <a href="docs/demo/mawari-demo.mp4">docs/demo/mawari-demo.mp4</a>
</p>

---

## 核心特性

- **三种创作入口**
  - **文本创作**：内置多组 9:16 竖版全身定妆摄影提示词预设与随机灵感生成器，直出纯白无阴影背景（`#FFFFFF`）正面全身图；并内置 12 张预设成图与本地历史记录，点击即可直接复用。
  - **上传图片**：支持点击上传、拖拽或 `Ctrl+V` 直接粘贴图片。可直接进入 360° 视频生成，也可按需展开 **预处理**，选择 **本地极速抠图（免 Key）** 或 **云端 AI 预处理**（规范直立站姿 / 仅换纯白底）。
  - **导入 360° 视频**：拖入本地 `.mp4` / `.webm` / `.mov` 旋转视频，全程在浏览器离线分析运动节奏、自动裁去静止尾巴、评估首尾闭合质量并自动校准旋转方向。
- **高强度 360° 雕塑锁死提示词**
  - 锁定首帧与尾帧为同一张正面图，并配合单向匀速旋转约束（明确经过完整 180° 背面），大幅降低转一半折返、人物乱动、腿脚位移等问题。
  - 支持选择时长（`5s / 6s / 8s / 10s`，默认 `6s`）与分辨率（`720p / 1080p`）。
- **沉浸式 3D 展台与交互**
  - 丝滑指针/触控拖动旋转，支持自动方向检测与单角色持久化「翻转方向」开关。
  - **锚点缩放**（`0.7×–3.0×`）、上下拖动移位、右键/Shift 自由平移、滚轮跟随鼠标缩放，以及移动端 **原生双指捏合缩放 + 平移**。
  - 内置快速景别（**全身 / 半身 / 特写**）、全屏把玩模式、5 种展台主题（暖画纸 / 纯白影棚 / 黑曜展柜 / 霓虹赛博 / 透明棋盘）、3D 底座、亚克力展示盒，以及 **边缘连通智能去背**（保留人物内部的白色衣服与高光）。
  - 支持一键保存高清 **PNG 截图** 与录制 **360° 展示视频**。
- **角色藏馆与后台多任务队列**
  - 本地 IndexedDB 资产库，配备高清封面、**移动端双列 / 桌面响应式网格** 与 **3D 陈列台**（划动卡片即可实时预览 360° 旋转）。
  - 生图、抠图、视频轮询、抽帧过程中随时可关闭弹窗转入 **后台任务队列**，支持同时并行创建多个角色，完成后在左侧提示点击继续。
- **离线导出与备份**
  - **单文件 HTML 查看器**：内嵌全部帧数据，双击即可离线全屏把玩，并链接至 [mawari.vibeshell.ai](https://mawari.vibeshell.ai)。
  - **ZIP 资产包 / 全量藏馆备份**：完整帧序列与元数据，随时拖回页面即可恢复。
- **移动端适配与多语言**
  - 专为手机和平板优化（底部抽屉式弹窗、安全区 `safe-area` 适配、单行无重叠顶部 HUD、双指缩放、触摸滑动 3D 陈列台）。
  - 内置 **简体中文 / English / 日本語** 零依赖多语言支持，支持顶部随时切换并记住偏好。

---

## 工作流程

```text
文本描述 / 上传图片 / 预设成品图
          │
          ▼  （可选：本地极速抠图 或 云端 AI 预处理）
   正面全身纯白图（#FFFFFF，直立站姿）
          │
          ▼  （首帧 = 尾帧，严格单向雕塑锁死提示词）
   360° 旋转视频（MP4 / WebM）
          │
          ▼  （浏览器本地运动分析、去静止尾、方向校准）
   IndexedDB 本地角色藏馆（最高 120 帧清晰 WebP）
          │
          ├──▶ 3D 展台把玩（旋转、缩放、智能去背、录制视频）
          ├──▶ 角色藏馆（网格 / 3D 陈列台）
          └──▶ 导出单文件 HTML / ZIP 资产包
```

---

## 快速开始

### 环境要求

- **Node.js** 18+ 与 npm

### 安装与启动

```bash
git clone https://github.com/haskaomni/mawari.git
cd mawari
npm install
npm run dev
```

打开终端显示的本地地址（默认 `http://localhost:5173`）。无需配置任何 API Key，即可直接体验内置的 6 个 360° 预设角色与 12 张预设立绘。

### 常用命令

```bash
npm run dev        # 启动本地开发服务器
npm run typecheck  # TypeScript 类型检查（tsc --noEmit）
npm run test       # 运行 Vitest 单元测试
npm run build      # 构建纯静态产物到 dist/
npm run preview    # 本地预览 dist/ 构建结果
```

---

## BYOK / 中转站配置

Mawari 采用 **Bring Your Own Key（自带密钥）** 机制。点击顶部导航栏 **中转站** 即可配置任意兼容 OpenAI 协议的中转站：

1. **Base URL**：例如 `https://your-relay.example.com/v1`（自动规范化结尾 `/v1`，不会拼接成 `/v1/v1`）。
2. **API Key**：仅保存在当前浏览器 `localStorage`，直连所填中转站。如需免费试用额度，可前往 [vibeshell.ai/relay](https://vibeshell.ai/relay/)。
3. **模型配置**：
   - 默认视频模型：`muse/muse-video-2.0`（支持首尾帧锁定）。
   - 内置 19 个常见视频模型快捷项（Seedance / Veo / Wan / Grok Imagine / Kling / PixVerse / Vidu / Muse），并支持一键 **拉取中转站模型列表**。
   - 支持多种视频请求适配格式：`JSON 首尾帧`、`JSON 图片数组`、`OpenAI Form`、`自定义字段`。
4. **跨域（CORS）降级方案**：若目标视频服务器屏蔽浏览器跨域读取，页面会自动弹出「1. 直接下载 MP4 → 2. 上传已下载的 MP4 继续」引导，确保生成的视频不会丢失。

---

## 部署说明

项目构建后为纯静态目录 `dist/`，可部署至任意静态托管平台：

- **GitHub Pages / Cloudflare Pages / Vercel / Netlify**：构建命令填写 `npm run build`，输出目录为 `dist`。
- **子路径托管**：`vite.config.ts` 使用相对路径 `./`，可直接部署在任意子路径下（如 `/mawari/`）。

---

## 目录结构

```text
mawari/
├── src/
│   ├── components/       # 顶栏、3D 展台、左右侧栏、藏馆视图、配置与创作弹窗
│   ├── i18n/             # 零依赖中/英/日多语言字典与 Provider
│   ├── lib/              # 镜头相机数学、运动分析、边缘连通去背、提示词与预设
│   ├── services/         # IndexedDB 藏馆、中转站请求、后台任务队列
│   ├── types/            # 共享 TypeScript 类型定义
│   └── utils/            # 单文件 HTML 导出与 ZIP 归档工具
├── public/
│   ├── presets/portraits/# 12 张内置全身预设立绘
│   ├── samples/          # 内置 360° 示例资产
│   └── viewer-template.html
├── docs/                 # 提示词指南、架构文档与 README 截图
├── scripts/              # 可选的离线 Python 处理脚本
└── viewer/               # 原始独立查看器模板参考
```

---

## 隐私与数据安全

- API Key 仅保存在你的浏览器 `localStorage` 中，不会上传至任何第三方服务器。
- 所有角色资产、帧序列、封面与历史生成图均保存在本地浏览器 **IndexedDB**。
- 可在「角色藏馆」中随时点击 **全部备份** 导出为可迁移的 `.zip` 压缩包。

---

## 开源协议

基于 [MIT License](LICENSE) 开源。Copyright (c) 2026 Mawari Contributors.
