function major(version) {
  const match = String(version).match(/^v?(\d+)(?:\.|$)/);
  return match ? Number(match[1]) : undefined;
}

export function validateReleaseTag(tag, version) {
  const expected = `v${version}`;
  return tag === expected ? [] : [`发行标签必须严格等于 ${expected}，实际为 ${tag || "<empty>"}`];
}

export function validateReleaseEnvironment({
  tag,
  version,
  expectedTarget,
  platform,
  arch,
  nodeVersion,
  pnpmVersion,
}) {
  const errors = validateReleaseTag(tag, version);
  const actualTarget = `${platform}-${arch}`;
  if (actualTarget !== expectedTarget) {
    errors.push(`发行 runner 必须匹配 ${expectedTarget}，实际为 ${actualTarget}`);
  }
  if (major(nodeVersion) !== 22) {
    errors.push(`发行 runner 必须使用 Node.js 22，实际为 ${nodeVersion}`);
  }
  if (major(pnpmVersion) !== 11) {
    errors.push(`发行 runner 必须使用 pnpm 11，实际为 ${pnpmVersion}`);
  }
  return errors;
}
