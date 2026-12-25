<div align="center">

# Mawari · 回り

**Pure-frontend, open-source 360° 3D character creation studio & Web3D collectible showcase.**

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A7F74.svg)](LICENSE)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg?logo=vite&logoColor=white)](https://vite.dev/)
[![BYOK](https://img.shields.io/badge/Architecture-Pure%20Frontend%20%2F%20BYOK-E85D2A.svg)](#byok--api-relay-setup)

[Live Demo](https://mawari.vibeshell.ai) · [Get Free Relay Token](https://vibeshell.ai/relay/) · [Report an Issue](https://github.com/haskaomni/mawari/issues)

</div>

---

**Mawari** (*回り*, Japanese for "spin / rotation") turns a text prompt, a single photo, or a local 360° turntable video into an interactive collectible figurine you can spin, inspect, frame, export, and showcase directly in your browser.

There is **no backend server**. API requests go directly from your browser to your configured OpenAI-compatible relay (BYOK), and every character, frame sequence, cover image, and portrait history stays locally inside your browser's **IndexedDB**.

<p align="center">
  <img src="docs/screenshots/stage-desktop.png" alt="Mawari 3D Stage (Desktop)" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/creator-desktop.png" alt="Mawari 360° Character Studio" width="66%" />
  &nbsp;
  <img src="docs/screenshots/stage-mobile.png" alt="Mawari 3D Stage (Mobile)" width="28%" />
</p>

<p align="center">
  🎬 <a href="https://github.com/haskaomni/mawari/blob/main/docs/demo/mawari-demo.mp4"><strong>Watch Walkthrough Video (MP4, subtitled)</strong></a> · <a href="docs/demo/mawari-demo.mp4">docs/demo/mawari-demo.mp4</a>
</p>

---

## Features

- **Three Creation Workflows**
  - **Text to Image**: Generate full-body 9:16 standing portraits on a flat pure-white background (`#FFFFFF`) using curated presets, random prompts, or custom descriptions, with persistent history and 12 built-in ready-to-use preset portraits.
  - **Upload Photo**: Drop, browse, or paste (`Ctrl+V`) any character photo. Proceed directly to 360° video generation or optionally run **local instant background removal (no API key required)** or **cloud AI preprocessing** (upright full-body normalization / white background replacement).
  - **Import 360° Video**: Drag and drop local `.mp4` / `.webm` / `.mov` turntable videos. Everything is analyzed offline in the browser with automatic static-tail trimming, loop-closure scoring, and spin-direction calibration.
- **Rigid 360° Turntable Video Lock**
  - First & last frame locking paired with a strict one-way, statue-lock prompt (`0% → 90% → 180° rear → 270% → 360°`) prevents reversing/ping-pong turns and unwanted leg/arm movement.
  - Configurable duration (`5s / 6s / 8s / 10s`, default `6s`) and resolution (`720p / 1080p`).
- **Interactive 3D Stage & Showcase**
  - Smooth pointer & touch scrubbing with natural drag direction, auto-calibrated and manually reversible per character.
  - **Pivot-anchored zoom** (`0.7×–3.0×`), vertical drag panning, right-click/Shift free panning, mouse-wheel cursor zoom, and **native 2-finger pinch-to-zoom** on mobile.
  - Quick framing presets (**Full / Upper / Close-up**), fullscreen mode, 5 stage backdrops (`Paper / White / Obsidian / Cyber / Transparent`), 3D turntable pedestal, acrylic display case, and **edge flood-fill smart cutout** that keeps internal white clothing/highlights intact.
  - One-click **PNG snapshot** and **360° showcase video recording** directly from canvas.
- **Character Vault & Background Task Queue**
  - Collect characters locally in IndexedDB with HD covers, **2-column mobile / responsive desktop grid**, and an interactive **3D Carousel** with live hover/touch scrubbing.
  - Close the Creator Studio anytime during image generation, AI cutout, video polling, or frame extraction — tasks keep running in the **background queue** so you can create multiple characters in parallel.
- **Self-Contained Export & Backup**
  - **Standalone HTML Viewer**: Embeds all frames into a single offline `.html` file with fullscreen view and direct link to [mawari.vibeshell.ai](https://mawari.vibeshell.ai).
  - **ZIP Asset Bundle / Full Vault Backup**: Lossless frame sequences + metadata that can be dragged back into Mawari anytime.
- **Mobile-First & Multilingual**
  - Responsive layout tailored for phones and tablets (bottom-sheet modals, safe-area inset support, uncluttered single-row mobile HUD, touch carousel, slide-out drawers).
  - Built-in **English / 简体中文 / 日本語** UI localization with auto-detection and instant switching.

---

## Workflow

```text
Text Prompt / Photo / Preset Portrait
          │
          ▼  (optional local cutout or AI preprocessing)
   Front Portrait (#FFFFFF, upright full-body)
          │
          ▼  (first frame = last frame, strict one-way prompt)
   360° Turntable Video (MP4 / WebM)
          │
          ▼  (browser-local motion analysis, tail trim, spin check)
   IndexedDB Character Vault (up to 120 crisp WebP frames)
          │
          ├──▶ Interactive 3D Stage (spin, zoom, cutout, themes, record)
          ├──▶ Vault Gallery & 3D Carousel
          └──▶ Single-file HTML / ZIP Export
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+ and npm

### Install & Run

```bash
git clone https://github.com/haskaomni/mawari.git
cd mawari
npm install
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`). You can immediately explore the 6 built-in 360° character presets and 12 preset portraits without configuring any API key.

### Scripts

```bash
npm run dev        # Start local development server
npm run typecheck  # Run TypeScript type checking (tsc --noEmit)
npm run test       # Run Vitest unit tests
npm run build      # Build production static bundle into dist/
npm run preview    # Preview the built dist/ bundle locally
```

---

## BYOK / API Relay Setup

Mawari uses a **Bring Your Own Key (BYOK)** architecture. Click **API Relay** in the top navigation bar to configure any OpenAI-compatible relay:

1. **Base URL**: e.g. `https://your-relay.example.com/v1` (trailing `/v1` is normalized automatically).
2. **API Key**: Stored only in your browser's `localStorage` and sent directly to your relay. Need a free starter token? Check [vibeshell.ai/relay](https://vibeshell.ai/relay/).
3. **Models**:
   - Default video model preset: `muse/muse-video-2.0` (supports first/last frame lock).
   - Supports 19+ curated video model IDs (Seedance, Veo, Wan, Grok Imagine, Kling, PixVerse, Vidu, Muse) plus one-click **Fetch Models** from your relay.
   - Video request format adapters: `JSON First/Last`, `JSON Images Array`, `OpenAI Form`, or `Custom` field mapping.
4. **CORS Note**: Because Mawari runs 100% client-side, your relay must allow browser CORS. If a generated video URL blocks browser download, Mawari automatically shows a **1. Download MP4 → 2. Select Downloaded MP4** fallback so you never lose a generated video.

---

## Deployment

Mawari builds into a pure static bundle (`dist/`), so you can host it anywhere:

- **GitHub Pages / Cloudflare Pages / Vercel / Netlify**: Set build command to `npm run build` and output directory to `dist`.
- **Subpath Hosting**: `vite.config.ts` uses relative base paths (`./`), so serving under any subpath (e.g. `/mawari/`) works out of the box.

---

## Project Structure

```text
mawari/
├── src/
│   ├── components/       # TopNav, Stage3DViewport, Rails, VaultGalleryView, Modals
│   ├── i18n/             # Zero-dependency EN / ZH / JA dictionaries & provider
│   ├── lib/              # Camera math, motion analyzer, edge cutout, prompts, presets
│   ├── services/         # IndexedDB vault, relay client & config, background task queue
│   ├── types/            # Shared TypeScript interfaces
│   └── utils/            # Standalone HTML exporter & ZIP archive helpers
├── public/
│   ├── presets/portraits/# 12 built-in full-body preset portraits
│   ├── samples/          # Built-in 360° demo assets
│   └── viewer-template.html
├── docs/                 # Workflow guides, architecture notes & README screenshots
├── scripts/              # Optional local Python utilities for offline processing
└── viewer/               # Original standalone viewer template reference
```

---

## Privacy & Storage

- API keys live exclusively in your browser's `localStorage` and are never transmitted to any Mawari-operated server.
- Character assets, frame sequences, cover thumbnails, and portrait history stay in your browser's **IndexedDB**.
- Use **Backup All** in the Vault to export your collection as a portable `.zip`.

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Mawari Contributors.
