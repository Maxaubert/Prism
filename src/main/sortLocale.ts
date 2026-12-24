/** The languages the shipped Chromium packs cover (`electronLanguages` in
 *  electron-builder.yml): a page in one of these keeps its own order of names. */
const PACKED = ['en', 'nb', 'nn', 'no']

/**
 * The locale a page must be TOLD to sort names in, or '' when its own is right
 * (2026-12-24). Without a pack for the user's language Chromium falls back to
 * en-US, and a Swedish or Danish list would then sort its å under a.
 */
export function pageSortLocale(appLocale: string, systemLocale: string): string {
  if (appLocale !== 'en-US') return ''
  return PACKED.includes(systemLocale.split(/[-_]/)[0].toLowerCase()) ? '' : systemLocale
}
