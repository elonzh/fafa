import { execFile as execFileCallback } from "node:child_process";
import { access, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir, platform as operatingSystem } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { FafaError, type PlatformVariant } from "@fafa/domain";
import { parse, stringify } from "yaml";
import { z } from "zod";

const execFile = promisify(execFileCallback);
const CONFIG_FILENAME = "fafa.config.yaml";
const KEYCHAIN_SERVICE = "cn.elonzh.fafa";

const projectConfigSchema = z.object({
  version: z.literal(1),
  contentDir: z.string().min(1).default("content"),
  defaults: z
    .object({
      theme: z.string().min(1).default("default"),
      author: z.string().min(1).optional(),
    })
    .default({ theme: "default" }),
  database: z.string().min(1).default(".fafa/fafa.db"),
});

const platformVariantSchema = z.object({
  platform: z.literal("wechat").default("wechat"),
  account: z.string().min(1),
  title: z.string().min(1).max(64),
  author: z.string().max(16).optional(),
  cover: z.string().min(1).optional(),
  summary: z.string().max(120).optional(),
  sourceUrl: z.url().optional(),
  comments: z
    .object({
      open: z.boolean().default(false),
      fansOnly: z.boolean().default(false),
    })
    .default({ open: false, fansOnly: false }),
  theme: z.string().min(1).optional(),
});

const accountSchema = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  platform: z.literal("wechat"),
  name: z.string().min(1),
  appId: z.string().min(1),
  test: z.boolean().default(false),
});

const userConfigSchema = z.object({
  version: z.literal(1),
  defaultAccount: z.string().optional(),
  accounts: z.array(accountSchema).default([]),
});

const credentialFileSchema = z.record(
  z.string(),
  z.object({
    appId: z.string().min(1),
    appSecret: z.string().min(1),
  }),
);

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type AccountConfig = z.infer<typeof accountSchema>;
export type UserConfig = z.infer<typeof userConfigSchema>;

export interface LoadedProject {
  root: string;
  configPath: string;
  config: ProjectConfig;
}

export interface WechatCredential {
  appId: string;
  appSecret: string;
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function configError(message: string, details?: Record<string, unknown>): FafaError {
  return new FafaError("CONFIG_INVALID", message, details);
}

export async function findProjectRoot(startPath = process.cwd()): Promise<string> {
  let current = resolve(startPath);
  if (!(await pathExists(join(current, CONFIG_FILENAME))) && basename(current).includes(".")) {
    current = dirname(current);
  }

  while (true) {
    if (await pathExists(join(current, CONFIG_FILENAME))) return current;
    const parent = dirname(current);
    if (parent === current) {
      throw new FafaError(
        "PROJECT_NOT_FOUND",
        `No ${CONFIG_FILENAME} found above ${startPath}. Run fafa init first.`,
      );
    }
    current = parent;
  }
}

export async function loadProject(startPath = process.cwd()): Promise<LoadedProject> {
  const root = await findProjectRoot(startPath);
  const configPath = join(root, CONFIG_FILENAME);
  const raw = parse(await readFile(configPath, "utf8"));
  const result = projectConfigSchema.safeParse(raw);
  if (!result.success) {
    throw configError(`Invalid ${CONFIG_FILENAME}`, { issues: result.error.issues });
  }
  return { root, configPath, config: result.data };
}

export async function createProject(rootPath: string): Promise<LoadedProject> {
  const root = resolve(rootPath);
  const configPath = join(root, CONFIG_FILENAME);
  if (await pathExists(configPath)) {
    throw configError(`${CONFIG_FILENAME} already exists at ${configPath}`);
  }
  const config = projectConfigSchema.parse({ version: 1 });
  await mkdir(join(root, config.contentDir), { recursive: true });
  await writeFile(configPath, stringify(config), "utf8");
  return { root, configPath, config };
}

export function resolveInsideProject(projectRoot: string, candidate: string): string {
  const resolved = resolve(projectRoot, candidate);
  const normalizedRoot = `${resolve(projectRoot)}${sep}`;
  if (resolved !== resolve(projectRoot) && !resolved.startsWith(normalizedRoot)) {
    throw configError(`Path escapes project root: ${candidate}`);
  }
  return resolved;
}

export async function discoverArticles(project: LoadedProject): Promise<string[]> {
  const contentRoot = resolveInsideProject(project.root, project.config.contentDir);
  const found: string[] = [];

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    if (entries.some((entry) => entry.isFile() && entry.name === "index.md")) {
      found.push(directory);
      return;
    }
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
        .map((entry) => walk(join(directory, entry.name))),
    );
  }

  if (await pathExists(contentRoot)) await walk(contentRoot);
  return found.sort();
}

