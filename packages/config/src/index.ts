import { access, mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  type ArticleMetadata,
  FaFaError,
  IMAGE_CAPTION_MODES,
  type ImageCaptionMode,
  MINIPROGRAM_ALIAS_PATTERN,
  type MiniProgramProfile,
  type MiniProgramRegistry,
  WECHAT_MINIPROGRAM_APPID_PATTERN,
} from "@fafa/domain";
import matter from "gray-matter";
import ignore from "ignore";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { withFileLock, writeFileAtomically } from "./file-lock.js";

const CONFIG_FILENAME = "fafa.config.yaml";
const IGNORED_CONTENT_DIRECTORIES = new Set(["node_modules", "dist", "out", "release", "coverage"]);

const httpsUrlSchema = z.url().refine((value) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}, "URL must use https:");

const miniProgramProfileSchema = z
  .object({
    appId: z.string().regex(WECHAT_MINIPROGRAM_APPID_PATTERN, "Invalid WeChat Mini Program appId"),
    nickname: z.string().trim().min(1).max(64).optional(),
    path: z.string().trim().min(1).optional(),
    fallbackUrl: httpsUrlSchema.optional(),
    serviceType: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  })
  .strict()
  .transform(
    (profile): MiniProgramProfile => ({
      appId: profile.appId,
      ...(profile.nickname !== undefined ? { nickname: profile.nickname } : {}),
      ...(profile.path !== undefined ? { path: profile.path } : {}),
      ...(profile.fallbackUrl !== undefined ? { fallbackUrl: profile.fallbackUrl } : {}),
      ...(profile.serviceType !== undefined ? { serviceType: profile.serviceType } : {}),
    }),
  );

const miniProgramRegistrySchema = z
  .record(z.string().regex(MINIPROGRAM_ALIAS_PATTERN, "Invalid Mini Program alias"), miniProgramProfileSchema)
  .default({});

const projectConfigSchema = z
  .object({
    version: z.literal(1),
    contentDirs: z.array(z.string().min(1)).min(1).default(["."]),
    defaults: z
      .object({
        theme: z.string().min(1).default("default"),
        codeTheme: z.string().min(1).default("github-light"),
        imageCaption: z.enum(IMAGE_CAPTION_MODES).default("none"),
        author: z.string().min(1).optional(),
      })
      .default({ theme: "default", codeTheme: "github-light", imageCaption: "none" }),
    miniprograms: miniProgramRegistrySchema,
  })
  .strict();

