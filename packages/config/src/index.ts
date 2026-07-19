import { access, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { type ArticleMetadata, FaFaError, IMAGE_CAPTION_MODES, type ImageCaptionMode } from "@fafa/domain";
import matter from "gray-matter";
import { parse, stringify } from "yaml";
import { z } from "zod";

const CONFIG_FILENAME = "fafa.config.yaml";
const IGNORED_CONTENT_DIRECTORIES = new Set(["node_modules", "dist", "out", "release", "coverage"]);

const projectConfigSchema = z
  .object({
    version: z.literal(1),
    contentDir: z.string().min(1).default("content"),
    defaults: z
      .object({
        theme: z.string().min(1).default("default"),
        codeTheme: z.string().min(1).default("github-light"),
        imageCaption: z.enum(IMAGE_CAPTION_MODES).default("none"),
        author: z.string().min(1).optional(),
      })
      .default({ theme: "default", codeTheme: "github-light", imageCaption: "none" }),
  })
  .strict();

const articleMetadataSchema = z.object({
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
  codeTheme: z.string().min(1).optional(),
  imageCaption: z.enum(IMAGE_CAPTION_MODES).optional(),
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

export async function setProjectDefaultTheme(startPath: string, theme: string): Promise<LoadedProject> {
  const project = await loadProject(startPath);
  const config = projectConfigSchema.parse({
    ...project.config,
    defaults: { ...project.config.defaults, theme },
  });
  const temporaryPath = `${project.configPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, stringify(config), "utf8");
  await rename(temporaryPath, project.configPath);
  return { ...project, config };
}

export async function setProjectDefaultCodeTheme(
  startPath: string,
  codeTheme: string,
): Promise<LoadedProject> {
  const project = await loadProject(startPath);
  const config = projectConfigSchema.parse({
    ...project.config,
    defaults: { ...project.config.defaults, codeTheme },
  });
  const temporaryPath = `${project.configPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, stringify(config), "utf8");
  await rename(temporaryPath, project.configPath);
  return { ...project, config };
}

export async function setProjectDefaultImageCaption(
  startPath: string,
  imageCaption: ImageCaptionMode,
): Promise<LoadedProject> {
  const project = await loadProject(startPath);
  const config = projectConfigSchema.parse({
    ...project.config,
    defaults: { ...project.config.defaults, imageCaption },
  });
  const temporaryPath = `${project.configPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, stringify(config), "utf8");
  await rename(temporaryPath, project.configPath);
  return { ...project, config };
}

export function resolveInsideProject(projectRoot: string, candidate: string): string {
  const resolved = resolve(projectRoot, candidate);
  const normalizedRoot = `${resolve(projectRoot)}${sep}`;
  if (resolved !== resolve(projectRoot) && !resolved.startsWith(normalizedRoot)) {
    throw configError(`Path escapes project root: ${candidate}`);
  }
  return resolved;
}

function articleSource(project: LoadedProject, sourcePath: string): ArticleSource {
  const relativeSource = relative(project.root, sourcePath);
  return {
    articleDir: dirname(sourcePath),
    sourcePath,
    inputPath: relativeSource,
  };
}

export async function discoverArticles(project: LoadedProject): Promise<ArticleSource[]> {
  const contentRoot = resolveInsideProject(project.root, project.config.contentDir);
  const found: ArticleSource[] = [];

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".md") || entry.name.startsWith(".")) continue;
      const sourcePath = join(directory, entry.name);
      const frontmatter = matter(await readFile(sourcePath, "utf8")).data as Record<string, unknown>;
      if (typeof frontmatter.title === "string" && frontmatter.title.trim()) {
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
  const sourcePath = candidate;
  const normalizedContentRoot = `${resolve(contentRoot)}${sep}`;
  if (sourcePath !== contentRoot && !resolve(sourcePath).startsWith(normalizedContentRoot)) {
    throw configError(`Article is outside contentDir: ${input}`);
  }
  if (
    !(await pathExists(sourcePath)) ||
    extname(sourcePath).toLowerCase() !== ".md" ||
    !(await stat(sourcePath)).isFile()
  ) {
    throw new FaFaError("ARTICLE_NOT_FOUND", `No Markdown article found for ${input}`);
  }
  return articleSource(project, sourcePath);
}

export function parseArticleMetadata(
  frontmatter: Record<string, unknown>,
  sourcePath: string,
): ArticleMetadata {
  const accountFields = ["account", "accountId", "accounts"].filter((field) => field in frontmatter);
  if (accountFields.length) {
    throw configError(`Article metadata in ${sourcePath} must not depend on an account`, {
      fields: accountFields,
    });
  }
  const result = articleMetadataSchema.safeParse(frontmatter);
  if (!result.success) {
    throw configError(`Invalid article metadata in ${sourcePath}`, { issues: result.error.issues });
  }

  return {
    title: result.data.title,
    comments: result.data.comments,
    ...(result.data.author ? { author: result.data.author } : {}),
    ...(result.data.cover ? { cover: result.data.cover } : {}),
    ...(result.data.summary ? { summary: result.data.summary } : {}),
    ...(result.data.sourceUrl ? { sourceUrl: result.data.sourceUrl } : {}),
    ...(result.data.theme ? { theme: result.data.theme } : {}),
    ...(result.data.codeTheme ? { codeTheme: result.data.codeTheme } : {}),
    ...(result.data.imageCaption ? { imageCaption: result.data.imageCaption } : {}),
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

export { articleMetadataSchema, CONFIG_FILENAME, projectConfigSchema, userConfigSchema };
