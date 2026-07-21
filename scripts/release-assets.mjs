export function expectedReleaseAssets(version) {
  return [
    `FaFa-${version}-arm64.dmg`,
    `FaFa-${version}-arm64.zip`,
    `FaFa-${version}-x64.dmg`,
    `FaFa-${version}-x64.zip`,
    `fafa-vscode-${version}-darwin-arm64.vsix`,
    `fafa-vscode-${version}-darwin-x64.vsix`,
    `fafa-vscode-${version}-linux-x64.vsix`,
    `fafa-vscode-${version}-win32-x64.vsix`,
  ];
}

export function validateReleaseAssetNames(names, version) {
  const errors = [];
  const expected = expectedReleaseAssets(version);
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);

  for (const name of expected) {
    if (!counts.has(name)) errors.push(`缺少发行物：${name}`);
    if ((counts.get(name) ?? 0) > 1) errors.push(`发行物重名：${name}`);
  }
  for (const name of counts.keys()) {
    if (!expected.includes(name)) errors.push(`存在未声明发行物：${name}`);
  }
  return errors;
}
