# Builds and releases

The authoritative FaFa repository is [CNB `elonzh/fafa`](https://cnb.cool/elonzh/fafa), and the root `.cnb.yml` is the only remote pipeline configuration. Do not reintroduce GitHub Actions, Dependabot or Release Please as a parallel automation stack.

## Pull requests and main

The Pull Request pipeline uses Node.js 22, pnpm 11 and a CNB Linux amd64 runner. It installs the frozen lockfile and runs the complete `pnpm check` gate. It imports no secret repository, reads no WeChat, Marketplace or release credentials, and never runs the live WeChat integration test.

Every `main` push runs the same gate and then:

1. Builds and verifies the current `linux-x64` VSIX, including a real Sharp PNG conversion plus MathJax, Playwright Core and package-content checks.
2. Archives the Docusaurus static output as `fafa-docs-<commit>.tar.gz`.
3. Uploads the Linux VSIX and documentation archive as CNB Commit build attachments.

Validate the automation contract locally with:

```sh
task ci:verify
```

After every `.cnb.yml` change, also run the CNB validator required by the repository rules and require all YAML, semantic and Schema checks to pass.

## Automated Releases

The project remains under development, and the pipeline does not change versions or create tags. The Linux VSIX attached to a `main` build is a development artifact, not a formal release. For a formal release, first keep the root and all workspace versions aligned, then have a maintainer push the exact `v<version>` tag.

CNB SaaS runners only provide Linux containers, while the FaFa VSIX contains native Sharp binaries. Linux cannot replace real macOS or Windows native verification. A formal tag pipeline requires the `elonzh` organization to provide online self-hosted runners with these tags:

- `fafa:darwin-arm64`
- `fafa:darwin-x64`
- `fafa:win32-x64`

Those hosts must provide Node.js 22, Corepack, Git and basic system tools; the pipeline activates and verifies pnpm 11. On a tag push, all four platforms build and natively verify their VSIX and exchange it through short-lived commit attachments. The coordinator waits for every platform, rejects missing, duplicate or undeclared files, generates `SHA256SUMS` and temporary release notes, then:

1. Creates or reuses a draft for the same tag and commit.
2. Uploads four VSIX files and `SHA256SUMS`.
3. Reads the remote Release back and verifies the tag, commit, draft state, exact names and non-empty attachments.
4. Publishes it as latest only after every check passes.

Any unavailable runner, build failure, native verification failure, wait failure, upload error or remote mismatch prevents publication. The pipeline uses the short-lived injected `CNB_TOKEN` with the official OpenAPI; no long-lived release secret is required. Never publish an incomplete draft manually. Marketplace publishing may still happen only after a complete CNB Release exists.

Validate the local release boundary with `task release:verify`.

After changing `.cnb.yml`, also run the CNB configuration validator. Push a formal tag only when all three self-hosted runners are online and local gates pass.

## Documentation site

The public documentation uses Docusaurus exclusively. Chinese sources live in `apps/docs/docs`; English translations live in `apps/docs/i18n/en/docusaurus-plugin-content-docs/current`. The current CNB pipeline builds, verifies and archives the static output without deploying it to GitHub Pages.

After changing either locale, run:

```sh
task docs:verify
FAFA_DOCS_BASE=/fafa/ task docs:verify
```

`apps/docs/build` is only for preview, build attachments or a future deployment and must not be committed. A concrete deployment must set the site URL through `FAFA_DOCS_URL`, the path through `FAFA_DOCS_BASE`, and add a verified deployment stage to the same CNB pipeline.

### Container image

The documentation can also be built as a non-root Nginx image containing only static output:

```sh
task docs:container:build
podman run --rm -p 8080:8080 localhost/fafa-docs:dev
```

The container serves on port `8080` and exposes `/healthz`. It uses the root path by default. For a subpath, run `FAFA_DOCS_BASE=/fafa/ task docs:container:build`; the value must begin and end with `/`. The task uses Docker image format because Podman's default OCI format does not preserve the Containerfile health check.

Before delivery, run `task docs:container:verify` to verify the image, non-root user, health check, both localized home pages and an extensionless documentation route.
