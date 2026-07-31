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

## Current release state

The project is still under development. Automation does not change versions, create tags or create a CNB Release. The Linux VSIX attached to a `main` build is a development artifact, not a formal release.

CNB SaaS runners only provide Linux containers, while the FaFa VSIX contains native Sharp binaries. Linux cannot replace real macOS or Windows native verification. Formal publishing may only be enabled after the `elonzh` organization connects the required self-hosted runners, and it must remain fail-closed:

- Build and verify `darwin-arm64`, `darwin-x64`, `linux-x64` and `win32-x64` on their matching systems.
- Require exactly those four VSIX files.
- Aggregate them and generate `SHA256SUMS`.
- Do not create or publish a CNB Release until every required file is complete.
- Publish to Marketplace only after the complete CNB Release exists.

Validate the local release boundary with `task release:verify`.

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
