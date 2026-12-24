import { normalize } from 'path'
import { fileURLToPath } from 'url'

/**
 * WHETHER A WINDOW MAY GO TO `url`: Prism's own page and nothing else, so a
 * file is only ever opened through the viewers. The page is `indexPath` on
 * disk, or the dev server's while developing (`devUrl`).
 *
 * Compared as paths, not as text: an address can spell the same file in more
 * than one way (escapes, the drive letter's case). The hash and the query are
 * the page's own business.
 */
export function isOwnPage(url: string, indexPath: string, devUrl?: string): boolean {
  try {
    const to = new URL(url)
    if (devUrl && to.origin === new URL(devUrl).origin) return true
    if (to.protocol !== 'file:') return false
    return normalize(fileURLToPath(to)).toLowerCase() === normalize(indexPath).toLowerCase()
  } catch {
    return false
  }
}
