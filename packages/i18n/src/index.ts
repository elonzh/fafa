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
  return normalized === "zh" || normalized.startsWith("zh-") ? "zh-CN" : "en";
}

export function localeFromEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
  fallback: SupportedLocale = "zh-CN",
): SupportedLocale {
  return normalizeLocale(
    environment.FAFA_LANGUAGE ?? environment.LC_ALL ?? environment.LC_MESSAGES ?? environment.LANG,
    fallback,
  );
}

export function formatMessage(template: string, values: TranslationValues = {}): string {
  return template.replaceAll(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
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
