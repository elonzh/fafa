# Builds and releases

The authoritative public FaFa repository is [GitHub `elonzh/fafa`](https://github.com/elonzh/fafa), and the GitHub Actions workflows under `.github/workflows/` are the only remote automation configuration.

## Pull requests and main

The `ci.yml` workflow runs on Pull Requests and `main` pushes with Node.js 22 and pnpm 11:

1. Installs the frozen lockfile on `ubuntu-24.04` and runs the complete `pnpm check` gate.
2. Runs `task vscode:verify` natively across `macos-15`, `macos-15-intel`, `ubuntu-24.04`, and `windows-2025`, verifying Sharp PNG conversion, MathJax, Playwright Core, and VSIX package contents.
3. Runs `task cli:verify` on `ubuntu-24.04` to pack and offline-verify the `@elonzh/fafa` npm CLI tarball, built-in themes, and core commands.

CI reads no WeChat, Marketplace, npm, or release credentials and never runs the live WeChat integration test.

Validate the automation contract locally with:

```sh
task ci:verify
```

## Automated Releases

The project does not auto-bump versions, maintain a generated `CHANGELOG.md`, or use Release Please. For a formal release, keep the root and all workspace versions aligned, then push the exact `v<version>` tag.

Pushing a `v*` tag triggers `.github/workflows/release.yml`:

1. Runs `pnpm check`, verifies the tag matches `v<package.json version>`, and creates or reuses a draft Release for that tag (refusing to overwrite an already published Release).
2. In parallel, builds and natively verifies all four platform VSIX packages (macOS arm64/x64, Linux x64, Windows x64) and runs `task cli:verify` on `ubuntu-24.04` to build and offline-verify the `@elonzh/fafa` npm tarball.
3. Downloads all four VSIX files, runs `node scripts/verify-release-assets.mjs` to check completeness and generate `SHA256SUMS`.
4. Uploads all assets to the draft Release and publishes it as `latest` only after every check succeeds.
5. Runs `publish-npm` using npm Trusted Publishing (OIDC with `id-token: write`, without a static `NPM_TOKEN`) to publish the verified `@elonzh/fafa` tarball via `npm publish --provenance --access public` (skipping safely if that exact version is already published).

### One-time npm Trusted Publishing setup

npm Trusted Publishing requires the package to exist on npmjs.com before binding a GitHub Actions workflow:

1. For the initial publish of `@elonzh/fafa`, sign in to npm locally and run `task cli:publish`.
2. Open `https://www.npmjs.com/package/@elonzh/fafa/access` and configure a **Trusted Publisher** for GitHub repository `elonzh/fafa` and workflow `release.yml`.
3. Every subsequent `v<version>` tag push publishes automatically via OIDC with provenance—no long-lived `NPM_TOKEN` secret is needed.

Validate the local release boundary and CLI npm package with:

```sh
task release:verify
task cli:verify
```

## Documentation site

The public documentation uses Docusaurus exclusively. Chinese sources live in `apps/docs/docs` (default locale `zh-CN`); English translations live in `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`. `.github/workflows/docs.yml` builds and verifies the site with `FAFA_DOCS_BASE=/fafa/` and deploys non-PR builds to GitHub Pages (`https://elonzh.github.io/fafa/`).

After changing either locale, run:

```sh
task docs:verify
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

`apps/docs/build` must not be committed.

### Container image

The documentation can also be built as a non-root Nginx image containing only static output:

```sh
task docs:container:build
podman run --rm -p 8080:8080 localhost/fafa-docs:dev
```

The container serves on port `8080` and exposes `/healthz`. The task uses Docker image format so Podman preserves the Containerfile health check. Run `task docs:container:verify` before delivery.
