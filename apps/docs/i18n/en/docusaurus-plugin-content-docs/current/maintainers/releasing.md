# Builds and releases

The authoritative public FaFa repository is [GitHub `elonzh/fafa`](https://github.com/elonzh/fafa), and the GitHub Actions workflows under `.github/workflows/` are the only remote automation configuration.

## Pull requests and main

The `ci.yml` workflow runs on Pull Requests and `main` pushes with Node.js 22 and pnpm 11 (read-only permissions, `persist-credentials: false`):

1. Installs the frozen lockfile on a single `ubuntu-24.04` runner and runs the complete `pnpm check` gate.
2. Runs `task cli:verify` in the same job to pack and offline-verify the single `@elonzh/fafa` npm tarball (including built-in themes, CLI commands, and the bundled local Web Workbench).

CI reads no WeChat, Marketplace, npm, or release credentials and never runs the live WeChat integration test.

Validate the automation contract locally with:

```sh
task ci:verify
```

## Automated Releases

The project does not auto-bump versions, maintain a generated `CHANGELOG.md`, or use Release Please. For a formal release, keep the root and all workspace versions aligned and push the exact `v<version>` tag to trigger `.github/workflows/release.yml` (a single `ubuntu-24.04` job):

1. Verifies the `v*` tag matches `v<package.json version>`.
2. Installs the frozen lockfile and runs `pnpm check` plus `task cli:verify` to pack and offline-verify `@elonzh/fafa`.
3. Publishes `@elonzh/fafa` via npm Trusted Publishing (OIDC `id-token: write`, no static `NPM_TOKEN`) with `npm publish --provenance --access public`.
4. Generates `SHA256SUMS` and creates the public GitHub Release marked `latest` with both the `.tgz` tarball and `SHA256SUMS`.

### One-time npm Trusted Publishing setup

npm Trusted Publishing requires the package to exist on npmjs.com before binding a GitHub Actions workflow:

1. For the initial publish of `@elonzh/fafa`, sign in to npm locally and run `task cli:publish`.
2. Sign in with a package-admin npm account, open `https://www.npmjs.com/package/@elonzh/fafa/access`, and configure a **Trusted Publisher** for GitHub repository `elonzh/fafa` and workflow `release.yml`.
3. Every subsequent `v<version>` tag push publishes automatically via OIDC with provenance—no long-lived `NPM_TOKEN` secret is needed.

Validate the local release boundary and CLI npm package with:

```sh
task release:verify
task cli:verify
```

## Documentation site

The public documentation uses Docusaurus exclusively. Chinese sources live in `apps/docs/docs` (default locale `zh-CN`); English translations live in `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`. `.github/workflows/docs.yml` isolates PR builds from the `github-pages` concurrency group, builds and verifies the site with `FAFA_DOCS_BASE=/fafa/` in a read-only `build` job, and deploys only non-PR `main` runs to GitHub Pages (`https://elonzh.github.io/fafa/`).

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
