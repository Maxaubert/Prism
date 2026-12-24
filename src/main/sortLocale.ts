/** The languages the shipped Chromium packs cover (`electronLanguages` in
 *  electron-builder.yml): a page in one of these keeps its own order of names. */
const PACKED = ['en', 'nb', 'nn', 'no']

const language = (locale: string): string => locale.split(/[-_]/)[0].toLowerCase()

/**
 * The locale a page must be TOLD to sort names in, or '' when its own is right
 * (2026-12-24). Without a pack for the user's language Chromium falls back to
 * en-US, and a Swedish or Danish list would then sort its å under a.
 *
 * `region` is the locale of Windows' formats and `languages` the user's own
 * language list. Neither is the display language, which Electron cannot name
 * once its pack is missing, so both must agree: English Windows with Swedish
 * formats was sorted in English before and still is.
 */
export function pageSortLocale(appLocale: string, region: string, languages: () => string[]): string {
  if (appLocale !== 'en-US' || PACKED.includes(language(region))) return ''
  return language(languages()[0] ?? '') === language(region) ? region : ''
}
