# Contributing to Mawari

Welcome to **Mawari** (回り) — a pure-frontend, open-source 360° 3D character creation studio and Web3D collectible showcase. This guide explains how to set up your development environment, verify your changes, and submit pull requests to the repository maintained by [@haskaomni](https://github.com/haskaomni).

---

## Table of Contents

1. [Maintainer & Repository Overview](#maintainer--repository-overview)
2. [Prerequisites & Local Development Setup](#prerequisites--local-development-setup)
3. [Exact Verification Commands Before Submitting a PR](#exact-verification-commands-before-submitting-a-pr)
4. [Branch Naming, Commit & Pull Request Process](#branch-naming-commit--pull-request-process)
5. [Security Vulnerability Reporting & Code of Conduct](#security-vulnerability-reporting--code-of-conduct)

---

## Maintainer & Repository Overview

- **Repository:** [haskaomni/mawari](https://github.com/haskaomni/mawari)
- **Maintainer:** [@haskaomni](https://github.com/haskaomni)
- **Default Branch:** `main`
- **Live Demo:** https://mawari.vibeshell.ai
- **License:** [MIT](LICENSE)
- **Primary Language:** TypeScript
- **Tech Stack:** Node.js / npm, TypeScript, Vite, React 19, Vitest, Tailwind CSS

Mawari turns a text prompt, a single photo, or a local 360° turntable video into an interactive collectible figurine you can spin. It supports BYOK (Bring Your Own Key) API relay setup and is localized in English, Simplified Chinese, and Japanese.

---

## Prerequisites & Local Development Setup

### Required Tools

Before contributing, ensure you have the following installed:

| Tool | Purpose |
|------|---------|
| **Node.js** | JavaScript runtime (LTS recommended) |
| **npm** | Package manager (bundled with Node.js) |
| **Python** | Required for helper scripts under `scripts/` |
| **Chrome / Chromium** | Referenced via the `CHROME` environment variable for viewer testing |

### Environment Variables

The repository references the following environment variable:

- **`CHROME`** — Path to the Chrome/Chromium executable used by `scripts/test_viewer.py` for local viewer verification.

Copy `.env.example` (if present) or create a `.env` file in the repository root and set `CHROME` to the path of your Chrome/Chromium binary, for example:

```bash
# macOS example
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

# Linux example
CHROME="/usr/bin/google-chrome"

# Windows example (PowerShell)
$env:CHROME="C:\Program Files\Google\Chrome\Application\chrome.exe"
```

### Installing Dependencies

From the repository root, run:

```bash
npm install
```

This installs all production and development dependencies listed in `package.json`, including:

- `vite` — dev server and build tool
- `vitest` — test runner
- `typescript` — type checker
- `react`, `react-dom` — UI framework
- `tailwindcss`, `@tailwindcss/vite` — styling
- `lucide-react` — icons
- `jszip` — asset archive utilities

### Starting the Development Server

```bash
npm run dev
```

This starts the Vite development server on `http://localhost:5173` (see `vite.config.ts`). The server uses `host: '0.0.0.0'` and `allowedHosts: true` to support local network access.

### Building for Production

```bash
npm run build
```

This runs `vite build` and outputs static assets to the `dist/` directory with `base: './'` and `target: 'es2022'`.

---

## Exact Verification Commands Before Submitting a PR

Before opening a pull request, you **must** run the following commands from the repository root and confirm they all pass:

### 1. Type Check

```bash
npm run typecheck
```

Runs `tsc --noEmit` against the `src/` directory using `tsconfig.json` (strict mode, ES2022 target, React JSX). This catches type errors without emitting files.

### 2. Run the Test Suite

```bash
npm test
```

Runs `vitest run` to execute the full test suite. The repository includes 12 test files:

- `scripts/test_viewer.py`
- `src/i18n/__tests__/i18n.test.ts`
- `src/lib/__tests__/frameExtractor.test.ts`
- `src/lib/__tests__/motionAnalyzer.test.ts`
- `src/lib/__tests__/relayAndMatting.test.ts`
- `src/lib/__tests__/stageCamera.test.ts`
- `src/lib/__tests__/videoFramePump.test.ts`
- `src/services/__tests__/taskQueue.test.ts`
- `src/services/__tests__/vaultStorage.test.ts`
- `src/utils/__tests__/assetArchive.test.ts`
- `src/utils/__tests__/stageRecorder.test.ts`

### 3. Production Build

```bash
npm run build
```

Runs `vite build` to verify the project compiles and bundles correctly for production.

### 4. Development Server (Optional Smoke Test)

```bash
npm run dev
```

Starts the Vite dev server on port 5173. Open `http://localhost:5173` in your browser to manually verify the UI loads and core interactions work.

**Summary checklist before pushing:**

- [ ] `npm run typecheck` passes with no errors
- [ ] `npm test` passes with all tests green
- [ ] `npm run build` completes successfully
- [ ] You have manually tested your changes via `npm run dev`

---

## Branch Naming, Commit & Pull Request Process

### 1. Fork the Repository

Fork [haskaomni/mawari](https://github.com/haskaomni/mawari) to your own GitHub account, then clone your fork locally:

```bash
git clone https://github.com/<your-username>/mawari.git
cd mawari
git remote add upstream https://github.com/haskaomni/mawari.git
```

### 2. Create a Feature Branch

Always branch from the latest `main` and use a descriptive branch name:

```bash
git fetch upstream
git checkout upstream/main -b <branch-name>
```

**Recommended branch naming conventions:**

| Type | Pattern | Example |
|------|---------|---------|
| Feature | `feature/<short-description>` | `feature/add-japanese-locale` |
| Bug fix | `fix/<short-description>` | `fix/frame-extractor-memory-leak` |
| Docs | `docs/<short-description>` | `docs/update-contributing-guide` |
| Refactor | `refactor/<short-description>` | `refactor/stage-camera-types` |

Avoid generic names like `patch-1` or `update`.

### 3. Make Your Changes

- Edit source files under `src/`, scripts under `scripts/`, or docs under `docs/` as appropriate.
- Follow the existing TypeScript style: strict mode, ESM modules, React 19 patterns, and Tailwind CSS utility classes.
- Add or update tests under `src/**/__tests__/` when changing library or service logic.
- Keep commits focused on a single logical change.

### 4. Verify Your Changes

Run the exact verification commands listed above:

```bash
npm run typecheck
npm test
npm run build
```

### 5. Commit Your Changes

Stage and commit your work with a clear, conventional commit message:

```bash
git add .
git commit -m "feat: add support for custom stage themes"
```

**Suggested commit message format:**

```
<type>(<scope>): <short summary>

<body>

<footer>
```

Where `<type>` is one of: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `build`, `ci`, `perf`, `revert`.

### 6. Push to Your Fork

```bash
git push origin <branch-name>
```

### 7. Open a Pull Request

1. Go to [https://github.com/haskaomni/mawari](https://github.com/haskaomni/mawari).
2. Click **Compare & pull request** for your recently pushed branch.
3. Set the **base branch** to `main` (the repository default branch).
4. Set the **compare branch** to your feature branch.
5. Provide a clear title and description explaining:
   - What problem your change solves
   - How you tested it (include verification command results)
   - Any related issue numbers
6. Submit the pull request.

### 8. Maintainer Review

The maintainer, [@haskaomni](https://github.com/haskaomni), will review your pull request. Be prepared to:

- Address review comments and request changes
- Re-run verification commands after making changes
- Force-push or amend commits as needed to keep the branch clean

Pull targets are always merged into `main` after review and approval.

---

## Security Vulnerability Reporting & Code of Conduct

### Security Vulnerability Reporting

If you discover a security vulnerability in Mawari, **do not** open a public GitHub issue. Instead, please contact the maintainer directly through GitHub or the project's contact channels so the issue can be addressed responsibly before public disclosure.

### Code of Conduct

By participating in this project, you agree to uphold a respectful, inclusive, and collaborative environment:

- Be courteous and professional in issues, pull requests, and discussions.
- Respect differing viewpoints and experiences.
- Avoid harassment, hate speech, or any form of discrimination.
- Focus on constructive feedback that improves the codebase and community.

Violations of these expectations may be addressed by the maintainer at their discretion.

---

## Additional Resources

- [README.md](README.md) — Project overview and usage
- [README.zh-CN.md](README.zh-CN.md) — Simplified Chinese documentation
- [README.ja.md](README.ja.md) — Japanese documentation
- [LICENSE](LICENSE) — MIT license text
- [docs/](docs/) — Architecture, workflow, and AI coding guides

Thank you for contributing to Mawari! 🎨✨
