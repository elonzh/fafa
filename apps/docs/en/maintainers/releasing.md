# Releasing

Release Please is the only FaFa entry point for versions, tags and GitHub Releases. Do not edit versions manually, create release tags by hand or bypass the draft gate.

## Repository secrets

Formal macOS releases require `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_API_KEY_P8`, `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. A fine-grained `RELEASE_PLEASE_TOKEN` is recommended so the release PR triggers ordinary PR checks. Optional `VSCE_PAT` enables Marketplace delivery after GitHub Release succeeds. WeChat credentials must never enter CI or release workflows.

## Normal flow

1. Chinese Conventional Commits land on `main` after `pnpm check`.
2. Release Please maintains a release PR that aligns the root and every workspace manifest and updates `CHANGELOG.md`.
3. Merging that PR creates a `v<version>` tag and draft Release.
4. The matrix builds ARM64/x64 DMG and ZIP artifacts plus `darwin-arm64`, `darwin-x64`, `win32-x64` and `linux-x64` VSIX files.
5. macOS artifacts pass `codesign`, `spctl`, notarization and stapling. The collector rejects missing or duplicate files and generates `SHA256SUMS`.
6. Only then does the Release become the public latest release. Marketplace publishing follows when `VSCE_PAT` is present.

## Recovery

For a transient network, runner or notarization failure, manually run the release workflow with the existing tag. Recovery accepts only an existing draft Release and rebuilds assets with overwrite semantics. It refuses to alter a public Release. Missing Apple secrets or failed signing keeps the Release in draft; an ad-hoc signed app is never public.

Validate the repository contract locally with `task release:verify`.