export async function resolveArticleDirectory(project: LoadedProject, input: string): Promise<string> {
  const candidate = isAbsolute(input) ? resolve(input) : resolve(project.root, input);
  const articleDir = basename(candidate) === "index.md" ? dirname(candidate) : candidate;
  resolveInsideProject(project.root, articleDir);
  if (!(await pathExists(join(articleDir, "index.md")))) {
    throw new FafaError("ARTICLE_NOT_FOUND", `No index.md found in ${articleDir}`);
  }
  return articleDir;
}

export function platformVariantFilename(accountId: string): string {
  return `platform.wechat.${accountId}.yaml`;
}

export async function loadPlatformVariant(
  articleDir: string,
  accountId?: string,
): Promise<{ path: string; variant: PlatformVariant }> {
  const entries = (await readdir(articleDir)).filter((name) =>
    /^platform\.wechat\.[a-z0-9-]+\.yaml$/.test(name),
  );
  let filename: string;

  if (accountId) {
    filename = platformVariantFilename(accountId);
    if (!entries.includes(filename)) {
      throw new FafaError(
        "PLATFORM_VARIANT_NOT_FOUND",
        `No platform variant for account ${accountId} in ${articleDir}`,
      );
    }
  } else if (entries.length === 1) {
    filename = entries[0] as string;
  } else if (entries.length === 0) {
    throw new FafaError("PLATFORM_VARIANT_NOT_FOUND", `No platform.wechat.<account>.yaml in ${articleDir}`);
  } else {
    throw new FafaError(
      "PLATFORM_VARIANT_AMBIGUOUS",
      `Multiple platform variants found in ${articleDir}; select an account`,
      { accounts: entries.map((entry) => entry.slice("platform.wechat.".length, -".yaml".length)) },
    );
  }

  const path = join(articleDir, filename);
  const result = platformVariantSchema.safeParse(parse(await readFile(path, "utf8")));
  if (!result.success) {
    throw configError(`Invalid platform variant ${path}`, { issues: result.error.issues });
  }

  return {
    path,
    variant: {
      platform: result.data.platform,
      accountId: result.data.account,
      title: result.data.title,
      comments: result.data.comments,
      ...(result.data.author ? { author: result.data.author } : {}),
      ...(result.data.cover ? { cover: result.data.cover } : {}),
      ...(result.data.summary ? { summary: result.data.summary } : {}),
      ...(result.data.sourceUrl ? { sourceUrl: result.data.sourceUrl } : {}),
      ...(result.data.theme ? { theme: result.data.theme } : {}),
    },
  };
}

export function getFafaHome(environment = process.env): string {
  if (environment.FAFA_HOME) return resolve(environment.FAFA_HOME);
  if (operatingSystem() === "darwin") return join(homedir(), "Library", "Application Support", "fafa");
  return join(homedir(), ".config", "fafa");
}

export async function loadUserConfig(home = getFafaHome()): Promise<UserConfig> {
  const path = join(home, "config.json");
  if (!(await pathExists(path))) return { version: 1, accounts: [] };
  const result = userConfigSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
  if (!result.success) throw configError(`Invalid user config ${path}`, { issues: result.error.issues });
  return result.data;
}

export async function saveUserConfig(config: UserConfig, home = getFafaHome()): Promise<void> {
  const parsed = userConfigSchema.parse(config);
  await mkdir(home, { recursive: true, mode: 0o700 });
  const path = join(home, "config.json");
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 });
  await rename(temporaryPath, path);
}

