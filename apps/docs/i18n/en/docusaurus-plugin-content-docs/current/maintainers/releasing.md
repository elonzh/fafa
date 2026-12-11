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

The project does not auto-bump versions, maintain a generated `CHANGELOG.md`, or use Release Please. For a formal release, keep the root and all workspace versions aligned, then push the exact `v<version>` tag.

Pushing a `v*` tag (or running `workflow_dispatch` **from the target tag `refs/tags/v<version>`** in GitHub Actions) triggers `.github/workflows/release.yml`:

1. **Read-only validation (`validate`)**: verifies the workflow ref equals `refs/tags/<tag>`, the immutable tag commit SHA matches the workflow SHA, and the tag matches `v<package.json version>`, inspects GitHub Release state (`missing` / `draft` / `published`), and runs the full `pnpm check` gate when not already published.
2. **Read-only packaging (`cli`)**: checks out the immutable commit SHA on `ubuntu-24.04`, runs `task cli:verify` to build and offline-verify `@elonzh/fafa`, and runs `node scripts/verify-release-assets.mjs` to validate the exact tarball set and generate `SHA256SUMS`.
3. **Minimal-privilege GitHub Release publication (`publish-release`, no code checkout)**: verifies `SHA256SUMS`, confirms the remote tag still points to the same immutable commit, creates or reuses a draft Release (refusing to overwrite an already published Release), uploads the tarball and `SHA256SUMS` explicitly, reads back draft assets to reject stray files, and publishes the Release as `latest`.
4. **npm publication (`publish-npm`, OIDC `id-token: write`, no static `NPM_TOKEN`)**: verifies `SHA256SUMS` and queries the npm registry:
   - if `@elonzh/fafa@<version>` is absent (HTTP 404), runs `npm publish --provenance --access public`;
   - if already present, compares remote `dist.integrity` with the tarball's SHA-512 and skips only on an exact match (failing loudly on any mismatch).

### Recovering npm publish after GitHub Release is published

If the GitHub Release is already published but `publish-npm` failed due to a network, registry, or OIDC setup issue:

1. **Within 7 days (artifact still retained)**: fix the issue and click **Re-run failed jobs** on the original workflow run to retry `publish-npm`.
2. **Durable recovery anytime (even after 7 days)**: in GitHub Actions, select **Release** → **Use workflow from** the target tag (for example `v0.4.0`, never `main`) and run `workflow_dispatch`. Detecting `release_state=published`, the workflow skips rebuilding or modifying the GitHub Release, downloads the original `elonzh-fafa-<version>.tgz` and `SHA256SUMS` directly from the published GitHub Release, verifies SHA-256 and `dist.integrity`, and completes OIDC publish with exact tag provenance.

Treat `npm view @elonzh/fafa@<version> version dist.integrity` matching the published Release tarball as the final delivery check.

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
