import { cp, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const extensionRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(extensionRoot, "../..");
const source = join(repositoryRoot, "packages/renderer-wechat/themes");
const target = join(extensionRoot, "themes");

await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true, force: true });
