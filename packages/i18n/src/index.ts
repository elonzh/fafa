export const SUPPORTED_LOCALES = ["en", "zh-CN"] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type TranslationValues = Readonly<Record<string, string | number>>;

export interface TranslationCatalog<Key extends string> {
  en: Readonly<Record<Key, string>>;
  "zh-CN": Readonly<Record<Key, string>>;
}

export type Translator<Key extends string> = (key: Key, values?: TranslationValues) => string;

export function normalizeLocale(
  input: string | undefined,
  fallback: SupportedLocale = "zh-CN",
): SupportedLocale {
  const normalized = input?.trim().replaceAll("_", "-").toLowerCase();
  if (!normalized) return fallback;
  if (normalized === "zh" || normalized.startsWith("zh-")) return "zh-CN";
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  return fallback;
}

export function localeFromEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  fallback: SupportedLocale = "zh-CN",
): SupportedLocale {
  const candidate = [
    environment.FAFA_LANGUAGE,
    environment.LC_ALL,
    environment.LC_MESSAGES,
    environment.LANG,
  ].find((value) => typeof value === "string" && value.trim().length > 0);
  return normalizeLocale(candidate, fallback);
}

export function formatMessage(template: string, values: TranslationValues = {}): string {
  return template.replaceAll(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (!Object.hasOwn(values, key)) return match;
    const value = values[key];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator<Key extends string>(
  locale: SupportedLocale,
  catalog: TranslationCatalog<Key>,
): Translator<Key> {
  const messages = catalog[locale];
  return (key, values) => formatMessage(messages[key], values);
}
