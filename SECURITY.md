# Security Policy

## Supported Versions

The following versions of Mawari are currently supported with security updates:

| Version | Supported          |
|---------|--------------------|
| main    | :white_check_mark: |
| 1.0.0   | :white_check_mark: |

The **`main`** branch is the default development branch and receives all security patches first. Stable releases are tagged from `main`; only the latest stable release and the current `main` branch are actively supported.

## Reporting a Vulnerability

We appreciate your efforts to responsibly disclose security vulnerabilities. Please do **not** open public GitHub issues for security concerns.

### Private Reporting Channels

Report security vulnerabilities privately using one of the following methods:

1. **GitHub Private Vulnerability Reporting (preferred)**
   Submit a draft security advisory directly through GitHub:
   https://github.com/haskaomni/mawari/security/advisories/new

2. **Owner Public Email**
   Contact the repository owner directly via the public email listed on the GitHub profile:
   https://github.com/haskaomni

3. **Mention the maintainer**
   If you must use a public channel for initial contact, mention `@haskaomni` without including vulnerability details, and request a private channel.

### What to Include

To help us triage quickly, please include:

- A clear description of the vulnerability and its impact
- Steps to reproduce (including affected routes, components, or environment variables)
- Proof of concept or screenshots, if applicable
- Suggested remediation (optional)
- Your preferred method of credit/disclosure

## Expected Triage, Acknowledgement & Patch Timeline

| Stage | Target SLA | Details |
|-------|------------|---------|
| **Acknowledgement** | 3 business days | You will receive confirmation that your report was received and is being triaged. |
| **Initial Triage** | 7 business days | We will assess severity, reproducibility, and affected versions. |
| **Status Update** | Every 7 days | Until the issue is resolved or publicly disclosed, you will receive periodic status updates. |
| **Patch / Fix** | 30–90 days | Depends on severity and complexity. Critical issues are prioritized. |
| **Public Disclosure** | After fix is released | Coordinated with the reporter; credit is given unless anonymity is requested. |

## Repository-Specific Security Model & Secret Handling

### Architecture Overview

Mawari is a **pure-frontend, BYOK (Bring Your Own Key) 3D character creation studio** built with React 19, TypeScript, and Vite. It runs entirely in the browser and does not operate a traditional backend server.

### Authentication & API Routes

- There are **no server-side authentication routes** in this repository.
- The application uses a **relay client** (`src/services/relayClient.ts`) to communicate with external video/AI relay services.
- Relay configuration is managed in `src/services/relayConfig.ts` and includes channel presets, model suggestions, and video adapter presets.
- All external API calls are made from the client browser using user-provided credentials.

### Environment Variables That Must Remain Secret

The following environment variable is referenced in the repository and must **never** be committed to version control or exposed in client-side bundles:

- **`CHROME`** — Used for local testing/automation tooling. Do not commit this value to `package.json`, `.env`, or any tracked file.

### Secret Handling Guidelines

- **Never commit API keys, relay tokens, or credentials** to the repository.
- Relay tokens and API keys are **user-supplied at runtime** through the Relay Settings Modal (`src/components/RelaySettingsModal.tsx`) and stored only in the browser session/local storage, not transmitted to the Mawari repository maintainers.
- Local vault storage (`src/services/vaultStorage.ts`) persists asset metadata in IndexedDB; sensitive asset data should not include embedded credentials.
- Exported archives (`src/utils/assetArchive.ts`) and standalone HTML exports (`src/utils/exportHtml.ts`) may bundle user assets; ensure no secrets are included before sharing exports.

### Disclosure Policy

- Vulnerabilities are addressed in accordance with this policy.
- We do not offer monetary bounties at this time, but we publicly credit reporters who wish to be acknowledged.
- We follow coordinated disclosure and will not disclose details publicly until a fix is available or an agreed-upon timeline has passed.

---

© 2026 Mawari Contributors. Licensed under the MIT License. See [LICENSE](LICENSE) for details.