export async function upsertAccount(account: AccountConfig, home = getFafaHome()): Promise<UserConfig> {
  const parsed = accountSchema.parse(account);
  const config = await loadUserConfig(home);
  const accounts = config.accounts.filter((existing) => existing.id !== parsed.id);
  accounts.push(parsed);
  const updated: UserConfig = {
    ...config,
    accounts: accounts.sort((left, right) => left.id.localeCompare(right.id)),
    ...(config.defaultAccount ? {} : { defaultAccount: parsed.id }),
  };
  await saveUserConfig(updated, home);
  return updated;
}

export async function removeAccount(accountId: string, home = getFafaHome()): Promise<UserConfig> {
  const config = await loadUserConfig(home);
  const updated: UserConfig = {
    version: 1,
    accounts: config.accounts.filter((account) => account.id !== accountId),
    ...(config.defaultAccount && config.defaultAccount !== accountId
      ? { defaultAccount: config.defaultAccount }
      : {}),
  };
  await saveUserConfig(updated, home);
  return updated;
}

function keychainAccount(accountId: string): string {
  return `wechat:${accountId}`;
}

export async function storeWechatSecret(accountId: string, appSecret: string): Promise<void> {
  if (operatingSystem() !== "darwin") {
    throw configError("System Keychain storage is currently supported on macOS; use FAFA_WECHAT_APP_SECRET");
  }
  await execFile("/usr/bin/security", [
    "add-generic-password",
    "-U",
    "-s",
    KEYCHAIN_SERVICE,
    "-a",
    keychainAccount(accountId),
    "-w",
    appSecret,
  ]);
}

export async function deleteWechatSecret(accountId: string): Promise<void> {
  if (operatingSystem() !== "darwin") return;
  try {
    await execFile("/usr/bin/security", [
      "delete-generic-password",
      "-s",
      KEYCHAIN_SERVICE,
      "-a",
      keychainAccount(accountId),
    ]);
  } catch {
    // Removing an account is idempotent when no Keychain item exists.
  }
}

export async function resolveWechatCredential(
  accountId: string,
  environment = process.env,
  home = getFafaHome(environment),
): Promise<WechatCredential> {
  if (environment.FAFA_WECHAT_APP_ID && environment.FAFA_WECHAT_APP_SECRET) {
    return {
      appId: environment.FAFA_WECHAT_APP_ID,
      appSecret: environment.FAFA_WECHAT_APP_SECRET,
    };
  }

  if (environment.FAFA_WECHAT_CREDENTIALS_FILE) {
    const path = resolve(environment.FAFA_WECHAT_CREDENTIALS_FILE);
    const metadata = await stat(path);
    if ((metadata.mode & 0o077) !== 0) {
      throw configError(`Credential file must not be readable by group or others: ${path}`);
    }
    const result = credentialFileSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
    if (!result.success) {
      throw configError(`Invalid credential file ${path}`, { issues: result.error.issues });
    }
    const credential = result.data[accountId];
    if (!credential) {
      throw new FafaError("CREDENTIAL_MISSING", `No credential for account ${accountId} in ${path}`);
    }
    return credential;
  }

  const config = await loadUserConfig(home);
  const account = config.accounts.find((candidate) => candidate.id === accountId);
  if (!account) throw new FafaError("CREDENTIAL_MISSING", `Account ${accountId} is not configured`);
  if (operatingSystem() !== "darwin") {
    throw new FafaError(
      "CREDENTIAL_MISSING",
      "Set FAFA_WECHAT_APP_ID and FAFA_WECHAT_APP_SECRET on this operating system",
    );
  }

  try {
    const { stdout } = await execFile("/usr/bin/security", [
      "find-generic-password",
      "-s",
      KEYCHAIN_SERVICE,
      "-a",
      keychainAccount(accountId),
      "-w",
    ]);
    return { appId: account.appId, appSecret: stdout.trim() };
  } catch {
    throw new FafaError("CREDENTIAL_MISSING", `No Keychain secret found for account ${accountId}`);
  }
}

export { CONFIG_FILENAME, platformVariantSchema, projectConfigSchema, userConfigSchema };