const articleMetadataSchema = z.object({
  title: z.string().trim().min(1).max(64),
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
export type { MiniProgramProfile, MiniProgramRegistry };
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
  contentRoots: string[];
}

export interface ContentDiscoveryFilter {
  ignores(inputPath: string, directory?: boolean): boolean;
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

async function loadProjectFromRoot(root: string): Promise<LoadedProject> {
  const resolvedRoot = resolve(root);
  const configPath = join(resolvedRoot, CONFIG_FILENAME);
  if (!(await pathExists(configPath))) {
    throw new FaFaError(
      "PROJECT_NOT_FOUND",
      `No ${CONFIG_FILENAME} found at ${resolvedRoot}. Run fafa init first.`,
    );
  }
  const raw = parse(await readFile(configPath, "utf8"));
  const result = projectConfigSchema.safeParse(raw);
  if (!result.success) {
    throw configError(`Invalid ${CONFIG_FILENAME}`, { issues: result.error.issues });
  }
  return {
    root: resolvedRoot,
    configPath,
    config: result.data,
    contentRoots: await resolveContentRoots(resolvedRoot, result.data.contentDirs),
  };
}

export async function loadProject(startPath = process.cwd()): Promise<LoadedProject> {
  const root = await findProjectRoot(startPath);
  return loadProjectFromRoot(root);
}

export async function loadProjectAtRoot(rootPath: string): Promise<LoadedProject> {
  return loadProjectFromRoot(rootPath);
}

function serializeProjectConfig(config: ProjectConfig, includeContentDirs = true): string {
  const { contentDirs, miniprograms, ...rest } = config;
  const output: Record<string, unknown> = { ...rest };
  if (includeContentDirs) output.contentDirs = contentDirs;
  if (Object.keys(miniprograms).length > 0) output.miniprograms = miniprograms;
  return stringify(output);
}

export async function createProject(rootPath: string): Promise<LoadedProject> {
  const root = resolve(rootPath);
  const configPath = join(root, CONFIG_FILENAME);
  if (await pathExists(configPath)) {
    throw configError(`${CONFIG_FILENAME} already exists at ${configPath}`);
  }
  const config = projectConfigSchema.parse({ version: 1 });
  await mkdir(root, { recursive: true });
  await writeFile(configPath, serializeProjectConfig(config, false), "utf8");
  return { root, configPath, config, contentRoots: [root] };
}

export interface ProjectDefaultsPatch {
  theme?: string;
  codeTheme?: string;
  imageCaption?: ImageCaptionMode;
  author?: string;
}

export async function updateProjectDefaults(
  startPath: string,
  patch: ProjectDefaultsPatch,
  options: { exactRoot?: boolean } = {},
): Promise<LoadedProject> {
  const load = options.exactRoot ? loadProjectAtRoot : loadProject;
  const initial = await load(startPath);
  return withFileLock(initial.configPath, async () => {
    const project = await loadProjectAtRoot(initial.root);
    const config = projectConfigSchema.parse({
      ...project.config,
      defaults: {
        ...project.config.defaults,
        ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
        ...(patch.codeTheme !== undefined ? { codeTheme: patch.codeTheme } : {}),
        ...(patch.imageCaption !== undefined ? { imageCaption: patch.imageCaption } : {}),
        ...(patch.author !== undefined ? { author: patch.author } : {}),
      },
    });
    await writeFileAtomically(project.configPath, serializeProjectConfig(config));
    return { ...project, config };
  });
}

export async function setProjectDefaultTheme(startPath: string, theme: string): Promise<LoadedProject> {
  return updateProjectDefaults(startPath, { theme });
}

export async function setProjectDefaultCodeTheme(
  startPath: string,
  codeTheme: string,
): Promise<LoadedProject> {
  return updateProjectDefaults(startPath, { codeTheme });
}

export async function setProjectDefaultImageCaption(
  startPath: string,
  imageCaption: ImageCaptionMode,
): Promise<LoadedProject> {
  return updateProjectDefaults(startPath, { imageCaption });
}

export function isPathInsideRoot(root: string, candidate: string): boolean {
  const rel = relative(resolve(root), resolve(candidate));
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

export function resolveInsideProject(projectRoot: string, candidate: string): string {
  const resolved = resolve(projectRoot, candidate);
  if (!isPathInsideRoot(projectRoot, resolved)) {
    throw configError(`Path escapes project root: ${candidate}`);
  }
  return resolved;
}

export async function assertCanonicalInsideProject(projectRoot: string, candidate: string): Promise<string> {
  const lexical = resolveInsideProject(projectRoot, candidate);
  const [canonicalRoot, canonicalCandidate] = await Promise.all([
    realpath(resolve(projectRoot)),
    realpath(lexical),
  ]);
  if (!isPathInsideRoot(canonicalRoot, canonicalCandidate)) {
    throw configError(`Path escapes project root via symlink: ${candidate}`);
  }
  return canonicalCandidate;
}

function pathIsInside(root: string, candidate: string): boolean {
  return isPathInsideRoot(root, candidate);
}

async function resolveContentRoots(projectRoot: string, contentDirs: readonly string[]): Promise<string[]> {
  const resolvedProjectRoot = resolve(projectRoot);
  const canonicalProjectRoot = await realpath(resolvedProjectRoot);
  const lexicalRoots = contentDirs.map((contentDirectory) => {
    if (isAbsolute(contentDirectory)) {
      throw configError(`Content directory must be relative to the project root: ${contentDirectory}`, {
        contentDirectory,
      });
    }
    return resolveInsideProject(resolvedProjectRoot, contentDirectory);
  });

  const canonicalRoots = await Promise.all(
    lexicalRoots.map(async (contentRoot, index) => {
      try {
        if (!(await stat(contentRoot)).isDirectory()) {
          throw configError(`Content directory is not a directory: ${contentDirs[index]}`, {
            contentDirectory: contentDirs[index],
          });
        }
        const canonical = await realpath(contentRoot);
        if (!isPathInsideRoot(canonicalProjectRoot, canonical)) {
          throw configError(`Content directory escapes project root via symlink: ${contentDirs[index]}`, {
            contentDirectory: contentDirs[index],
          });
        }
        return canonical;
      } catch (error) {
        if (error instanceof FaFaError) throw error;
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          throw configError(`Content directory does not exist: ${contentDirs[index]}`, {
            contentDirectory: contentDirs[index],
          });
        }
        throw error;
      }
    }),
  );

  for (let leftIndex = 0; leftIndex < canonicalRoots.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < canonicalRoots.length; rightIndex += 1) {
      const left = canonicalRoots[leftIndex];
      const right = canonicalRoots[rightIndex];
      if (!left || !right) continue;
      if (left === right) {
        throw configError("Content directories must be unique", {
          contentDirs: [contentDirs[leftIndex], contentDirs[rightIndex]],
        });
      }
      if (pathIsInside(left, right) || pathIsInside(right, left)) {
        throw configError("Content directories must not contain one another", {
          contentDirs: [contentDirs[leftIndex], contentDirs[rightIndex]],
        });
      }
    }
  }

  return lexicalRoots;
}

export function isInsideContentDirectories(project: LoadedProject, candidate: string): boolean {
  return project.contentRoots.some((contentRoot) => pathIsInside(contentRoot, candidate));
}

function portableProjectPath(inputPath: string): string {
  return inputPath.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/$/, "");
}

