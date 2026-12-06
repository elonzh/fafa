# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

WeChat Official Account writers, technical authors, and content maintainers who author Markdown locally in external editors (Obsidian, VS Code, Orca) or with AI agents across one or more local content libraries (`contentDirs`). They use the FaFa Local Web Workbench in daily writing-and-proofing sessions: switching cleanly between isolated local libraries, watching rendered WeChat layouts update live on save without losing scroll position, inspecting mobile (390px) and desktop (760px) widths as well as Day/Night outer reading environments, tweaking article front matter overrides or library defaults, running offline diagnostics, exporting HTML/PDF/PNG, copying WeChat-ready rich HTML, and executing two-step preflighted pushes to the WeChat Draft Box.

## Product Purpose

FaFa (`发发`) is a local-first Markdown-to-WeChat layout, export, and draft-delivery toolchain shipped as a single `@elonzh/fafa` CLI package with an embedded persistent local Web Workbench (`http://127.0.0.1:47890`). The Web Workbench replaces fragmented IDE plugins with a calm, always-ready local proofing studio that stays strictly aligned with local Markdown files, `fafa.config.yaml`, and WeChat's rendering constraints.

## Positioning

Unlike browser-only WeChat Markdown editors that trap content in cloud storage or copy-paste scratchpads, FaFa treats local Markdown files, front matter, Obsidian embeds, Mermaid diagrams, LaTeX math, and local assets as the sole source of truth. Each registered local content library runs an isolated runtime with `.gitignore`-aware `fs.watch` + SSE hot preview sync, zero-secret-leak local daemon authentication, offline HTML/PDF/PNG export, and a strict preflight-then-confirm draft-box-only boundary.

## Operating Context

- Bundled as a self-contained static SPA (`apps/web/dist`) embedded inside `@elonzh/fafa` (`web/`) and served exclusively on `127.0.0.1` (default port `47890`) by `packages/web-server`.
- Must work 100% offline with zero external CDN requests (self-hosted fonts, bundled SVG icons, local assets).
- Protected by strict `127.0.0.1` loopback binding, zero cross-origin CORS headers, `Host` allowlist, `Origin`/`Sec-Fetch-Site` same-site checks, and custom CSRF headers on write requests; any local browser can open `http://127.0.0.1:47890` directly without unlock friction.
- Bilingual `zh-CN` (default) and `en` interface powered by `@fafa/i18n`, without ever writing UI language or transient preview display state into front matter or `fafa.config.yaml`.
- Multi-library registry lives in `<FaFaHome>/libraries.json`; per-library runtime data stays in `.fafa/` (gitignored).

## Capabilities and Constraints

- **Stack (aligned with `lgtmnet`)**: React 19, TypeScript, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), TanStack Router (`@tanstack/react-router` + `@tanstack/router-plugin`), TanStack Query (`@tanstack/react-query`), self-hosted `@fontsource-variable/geist` & `@fontsource-variable/geist-mono`, `lucide-react`, `@radix-ui/react-slot`, `class-variance-authority`, `clsx`, `tailwind-merge`, `@fafa/i18n`, Vitest. All third-party packages declared strictly in root `pnpm-workspace.yaml` catalog (`catalogMode: strict`).
- **No built-in prose editor**: Writing happens in external editors or AI agents; the workbench focuses on fast library switching, searchable directory tree navigation, scroll-preserving live preview sync via SSE, front matter style controls, diagnostics, export, and draft delivery.
- **Draft-box-only safety boundary**: Never add formal WeChat publishing; real draft delivery always requires a side-effect-free preflight (`POST /api/libraries/:id/draft/plan`) followed by explicit user confirmation matching `expectedBuildHash` (`POST /api/libraries/:id/draft/push`).
- **Night diagnostic invariance**: Switching Night appearance/theme may darken outer workbench chrome and the outer preview stage matte, but the WeChat article container inside the preview iframe must remain light (`#ffffff`) and must never override article theme colors or invert images, Mermaid, or LaTeX static graphics.
- **Packaging & verification contracts**: `apps/web/dist` must keep `index.html` with `<div id="root"></div>` and `manifest.webmanifest`, plus `manifest.webmanifest` and `icon.svg`; passes `pnpm check`, `task cli:verify`, and `prek run --all-files`.

## Brand Commitments

- Brand name: `发发 FaFa` (`zh-CN`) / `FaFa` (`en`).
- Binding sibling visual system: Continue `lgtmnet`'s disciplined monochrome precision craft — stepped cool-paper Light and graphite Dark neutral ladders with exact tonal parity, crisp `1px` hairline structural divisions over drop shadows, self-hosted `Geist Variable` + tabular `Geist Mono Variable`, solid-ink primary actions, and a single restrained cobalt accent (`#2563eb` light / `#5b93ff` dark) — purposefully adapted to FaFa's editorial WeChat proofing workbench rather than copying a proxy admin dashboard layout.

## Evidence on Hand

- Architecture & execution specs in repo ADRs (`docs/adr/0015-local-web-workbench-and-single-cli-distribution.md`) and `AGENTS.md`.
- Existing HTTP/SSE API contract in `packages/web-server` and `apps/web/src/api.ts`.
- Real multi-article WeChat Markdown library at `/Users/elonzh/workspace/memento` plus fixture libraries `examples/getting-started` and `examples/obsidian-vault`.
- Existing bilingual copy catalog in `apps/web/src/i18n.ts` and tests in `apps/web/src/__tests__/`.
- Absences not to fabricate: No cloud sync, team collaboration, analytics dashboards, formal publishing buttons, or prose editor claims.

## Product Principles

1. **Proofing stage first, chrome quiet**: The live WeChat article preview is the hero work surface; navigation, style controls, and delivery actions stay structured, scannable, and out of the reader's way.
2. **Honest WYSIWYG boundaries**: Preview width (`760px` / `390px`), Day/Night outer diagnostic mat, build hash, and front-matter inheritance state must communicate truth immediately with zero ambiguity.
3. **Zero-friction external-editor loop**: Saving in Obsidian, VS Code, or Orca refreshes the rendered proof automatically while holding scroll position and showing calm live-watcher telemetry.
4. **Safe-by-default delivery & mutations**: Library removal never deletes disk files, account secrets never leak back to the UI, browser-missing exports offer inline recovery, and WeChat drafts require explicit preflight confirmation.
