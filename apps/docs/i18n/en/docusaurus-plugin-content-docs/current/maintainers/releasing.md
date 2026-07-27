# Releasing

Release Please is the only FaFa entry point for versions, tags and GitHub Releases. Do not edit versions manually, create release tags by hand or bypass the draft gate.

## Repository secrets

A fine-grained `RELEASE_PLEASE_TOKEN` is recommended so the release PR triggers ordinary PR checks. Optional `VSCE_PAT` enables delivery of the four platform VSIX files to Marketplace after GitHub Release succeeds. WeChat credentials must never enter CI or release workflows.

Create repository secrets under Settings → Secrets and variables → Actions, or pipe values to `gh secret set <NAME> --repo elonzh/fafa`. Never commit or upload these values as workflow artifacts.

Without `RELEASE_PLEASE_TOKEN`, the workflow falls back to `GITHUB_TOKEN`. GitHub does not trigger ordinary workflows from a release PR created by that token, so a PAT is recommended. Without it, a maintainer must rerun required checks on the release PR; branch protection must not be bypassed.

## Normal flow

1. Chinese Conventional Commits land on `main` after `pnpm check`.
2. Release Please maintains a release PR that aligns the root and every workspace manifest and updates `CHANGELOG.md`. Before `1.0.0`, breaking changes increment the `0.x` minor version instead of creating a stable major release.
3. Merging that PR creates a `v<version>` tag and draft Release.
4. The matrix builds the four platform VSIX files: `darwin-arm64`, `darwin-x64`, `win32-x64` and `linux-x64`.
5. The collector rejects missing, duplicate or undeclared files and generates `SHA256SUMS`.
6. Only after all four platform VSIX files and the checksum are complete does the Release become public and latest. Marketplace publishing follows when `VSCE_PAT` is present.

The authoritative set contains four platform VSIX files. The collector generates `SHA256SUMS` from those files; it is never committed from a workspace.

## Recovery

For a transient network or runner failure, manually run the release workflow with the existing tag. Recovery accepts only an existing draft Release and rebuilds assets with overwrite semantics. It refuses to alter a public Release.

Validate the repository contract locally with `task release:verify`.

## Documentation site

The public site runs entirely on Docusaurus. Chinese sources live in `apps/docs/docs`; English translations live in `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`. After changing either locale, run:

```sh
task docs:verify
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

The second command reproduces the GitHub Pages subpath build. Verification covers all 26 localized pages, internal links, the local search index and isolation from private engineering records. `apps/docs/build` is deploy-only output and must not be committed.

### Container image

The documentation site can also be built as a non-root Nginx image containing only static output:

```sh
task docs:container:build
podman run --rm -p 8080:8080 localhost/fafa-docs:dev
```

The container serves the site on port `8080` and exposes `/healthz` for health checks. The image uses the root path by default. For a subpath deployment, run `FAFA_DOCS_BASE=/fafa/ task docs:container:build`; the value must begin and end with `/`. The task explicitly uses the Docker image format because Podman's default OCI format does not preserve Containerfile health checks.

Run the following command before delivery. It uses Podman to build the image, starts it on a random local port, and verifies the non-root user, image health check, both localized home pages and an extensionless documentation route:

```sh
task docs:container:verify
```