export async function createContentDiscoveryFilter(projectRoot: string): Promise<ContentDiscoveryFilter> {
  let rules = "";
  try {
    rules = await readFile(join(projectRoot, ".gitignore"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const matcher = ignore().add(rules);
  return {
    ignores(inputPath, directory = false): boolean {
      const portable = portableProjectPath(inputPath);
      if (!portable) return false;
      const segments = portable.split("/");
      if (segments.some((segment) => segment.startsWith(".") || IGNORED_CONTENT_DIRECTORIES.has(segment))) {
        return true;
      }
      return matcher.ignores(directory ? `${portable}/` : portable);
    },
  };
}

function articleSource(project: LoadedProject, sourcePath: string): ArticleSource {
  const relativeSource = relative(project.root, sourcePath).replaceAll("\\", "/");
  return {
    articleDir: dirname(sourcePath),
    sourcePath,
    inputPath: relativeSource,
  };
}

export async function discoverArticles(project: LoadedProject): Promise<ArticleSource[]> {
  const found: ArticleSource[] = [];
  const filter = await createContentDiscoveryFilter(project.root);

  async function walk(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || extname(entry.name).toLowerCase() !== ".md" || entry.name.startsWith(".")) {
        continue;
      }
      const sourcePath = join(directory, entry.name);
      if (filter.ignores(relative(project.root, sourcePath))) continue;
      try {
        const frontmatter = matter(await readFile(sourcePath, "utf8")).data as Record<string, unknown>;
        if (typeof frontmatter.title === "string" && frontmatter.title.trim()) {
          found.push(articleSource(project, sourcePath));
        }
      } catch {
        // Skip unreadable or malformed front matter so one broken file does not crash library discovery.
      }
    }
    await Promise.all(
      entries
        .filter(
          (entry) =>
            entry.isDirectory() &&
            !entry.name.startsWith(".") &&
            !filter.ignores(relative(project.root, join(directory, entry.name)), true),
        )
        .map((entry) => walk(join(directory, entry.name))),
    );
  }

  await Promise.all(project.contentRoots.map((contentRoot) => walk(contentRoot)));
  return found.sort((left, right) => left.sourcePath.localeCompare(right.sourcePath));
}

export async function resolveArticleSource(project: LoadedProject, input: string): Promise<ArticleSource> {
  const candidate = isAbsolute(input) ? resolve(input) : resolve(project.root, input);
  resolveInsideProject(project.root, candidate);
  if (!isInsideContentDirectories(project, candidate)) {
    throw configError(`Article is outside contentDirs: ${input}`);
  }
  if (
    !(await pathExists(candidate)) ||
    extname(candidate).toLowerCase() !== ".md" ||
    !(await stat(candidate)).isFile()
  ) {
    throw new FaFaError("ARTICLE_NOT_FOUND", `No Markdown article found for ${input}`);
  }
  const canonicalSource = await assertCanonicalInsideProject(project.root, candidate);
  const canonicalContentRoots = await Promise.all(project.contentRoots.map((root) => realpath(root)));
  if (!canonicalContentRoots.some((contentRoot) => pathIsInside(contentRoot, canonicalSource))) {
    throw configError(`Article escapes contentDirs via symlink: ${input}`);
  }
  return articleSource(project, candidate);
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
  const path = join(home, "config.json");
  await writeFileAtomically(path, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 });
}

export async function upsertAccount(account: AccountInput, home = getFaFaHome()): Promise<UserConfig> {
  const parsed = accountInputSchema.parse(account);
  const path = join(home, "config.json");
  return withFileLock(path, async () => {
    const config = await loadUserConfig(home);
    const existing = config.accounts.find((candidate) => candidate.id === parsed.id);
    if (existing && existing.appId !== parsed.appId && !parsed.appSecret) {
      throw new FaFaError(
        "CREDENTIAL_MISSING",
        `AppSecret is required when changing AppID for account ${parsed.id}`,
      );
    }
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
  });
}

export async function removeAccount(accountId: string, home = getFaFaHome()): Promise<UserConfig> {
  const path = join(home, "config.json");
  return withFileLock(path, async () => {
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
  });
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

export { CONFIG_FILENAME };
export { withFileLock, writeFileAtomically } from "./file-lock.js";
export {
  type ArticleStyleField,
  clearArticleFrontmatterField,
  setArticleFrontmatterField,
  updateArticleFrontmatterFile,
} from "./frontmatter.js";
export {
  LIBRARIES_FILENAME,
  type LibraryRegistry,
  type LibraryRegistryEntry,
  type LibraryStatusSummary,
  type RegisterLibraryInput,
  listRegisteredLibraries,
  loadLibraryRegistry,
  registerLibrary,
  removeRegisteredLibrary,
  saveLibraryRegistry,
  touchLibrary,
} from "./libraries.js";
