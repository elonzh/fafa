import { access, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { FaFaError, type PlatformVariant } from "@fafa/domain";
import { parse, stringify } from "yaml";
import { z } from "zod";

const CONFIG_FILENAME = "fafa.config.yaml";
const IGNORED_CONTENT_DIRECTORIES = new Set(["node_modules", "dist", "out", "release", "coverage"]);

const projectConfigSchema = z.object({
  version: z.literal(1),
  contentDir: z.string().min(1).default("content"),
  defaults: z
    .object({
      theme: z.string().min(1).default("default"),
      author: z.string().min(1).optional(),
    })
    .default({ theme: "default" }),
  stateFile: z.string().min(1).default(".fafa/state.json"),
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

const storedAccountSchema = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  platform: z.literal("wechat"),
  name: z.string().min(1),
  appId: z.string().min(1),
  appSecret: z.string().min(1),
  test: z.boolean().default(false),
});

const accountInputSchema = storedAccountSchema.extend({ appSecret: z.string().min(1).optional() });

const userConfigSchema = z.object({
  version: z.literal(1),
  defaultAccount: z.string().optional(),
  accounts: z.array(storedAccountSchema).default([]),
});

export type ProjectConfig = z.infer<typeof projectConfigSchema>;
export type StoredAccountConfig = z.infer<typeof storedAccountSchema>;
export type AccountInput = z.input<typeof accountInputSchema>;
export type UserConfig = z.infer<typeof userConfigSchema>;

export type AccountConfig = Omit<StoredAccountConfig, "appSecret"> & { credentialConfigured: true };

export interface PublicUserConfig {
  version: 1;
  defaultAccount?: string;
  accounts: AccountConfig[];
}

export interface LoadedProject {
  root: string;
  configPath: string;
  config: ProjectConfig;
}

export interface ArticleSource {
  articleDir: string;
  sourcePath: string;
  inputPath: string;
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

function configError(message: string, details?: Record<string, unknown>): FaFaError {
  return new FaFaError("CONFIG_INVALID", message, details);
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
      throw new FaFaError(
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
  if (raw && typeof raw === "object" && "database" in raw) {
    throw configError(
      `The database option has been replaced by stateFile in ${CONFIG_FILENAME}; use stateFile: .fafa/state.json`,
    );
  }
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
  const isObsidianVault = await pathExists(join(root, ".obsidian"));
  const config = projectConfigSchema.parse({
    version: 1,
    ...(isObsidianVault ? { contentDir: "." } : {}),
  });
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

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function variantPattern(sourcePath: string): RegExp {
  if (basename(sourcePath) === "index.md") return /^platform\.wechat\.[a-z0-9-]+\.yaml$/;
  const stem = basename(sourcePath, extname(sourcePath));
  return new RegExp(`^${escapeRegExp(stem)}\\.wechat\\.[a-z0-9-]+\\.yaml$`);
}

function articleSource(project: LoadedProject, sourcePath: string): ArticleSource {
  const relativeSource = relative(project.root, sourcePath);
  return {
    articleDir: dirname(sourcePath),
    sourcePath,
    inputPath: basename(sourcePath) === "index.md" ? dirname(relativeSource) || "." : relativeSource,
  };
}

export async function discoverArticles(project: LoadedProject): Promise<ArticleSource[]> {
  const contentRoot = resolveInsideProject(project.root, project.config.contentDir);
  const found: ArticleSource[] = [];

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    const filenames = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
    for (const filename of filenames) {
      if (!filename.endsWith(".md") || filename.startsWith(".")) continue;
      const sourcePath = join(directory, filename);
      if (filenames.some((candidate) => variantPattern(sourcePath).test(candidate))) {
        found.push(articleSource(project, sourcePath));
      }
    }
    await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !entry.name.startsWith(".") &&
            !IGNORED_CONTENT_DIRECTORIES.has(entry.name),
        )
        .map((entry) => walk(join(directory, entry.name))),
    );
  }

  if (await pathExists(contentRoot)) await walk(contentRoot);
  return found.sort((left, right) => left.sourcePath.localeCompare(right.sourcePath));
}

export async function resolveArticleSource(project: LoadedProject, input: string): Promise<ArticleSource> {
  const candidate = isAbsolute(input) ? resolve(input) : resolve(project.root, input);
  resolveInsideProject(project.root, candidate);
  const contentRoot = resolveInsideProject(project.root, project.config.contentDir);
  let sourcePath = candidate;
  if (await pathExists(candidate)) {
    if ((await stat(candidate)).isDirectory()) sourcePath = join(candidate, "index.md");
  } else if (!extname(candidate) && (await pathExists(`${candidate}.md`))) {
    sourcePath = `${candidate}.md`;
  }
  const normalizedContentRoot = `${resolve(contentRoot)}${sep}`;
  if (sourcePath !== contentRoot && !resolve(sourcePath).startsWith(normalizedContentRoot)) {
    throw configError(`Article is outside contentDir: ${input}`);
  }
  if (!(await pathExists(sourcePath)) || extname(sourcePath).toLowerCase() !== ".md") {
    throw new FaFaError("ARTICLE_NOT_FOUND", `No Markdown article found for ${input}`);
  }
  return articleSource(project, sourcePath);
}

export async function resolveArticleDirectory(project: LoadedProject, input: string): Promise<string> {
  return (await resolveArticleSource(project, input)).articleDir;
}

export function platformVariantFilename(accountId: string, sourcePath = "index.md"): string {
  if (basename(sourcePath) === "index.md") return `platform.wechat.${accountId}.yaml`;
  return `${basename(sourcePath, extname(sourcePath))}.wechat.${accountId}.yaml`;
}

export async function loadPlatformVariant(
  source: Pick<ArticleSource, "articleDir" | "sourcePath">,
  accountId?: string,
): Promise<{ path: string; variant: PlatformVariant }> {
  const { articleDir, sourcePath } = source;
  const entries = (await readdir(articleDir)).filter((name) => variantPattern(sourcePath).test(name));
  let filename: string;

  if (accountId) {
    filename = platformVariantFilename(accountId, sourcePath);
    if (!entries.includes(filename)) {
      throw new FaFaError(
        "PLATFORM_VARIANT_NOT_FOUND",
        `No platform variant for account ${accountId} in ${articleDir}`,
      );
    }
  } else if (entries.length === 1) {
    filename = entries[0] as string;
  } else if (entries.length === 0) {
    throw new FaFaError("PLATFORM_VARIANT_NOT_FOUND", `No platform variant found for ${sourcePath}`);
  } else {
    throw new FaFaError(
      "PLATFORM_VARIANT_AMBIGUOUS",
      `Multiple platform variants found in ${articleDir}; select an account`,
      {
        accounts: entries.map((entry) => {
          const prefix =
            basename(sourcePath) === "index.md"
              ? "platform.wechat."
              : `${basename(sourcePath, extname(sourcePath))}.wechat.`;
          return entry.slice(prefix.length, -".yaml".length);
        }),
      },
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

export function getFaFaHome(environment = process.env): string {
  if (environment.FAFA_HOME) return resolve(environment.FAFA_HOME);
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "fafa");
  return join(homedir(), ".config", "fafa");
}

export async function loadUserConfig(home = getFaFaHome()): Promise<UserConfig> {
  const path = join(home, "config.json");
  if (!(await pathExists(path))) return { version: 1, accounts: [] };
  const result = userConfigSchema.safeParse(JSON.parse(await readFile(path, "utf8")));
  if (!result.success) throw configError(`Invalid user config ${path}`, { issues: result.error.issues });
  return result.data;
}

export async function saveUserConfig(config: UserConfig, home = getFaFaHome()): Promise<void> {
  const parsed = userConfigSchema.parse(config);
  await mkdir(home, { recursive: true, mode: 0o700 });
  const path = join(home, "config.json");
  const temporaryPath = `${path}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 });
  await rename(temporaryPath, path);
}

export async function upsertAccount(account: AccountInput, home = getFaFaHome()): Promise<UserConfig> {
  const parsed = accountInputSchema.parse(account);
  const config = await loadUserConfig(home);
  const existing = config.accounts.find((candidate) => candidate.id === parsed.id);
  const appSecret = parsed.appSecret ?? existing?.appSecret;
  if (!appSecret) {
    throw new FaFaError("CREDENTIAL_MISSING", `AppSecret is required for new account ${parsed.id}`);
  }
  const stored = storedAccountSchema.parse({ ...parsed, appSecret });
  const accounts = config.accounts.filter((candidate) => candidate.id !== parsed.id);
  accounts.push(stored);
  const updated: UserConfig = {
    ...config,
    accounts: accounts.sort((left, right) => left.id.localeCompare(right.id)),
    ...(config.defaultAccount ? {} : { defaultAccount: parsed.id }),
  };
  await saveUserConfig(updated, home);
  return updated;
}

export async function removeAccount(accountId: string, home = getFaFaHome()): Promise<UserConfig> {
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

export function toPublicUserConfig(config: UserConfig): PublicUserConfig {
  return {
    version: 1,
    accounts: config.accounts.map(({ appSecret: _appSecret, ...account }) => ({
      ...account,
      credentialConfigured: true,
    })),
    ...(config.defaultAccount ? { defaultAccount: config.defaultAccount } : {}),
  };
}

export async function resolveWechatCredential(
  accountId: string,
  home = getFaFaHome(),
): Promise<WechatCredential> {
  const config = await loadUserConfig(home);
  const account = config.accounts.find((candidate) => candidate.id === accountId);
  if (!account) throw new FaFaError("CREDENTIAL_MISSING", `Account ${accountId} is not configured`);
  return { appId: account.appId, appSecret: account.appSecret };
}

export { CONFIG_FILENAME, platformVariantSchema, projectConfigSchema, userConfigSchema };
