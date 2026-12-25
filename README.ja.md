<div align="center">

# Mawari · 回り

**完全フロントエンド・オープンソースの 360° 3D キャラクター作成スタジオ＆コレクションビューア。**

[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-1A7F74.svg)](LICENSE)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-6-646CFF.svg?logo=vite&logoColor=white)](https://vite.dev/)
[![BYOK](https://img.shields.io/badge/Architecture-Pure%20Frontend%20%2F%20BYOK-E85D2A.svg)](#byok--api-リレー設定)

[ライブデモ](https://mawari.vibeshell.ai) · [無料クレジットを取得](https://vibeshell.ai/relay/) · [Issue を報告](https://github.com/haskaomni/mawari/issues)

</div>

---

**Mawari**（回り）は、テキストプロンプト・1 枚の画像・ローカルの 360° 回転動画から、ブラウザ上で自在に回して鑑賞・収集・書き出しできるインタラクティブな 3D キャラクターコレクションを作成するオープンソース Web アプリです。

**バックエンドサーバーは不要**です。API リクエストはブラウザから設定した OpenAI 互換リレーへ直接送信され（BYOK）、すべてのキャラクターデータ・フレーム列・履歴はブラウザ内の **IndexedDB** にローカル保存されます。

<p align="center">
  <img src="docs/screenshots/stage-desktop.png" alt="Mawari 3D ステージ（デスクトップ）" width="100%" />
</p>

<p align="center">
  <img src="docs/screenshots/creator-desktop.png" alt="Mawari 360° キャラクター作成スタジオ" width="66%" />
  &nbsp;
  <img src="docs/screenshots/stage-mobile.png" alt="Mawari 3D ステージ（モバイル）" width="28%" />
</p>

<p align="center">
  🎬 <a href="https://github.com/haskaomni/mawari/blob/main/docs/demo/mawari-demo.mp4"><strong>操作デモ動画を見る（MP4・字幕付き）</strong></a> · <a href="docs/demo/mawari-demo.mp4">docs/demo/mawari-demo.mp4</a>
</p>

---

## 主な機能

- **3 つの作成ワークフロー**
  - **テキスト生成**：9:16 縦長・純白背景（`#FFFFFF`）の全身正面立ち絵を生成。ランダムプロンプトや履歴保存に対応し、すぐに使える 12 枚のプリセット画像も内蔵しています。
  - **画像アップ**：ドラッグ＆ドロップや `Ctrl+V` 貼り付けに対応。そのまま 360° 動画生成に進めるほか、必要に応じて **ローカル高速切り抜き（API キー不要）** または **クラウド AI 前処理**（直立全身補正 / 純白背景化）を選べます。
  - **動画読込**：ローカルの `.mp4` / `.webm` / `.mov` 回転動画をドロップすると、ブラウザ内でオフライン解析し、末尾の静止フレーム自動カット・ループ継ぎ目評価・回転方向キャリブレーションを行います。
- **高拘束 360° ターンテーブルプロンプト**
  - 開始フレームと終了フレームを同じ正面画像に固定し、一方向（`0% → 90% → 180° 背面 → 270% → 360°`）にフィギュアとして固定回転させる指示により、途中での反転や脚部のブレを抑制します。
  - 生成時間（`5s / 6s / 8s / 10s`、デフォルト `6s`）および解像度（`720p / 1080p`）を選択できます。
- **インタラクティブ 3D ステージ**
  - なめらかなマウス / タッチドラッグ回転に対応。回転方向の自動判定およびキャラごとの反転設定が可能です。
  - **アンカー基準ズーム**（`0.7×–3.0×`）、上下ドラッグ移動、右クリック/Shift 自由パン、ホイールズーム、モバイルでの **2 本指ピンチズーム＆パン** に対応。
  - クイックアングル（**全身 / 上半身 / 顔アップ**）、フルスクリーン表示、5 種類の背景テーマ（和紙 / 白背景 / 黒曜 / サイバー / 透過）、3D 台座、アクリルケース、白い服やハイライトを保護する **外縁連結スマート背景透過** を搭載。
  - キャンバスから **PNG スナップショット** および **360° 紹介動画の録画保存** が可能です。
- **コレクション＆バックグラウンドキュー**
  - IndexedDB に保存されたキャラクターを、高精細サムネイル付きの **モバイル 2 列 / レスポンシブグリッド** または **3D ショーケース**（ホバー/スワイプで 360° プレビュー）で鑑賞できます。
  - 画像生成・背景除去・動画待機・フレーム抽出中にウィンドウを閉じても **バックグラウンドキュー** で処理が継続され、複数キャラを並行して作成できます。
- **オフライン書き出し＆バックアップ**
  - **単一 HTML ビューア**：全フレームを 1 ファイルに埋め込み、フルスクリーン鑑賞と [mawari.vibeshell.ai](https://mawari.vibeshell.ai) へのリンク付きで保存できます。
  - **ZIP パック / フルバックアップ**：フレーム列とメタデータをそのまま保存し、いつでも再インポート可能です。
- **モバイル最適化＆多言語対応**
  - ボトムシートモーダル、セーフエリア対応、重なりのないモバイル HUD、タッチ対応 3D カルーセルを実装。
  - **日本語 / English / 简体中文** の UI 切り替えに対応し、言語設定を自動保存します。

---

## ワークフロー

```text
テキスト / 画像 / プリセット画像
          │
          ▼  （任意：ローカル切り抜き または AI 前処理）
   純白背景の正面全身画像（#FFFFFF）
          │
          ▼  （開始 = 終了フレーム、一方向固定プロンプト）
   360° 回転動画（MP4 / WebM）
          │
          ▼  （ブラウザ内モーション解析・静止除去・方向補正）
   IndexedDB コレクション（最大 120 枚の高精細 WebP）
          │
          ├──▶ 3D ステージ鑑賞（回転・ズーム・透過・録画）
          ├──▶ コレクション（グリッド / 3D カルーセル）
          └──▶ 単一 HTML / ZIP 書き出し
```

---

## セットアップ

### 必要環境

- **Node.js** 18+ / npm

### インストールと起動

```bash
git clone https://github.com/haskaomni/mawari.git
cd mawari
npm install
npm run dev
```

Vite が表示するローカル URL（デフォルト `http://localhost:5173`）を開いてください。API キー未設定でも内蔵の 6 体の 360° プリセットと 12 枚のプリセットをすぐに試せます。

### コマンド一覧

```bash
npm run dev        # 開発サーバー起動
npm run typecheck  # TypeScript 型チェック (tsc --noEmit)
npm run test       # Vitest ユニットテスト実行
npm run build      # 本番用静的ファイルを dist/ に出力
npm run preview    # dist/ をローカルで確認
```

---

## BYOK / API リレー設定

Mawari は **Bring Your Own Key（BYOK）** 方式を採用しています。上部ナビゲーションの **API 設定** から任意の OpenAI 互換リレーを入力してください。

1. **Base URL**：例 `https://your-relay.example.com/v1`（末尾の `/v1` は自動正規化されます）。
2. **API Key**：ブラウザの `localStorage` のみに保存され、外部サーバーには送信されません。無料クレジットが必要な場合は [vibeshell.ai/relay](https://vibeshell.ai/relay/) をご利用ください。
3. **モデル設定**：
   - デフォルト動画モデル：`muse/muse-video-2.0`（開始・終了フレーム固定対応）。
   - 主要 19 動画モデルのプリセットと、リレーからの **モデル一覧自動取得** に対応。
   - リクエスト形式アダプタ：`JSON 前後フレーム` / `JSON 画像配列` / `OpenAI Form` / `カスタム`。
4. **CORS 制限時の回避策**：動画 URL がブラウザからの直接取得を制限している場合でも、「1. MP4 をダウンロード → 2. 保存した MP4 を選択」のフォールバックが自動表示されます。

---

## デプロイ

ビルド出力は純粋な静的ファイル（`dist/`）のため、任意のホスティングサービスに公開できます。

- **GitHub Pages / Cloudflare Pages / Vercel / Netlify**：ビルドコマンド `npm run build`、出力ディレクトリ `dist`。
- **サブパス配信**：`vite.config.ts` は相対パス（`./`）を使用しているため、任意のサブパス下でも動作します。

---

## プライバシーとデータ保存

- API キーはお使いのブラウザの `localStorage` にのみ保存されます。
- キャラクター資産・フレーム画像・生成履歴はすべてブラウザの **IndexedDB** に保存されます。
- コレクション画面の **バックアップ** から、いつでも `.zip` 形式で保存・移行できます。

---

## ライセンス

[MIT License](LICENSE) の下で公開されています。Copyright (c) 2026 Mawari Contributors.
